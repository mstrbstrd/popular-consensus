import { cases, cast } from "../../apps/web/src/feed-cast.ts";
import type { CivicBond, CivicEvent } from "../../apps/web/src/feed-types.ts";

function bond(type: CivicBond["type"], account: number, amount: number): CivicBond {
  return { account, type, amount, refunded: 0, slashed: 0, reward: 0, treasury: 0 };
}

// Mirror the two demo groups' rules without reading the worker or the UI's ledger.
// Bond snapshots are per question, while reputation follows the entire cast.
export function civicFixture(startedAt = 0): CivicEvent[] {
  const schedule = cases.flatMap(({ steps }, caseId) =>
    steps.map(({ at, actor, op }, step) => ({ caseId, step, at, actor, op }))
  ).sort((a, b) => a.at - b.at);
  const positions = cases.map((): CivicBond[] => []);
  const reputation = cast.map(() => 0);
  return schedule.map(({ caseId, step, at, actor, op }) => {
    const bonds = positions[caseId];
    const [proposal, challenge, appeal] = bonds;
    switch (op) {
      case "Publish":
        bonds.push(bond("Proposal", cases[caseId].steps[0].actor, 100));
        break;
      case "Challenge":
        bonds.push(bond("Challenge", actor, 50));
        break;
      case "Sustained":
        proposal.slashed = 100;
        proposal.treasury = 5;
        challenge.refunded = 50;
        challenge.reward = 95;
        reputation[challenge.account] += 5;
        reputation[actor] += 2;
        break;
      case "Rejected":
        challenge.slashed = 50;
        challenge.treasury = 5;
        proposal.reward = 45;
        reputation[actor] += 2;
        break;
      case "BondedAppeal":
        bonds.push(bond("Appeal", actor, 5));
        break;
      case "Upheld":
        appeal.slashed = 5;
        appeal.treasury = 5;
        reputation[actor] += 2;
        break;
      case "Open":
        proposal.refunded = 100;
        reputation[actor] += 2;
        break;
    }
    return { caseId, step, ts: startedAt + at * 1000, bonds: bonds.map(b => ({ ...b })), reputation: [...reputation] };
  });
}
