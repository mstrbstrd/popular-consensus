// The observer receives only aggregate funding changes on fictional polls.
// No ballot, credential, account or individual wallet leaves the sandbox.
export const releaseTopic = 3;
export const releaseDays = 7;
export const hourMs = 3_600_000;
export const dayMs = 24 * hourMs;
export const challengeTopic = 1;
export const challengeHours = 48;
export const reviewHours = [0, 12, 24, 36, 47, challengeHours] as const;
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
  /** Hours since publication in the isolated trial. Never compare these to browser time. */
  hour?: number;
  publishedAt?: number;
  challengeEndsAt?: number;
  earlyBlocked?: boolean;
  challengeEvidenceHash?: string;
  challengeResolutionHash?: string;
  decidedAt?: number;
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
    !events.some(e => e.resultArtifactHash === hash || e.lateResultArtifactHash === hash ||
      e.challengeEvidenceHash === hash || e.challengeResolutionHash === hash);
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

  const { hour, publishedAt, challengeEndsAt, earlyBlocked, challengeEvidenceHash, challengeResolutionHash, decidedAt } = input;
  const review = [hour, publishedAt, challengeEndsAt, earlyBlocked, challengeEvidenceHash, challengeResolutionHash, decidedAt];
  const deadline = [day, closedAt, releaseAt, releasedAt, lateResultArtifactHash];
  if (plan.topic !== releaseTopic && previous?.status === "AwaitingVote") {
    const bridge = events.find(e => e.topic === releaseTopic && e.day === 0);
    const i = history.length - plan.pledges.length - 1;
    const oven = plan.topic === challengeTopic;
    if (deadline.some(v => v !== undefined) || !bridge?.closedAt || typeof hour !== "number" ||
        hour !== reviewHours[i] || publishedAt !== bridge.closedAt + hourMs ||
        challengeEndsAt !== publishedAt + challengeHours * hourMs ||
        earlyBlocked !== (hour === 0 || hour === 47 ? true : undefined)) return false;
    // Only accept a challenge followed by its resolution on the oven. No
    // private filing text or account details may enter the spectator feed.
    if (oven && hour === 24 ? !freshHash(events, challengeEvidenceHash) : challengeEvidenceHash !== undefined) return false;
    if (oven && hour === 36 ? !freshHash(events, challengeResolutionHash) : challengeResolutionHash !== undefined) return false;
    const final = hour === challengeHours;
    const status = !final ? "AwaitingVote" : oven ? "Funded" : "VoteFailed";
    const collectedPc = status === "Funded" ? plan.goalPc : 0;
    if (input.status !== status || input.collectedPc !== collectedPc ||
        decidedAt !== (final ? challengeEndsAt : undefined) ||
        (final ? !freshHash(events, resultArtifactHash) : resultArtifactHash !== undefined)) return false;
    events.push({ ...base, status, collectedPc, hour, publishedAt, challengeEndsAt,
      ...(earlyBlocked === true && { earlyBlocked: true }),
      ...(typeof challengeEvidenceHash === "string" && { challengeEvidenceHash }),
      ...(typeof challengeResolutionHash === "string" && { challengeResolutionHash }),
      ...(typeof resultArtifactHash === "string" && { resultArtifactHash, decidedAt: challengeEndsAt }) });
    return true;
  }
  if (review.some(v => v !== undefined)) return false;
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

  if (deadline.some(v => v !== undefined) || resultArtifactHash !== undefined || (previous && previous.status !== "Open")) return false;
  const status = committedPc !== plan.goalPc ? "Open" : plan.requirePassingVote ? "AwaitingVote" : "Funded";
  const collectedPc = status === "Funded" ? plan.goalPc : 0;
  if (input.collectedPc !== collectedPc || input.status !== status) return false;
  events.push({ ...base, collectedPc, status });
  return true;
}
