// The observer receives only aggregate funding changes on fictional polls.
// No ballot, credential, account or individual wallet leaves the sandbox.
export const campaigns = [
  { topic: 0, goalPc: 60, purpose: "Cover the library’s evening desk costs.", requirePassingVote: false,
    pledges: [[8, 25], [29, 35]] },
  { topic: 1, goalPc: 120, purpose: "Buy firebricks for the garden pizza oven.", requirePassingVote: true,
    pledges: [[6, 20], [18, 35], [32, 40], [48, 25]] },
  { topic: 2, goalPc: 100, purpose: "Stock the repair café with loaner toolkits.", requirePassingVote: true,
    pledges: [[8, 15], [29, 30], [55, 25], [68, 30]] }
] as const;

export type FundingEvent = {
  topic: number;
  status: "Open" | "Funded" | "AwaitingVote" | "VoteFailed" | "Expired";
  backers: number;
  committedPc: number;
  collectedPc: number;
  resultArtifactHash?: string;
  ts: number;
};

export function appendFunding(events: FundingEvent[], input: Record<string, unknown>) {
  const plan = campaigns.find(p => p.topic === input.topic);
  if (!plan) return false;
  const history = events.filter(e => e.topic === plan.topic);
  const previous = history.at(-1);
  if (previous && !["Open", "AwaitingVote"].includes(previous.status)) return false;
  const backers = Math.min(history.length, plan.pledges.length);
  const committedPc = plan.pledges.slice(0, backers).reduce((n, [, pc]) => n + pc, 0);
  const full = committedPc === plan.goalPc;
  const finalized = previous?.status === "AwaitingVote";
  const hash = input.resultArtifactHash;
  if (finalized) {
    if (typeof hash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(hash) || /^sha256:0+$/.test(hash) ||
        events.some(e => e.resultArtifactHash === hash) || !["Funded", "VoteFailed"].includes(String(input.status))) return false;
  } else if (hash !== undefined) return false;
  const status = !full ? (history.length > plan.pledges.length ? "Expired" : "Open") :
    !plan.requirePassingVote ? "Funded" : !finalized ? "AwaitingVote" : input.status === "Funded" ? "Funded" : "VoteFailed";
  const collectedPc = status === "Funded" ? plan.goalPc : 0;
  if (input.committedPc !== committedPc || input.collectedPc !== collectedPc ||
      input.backers !== backers || input.status !== status) return false;
  events.push({ topic: plan.topic, backers, committedPc, collectedPc, status,
    ...(typeof hash === "string" && { resultArtifactHash: hash }), ts: Date.now() });
  return true;
}
