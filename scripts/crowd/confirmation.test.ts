import assert from "node:assert/strict";
import test from "node:test";
import { readSubmission, submissionHint, submissionRequest } from "../../apps/web/components/demo-submission.ts";

const scope = { pollId: "poll", questionId: "question" };
const submission = { status: "AcceptedHere", countInclusion: "Unconfirmed", message: "Untrusted copy" };
const response = { submission, replayed: false, ballot: { ...scope, ballotCommitment: "sha256:" + "a".repeat(64) } };

test("closed voting and access refusals give guidance without echoing arbitrary errors", () => {
  assert.match(submissionHint(new Error("Voting is not open")), /still check/);
  assert.match(submissionHint(new Error("Voting pass could not be verified"), true), /current voting pass/);
  assert.doesNotMatch(submissionHint(new Error("Leaked server diagnostic")), /Leaked/);
  assert.match(submissionHint(new Error("Transport failure"), true), /connection returns/);
});

test("an HTTP success cannot stand in for a matching local ballot confirmation", () => {
  const valid = readSubmission(response, scope);
  assert.equal(valid.status, "AcceptedHere");
  assert.match(valid.message, /not independently confirmed/);
  assert.equal(readSubmission({ ...response, replayed: true }, scope).status, valid.status);
  for (const invalid of [undefined, null, {}, { submission }, { ...response, submission: null },
    { ...response, ballot: { ...response.ballot, ballotCommitment: "incomplete" } },
    { ...response, ballot: { ...response.ballot, pollId: "other" } },
    { ...response, ballot: { ...response.ballot, questionId: "other" } },
    { ...response, submission: { ...submission, status: "Unconfirmed" } },
    { ...response, submission: { ...submission, countInclusion: "Confirmed" } }]) {
    assert.throws(() => readSubmission(invalid, scope));
  }
});

test("status remains read-only and cannot promise inclusion or echo server text", () => {
  assert.equal(readSubmission({ submission }).status, "AcceptedHere");
  const unknown = readSubmission({ submission: { ...submission, status: "Unconfirmed" } });
  assert.equal(unknown.status, "Unconfirmed");
  assert.doesNotMatch(unknown.message, /Untrusted/);
  assert.throws(() => readSubmission({ submission: { ...submission, status: "Counted" } }));
  assert.throws(() => readSubmission({ submission: { ...submission, countInclusion: "Confirmed" } }));
  assert.throws(() => readSubmission(response));
  const request = submissionRequest({ requestId: "test" });
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(request.redirect, "error");
  assert.equal(request.cache, "no-store");
});
