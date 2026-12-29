// Explicit synthetic recovery against this invocation's disposable API only.
// No automatic client retry, proxy, existing service, credential or raw receipt
// is exposed by the command or its aggregate report.
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { check, CheckFailed, measure } from "./metrics.ts";
import { enroll } from "./participants.ts";
import { audit, type Person } from "./plan.ts";
import { closeAndCount, openPoll, type Poll } from "./poll.ts";
import { withSandbox } from "./sandbox.ts";
import { connectProgress, steps } from "./progress.ts";

const baseline = "6594af1cf5a45f9053cedf640991b7ab96e5639c";
const expectedCounts = [67, 67, 66];
type Stored = { ballots: number; ballotAcceptedEvents: number; participationReceipts: number };
type Pass = Awaited<ReturnType<typeof enroll>>;
type Command = Pass & { response: { type: "single_choice"; choice: string } };
type Receipt = { ballotCommitment: string; nullifier: string };
type Call = ReturnType<typeof measure>["request"];

/** Fixed before any request: 60 prior acceptances, then 140 recovered new votes,
 * with the other 100 undelivered votes deliberately retried only after close.
 */
export function recoveryPlan() {
  const people: Person[] = Array.from({ length: 300 }, (_, id) => ({
    id, role: "vote", action: "once", choice: id % 3 as Person["choice"], returning: true,
    arriveMs: 0, readMs: 0, decideMs: 0, checkMs: 0, revisit: false
  }));
  return { people, beforeStop: people.slice(0, 60), whileDown: people.slice(60),
    openRetry: people.slice(0, 200), lateRetry: people.slice(200), expectedCounts: [...expectedCounts] };
}

// One explicit release lets every member start its request without waiting for
// another member's response. Settle the whole group before any state transition.
async function together<T, U>(items: readonly T[], work: (item: T) => Promise<U>): Promise<U[]> {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const pending = items.map(async item => { await gate; return work(item); });
  release();
  const settled = await Promise.allSettled(pending);
  return settled.map(result => { if (result.status === "rejected") throw result.reason; return result.value; });
}

async function expectDown(origin: string, poll: Poll, command: Command, stop: AbortSignal): Promise<void> {
  stop.throwIfAborted();
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "recovery-local-origin");
  check(/^[A-Za-z0-9_-]{1,128}$/.test(poll.pollId), "recovery-poll-reference");
  const timeout = AbortSignal.timeout(5000);
  const response = await fetch(`${origin}/polls/${poll.pollId}/vote`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command),
    redirect: "error", signal: AbortSignal.any([stop, timeout])
  }).catch(() => {
    stop.throwIfAborted();
    check(!timeout.aborted, "recovery-down-deadline");
    return undefined;
  });
  if (response) {
    await response.body?.cancel();
    throw new CheckFailed("recovery-down-received-http");
  }
}

function acceptance(body: any, poll: Poll, replayed: boolean): Receipt {
  check(body?.replayed === replayed && body.submission?.status === "AcceptedHere" &&
    body.submission.countInclusion === "Unconfirmed" && body.ballot?.pollId === poll.pollId &&
    body.ballot.questionId === poll.questionId && typeof body.ballot.ballotCommitment === "string" &&
    body.ballot.ballotCommitment && typeof body.ballot.nullifier === "string" && body.ballot.nullifier, "recovery-acceptance-only");
  return { ballotCommitment: body.ballot.ballotCommitment, nullifier: body.ballot.nullifier };
}

async function status(call: Call, poll: Poll, pass: Pass, accepted: boolean) {
  const body = await call("status", `/polls/${poll.pollId}/submission-status`, pass);
  check(body?.submission?.status === (accepted ? "AcceptedHere" : "Unconfirmed") &&
    body.submission.countInclusion === "Unconfirmed" && Object.keys(body).length === 1 &&
    Object.keys(body.submission).every(key => ["status", "countInclusion", "message"].includes(key)), "recovery-status-only");
  return accepted ? "AcceptedHere" : "Unconfirmed";
}

export type RecoveryEvidence = {
  voters: number;
  beforeStop: { accepted: number; stored: Stored };
  whileDown: { attempts: number; transportFailures: number; httpReplies: number };
  afterRestart: { accepted: number; unconfirmed: number; stored: Stored };
  openRetry: { releasedTogether: number; clientPeakRequests: number; replayed: number; newlyAccepted: number; priorReceiptsPreserved: number };
  afterClose: { lateRefused: number; exactRepeats: number; accepted: number; unconfirmed: number };
  distinct: { passes: number; requestReferences: number; acceptedCommitments: number; acceptedNullifiers: number };
  overlap: { priorAndRecovered: number; undeliveredAndRecovered: number; undeliveredAndLate: number };
  stored: Stored; tally: { expected: number[]; actual: number[] }; countInclusion: "Unconfirmed";
};

export function recoveryOutcomesMatch(value: RecoveryEvidence) {
  const stored = (number: number): Stored => ({ ballots: number, ballotAcceptedEvents: number, participationReceipts: 0 });
  return value.voters === 300 && isDeepStrictEqual(value.beforeStop, { accepted: 60, stored: stored(60) }) &&
    isDeepStrictEqual(value.whileDown, { attempts: 240, transportFailures: 240, httpReplies: 0 }) &&
    isDeepStrictEqual(value.afterRestart, { accepted: 60, unconfirmed: 240, stored: stored(60) }) &&
    isDeepStrictEqual(value.openRetry, { releasedTogether: 200, clientPeakRequests: 200, replayed: 60, newlyAccepted: 140, priorReceiptsPreserved: 60 }) &&
    isDeepStrictEqual(value.afterClose, { lateRefused: 100, exactRepeats: 200, accepted: 200, unconfirmed: 100 }) &&
    isDeepStrictEqual(value.distinct, { passes: 300, requestReferences: 300, acceptedCommitments: 200, acceptedNullifiers: 200 }) &&
    isDeepStrictEqual(value.overlap, { priorAndRecovered: 60, undeliveredAndRecovered: 140, undeliveredAndLate: 100 }) &&
    isDeepStrictEqual(value.stored, stored(200)) && value.countInclusion === "Unconfirmed" &&
    isDeepStrictEqual(value.tally, { expected: expectedCounts, actual: expectedCounts });
}

export async function runRecoveryRehearsal() {
  const step = steps(6);
  step("starting", 0, 0);
  return withSandbox(async (origin, signal, controls) => {
    step("poll", 0, 0);
    const plan = recoveryPlan();
    const measured = measure(origin, signal), call = measured.request;
    const poll = await openPoll(call);
    const passes = new Map<number, Pass>(), commands = new Map<number, Command>(), receipts = new Map<number, Receipt>();
    // Enrollment is preparation, not the recovery burst under observation.
    step("passes", 0, receipts.size);
    for (let offset = 0; offset < plan.people.length; offset += 25) {
      await together(plan.people.slice(offset, offset + 25), async person => {
        const pass = await enroll(call, poll, person);
        passes.set(person.id, pass);
        commands.set(person.id, { ...pass, response: { type: "single_choice", choice: poll.choices[person.choice] } });
      });
    }
    const effects = async () => (await call("stored", "/__crowd")).counts as Stored;
    check(isDeepStrictEqual(await effects(), { ballots: 0, ballotAcceptedEvents: 0, participationReceipts: 0 }), "recovery-empty-fixture");
    step("early", 0, receipts.size);
    await together(plan.beforeStop, async person => {
      receipts.set(person.id, acceptance(await call("beforeStop", `/polls/${poll.pollId}/vote`, commands.get(person.id)!), poll, false));
    });
    const beforeStored = await effects();
    step("apiStop", 1, receipts.size);
    await controls.stopApi();
    step("apiDown", 1, receipts.size);
    const down = await together(plan.whileDown, async person => {
      await expectDown(origin, poll, commands.get(person.id)!, signal);
      return "TransportFailure";
    });
    step("apiRestart", 2, receipts.size);
    const restarted = await controls.startApi();
    check(restarted === origin, "recovery-same-api-origin");
    // Status is the first participant action after restart; the original exact
    // commands remain private in memory and no retry happens automatically.
    step("recovered", 2, receipts.size);
    const restartStatus = await together(plan.people, person => status(call, poll, passes.get(person.id)!, person.id < 60));
    const restartStored = await effects();
    let replayed = 0, newlyAccepted = 0, priorReceiptsPreserved = 0, activeOpen = 0, peakOpen = 0;
    step("burst", 3, receipts.size);
    await together(plan.openRetry, async person => {
      peakOpen = Math.max(peakOpen, ++activeOpen);
      try {
        const existing = receipts.get(person.id);
        const receipt = acceptance(await call("openRetry", `/polls/${poll.pollId}/vote`, commands.get(person.id)!), poll, Boolean(existing));
        if (existing) {
          check(isDeepStrictEqual(receipt, existing), "recovery-prior-receipt-preserved");
          replayed++; priorReceiptsPreserved++;
        } else newlyAccepted++;
        receipts.set(person.id, receipt);
      } finally { activeOpen--; }
    });
    // The previous aggregate read cleared the server peaks after status
    // recovery. Measure this burst separately from the client release.
    const { counts: openStored, peakVotes: recoveryPeakVotes } = await call("stored", "/__crowd");
    check(isDeepStrictEqual(openStored, { ballots: 200, ballotAcceptedEvents: 200, participationReceipts: 0 }), "recovery-open-effects");
    step("closing", 4, receipts.size);
    const counts = await closeAndCount(call, poll);
    step("late", 4, receipts.size);
    const late = await together(plan.lateRetry, async person => {
      const reply = await call("lateRetry", `/polls/${poll.pollId}/vote`, commands.get(person.id)!, true);
      check(reply.error === "Voting is not open", "recovery-late-refusal");
      return "Refused";
    });
    step("history", 5, receipts.size);
    const repeats = await together(plan.openRetry, async person => {
      const receipt = acceptance(await call("closedExactRepeat", `/polls/${poll.pollId}/vote`, commands.get(person.id)!), poll, true);
      check(isDeepStrictEqual(receipt, receipts.get(person.id)), "recovery-closed-receipt-preserved");
      return "Replayed";
    });
    const closedStatus = await together(plan.people, person => status(call, poll, passes.get(person.id)!, person.id < 200));
    const stored = await effects();
    const { events } = await call("history", `/questions/${poll.questionId}/history`);
    const accepted = [...receipts.values()];
    const beforeIds = new Set(plan.beforeStop.map(person => person.id)), downIds = new Set(plan.whileDown.map(person => person.id));
    const evidence: RecoveryEvidence = {
      voters: passes.size,
      beforeStop: { accepted: beforeIds.size, stored: beforeStored },
      whileDown: { attempts: down.length, transportFailures: down.filter(result => result === "TransportFailure").length, httpReplies: 0 },
      afterRestart: { accepted: restartStatus.filter(value => value === "AcceptedHere").length,
        unconfirmed: restartStatus.filter(value => value === "Unconfirmed").length, stored: restartStored },
      openRetry: { releasedTogether: plan.openRetry.length, clientPeakRequests: peakOpen, replayed, newlyAccepted, priorReceiptsPreserved },
      afterClose: { lateRefused: late.filter(value => value === "Refused").length, exactRepeats: repeats.filter(value => value === "Replayed").length,
        accepted: closedStatus.filter(value => value === "AcceptedHere").length, unconfirmed: closedStatus.filter(value => value === "Unconfirmed").length },
      distinct: { passes: new Set([...passes.values()].map(pass => pass.credentialId)).size,
        requestReferences: new Set([...passes.values()].map(pass => pass.requestId)).size,
        acceptedCommitments: new Set(accepted.map(receipt => receipt.ballotCommitment)).size,
        acceptedNullifiers: new Set(accepted.map(receipt => receipt.nullifier)).size },
      overlap: { priorAndRecovered: plan.openRetry.filter(person => beforeIds.has(person.id)).length,
        undeliveredAndRecovered: plan.openRetry.filter(person => downIds.has(person.id)).length,
        undeliveredAndLate: plan.lateRetry.filter(person => downIds.has(person.id)).length },
      stored, tally: { expected: plan.expectedCounts, actual: counts }, countInclusion: "Unconfirmed"
    };
    const checks = { ...audit(accepted.map(receipt => receipt.ballotCommitment), events, plan.expectedCounts, counts),
      recovery: recoveryOutcomesMatch(evidence), simultaneousClientRelease: peakOpen === 200,
      serverOverlap: Number.isInteger(recoveryPeakVotes) && recoveryPeakVotes > 1 && recoveryPeakVotes <= peakOpen,
      noUnexpectedRequests: measured.report().unexpected === 0 };
    step("cleanup", 6, receipts.size);
    return { schema: "pc-local-recovery-v1", baseline, localLoopbackOnly: true, syntheticOnly: true,
      passed: Object.values(checks).every(Boolean), ...evidence, recoveryPeakVotes, checks,
      automaticRetryAssumed: false, productionReliabilityEstablished: false,
      requestMeasurementScope: "OrdinarySetupStatusRecoveryAndReadRequests", requests: measured.report() };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 2) {
    process.stdout.write(JSON.stringify({ schema: "pc-local-recovery-v1", passed: false, failure: "NoTargetArgumentsAccepted" }) + "\n");
    process.exitCode = 2;
  } else {
    connectProgress();
    void runRecoveryRehearsal().then(report => {
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      if (!report.passed) process.exitCode = 1;
    }).catch(error => {
      const failure = error instanceof CheckFailed ? error.message : "SandboxOrRecoveryUnavailable";
      process.stdout.write(JSON.stringify({ schema: "pc-local-recovery-v1", baseline, passed: false, failure, localLoopbackOnly: true }) + "\n");
      process.exitCode = 1;
    });
  }
}
