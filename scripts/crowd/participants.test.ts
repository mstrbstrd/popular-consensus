import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { status, visit } from "./participants.ts";
import { makePlan } from "./plan.ts";
import type { Poll } from "./poll.ts";

const poll: Poll = {
  runId: "test", communityId: "community", curatorId: "guide", proposerId: "author",
  pollId: "poll", questionId: "question", credentialSchemaId: "schema", issuerId: "issuer",
  answerSchemaId: "answer-binary-support-oppose", choices: ["support", "oppose", "abstain"]
};
const pass = { credentialId: randomUUID(), credentialSecret: randomUUID(), requestId: randomUUID() };
const submission = { status: "AcceptedHere", countInclusion: "Unconfirmed" };
const receipt = { ballotCommitment: "first", nullifier: "test" };
const ballot = { ...receipt, pollId: poll.pollId, questionId: poll.questionId };

test("status never substitutes an inclusion claim or discloses a ballot", async () => {
  await status(async () => ({ submission }), poll, pass, true);
  for (const reply of [
    { submission: { ...submission, countInclusion: "IncludedOnce" } },
    { submission, ballot },
    { submission: { ...submission, choice: "support" } }
  ]) await assert.rejects(status(async () => reply, poll, pass, true));
});

test("either simultaneous delivery can win, but both must return the same acceptance", async () => {
  const plan = makePlan({ profile: "rush", users: 20, seed: 42 });
  const person = { ...plan.find(p => p.action === "double")!, checkMs: 0 };
  const run = (replayed: boolean, ballotCommitment: string) => visit(async (label, _path, body) => {
    if (label === "status") {
      assert.deepEqual(body, pass);
      return { submission };
    }
    if (label === "vote") return { replayed: true, ballot, submission };
    return { replayed, ballot: { ...ballot, ballotCommitment }, submission };
  }, poll, person, new Map([[person.id, pass]]), new AbortController().signal);
  assert.deepEqual(await run(false, "first"), receipt);
  await assert.rejects(run(true, "first"), /vote-receipt/);
  await assert.rejects(run(false, "second"), /changed-receipt/);
});
