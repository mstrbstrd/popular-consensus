// The observer receives only aggregate funding changes on fictional polls.
// No ballot, credential, account or individual wallet leaves the sandbox.
export const releaseTopic = 3;
export const releaseDays = 7;
export const dayMs = 86_400_000;
export const campaigns = [
  { topic: 0, goalPc: 60, purpose: "Cover the library’s evening desk costs.", requirePassingVote: false,
    pledges: [[8, 25], [29, 35]] },
  { topic: 1, goalPc: 120, purpose: "Buy firebricks for the garden pizza oven.", requirePassingVote: true,
    pledges: [[6, 20], [18, 35], [32, 40], [48, 25]] },
  { topic: 2, goalPc: 100, purpose: "Stock the repair café with loaner toolkits.", requirePassingVote: true,
    pledges: [[8, 15], [29, 30], [55, 25], [68, 30]] },
  { topic: releaseTopic, goalPc: 80, purpose: "Buy non-slip boards for the footbridge.", requirePassingVote: true,
    pledges: [[8, 20], [32, 35], [55, 25]] }
] as const;

export type FundingEvent = {
  topic: number;
  status: "Open" | "Funded" | "AwaitingVote" | "VoteFailed" | "Expired" | "Released";
  backers: number;
  committedPc: number;
  collectedPc: number;
  resultArtifactHash?: string;
  /** Simulated days after close. These timestamps use the disposable API clock, unlike ts. */
  day?: number;
  closedAt?: number;
  releaseAt?: number;
  releasedAt?: number;
  /** A late poll result is evidence of a vote only, never authorization to charge. */
  lateResultArtifactHash?: string;
  ts: number;
};

function freshHash(events: FundingEvent[], hash: unknown): hash is string {
  return typeof hash === "string" && /^sha256:[0-9a-f]{64}$/.test(hash) && !/^sha256:0+$/.test(hash) &&
    !events.some(e => e.resultArtifactHash === hash || e.lateResultArtifactHash === hash);
}

export function appendFunding(events: FundingEvent[], input: Record<string, unknown>) {
  const plan = campaigns.find(p => p.topic === input.topic);
  if (!plan) return false;
  const history = events.filter(e => e.topic === plan.topic);
  const previous = history.at(-1);
  const backers = Math.min(history.length, plan.pledges.length);
  const committedPc = plan.pledges.slice(0, backers).reduce((n, [, pc]) => n + pc, 0);
  if (input.committedPc !== committedPc || input.backers !== backers) return false;
  const base = { topic: plan.topic, backers, committedPc, ts: Date.now() };
  const { day, closedAt, releaseAt, releasedAt, lateResultArtifactHash, resultArtifactHash } = input;

  if (plan.topic === releaseTopic && previous && previous.status !== "Open") {
    const late = previous.status === "Released";
    const expectedDay = late ? releaseDays : (previous.day ?? -1) + 1;
    if (previous.lateResultArtifactHash || day !== expectedDay || day > releaseDays ||
        typeof closedAt !== "number" || !Number.isSafeInteger(closedAt) || closedAt <= 0 || closedAt > base.ts ||
        (previous.closedAt !== undefined && previous.closedAt !== closedAt) ||
        releaseAt !== closedAt + releaseDays * dayMs || input.collectedPc !== 0 || resultArtifactHash !== undefined) return false;
    const due = day === releaseDays;
    const status = due ? "Released" : "AwaitingVote";
    if (input.status !== status || releasedAt !== (due ? releaseAt : undefined) ||
        (late ? !freshHash(events, lateResultArtifactHash) : lateResultArtifactHash !== undefined)) return false;
    events.push({ ...base, status, collectedPc: 0, day, closedAt, releaseAt, ...(due && { releasedAt: releaseAt }),
      ...(typeof lateResultArtifactHash === "string" && { lateResultArtifactHash }) });
    return true;
  }

  if ([day, closedAt, releaseAt, releasedAt, lateResultArtifactHash].some(v => v !== undefined)) return false;
  if (previous && !["Open", "AwaitingVote"].includes(previous.status)) return false;
  const full = committedPc === plan.goalPc;
  const finalized = previous?.status === "AwaitingVote";
  if (finalized) {
    if (!freshHash(events, resultArtifactHash) || !["Funded", "VoteFailed"].includes(String(input.status))) return false;
  } else if (resultArtifactHash !== undefined) return false;
  const status = !full ? (history.length > plan.pledges.length ? "Expired" : "Open") :
    !plan.requirePassingVote ? "Funded" : !finalized ? "AwaitingVote" : input.status === "Funded" ? "Funded" : "VoteFailed";
  const collectedPc = status === "Funded" ? plan.goalPc : 0;
  if (input.collectedPc !== collectedPc || input.status !== status) return false;
  events.push({ ...base, collectedPc, status, ...(typeof resultArtifactHash === "string" && { resultArtifactHash }) });
  return true;
}
