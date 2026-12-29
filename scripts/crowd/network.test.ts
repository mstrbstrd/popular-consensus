import assert from "node:assert/strict";
import { test } from "node:test";
import { networkOutcomesMatch, networkTarget, runNetworkRehearsal, type NetworkCase } from "./network.ts";

test("interruption targets have one fixed vote/status route on loopback only", () => {
  assert.deepEqual(networkTarget("http://127.0.0.1:45678", "poll-local"), {
    origin: "http://127.0.0.1:45678", vote: "/polls/poll-local/vote", status: "/polls/poll-local/submission-status"
  });
  for (const origin of ["https://example.invalid", "http://localhost:4000", "http://127.0.0.1:4000@other.invalid",
    "http://127.0.0.1:4000/path", "http://127.0.0.1:0", "http://127.0.0.1:65536"]) {
    assert.throws(() => networkTarget(origin, "poll-local"));
  }
  for (const poll of ["../private", "poll/other", "https://example.invalid", "", "poll?target=other"]) {
    assert.throws(() => networkTarget("http://127.0.0.1:45678", poll));
  }
});

const outcomes: NetworkCase[] = [
  { name: "cutBeforeDelivery", clientOutcome: "Disconnected", clientReceivedReply: false, sourceVoteRequests: 0,
    commitConfirmedBeforeLoss: false, statusBeforeRetry: "Unconfirmed", exactRetryReplayed: false, countInclusion: "Unconfirmed", acceptedOnce: true },
  { name: "cutAfterCommit", clientOutcome: "Disconnected", clientReceivedReply: false, sourceVoteRequests: 1,
    commitConfirmedBeforeLoss: true, statusBeforeRetry: "AcceptedHere", exactRetryReplayed: true, countInclusion: "Unconfirmed", acceptedOnce: true },
  { name: "timeoutAfterCommit", clientOutcome: "TimedOut", clientReceivedReply: false, sourceVoteRequests: 1,
    commitConfirmedBeforeLoss: true, statusBeforeRetry: "AcceptedHere", exactRetryReplayed: true, countInclusion: "Unconfirmed", acceptedOnce: true }
];

test("the outcome oracle distinguishes lost delivery, lost committed reply and actual deadline", () => {
  assert.equal(networkOutcomesMatch(outcomes), true);
  const changes = [
    { index: 0, change: { sourceVoteRequests: 1 } }, { index: 0, change: { statusBeforeRetry: "AcceptedHere" } },
    { index: 1, change: { commitConfirmedBeforeLoss: false } }, { index: 1, change: { exactRetryReplayed: false } },
    { index: 1, change: { clientReceivedReply: true } }, { index: 1, change: { acceptedOnce: false } },
    { index: 2, change: { clientOutcome: "Disconnected" } }, { index: 2, change: { countInclusion: "IncludedOnce" } }
  ];
  for (const { index, change } of changes) {
    const altered = structuredClone(outcomes);
    Object.assign(altered[index], change);
    assert.equal(networkOutcomesMatch(altered), false);
  }
  assert.equal(networkOutcomesMatch(outcomes.slice(1)), false);
  assert.equal(networkOutcomesMatch([...outcomes, outcomes[0]]), false);
});

// Ordinary unit checks never create PostgreSQL. This opt-in test and the CLI
// both exercise the actual isolated API; no mocked successful API is accepted.
test("real cuts and timeout reconcile once against a fresh API, database and tally", {
  skip: process.env.RUN_CROWD_NETWORK_TESTS !== "true", timeout: 120_000
}, async () => {
  const report = await runNetworkRehearsal();
  assert.equal(report.passed, true);
  assert.equal(networkOutcomesMatch(report.cases), true);
  assert.deepEqual(report.stored, { ballots: 3, ballotAcceptedEvents: 3, participationReceipts: 0 });
  assert.deepEqual(report.tally, { expected: [1, 1, 1], actual: [1, 1, 1] });
  assert.equal(report.requests.unexpected, 0);
  assert.equal(report.serviceDowntimeSimulated, false);
  assert.equal(report.productionReliabilityEstablished, false);
  assert.doesNotMatch(JSON.stringify(report), /credentialSecret|credentialId|requestId|ballotCommitment|\bnullifier\b|encryptedPayload|http:\/\/|localhost/);
});
