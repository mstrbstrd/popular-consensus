import { cases, cast, reviewIntervalMs } from "../../apps/web/src/feed-cast.ts";
import type { CivicBond, CivicEvent, WalletDirectory } from "../../apps/web/src/feed-types.ts";

function bond(type: CivicBond["type"], account: number, amount: number): CivicBond {
  return { account, type, amount, refunded: 0, slashed: 0, reward: 0, treasury: 0 };
}

function directory(): WalletDirectory {
  const address = (n: number) => "0x" + n.toString(16).padStart(40, "a");
  return {
    chainId: 17000000,
    addresses: cast.map((_, i) => address(i + 1)),
    escrowAddresses: [address(101), address(102)],
    treasuryAddress: address(103), tokenAddress: address(104)
  };
}

// Independent expectations for the local test groups. Apply each transfer to
// the wallets so the oracle can catch errors in the worker's bond arithmetic.
// Addresses, blocks and hashes are synthetic placeholders in browser tests.
export function civicFixture(startedAt = 0): CivicEvent[] {
  const schedule = cases.flatMap(({ steps }, caseId) =>
    steps.map(({ at, actor, op }, step) => ({ caseId, step, at, actor, op }))
  ).sort((a, b) => a.at - b.at);
  const positions = cases.map((): CivicBond[] => []);
  const reputation = cast.map(() => 0);
  const balances = cast.map(() => 150);
  let held = 0, treasury = 0, block = 32;
  return schedule.map(({ caseId, step, at, actor, op }) => {
    const bonds = positions[caseId];
    const [proposal, challenge, appeal] = bonds;
    const author = cases[caseId].steps[0].actor;
    const settles = ["Publish", "Challenge", "Sustained", "Rejected", "Open", "Settle", "BondedAppeal", "WithdrawJuror", "Escalate", "Upheld", "Overturned"].includes(op);
    const review = ["SelectJuror", "WithdrawJuror", "Escalate", "ClearConflict", "Upheld", "Overturned"].includes(op);
    switch (op) {
      case "Publish":
        bonds.push(bond("Proposal", author, 100));
        balances[author] -= 100;
        held += 100;
        break;
      case "Challenge":
        bonds.push(bond("Challenge", actor, 50));
        balances[actor] -= 50;
        held += 50;
        break;
      case "Sustained":
      case "Rejected":
      case "Upheld":
      case "Overturned":
        reputation[actor] += 2;
        break;
      case "BondedAppeal":
        bonds.push(bond("Appeal", actor, 5));
        balances[actor] -= 5;
        held += 5;
        break;
      case "Settle":
        if (caseId === 4) {
          proposal.slashed = 100;
          proposal.treasury = 5;
          challenge.refunded = 50;
          challenge.reward = 95;
          balances[challenge.account] += 145;
          reputation[challenge.account] += 5;
          appeal.slashed = 5;
          appeal.treasury = 5;
          treasury += 10;
          held -= 155;
        } else {
          challenge.slashed = 50;
          challenge.treasury = 5;
          proposal.reward = 45;
          balances[author] += 45;
          treasury += 5;
          held -= 50;
          if (caseId === 5) {
            appeal.refunded = 5;
            balances[author] += 5;
            held -= 5;
            reputation[author] += 2;
          }
        }
        break;
      case "Open":
        proposal.refunded = 100;
        balances[author] += 100;
        held -= 100;
        reputation[actor] += 2;
        break;
    }
    const ts = startedAt + at * reviewIntervalMs;
    if (settles) block++;
    return {
      caseId, step, ts,
      ...((op === "Sustained" || op === "Rejected") && { appealClosesAt: ts + 15000 }),
      ...(op === "Settle" && { settledAt: ts }),
      ...(op === "WithdrawJuror" && actor === 15 && { escalatesAt: ts + 8000 }),
      ...(op === "Escalate" && { escalatedAt: ts }),
      bonds: bonds.map(b => ({ ...b })), reputation: [...reputation],
      wallet: {
        balances: [...balances], held, treasury, block,
        ...(settles && { tx: "0x" + block.toString(16).padStart(64, "b"), signer: op === "Publish" ? author : actor })
      },
      ...(at === 0 && { directory: directory() }),
      ...(review && { evidence: "sha256:" + at.toString(16).padStart(64, "c") })
    };
  });
}
