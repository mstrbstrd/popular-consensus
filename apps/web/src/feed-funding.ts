// Screened, public aggregates from fictional funding wallets. Backers' names,
// votes, account IDs and private balances never enter the spectator stream.
export const campaigns = [
  { topic: 1, goalPc: 120, purpose: "Buy firebricks for the garden pizza oven.",
    pledges: [[6, 20], [18, 35], [32, 40], [48, 25]] },
  { topic: 2, goalPc: 100, purpose: "Stock the repair café with loaner toolkits.",
    pledges: [[8, 15], [29, 30], [55, 25]] }
] as const;

export type FundingEvent = {
  topic: number;
  status: "Open" | "Funded" | "Expired";
  backers: number;
  committedPc: number;
  collectedPc: number;
  ts: number;
};

// Accept just the next aggregate from the rehearsed scenario. An unmet goal
// reaches its final state only when the worker verifies the poll has closed.
export function appendFunding(events: FundingEvent[], input: Record<string, unknown>) {
  const plan = campaigns.find(p => p.topic === input.topic);
  if (!plan) return false;
  const history = events.filter(e => e.topic === plan.topic);
  if (history.length && history.at(-1)?.status !== "Open") return false;
  const expired = history.length > plan.pledges.length;
  const backers = Math.min(history.length, plan.pledges.length);
  const committedPc = plan.pledges.slice(0, backers).reduce((n, [, pc]) => n + pc, 0);
  const collectedPc = committedPc === plan.goalPc ? committedPc : 0;
  const status = collectedPc ? "Funded" : expired ? "Expired" : "Open";
  if (input.committedPc !== committedPc || input.collectedPc !== collectedPc ||
      input.backers !== backers || input.status !== status) return false;
  events.push({ topic: plan.topic, backers, committedPc, collectedPc, status, ts: Date.now() });
  return true;
}
