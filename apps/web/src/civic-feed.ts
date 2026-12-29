import type { CivicBond, CivicEvent } from "./feed-types";
import { cases } from "./feed-cast";

// A repeated snapshot describes the same bonds. Use only the most recent
// positions per question, including when a challenge pays another bond.
export function ledger(events: CivicEvent[]) {
  const latest = new Map(events.map(event => [event.caseId, event]));
  const bonds = Array.from(latest.values()).flatMap(event =>
    event.bonds.map(bond => ({ ...bond, caseId: event.caseId })));
  const reputation = events.at(-1)?.reputation ?? [];
  return { latest, bonds, reputation, totals: balances(bonds) };
}

export function balances(bonds: CivicBond[]) {
  let posted = 0, refunded = 0, slashed = 0, reward = 0, treasury = 0;
  for (const bond of bonds) {
    posted += bond.amount;
    refunded += bond.refunded;
    slashed += bond.slashed;
    reward += bond.reward;
    treasury += bond.treasury;
  }
  const held = posted - refunded - slashed;
  const net = refunded + reward - posted;
  return { posted, refunded, slashed, reward, treasury, held, net };
}

export function previousBonds(events: CivicEvent[], event: CivicEvent) {
  return events.find(e => e.caseId === event.caseId && e.step === event.step - 1)?.bonds ?? [];
}

export function changes(events: CivicEvent[], event: CivicEvent) {
  const before = balances(previousBonds(events, event));
  const now = balances(event.bonds);
  const points = events[events.indexOf(event) - 1]?.reputation;
  return {
    posted: now.posted - before.posted,
    refunded: now.refunded - before.refunded,
    slashed: now.slashed - before.slashed,
    reward: now.reward - before.reward,
    treasury: now.treasury - before.treasury,
    points: event.reputation.map((value, index) => value - (points?.[index] ?? 0))
  };
}

export const reviewSteps = cases.reduce((count, item) => count + item.steps.length, 0);
