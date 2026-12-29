import assert from "node:assert/strict";
import { test } from "node:test";
import { closeAndCount, countsFromResult, openPoll, type Poll, type Request } from "./poll.ts";

const poll: Poll = {
  runId: "synthetic", communityId: "community-synthetic", questionId: "question-synthetic", pollId: "poll-synthetic",
  curatorId: "user-guide", proposerId: "user-proposer", credentialSchemaId: "credential-synthetic", issuerId: "issuer-synthetic",
  answerSchemaId: "answer-binary-support-oppose", choices: ["support", "oppose", "abstain"]
};
function result(counts = [2, 1, 1]) {
  const turnout = counts.reduce((sum, count) => sum + count, 0);
  return {
    result: { pollId: poll.pollId, turnout, invalidBallots: 0 },
    artifact: { artifactKind: "result-artifact", schemaVersion: "pc-result-artifact-v1", pollId: poll.pollId,
      questionId: poll.questionId, resultMode: "PeopleVote", answerSchema: { answerSchemaId: poll.answerSchemaId },
      counts: { support: counts[0], oppose: counts[1], abstain: counts[2] }, turnout, invalidBallots: 0 }
  };
}

test("published counts keep the fixed support/oppose/abstain order and preserve explicit zeroes", () => {
  assert.deepEqual(countsFromResult(result(), poll), [2, 1, 1]);
  assert.deepEqual(countsFromResult(result([4, 0, 0]), poll), [4, 0, 0]);
});

test("missing, invalid, out-of-scope and inconsistent results never silently become zero counts", () => {
  const mutations: Array<(value: any) => void> = [
    value => { delete value.artifact.counts.abstain; },
    value => { value.artifact.counts.support = "2"; },
    value => { value.artifact.counts.support = -1; },
    value => { value.artifact.counts.support = 0.5; },
    value => { value.artifact.counts.extra = 0; },
    value => { value.artifact.pollId = "another-poll"; },
    value => { value.artifact.questionId = "another-question"; },
    value => { value.artifact.answerSchema.answerSchemaId = "another-schema"; },
    value => { value.artifact.resultMode = "CommunityVote"; },
    value => { value.artifact.turnout++; },
    value => { value.artifact.invalidBallots = 1; },
    value => { value.result.turnout++; },
    value => { delete value.result; }
  ];
  for (const mutate of mutations) {
    const body = result(); mutate(body);
    assert.throws(() => countsFromResult(body, poll));
  }
  assert.throws(() => countsFromResult({}, poll));
});

test("closing uses real lifecycle endpoints and compares the persisted result with the tally", async () => {
  const calls: Array<{ label: string; path: string; body: unknown }> = [];
  const request: Request = async (label, path, body) => {
    calls.push({ label, path, body });
    return path.endsWith("/close") ? { poll: { id: poll.pollId, status: "Closed" } } : result();
  };
  assert.deepEqual(await closeAndCount(request, poll), [2, 1, 1]);
  assert.deepEqual(calls, [
    { label: "poll-close", path: `/polls/${poll.pollId}/close`, body: { curator: poll.curatorId, simulateDeadline: true } },
    { label: "poll-tally", path: `/polls/${poll.pollId}/tally`, body: { curator: poll.curatorId } },
    { label: "poll-results", path: `/polls/${poll.pollId}/results`, body: undefined }
  ]);
  const disagreement: Request = async (_label, path) => path.endsWith("/close")
    ? { poll: { id: poll.pollId, status: "Closed" } } : result(path.endsWith("/results") ? [1, 2, 1] : [2, 1, 1]);
  await assert.rejects(closeAndCount(disagreement, poll), /disagree/);
});

test("fixture builds fresh zero-cost HTTP records with separate roles and static labels", async () => {
  const calls: Array<{ label: string; path: string; body: any }> = [];
  let guideId = "", proposerId = "", schemaId = "", communityId = "";
  const request: Request = async (label, path, body: any) => {
    calls.push({ label, path, body });
    if (label === "setup-user-guide") { guideId = `user-${body.username}`; return { user: { id: guideId } }; }
    if (label === "setup-user-proposer") { proposerId = `user-${body.username}`; return { user: { id: proposerId } }; }
    if (label === "setup-pass-schema") { schemaId = body.credentialSchemaId; return { credentialSchema: { id: schemaId } }; }
    if (label === "setup-pass-issuer") return { credentialIssuer: { id: body.issuerId } };
    if (label === "setup-community") { communityId = `community-${body.slug}`; return { community: { id: communityId } }; }
    if (label === "setup-rule-proposal") return { parameterSet: { id: "parameters-synthetic" } };
    if (label === "setup-rule-activate") return { parameterSet: { id: "parameters-synthetic", status: "Active" } };
    if (label === "setup-question") return { question: { id: poll.questionId, poll: { id: poll.pollId } } };
    if (label === "setup-question-accept") return {};
    if (label === "setup-question-read") return { question: { id: poll.questionId, status: "Open", communityId,
      answerSchemaId: poll.answerSchemaId, credentialSchemaId: schemaId, resultMode: "PeopleVote", poll: { id: poll.pollId, status: "Open" } } };
    throw new Error("Unexpected fixture request");
  };
  const created = await openPoll(request);
  assert.equal(created.curatorId, guideId); assert.equal(created.proposerId, proposerId);
  assert.notEqual(created.curatorId, created.proposerId);
  assert.deepEqual(created.choices, ["support", "oppose", "abstain"]);
  assert.ok(calls.every(call => /^[a-z-]+$/.test(call.label) && !call.path.includes("reset")));
  assert.ok(calls.filter(call => call.path === "/users").every(call => /^[a-z0-9_]{3,24}$/.test(call.body.username)));
  const rules = calls.find(call => call.label === "setup-rule-proposal")!.body;
  assert.equal(rules.proposalBondPc, 0); assert.equal(rules.protocolFeePc, 0); assert.equal(rules.privacyThreshold, 1);
  const question = calls.find(call => call.label === "setup-question")!.body;
  assert.equal(question.credentialSchemaId, schemaId); assert.equal(question.resultMode, "PeopleVote");
});
