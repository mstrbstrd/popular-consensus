// The worker owns a fresh local token and group escrows. No browser,
// environment variable or API response selects a chain, signer or method.
import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  createPublicClient, createTestClient, createWalletClient, defineChain, erc20Abi, http, isAddressEqual,
  keccak256, parseAbi, parseEventLogs, stringToHex, zeroAddress, type Abi, type Address, type Hash, type Hex, type TransactionReceipt
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  appealWindowSeconds, arbitrationDelaySeconds, arbitrationWindowSeconds, cases, cast, councilEscalationSeconds,
  openingPc, reserveEscalationSeconds, reviewGroups, reviewTerms
} from "../../apps/web/src/feed-cast.ts";
import type { CivicBond, WalletDirectory, WalletSnapshot } from "../../apps/web/src/feed-types.ts";
import { check, CheckFailed } from "./metrics.ts";

const pc = (value: number) => BigInt(value) * 10n ** 18n;
const account = () => privateKeyToAccount(generatePrivateKey());
const escrowAbi = parseAbi([
  "event StageChanged(bytes32 indexed question, address indexed actor, uint8 stage, uint256 held)",
  "event JurorWithdrew(bytes32 indexed question, address indexed juror, uint64 escalationAt)",
  "event ReserveAssigned(bytes32 indexed question, address indexed juror)",
  "event CouncilScheduled(bytes32 indexed question, uint64 councilAt)",
  "event CouncilAssigned(bytes32 indexed question, address[3] members, address expiredReserve)",
  "event CouncilVoted(bytes32 indexed question, address indexed member, uint8 vote, uint8 uphold, uint8 overturn)",
  "event ArbitrationScheduled(bytes32 indexed question, address indexed arbitrator, uint64 arbitrationAt, uint64 refundAt)",
  "event ArbitratorCleared(bytes32 indexed question, address indexed arbitrator)",
  "event Arbitrated(bytes32 indexed question, address indexed arbitrator, bool overturned)",
  "event AppealExpired(bytes32 indexed question, address indexed appellant, uint64 refundAt)",
  "function finalReviews(bytes32) view returns (uint64 arbitrationAt, uint64 refundAt, bool cleared)",
  "function arbitrator() view returns (address)",
  "function questions(bytes32) view returns (address, address, uint8, uint64, bool)",
  "function assignedJuror(bytes32) view returns (address)",
  "function councilSeats(bytes32,uint256) view returns (address)",
  "function councilVotes(bytes32,address) view returns (uint8)",
  "function held() view returns (uint256)"
]);

type ReadLedger = () => Promise<CivicBond[]>;
type Wallets = {
  info: WalletDirectory;
  step(caseId: number, step: number, run: ReadLedger): Promise<{ wallet: WalletSnapshot; bonds: CivicBond[] }>;
};

async function artifact(name: "PCToken" | "LiveReviewEscrow") {
  const path = new URL("../../packages/contracts/out/" + name + ".sol/" + name + ".json", import.meta.url);
  const { abi, bytecode } = JSON.parse(await readFile(path, "utf8"));
  check(Array.isArray(abi) && /^0x[0-9a-f]+$/i.test(bytecode?.object), "wallet-build");
  return { abi: abi as Abi, bytecode: bytecode.object as Hex };
}

// Let the OS bind a vacant port and use only the address announced by our
// child. No pre-existing Anvil endpoint or development identity is reused.
function endpoint(child: ChildProcess, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const fail = () => finish();
    const timer = setTimeout(fail, 10_000);
    let tail = "";
    const read = (chunk: Buffer) => {
      tail = (tail + chunk.toString()).slice(-512);
      const port = Number(/Listening on 127\.0\.0\.1:(\d+)\r?\n/.exec(tail)?.[1]);
      if (port > 0 && port <= 65535 && port !== 8545) finish("http://127.0.0.1:" + port);
    };
    function finish(address?: string) {
      clearTimeout(timer);
      child.stdout!.off("data", read);
      child.stdout!.resume();
      signal.removeEventListener("abort", fail);
      address ? resolve(address) : reject(new CheckFailed("wallet-start"));
    }
    child.stdout!.on("data", read);
    signal.addEventListener("abort", fail, { once: true });
    if (signal.aborted) fail();
  });
}

export async function withFeedWallets<T>(signal: AbortSignal, work: (wallets: Wallets) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), "pc-wallets-"));
  const chainId = randomInt(1_000_000, 2_000_000_000);
  const child = spawn("anvil", ["--host", "127.0.0.1", "--port", "0", "--chain-id", String(chainId),
    "--accounts", "0", "--no-cors", "--color", "never"], {
    cwd: directory, env: { PATH: process.env.PATH, HOME: directory, TMPDIR: directory },
    stdio: ["ignore", "pipe", "ignore"]
  });
  const lifetime = new AbortController();
  const stop = AbortSignal.any([signal, lifetime.signal]);
  const interrupt = () => lifetime.abort();
  function terminate(how: NodeJS.Signals) {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill(how);
  }
  const emergency = () => terminate("SIGKILL");
  const startup = setTimeout(interrupt, 30_000);
  const closed = new Promise<void>(resolve => child.once("close", () => { interrupt(); resolve(); }));
  child.on("error", interrupt);
  process.once("exit", emergency);
  stop.addEventListener("abort", () => terminate("SIGTERM"), { once: true });
  try {
    const origin = await endpoint(child, stop);
    const wallets = await setup(origin, chainId, stop);
    clearTimeout(startup);
    stop.throwIfAborted();
    // A calling task may still be waiting for an API response or spectator
    // delay. Close the chain immediately if the run is cancelled meanwhile.
    const ended = new Promise<never>((_, reject) =>
      stop.addEventListener("abort", () => reject(new CheckFailed("wallet-interrupted")), { once: true }));
    return await Promise.race([ended, Promise.resolve().then(() => work(wallets))]);
  } catch (error) {
    // Raw provider errors can include signed transactions. Keep them local.
    if (error instanceof CheckFailed) throw error;
    throw new CheckFailed("wallet-interrupted");
  } finally {
    clearTimeout(startup);
    if (!stop.aborted) interrupt();
    else terminate("SIGTERM");
    const timer = setTimeout(emergency, 2000);
    await closed;
    clearTimeout(timer);
    process.removeListener("exit", emergency);
    await rm(directory, { recursive: true, force: true });
  }
}

async function setup(origin: string, chainId: number, signal: AbortSignal): Promise<Wallets> {
  const chain = defineChain({ id: chainId, name: "Disposable feed",
    nativeCurrency: { name: "Test gas", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [origin] } } });
  const transport = http(origin, { timeout: 4000, retryCount: 0, fetchOptions: { redirect: "error" },
    fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) }) });
  const reader = createPublicClient({ chain, transport, cacheTime: 0, pollingInterval: 30 });
  const test = createTestClient({ chain, transport, mode: "anvil" });
  const writer = createWalletClient({ chain, transport });
  check(await reader.getChainId() === chainId && await reader.getBlockNumber() === 0n, "wallet-chain");
  const deployer = account(), treasuryAddress = account().address;
  const actors = cast.map(account), addresses = actors.map(actor => actor.address);
  // Only native gas is supplied by the test node. Every PC comes from the
  // constructor's fixed supply and reaches its holder by a signed transfer.
  const gasBudgetWei = 10n ** 18n;
  await Promise.all([deployer, ...actors].map(({ address }) => test.setBalance({ address, value: gasBudgetWei })));
  async function receipt(hash: Hash, sender: Address, target?: Address) {
    const result = await reader.waitForTransactionReceipt({ hash, timeout: 5000 });
    check(result.transactionHash === hash && result.status === "success" && isAddressEqual(result.from, sender) &&
      (!target || (result.to && isAddressEqual(result.to, target))), "wallet-receipt");
    return result;
  }
  const [token, escrow] = await Promise.all([artifact("PCToken"), artifact("LiveReviewEscrow")]);
  async function deploy(contract: typeof token, args: unknown[]) {
    const hash = await writer.deployContract({ ...contract, args, account: deployer });
    const { contractAddress } = await receipt(hash, deployer.address);
    check(contractAddress, "wallet-deployment");
    return contractAddress;
  }
  const supply = openingPc * cast.length;
  const tokenAddress = await deploy(token, [pc(supply)]);
  const escrowAddresses: Address[] = [];
  for (const { name, owner, primaryJurors, reserveJurors, councilHome, councilJurors, moderators,
    arbitrationHome, arbitrator } of reviewGroups) {
    if (councilJurors.length) {
      const home = reviewGroups.find(group => group.name === councilHome);
      check(home && home.name !== name && home.owner !== owner && councilJurors.length >= 3 &&
        councilJurors.every(i => !moderators.includes(i)), "wallet-council-home");
    }
    if (arbitrator !== null) {
      const home = reviewGroups.find(group => group.name === arbitrationHome);
      const council = reviewGroups.find(group => group.name === councilHome);
      check(home && home.name !== name && home.name !== councilHome && home.owner !== owner &&
        home.owner !== council?.owner && !moderators.includes(arbitrator) && arbitrator !== council?.owner,
        "wallet-arbitration-home");
    }
    const outside = arbitrator === null ? zeroAddress : addresses[arbitrator];
    const address = await deploy(escrow, [tokenAddress, treasuryAddress, addresses[owner],
      primaryJurors.map(i => addresses[i]), reserveJurors.map(i => addresses[i]), councilJurors.map(i => addresses[i]), outside]);
    check(isAddressEqual(await reader.readContract({ address, abi: escrowAbi, functionName: "arbitrator" }), outside),
      "wallet-arbitrator");
    escrowAddresses.push(address);
  }
  const info = { chainId, addresses: [...addresses], escrowAddresses: [...escrowAddresses], treasuryAddress, tokenAddress };
  const holders = [...addresses, ...escrowAddresses, treasuryAddress];
  check(new Set([...holders, tokenAddress, deployer.address].map(a => a.toLowerCase())).size === holders.length + 2,
    "wallet-duplicate-address");
  const balance = (who: Address, blockNumber?: bigint) => reader.readContract({
    address: tokenAddress, abi: erc20Abi, functionName: "balanceOf", args: [who], blockNumber
  });
  const transfers = (tx: TransactionReceipt) => parseEventLogs({
    logs: tx.logs.filter(log => isAddressEqual(log.address, tokenAddress)), abi: erc20Abi, eventName: "Transfer"
  });
  for (const address of addresses) {
    const hash = await writer.writeContract({ address: tokenAddress, abi: erc20Abi, functionName: "transfer",
      args: [address, pc(openingPc)], account: deployer });
    const logs = transfers(await receipt(hash, deployer.address, tokenAddress));
    const args = logs[0]?.args;
    check(logs.length === 1 && args && isAddressEqual(args.from, deployer.address) && isAddressEqual(args.to, address) &&
      args.value === pc(openingPc), "wallet-funding");
  }
  check(await balance(deployer.address) === 0n, "wallet-reserve");

  // Compare both the contract's obligation and its spendable PC to the API.
  // Pin reads to one block so a receipt cannot be paired with later balances.
  async function verify(blockNumber: bigint, expected: number[]) {
    const [actual, held, total] = await Promise.all([
      Promise.all(holders.map(address => balance(address, blockNumber))),
      Promise.all(escrowAddresses.map(address => reader.readContract({ address, abi: escrowAbi, functionName: "held", blockNumber }))),
      reader.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "totalSupply", blockNumber })
    ]);
    check(total === pc(supply) && actual.reduce((s, n) => s + n, 0n) === total &&
      actual.every((amount, i) => amount === pc(expected[i])) &&
      held.every((amount, i) => amount === actual[cast.length + i]), "wallet-reconciliation");
    const whole = (amount: bigint) => Number(amount / pc(1));
    return { balances: actual.slice(0, cast.length).map(whole), treasury: whole(actual.at(-1)!),
      held: whole(held.reduce((s, n) => s + n, 0n)), block: Number(blockNumber) };
  }
  let previous: number[] = holders.map((_, index) => index < cast.length ? openingPc : 0);
  await verify(await reader.getBlockNumber(), previous);

  const positions = new Map<number, { group: number; bonds: CivicBond[] }>();
  function ledger() {
    const expected: number[] = holders.map((_, i) => i < cast.length ? openingPc : 0);
    for (const { group, bonds } of positions.values()) {
      for (const bond of bonds) {
        expected[bond.account] += bond.refunded + bond.reward - bond.amount;
        expected[cast.length + group] += bond.amount - bond.refunded - bond.slashed;
        expected[holders.length - 1] += bond.treasury;
      }
    }
    check(expected.every(n => Number.isSafeInteger(n) && n >= 0) &&
      expected.reduce((s, n) => s + n, 0) === supply, "wallet-ledger");
    return expected;
  }

  const plans = {
    Publish: ["propose", 1, reviewTerms.proposalBondPc], Challenge: ["challenge", 2, reviewTerms.challengeBondPc],
    Sustained: ["rule", 3, 0], Rejected: ["rule", 4, 0], BondedAppeal: ["appeal", 5, reviewTerms.appealBondPc],
    WithdrawJuror: ["withdrawJuror", 5, 0], Escalate: ["escalate", 5, 0], Council: ["conveneCouncil", 5, 0],
    CouncilVote: ["voteCouncil", 5, 0],
    Upheld: ["uphold", 6, 0], Open: ["open", 7, 0], Overturned: ["overturn", 8, 0], Settle: ["settle", 9, 0],
    ArbitratorUpheld: ["arbitrate", 6, 0], ArbitratorOverturned: ["arbitrate", 8, 0], Refund: ["refundExpired", 10, 0]
  } as const;
  const deadlines = new Map<number, bigint>();
  const escalations = new Map<number, bigint>();
  const councilDeadlines = new Map<number, bigint>();
  const arbitrationDeadlines = new Map<number, bigint>();
  const refundDeadlines = new Map<number, bigint>();
  let next = 0;
  async function step(caseId: number, index: number, run: ReadLedger) {
    signal.throwIfAborted();
    const item = cases[caseId], event = item?.steps[index];
    check(event && event.at === next && next >= 0, "wallet-sequence");
    // A failed or overlapping step cannot be retried against changed state.
    next = -1;
    const group = reviewGroups.findIndex(g => g.name === (event.group ?? item.group));
    const address = escrowAddresses[group];
    check(address, "wallet-group");
    const { primaryJurors, reserveJurors, councilJurors, arbitrator } = reviewGroups[group];
    const op = event.op;
    // The withdrawal transaction already advanced the reserve roster. Later
    // API assignments check that transfer of authority without a second tx.
    const prior = item.steps.slice(0, index);
    const nextReserve = op === "Escalate" && prior.some(s => s.op === "Escalate");
    const onCouncil = prior.some(s => s.op === "Council");
    const finalReview = prior.some(s => s.op === "Arbitrate");
    const clearance = finalReview && op === "ClearConflict";
    const verdict = op === "ArbitratorUpheld" || op === "ArbitratorOverturned";
    const voting = onCouncil && (op === "CouncilVote" || op === "Upheld" || op === "Overturned");
    const plan = clearance ? ["clearArbitrationConflict", 5, 0] as const :
      !nextReserve && op in plans ? plans[op as keyof typeof plans] : null;
    const signer = op === "Publish" ? item.steps[0].actor : event.actor;
    const actor = actors[signer];
    const question = keccak256(stringToHex("live-review/" + caseId + "/" + item.title));
    const assigned = (blockNumber?: bigint) => reader.readContract({
      address, abi: escrowAbi, functionName: "assignedJuror", args: [question], blockNumber
    });
    const seat = (i: number, blockNumber?: bigint) => reader.readContract({
      address, abi: escrowAbi, functionName: "councilSeats", args: [question, BigInt(i)], blockNumber
    });
    const ballot = (blockNumber?: bigint) => reader.readContract({
      address, abi: escrowAbi, functionName: "councilVotes", args: [question, actor.address], blockNumber
    });
    check((op !== "CouncilVote" || voting) && voting === (event.vote !== undefined), "wallet-vote-operation");
    if (op === "Arbitrate" || clearance || verdict) {
      check(arbitrator === signer && (op !== "Arbitrate" || (event.juror === signer && !finalReview)) &&
        (!verdict || finalReview && prior.some(s => s.op === "ClearConflict" && s.actor === signer)),
        "wallet-arbitrator-selection");
    } else if (onCouncil && (op === "ClearConflict" || voting)) {
      const position = councilJurors.indexOf(signer);
      check(position >= 0 && position < 3 && isAddressEqual(await seat(position), actor.address) &&
        await ballot() === 0, "wallet-council-member");
      if (voting) check(prior.some(s => s.op === "ClearConflict" && s.actor === signer), "wallet-council-disclosure");
    } else if (op === "SelectJuror" || nextReserve || op === "WithdrawJuror" || op === "ClearConflict") {
      const juror = op === "SelectJuror" || nextReserve ? event.juror : signer;
      check(juror !== undefined && isAddressEqual(await assigned(), addresses[juror]), "wallet-assignment");
    }
    if (op === "Settle" || (op === "Escalate" && !nextReserve) || op === "Council" || clearance || op === "Refund") {
      // Anvil mines on demand. Wait for the contract's own deadline and
      // refresh a stale head with an empty block, never by advancing its clock.
      const councilWait = councilEscalationSeconds + (reserveJurors.length ? 0 : reserveEscalationSeconds);
      const [schedule, limit] = op === "Refund" ? [refundDeadlines, arbitrationDelaySeconds + arbitrationWindowSeconds] :
        clearance ? [arbitrationDeadlines, arbitrationDelaySeconds] :
        op === "Settle" ? [deadlines, appealWindowSeconds] :
        op === "Council" ? [councilDeadlines, councilWait] : [escalations, reserveEscalationSeconds];
      const deadline = schedule.get(caseId);
      check(deadline, "wallet-missing-deadline");
      if ((await reader.getBlock()).timestamp < deadline) {
        const remaining = Number(deadline) * 1000 - Date.now();
        check(remaining <= (limit + 1) * 1000, "wallet-clock");
        if (remaining >= 0) await pause(remaining + 25, undefined, { signal });
        await test.mine({ blocks: 1 });
        check((await reader.getBlock()).timestamp >= deadline, "wallet-window-open");
      }
      if (op === "Council") check(BigInt(await assigned()) === 0n, "wallet-reserve-expiry");
    }
    async function verifyArbitration(tx: TransactionReceipt, logs: TransactionReceipt["logs"], stage: number) {
      const { blockNumber } = tx;
      const [block, [starts, expires, cleared], [proposer, challenger, currentStage]] = await Promise.all([
        reader.getBlock({ blockNumber }),
        reader.readContract({ address, abi: escrowAbi, functionName: "finalReviews", args: [question], blockNumber }),
        reader.readContract({ address, abi: escrowAbi, functionName: "questions", args: [question], blockNumber })
      ]);
      check(stage === currentStage, "wallet-arbitration-stage");
      if (op === "BondedAppeal") {
        const scheduled = parseEventLogs({ logs, abi: escrowAbi, eventName: "ArbitrationScheduled" });
        const expected = arbitrator === null ? zeroAddress : addresses[arbitrator];
        check(!arbitrationDeadlines.has(caseId) && !cleared &&
          starts === block.timestamp + BigInt(arbitrationDelaySeconds) && expires === starts + BigInt(arbitrationWindowSeconds) &&
          scheduled.length === 1 && scheduled[0].args.question === question &&
          isAddressEqual(scheduled[0].args.arbitrator, expected) && scheduled[0].args.arbitrationAt === starts &&
          scheduled[0].args.refundAt === expires, "wallet-arbitration-schedule");
        arbitrationDeadlines.set(caseId, starts);
        refundDeadlines.set(caseId, expires);
        return;
      }
      check(starts === arbitrationDeadlines.get(caseId) && expires === refundDeadlines.get(caseId) &&
        block.timestamp >= starts && BigInt(await assigned(blockNumber)) === 0n, "wallet-arbitration-handoff");
      // A final ruling is independent of the council. Preserve any partial
      // tally exactly as cast, including an absent third vote or no panel.
      await Promise.all(councilJurors.map(async member => {
        const vote = prior.find(s => s.actor === member && s.vote)?.vote;
        const recorded = await reader.readContract({ address, abi: escrowAbi, functionName: "councilVotes",
          args: [question, addresses[member]], blockNumber });
        check(recorded === (vote === "Upheld" ? 1 : vote === "Overturned" ? 2 : 0), "wallet-preserved-ballots");
      }));
      if (op === "Refund") {
        const expiration = parseEventLogs({ logs, abi: escrowAbi, eventName: "AppealExpired" });
        const appellant = prior.find(s => s.op === "BondedAppeal")?.actor;
        check(block.timestamp >= expires && expiration.length === 1 && expiration[0].args.question === question &&
          expiration[0].args.refundAt === expires && appellant !== undefined &&
          isAddressEqual(expiration[0].args.appellant, addresses[appellant]), "wallet-expiry");
        const payouts = transfers(tx);
        const recipients = [proposer, challenger, addresses[appellant]];
        const amounts = [reviewTerms.proposalBondPc, reviewTerms.challengeBondPc, reviewTerms.appealBondPc];
        check(payouts.length === 3 && payouts.every(({ args }, i) => isAddressEqual(args.from, address) &&
          isAddressEqual(args.to, recipients[i]) && args.value === pc(amounts[i])), "wallet-refund-transfers");
        return;
      }
      check(block.timestamp < expires && cleared && !transfers(tx).length, "wallet-arbitration-window");
      if (clearance) {
        const attested = parseEventLogs({ logs, abi: escrowAbi, eventName: "ArbitratorCleared" });
        check(attested.length === 1 && attested[0].args.question === question &&
          isAddressEqual(attested[0].args.arbitrator, actor.address), "wallet-arbitration-disclosure");
      } else {
        const decided = parseEventLogs({ logs, abi: escrowAbi, eventName: "Arbitrated" });
        check(decided.length === 1 && decided[0].args.question === question &&
          isAddressEqual(decided[0].args.arbitrator, actor.address) &&
          decided[0].args.overturned === (op === "ArbitratorOverturned"), "wallet-arbitration-verdict");
      }
    }
    async function execute() {
      check(plan, "wallet-operation");
      const [method, stage, stake] = plan;
      const functionName = voting ? "voteCouncil" : method;
      const allowance = () => reader.readContract({ address: tokenAddress, abi: erc20Abi, functionName: "allowance",
        args: [actor.address, address] });
      if (stake) {
        check(await balance(actor.address) >= pc(stake) && await allowance() === 0n, "wallet-funds");
        const hash = await writer.writeContract({ address: tokenAddress, abi: erc20Abi, functionName: "approve",
          args: [address, pc(stake)], account: actor });
        await receipt(hash, actor.address, tokenAddress);
        check(await allowance() === pc(stake), "wallet-approval");
      }
      const hash = await writer.writeContract({ address, abi: escrow.abi, functionName, account: actor,
        args: voting ? [question, event.vote === "Overturned"] :
          verdict ? [question, op === "ArbitratorOverturned"] :
          functionName === "rule" ? [question, op === "Sustained"] : [question] });
      const tx = await receipt(hash, actor.address, address);
      if (stake) check(await allowance() === 0n, "wallet-allowance");
      const logs = tx.logs.filter(log => isAddressEqual(log.address, address));
      const events = parseEventLogs({ logs, abi: escrowAbi, eventName: "StageChanged" });
      check(events.length === 1 && events[0].args.question === question && events[0].args.stage === stage &&
        isAddressEqual(events[0].args.actor, actor.address), "wallet-stage");
      if (op === "BondedAppeal" || clearance || verdict || op === "Refund") await verifyArbitration(tx, logs, stage);
      if (functionName === "rule") {
        const [block, state] = await Promise.all([
          reader.getBlock({ blockNumber: tx.blockNumber }),
          reader.readContract({ address, abi: escrowAbi, functionName: "questions", args: [question], blockNumber: tx.blockNumber })
        ]);
        const [, , recordedStage, deadline, sustained] = state;
        check(recordedStage === stage && sustained === (op === "Sustained") &&
          deadline === block.timestamp + BigInt(appealWindowSeconds), "wallet-deadline");
        deadlines.set(caseId, deadline);
      }
      if (op === "WithdrawJuror") {
        const withdrawn = parseEventLogs({ logs, abi: escrowAbi, eventName: "JurorWithdrew" });
        check(withdrawn.length === 1 && withdrawn[0].args.question === question &&
          isAddressEqual(withdrawn[0].args.juror, actor.address), "wallet-withdrawal");
        const { escalationAt } = withdrawn[0].args;
        const primary = primaryJurors.indexOf(signer);
        const reserve = reserveJurors.indexOf(signer);
        if (reserve !== -1) {
          const successor = reserveJurors[reserve + 1], current = await assigned(tx.blockNumber);
          check(escalationAt === escalations.get(caseId) &&
            (successor === undefined ? BigInt(current) === 0n : isAddressEqual(current, addresses[successor])),
            "wallet-reserve-replacement");
        } else if (primary === primaryJurors.length - 1) {
          const block = await reader.getBlock({ blockNumber: tx.blockNumber });
          check(escalationAt === block.timestamp + BigInt(reserveEscalationSeconds) &&
            BigInt(await assigned(tx.blockNumber)) === 0n, "wallet-escalation-deadline");
          escalations.set(caseId, escalationAt);
        } else {
          check(primary !== -1 && escalationAt === 0n &&
            isAddressEqual(await assigned(tx.blockNumber), addresses[primaryJurors[primary + 1]]),
            "wallet-primary-replacement");
        }
      }
      const scheduled = parseEventLogs({ logs, abi: escrowAbi, eventName: "CouncilScheduled" });
      if (councilJurors.length && (op === "Escalate" ||
          (op === "WithdrawJuror" && !reserveJurors.length && signer === primaryJurors.at(-1)))) {
        const start = op === "Escalate"
          ? (await reader.getBlock({ blockNumber: tx.blockNumber })).timestamp
          : escalations.get(caseId);
        check(start && !councilDeadlines.has(caseId) && scheduled.length === 1 &&
          scheduled[0].args.question === question && scheduled[0].args.councilAt === start + BigInt(councilEscalationSeconds),
          "wallet-council-deadline");
        councilDeadlines.set(caseId, scheduled[0].args.councilAt);
      } else check(!scheduled.length, "wallet-council-reset");
      if (op === "Escalate") {
        const assignedReserve = parseEventLogs({ logs, abi: escrowAbi, eventName: "ReserveAssigned" });
        const juror = event.juror;
        check(juror !== undefined && reserveJurors[0] === juror &&
          assignedReserve.length === 1 && assignedReserve[0].args.question === question &&
          isAddressEqual(assignedReserve[0].args.juror, addresses[juror]) &&
          isAddressEqual(await assigned(tx.blockNumber), addresses[juror]), "wallet-reserve-selection");
      }
      if (op === "Council") {
        const council = parseEventLogs({ logs, abi: escrowAbi, eventName: "CouncilAssigned" });
        const withdrawn = prior.filter(s => s.op === "WithdrawJuror").map(s => s.actor);
        const expired = reserveJurors.find(i => !withdrawn.includes(i));
        const seated = await Promise.all([0, 1, 2].map(i => seat(i, tx.blockNumber)));
        check(councilJurors[0] === event.juror &&
          council.length === 1 && council[0].args.question === question &&
          seated.every((member, i) => isAddressEqual(member, addresses[councilJurors[i]]) &&
            isAddressEqual(member, council[0].args.members[i])) &&
          (expired === undefined ? BigInt(council[0].args.expiredReserve) === 0n :
            isAddressEqual(council[0].args.expiredReserve, addresses[expired])) &&
          BigInt(await assigned(tx.blockNumber)) === 0n, "wallet-council-selection");
      }
      const ballots = parseEventLogs({ logs, abi: escrowAbi, eventName: "CouncilVoted" });
      if (voting) {
        const votes = [...prior, event].filter(s => s.vote);
        const uphold = votes.filter(s => s.vote === "Upheld").length;
        const overturn = votes.length - uphold;
        const outcome = uphold === 2 ? "Upheld" : overturn === 2 ? "Overturned" : "CouncilVote";
        const recorded = ballots[0]?.args;
        check(ballots.length === 1 && recorded.question === question && isAddressEqual(recorded.member, actor.address) &&
          recorded.vote === (event.vote === "Upheld" ? 1 : 2) && await ballot(tx.blockNumber) === recorded.vote &&
          recorded.uphold === uphold && recorded.overturn === overturn && outcome === op, "wallet-council-tally");
      } else check(!ballots.length, "wallet-unexpected-vote");
      return { tx, held: events[0].args.held };
    }
    // Lock the payer's tokens before submitting a bonded API action. For
    // payouts, wait for the adjudication and scoped ledger checks first.
    let action = plan?.[2] ? await execute() : undefined;
    const bonds = await run();
    signal.throwIfAborted();
    if (op === "Refund") {
      const held = positions.get(caseId)?.bonds;
      check(held?.length === 3 && bonds.length === 3 && held.every(deposit =>
        bonds.some(b => b.type === deposit.type && b.account === deposit.account && b.amount === deposit.amount &&
          b.refunded === b.amount && b.reward === 0 && b.slashed === 0 && b.treasury === 0)), "wallet-refund-ledger");
    }
    positions.set(caseId, { group, bonds: bonds.map(b => ({ ...b })) });
    const expected = ledger();
    if (plan && !plan[2] && op !== "Settle" && op !== "Open" && op !== "Refund") {
      check(expected.every((amount, i) => amount === previous[i]), "wallet-early-payout");
    }
    if (plan && !action) action = await execute();
    const tx = action?.tx;
    const delta = holders.map(() => 0n);
    if (action) {
      check(action.held === pc(expected[cast.length + group]), "wallet-reported-escrow");
      for (const { args } of transfers(action.tx)) {
        const from = holders.findIndex(a => isAddressEqual(a, args.from));
        const to = holders.findIndex(a => isAddressEqual(a, args.to));
        check(from >= 0 && to >= 0 && from !== to && args.value > 0n, "wallet-transfer");
        delta[from] -= args.value;
        delta[to] += args.value;
      }
    }
    check(delta.every((value, i) => value === pc(expected[i] - previous[i])), "wallet-transfer-totals");
    const actual = await verify(tx?.blockNumber ?? await reader.getBlockNumber(), expected);
    const wallet = tx ? { ...actual, tx: tx.transactionHash, signer } : actual;
    previous = expected;
    next = event.at + 1;
    return { bonds, wallet };
  }
  return { info, step };
}
