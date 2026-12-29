import { randomBytes } from "node:crypto";

/** The caller supplies the disposable sandbox's HTTP adapter. No URL or DB
 * connection belongs here. Missing body means GET; otherwise use POST.
 */
export type Request = (label: string, path: string, body?: unknown, expectedConflict?: boolean) => Promise<any>;

export type Poll = {
  runId: string;
  communityId: string;
  questionId: string;
  pollId: string;
  curatorId: string;
  proposerId: string;
  credentialSchemaId: string;
  issuerId: string;
  answerSchemaId: "answer-binary-support-oppose";
  choices: readonly ["support", "oppose", "abstain"];
};

function record(value: unknown): value is Record<string, any> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function id(value: unknown): string {
  if (typeof value !== "string" || !value) throw new Error("Crowd fixture received a missing record identifier");
  return value;
}

function requireOpenQuestion(value: unknown, poll: Poll): void {
  if (!record(value) || !record(value.question) || value.question.id !== poll.questionId ||
      value.question.status !== "Open" || value.question.communityId !== poll.communityId ||
      value.question.answerSchemaId !== poll.answerSchemaId || value.question.credentialSchemaId !== poll.credentialSchemaId ||
      value.question.resultMode !== "PeopleVote" || !record(value.question.poll) ||
      value.question.poll.id !== poll.pollId || value.question.poll.status !== "Open") {
    throw new Error("Crowd fixture did not open the intended synthetic poll");
  }
}

/** Create only fresh synthetic records through the real local demo HTTP API.
 * Requires demo mode with authentication disabled in a disposable sandbox.
 * Proposal bonds/fees are explicitly zero; closure later simulates the deadline.
 */
export async function openPoll(request: Request, topic?: { title: string; body: string; community: string }): Promise<Poll> {
  const runId = randomBytes(6).toString("hex");
  const guide = await request("setup-user-guide", "/users", {
    username: `crowd_guide_${runId}`, displayName: "Synthetic crowd guide", bio: "Disposable concurrency rehearsal account."
  });
  const proposer = await request("setup-user-proposer", "/users", {
    username: `crowd_asker_${runId}`, displayName: "Synthetic crowd proposer", bio: "Disposable concurrency rehearsal account."
  });
  const curatorId = id(guide?.user?.id), proposerId = id(proposer?.user?.id);
  if (curatorId === proposerId) throw new Error("Crowd fixture requires separate proposer and guide accounts");
  const credentialSchemaId = `credential-crowd-${runId}`, issuerId = `issuer-crowd-${runId}`;
  const schema = await request("setup-pass-schema", "/credential-schemas", {
    steward: curatorId, credentialSchemaId, name: "Synthetic concurrency voting pass",
    issuerRegistryId: `issuer-registry-crowd-${runId}`, eligibilityClaim: "Fictional sandbox participant only",
    nullifierDomainRule: "H(secret, pollId, credentialSchemaId)", expiresAfter: null, revocationRoot: null
  });
  if (schema?.credentialSchema?.id !== credentialSchemaId) throw new Error("Crowd fixture voting-pass type was not created");
  const issuer = await request("setup-pass-issuer", "/credential-issuers", {
    steward: curatorId, issuerId, publicKey: "synthetic-demo-issuer-public-key", schemaIds: [credentialSchemaId],
    metadata: "Disposable synthetic issuer; no real residency or identity claim."
  });
  if (issuer?.credentialIssuer?.id !== issuerId) throw new Error("Crowd fixture voting-pass issuer was not created");
  const community = await request("setup-community", "/communities", {
    creatorId: curatorId, name: topic?.community ?? "Synthetic picnic rehearsal", slug: `crowd-${runId}`,
    description: "Disposable crowd simulation. No real community, decision, payment or authority.",
    visibility: "Public", credentialSchemaId
  });
  const communityId = id(community?.community?.id);
  const proposal = await request("setup-rule-proposal", `/communities/${communityId}/governance/parameters/proposals`, {
    steward: curatorId, rationale: "Zero-cost rules for this disposable HTTP concurrency rehearsal.",
    proposalBondPc: 0, challengeBondPc: 0, appealBondPc: 0, protocolFeePc: 0,
    successfulChallengeRewardPc: 0, failedChallengeProposerRewardPc: 0, jurorRewardWeight: 0,
    successfulChallengeReputation: 0, acceptedAmendmentReputation: 0, privacyThreshold: 1,
    challengeWindowHours: 1, resultChallengeWindowHours: 1, pollDurationHours: 24, reputationDecayRule: "none-in-mvp"
  });
  const parameterSetId = id(proposal?.parameterSet?.id);
  const activated = await request("setup-rule-activate", `/communities/${communityId}/governance/parameters/${parameterSetId}/activate`, {
    steward: curatorId, activationRecord: "Apply the announced zero-cost synthetic rehearsal rules."
  });
  if (activated?.parameterSet?.id !== parameterSetId || activated?.parameterSet?.status !== "Active") {
    throw new Error("Crowd fixture zero-cost rules were not activated");
  }
  const created = await request("setup-question", "/questions", {
    proposer: proposerId, communityId, credentialSchemaId, audience: "Public", resultMode: "PeopleVote",
    title: topic?.title ?? "Should the fictional picnic include a shaded reading corner?",
    body: topic?.body ?? "Choose support, oppose, or abstain in this disposable concurrency simulation. This has no real-world consequence.",
    sponsorDisclosure: "Synthetic local rehearsal only. No real sponsor, payment or mandate.",
    methodologyLabel: "Synthetic generated participants; never a population finding.",
    answerSchemaId: "answer-binary-support-oppose", topicIds: topic ? ["simulation"] : ["play", "picnic"], geoScope: "Fictional sandbox"
  });
  const poll: Poll = {
    runId, communityId, questionId: id(created?.question?.id), pollId: id(created?.question?.poll?.id),
    curatorId, proposerId, credentialSchemaId, issuerId,
    answerSchemaId: "answer-binary-support-oppose", choices: ["support", "oppose", "abstain"]
  };
  await request("setup-question-accept", `/questions/${poll.questionId}/accept`, { curator: curatorId });
  requireOpenQuestion(await request("setup-question-read", `/questions/${poll.questionId}`), poll);
  return poll;
}

/** Parse both POST tally and GET results responses. Never turn a missing,
 * malformed, differently scoped or inconsistent result into a zero count.
 */
export function countsFromResult(body: any, poll: Poll): number[] {
  const artifact = body?.artifact, result = body?.result;
  if (!record(artifact) || artifact.artifactKind !== "result-artifact" || artifact.schemaVersion !== "pc-result-artifact-v1" ||
      artifact.pollId !== poll.pollId || artifact.questionId !== poll.questionId || artifact.resultMode !== "PeopleVote" ||
      artifact.answerSchema?.answerSchemaId !== poll.answerSchemaId || !record(artifact.counts) ||
      Object.keys(artifact.counts).length !== poll.choices.length ||
      !poll.choices.every(choice => Object.hasOwn(artifact.counts, choice)) ||
      !Number.isSafeInteger(artifact.turnout) || artifact.turnout < 0 || artifact.invalidBallots !== 0 ||
      !record(result) || result.pollId !== poll.pollId || result.turnout !== artifact.turnout || result.invalidBallots !== 0) {
    throw new Error("Crowd result response is malformed or belongs to a different poll");
  }
  const counts = poll.choices.map(choice => artifact.counts[choice]);
  if (!counts.every(count => Number.isSafeInteger(count) && count >= 0) ||
      counts.reduce((sum, count) => sum + count, 0) !== artifact.turnout) {
    throw new Error("Crowd result counts do not match the published turnout");
  }
  return counts;
}

/** Wait until all participant requests finish before calling. This invokes the
 * real demo close/tally routes and compares the persisted GET result with tally.
 */
export async function closeAndCount(request: Request, poll: Poll): Promise<number[]> {
  await closeVoting(request, poll);
  return publishCount(request, poll);
}

export async function closeVoting(request: Request, poll: Poll) {
  const closed = await request("poll-close", `/polls/${poll.pollId}/close`, { curator: poll.curatorId, simulateDeadline: true });
  if (closed?.poll?.id !== poll.pollId || closed?.poll?.status !== "Closed") throw new Error("Crowd poll did not close");
}

// Publication may be delayed after voting ends, including beyond a funding deadline.
export async function publishCount(request: Request, poll: Poll): Promise<number[]> {
  const tallied = countsFromResult(await request("poll-tally", `/polls/${poll.pollId}/tally`, { curator: poll.curatorId }), poll);
  const published = countsFromResult(await request("poll-results", `/polls/${poll.pollId}/results`), poll);
  if (published.some((count, index) => count !== tallied[index])) throw new Error("Crowd tally and persisted result disagree");
  return published;
}
