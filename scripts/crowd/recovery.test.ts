import assert from "node:assert/strict";
import { test } from "node:test";
import { recoveryOutcomesMatch, recoveryPlan, runRecoveryRehearsal, type RecoveryEvidence } from "./recovery.ts";

test("fixed groups preserve the 60 prior / 140 recovered / 100 late distinction", () => {
  const plan = recoveryPlan();
  const ids = (people: typeof plan.people) => new Set(people.map(person => person.id));
  const intersection = (left: Set<number>, right: Set<number>) => [...left].filter(id => right.has(id)).length;
  assert.equal(ids(plan.people).size, 300);
  assert.deepEqual([plan.beforeStop.length, plan.whileDown.length, plan.openRetry.length, plan.lateRetry.length], [60, 240, 200, 100]);
  assert.equal(intersection(ids(plan.beforeStop), ids(plan.whileDown)), 0);
  assert.equal(intersection(ids(plan.openRetry), ids(plan.lateRetry)), 0);
  assert.equal(intersection(ids(plan.beforeStop), ids(plan.openRetry)), 60);
  assert.equal(intersection(ids(plan.whileDown), ids(plan.openRetry)), 140);
  assert.equal(intersection(ids(plan.whileDown), ids(plan.lateRetry)), 100);
  const counts = (people: typeof plan.people) => [0, 1, 2].map(choice => people.filter(person => person.choice === choice).length);
  assert.deepEqual(counts(plan.beforeStop), [20, 20, 20]);
  assert.deepEqual(counts(plan.openRetry), [67, 67, 66]);
  assert.deepEqual(counts(plan.lateRetry), [33, 33, 34]);
  assert.deepEqual(plan.expectedCounts, [67, 67, 66]);
});

const evidence: RecoveryEvidence = {
  voters: 300,
  beforeStop: { accepted: 60, stored: { ballots: 60, ballotAcceptedEvents: 60, participationReceipts: 0 } },
  whileDown: { attempts: 240, transportFailures: 240, httpReplies: 0 },
  afterRestart: { accepted: 60, unconfirmed: 240, stored: { ballots: 60, ballotAcceptedEvents: 60, participationReceipts: 0 } },
  openRetry: { releasedTogether: 200, clientPeakRequests: 200, replayed: 60, newlyAccepted: 140, priorReceiptsPreserved: 60 },
  afterClose: { lateRefused: 100, exactRepeats: 200, accepted: 200, unconfirmed: 100 },
  distinct: { passes: 300, requestReferences: 300, acceptedCommitments: 200, acceptedNullifiers: 200 },
  overlap: { priorAndRecovered: 60, undeliveredAndRecovered: 140, undeliveredAndLate: 100 },
  stored: { ballots: 200, ballotAcceptedEvents: 200, participationReceipts: 0 },
  tally: { expected: [67, 67, 66], actual: [67, 67, 66] }, countInclusion: "Unconfirmed"
};

test("aggregate oracle rejects lost, duplicate, misclassified or falsely included recovery", () => {
  assert.equal(recoveryOutcomesMatch(evidence), true);
  const mutations: Array<(value: RecoveryEvidence) => void> = [
    value => { value.whileDown.httpReplies = 1; }, value => { value.whileDown.transportFailures = 239; },
    value => { value.afterRestart.accepted = 61; }, value => { value.afterRestart.stored.ballots = 61; },
    value => { value.openRetry.replayed = 59; value.openRetry.newlyAccepted = 141; },
    value => { value.openRetry.priorReceiptsPreserved = 59; }, value => { value.openRetry.clientPeakRequests = 1; },
    value => { value.afterClose.lateRefused = 99; },
    value => { value.afterClose.exactRepeats = 199; }, value => { value.afterClose.unconfirmed = 99; },
    value => { value.distinct.acceptedNullifiers = 199; }, value => { value.overlap.priorAndRecovered = 59; },
    value => { value.stored.ballotAcceptedEvents = 201; }, value => { value.tally.actual = [66, 68, 66]; },
    value => { Object.assign(value, { countInclusion: "IncludedOnce" }); }
  ];
  for (const mutate of mutations) {
    const altered = structuredClone(evidence); mutate(altered);
    assert.equal(recoveryOutcomesMatch(altered), false);
  }
});

test("real 300-voter restart recovery reconciles the fixed accepted and late groups", {
  skip: process.env.RUN_CROWD_RECOVERY_TESTS !== "true", timeout: 180_000
}, async () => {
  const report = await runRecoveryRehearsal();
  assert.equal(report.passed, true);
  assert.equal(recoveryOutcomesMatch(report), true);
  assert.equal(report.checks.matchingHistory, true);
  assert.equal(report.checks.simultaneousClientRelease, true);
  assert.equal(report.checks.serverOverlap, true);
  assert.ok(report.recoveryPeakVotes > 1 && report.recoveryPeakVotes <= 200);
  assert.equal(report.requests.operations.openRetry.attempts, 200);
  assert.deepEqual(report.requests.operations.openRetry.statuses, { "200": 200 });
  assert.deepEqual(report.requests.operations.lateRetry.statuses, { "409": 100 });
  assert.equal(report.requests.unexpected, 0);
  assert.equal(report.automaticRetryAssumed, false);
  assert.equal(report.productionReliabilityEstablished, false);
  assert.doesNotMatch(JSON.stringify(report), /credentialSecret|credentialId|requestId|ballotCommitment|\bnullifier\b|encryptedPayload|http:\/\/|localhost/);
});
