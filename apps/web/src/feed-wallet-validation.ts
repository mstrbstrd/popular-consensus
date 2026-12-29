import { appealWindowSeconds, cases, cast, openingPc, reviewGroups } from "./feed-cast";
import { balances, ledger } from "./civic-feed";
import type { CivicBond, CivicEvent, WalletDirectory } from "./feed-types";

const address = (s: unknown): s is string =>
  typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s) && !/^0x0+$/.test(s);

function readDirectory(value: unknown): WalletDirectory | null {
  if (!value || typeof value !== "object") return null;
  const { chainId, addresses, escrowAddresses, treasuryAddress, tokenAddress } = value as Record<string, unknown>;
  if (typeof chainId !== "number" || !Number.isSafeInteger(chainId) || chainId < 1_000_000 || chainId >= 2_000_000_000) return null;
  if (!Array.isArray(addresses) || addresses.length !== cast.length ||
      !Array.isArray(escrowAddresses) || escrowAddresses.length !== reviewGroups.length ||
      !address(treasuryAddress) || !address(tokenAddress)) return null;
  const all = [...addresses, ...escrowAddresses, treasuryAddress, tokenAddress];
  if (!all.every(address) || new Set(all.map(a => a.toLowerCase())).size !== all.length) return null;
  return { chainId, addresses: [...addresses], escrowAddresses: [...escrowAddresses], treasuryAddress, tokenAddress };
}

// Only the worker has a chain connection. The web process independently checks
// the amounts, parties and ordering before displaying its bounded receipt data.
export function checkedSettlement(
  events: CivicEvent[], caseId: number, step: number, bonds: CivicBond[], input: Record<string, unknown>
): Pick<CivicEvent, "wallet" | "directory" | "evidence" | "appealClosesAt" | "settledAt"> | null {
  const initial = events.length === 0;
  const directory = initial ? readDirectory(input.directory) : events[0].directory;
  if (!directory || (!initial && input.directory !== undefined) || !input.wallet || typeof input.wallet !== "object") return null;
  const { block, balances: amounts, held, treasury, tx, signer } = input.wallet as Record<string, unknown>;
  const previousBlock = events.at(-1)?.wallet.block ?? 0;
  if (typeof block !== "number" || !Number.isSafeInteger(block) || block <= 0 || block < previousBlock ||
      !Array.isArray(amounts) || amounts.length !== cast.length) return null;
  const positions = [...ledger(events).bonds.filter(b => b.caseId !== caseId), ...bonds];
  const totals = balances(positions);
  const expected = cast.map(() => openingPc);
  for (const b of positions) expected[b.account] += b.refunded + b.reward - b.amount;
  if (held !== totals.held || treasury !== totals.treasury ||
      !expected.every((value, i) => value >= 0 && amounts[i] === value) ||
      expected.reduce((sum, value) => sum + value, 0) + held + treasury !== openingPc * cast.length) return null;
  const steps = cases[caseId].steps;
  const { op, actor } = steps[step];
  const posts = ["Publish", "Challenge", "BondedAppeal"].includes(op);
  const rules = ["Upheld", "Overturned"].includes(op);
  const firstRuling = op === "Sustained" || op === "Rejected";
  const moves = posts || rules || firstRuling || op === "Open" || op === "Settle";
  const timing: Pick<CivicEvent, "appealClosesAt" | "settledAt"> = {};
  const { appealClosesAt, settledAt } = input;
  if (firstRuling) {
    if (typeof appealClosesAt !== "number" || !Number.isSafeInteger(appealClosesAt) ||
        appealClosesAt <= 0 || appealClosesAt > Date.now() + appealWindowSeconds * 1000) return null;
    timing.appealClosesAt = appealClosesAt;
  } else if (appealClosesAt !== undefined) return null;
  if (op === "Settle") {
    const deadline = events.find(e => e.caseId === caseId && e.appealClosesAt)?.appealClosesAt;
    if (!deadline || typeof settledAt !== "number" || !Number.isSafeInteger(settledAt) ||
        settledAt < deadline || settledAt > Date.now()) return null;
    timing.settledAt = settledAt;
  } else if (settledAt !== undefined) return null;
  const receipt: { tx?: string; signer?: number } = {};
  if (moves) {
    const payer = op === "Publish" ? steps[0].actor : actor;
    if (typeof tx !== "string" || !/^0x[0-9a-f]{64}$/.test(tx) || /^0x0+$/.test(tx) ||
        events.some(e => e.wallet.tx === tx) || block === previousBlock || signer !== payer) return null;
    receipt.tx = tx;
    receipt.signer = payer;
  } else if (tx !== undefined || signer !== undefined) return null;

  const { evidence } = input;
  if (op === "SelectJuror" || op === "ClearConflict" || rules) {
    if (typeof evidence !== "string" || !/^sha256:[0-9a-f]{64}$/.test(evidence) || /^sha256:0+$/.test(evidence) ||
        events.some(e => e.evidence === evidence)) return null;
    const group = reviewGroups.find(g => g.name === cases[caseId].group);
    if (!group || (op === "SelectJuror" ? group.owner : group.appealJuror) !== actor ||
        steps.some(s => ["Submit", "Challenge", "Sustained", "BondedAppeal"].includes(s.op) && s.actor === group.appealJuror)) return null;
    if (rules && !events.some(e => e.caseId === caseId && steps[e.step].op === "ClearConflict" && e.evidence)) return null;
  } else if (evidence !== undefined) return null;
  return { wallet: { balances: [...amounts], held, treasury, block, ...receipt },
    ...timing, ...(initial && { directory }), ...(evidence && { evidence }) };
}
