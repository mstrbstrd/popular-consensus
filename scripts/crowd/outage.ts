// Actual stop/restart rehearsal, exclusively inside withSandbox-owned services.
// Private passes and HTTP receipt bodies stay in memory. Only aggregates leave.
import { performance } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { enroll, status } from "./participants.ts";
import { check, CheckFailed, measure } from "./metrics.ts";
import { audit, type Person } from "./plan.ts";
import { closeAndCount, openPoll, type Poll } from "./poll.ts";
import { withSandbox } from "./sandbox.ts";
import { connectProgress, steps } from "./progress.ts";

type Counts = { ballots: number; ballotAcceptedEvents: number; participationReceipts: number };
type Pass = Awaited<ReturnType<typeof enroll>>;
type Observation = {
  kind: "http" | "transport" | "timeout"; status: number | null;
  claimsAcceptance: boolean; claimsDuplicate: boolean; internalErrorExposed: boolean; protectedValueEchoed: boolean; noStore: boolean;
};

export function classifyOutageReply(status: number | null, text: string, protectedValues: string[]): Observation {
  let body: any;
  try { body = JSON.parse(text); } catch { body = null; }
  return {
    kind: status === null ? "transport" : "http", status,
    claimsAcceptance: text.includes("AcceptedHere") || body?.replayed === true || !!body?.ballot,
    claimsDuplicate: /\b(?:already|duplicate)\b/i.test(String(body?.error ?? body?.message ?? "")),
    internalErrorExposed: /Prisma|invocation|DATABASE_URL|postgres(?:ql)?:\/\/|\/(?:Users|private|var|tmp)\/|\.tsx?:\d/.test(text),
    protectedValueEchoed: protectedValues.some(value => value.length >= 16 && text.includes(value)), noStore: false
  };
}

export function confirmsUnavailable(observation: Observation, database: boolean): boolean {
  return !observation.claimsAcceptance && !observation.claimsDuplicate && (database
    ? observation.kind === "http" && observation.status !== null && Number.isInteger(observation.status) && observation.status >= 500 && observation.status < 600
    : observation.kind === "transport");
}

function person(id: number, choice: 0 | 1 | 2): Person {
  return { id, choice, role: "vote", action: "once", returning: false, arriveMs: 0, readMs: 0, decideMs: 0, checkMs: 0, revisit: false };
}

function input(pass: Pass, poll: Poll, choice: number) {
  return { ...pass, response: { type: "single_choice", choice: poll.choices[choice] } };
}

function receipt(body: any, poll: Poll, replayed: boolean) {
  check(body?.replayed === replayed && body?.submission?.status === "AcceptedHere" && body.submission.countInclusion === "Unconfirmed" &&
    body?.ballot?.pollId === poll.pollId && body.ballot.questionId === poll.questionId &&
    typeof body.ballot.ballotCommitment === "string" && typeof body.ballot.nullifier === "string", "acceptance-receipt");
  return structuredClone(body.ballot);
}

async function attempt(origin: string, path: string, body: object, pass: Pass, signal: AbortSignal): Promise<Observation> {
  const timeout = AbortSignal.timeout(10_000);
  try {
    const response = await fetch(new URL(path, origin), { method: "POST", redirect: "error", signal: AbortSignal.any([signal, timeout]),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const observed = classifyOutageReply(response.status, await response.text(), [pass.credentialId, pass.credentialSecret, pass.requestId]);
    observed.noStore = response.headers.get("cache-control")?.includes("no-store") === true;
    return observed;
  } catch {
    signal.throwIfAborted();
    return { ...classifyOutageReply(null, "", []), kind: timeout.aborted ? "timeout" : "transport" };
  }
}

function counts(value: any): Counts {
  const result = value?.counts;
  check(result && [result.ballots, result.ballotAcceptedEvents, result.participationReceipts].every(n => Number.isSafeInteger(n) && n >= 0), "aggregate-counts");
  return { ballots: result.ballots, ballotAcceptedEvents: result.ballotAcceptedEvents, participationReceipts: result.participationReceipts };
}

export async function runOutageScenario() {
  const step = steps(6);
  step("starting", 0, 0);
  const started = performance.now();
  const checks: Record<string, boolean> = {};
  const timingsMs: Record<string, number> = {};
  const observations: Partial<Record<"apiDowntime" | "databaseDowntime" | "databaseStatusDowntime", Observation>> = {};
  const failures: string[] = [];
  const expected = [2, 1, 1];
  let actual: number[] = [], stored: Counts | null = null, acceptedReceipts = 0, cleanupCompleted = false;
  const timed = async <T>(name: string, operation: () => Promise<T>): Promise<T> => {
    const begin = performance.now();
    try { return await operation(); } finally { timingsMs[name] = Math.round(performance.now() - begin); }
  };
  try {
    await withSandbox(async (origin, signal, controls) => {
      step("poll", 0, acceptedReceipts);
      const normal = measure(origin, signal).request;
      const poll = await timed("fixture", () => openPoll(normal));
      const passes: Pass[] = [];
      for (let index = 0; index < 5; index++) passes.push(await enroll(normal, poll, person(index, index === 1 || index === 4 ? 1 : index === 2 ? 2 : 0)));
      const votePath = `/polls/${poll.pollId}/vote`;
      const firstInput = input(passes[0], poll, 0);
      step("firstVote", 0, acceptedReceipts);
      const first = receipt(await normal("first-vote", votePath, firstInput), poll, false);
      acceptedReceipts++;
      const firstCounts = counts(await normal("before-api-counts", "/__crowd"));
      check(isDeepStrictEqual(firstCounts, { ballots: 1, ballotAcceptedEvents: 1, participationReceipts: 0 }), "first-counts");

      step("apiStop", 1, acceptedReceipts);
      await timed("apiStop", () => controls.stopApi());
      step("apiDown", 1, acceptedReceipts);
      const pendingApiInput = input(passes[1], poll, 1);
      observations.apiDowntime = await timed("apiUnavailableRequest", () => attempt(origin, votePath, pendingApiInput, passes[1], signal));
      checks.apiUnavailableObserved = confirmsUnavailable(observations.apiDowntime, false);
      check(checks.apiUnavailableObserved, "api-not-observed-down");
      step("apiRestart", 2, acceptedReceipts);
      const restartedOrigin = await timed("apiRestart", () => controls.startApi());
      checks.apiAddressRetained = restartedOrigin === origin;
      check(checks.apiAddressRetained, "api-address-changed");
      step("recovered", 2, acceptedReceipts);
      const afterApiCounts = counts(await normal("after-api-counts", "/__crowd"));
      checks.apiDowntimeAddedNoVote = isDeepStrictEqual(firstCounts, afterApiCounts);
      check(checks.apiDowntimeAddedNoVote, "api-downtime-effect");
      await status(normal, poll, passes[0], true);
      await status(normal, poll, passes[1], false);
      const firstRetry = receipt(await normal("accepted-api-retry", votePath, firstInput), poll, true);
      checks.apiRestartPreservedReceipt = isDeepStrictEqual(first, firstRetry);
      check(checks.apiRestartPreservedReceipt, "api-receipt-changed");
      const second = receipt(await normal("new-api-retry", votePath, pendingApiInput), poll, false);
      acceptedReceipts++;
      await status(normal, poll, passes[1], true);
      checks.apiDowntimeSameReferenceRecovered = true;

      step("early", 3, acceptedReceipts);
      const thirdInput = input(passes[2], poll, 2);
      const third = receipt(await normal("before-database-vote", votePath, thirdInput), poll, false);
      acceptedReceipts++;
      const beforeDatabase = counts(await normal("before-database-counts", "/__crowd"));
      check(isDeepStrictEqual(beforeDatabase, { ballots: 3, ballotAcceptedEvents: 3, participationReceipts: 0 }), "before-database-counts");
      step("dbStop", 3, acceptedReceipts);
      await timed("databaseStop", () => controls.stopDatabase());
      step("dbDown", 3, acceptedReceipts);
      const pendingDatabaseInput = input(passes[3], poll, 0);
      observations.databaseDowntime = await timed("databaseUnavailableRequest", () => attempt(origin, votePath, pendingDatabaseInput, passes[3], signal));
      observations.databaseStatusDowntime = await timed("databaseUnavailableStatus", () => attempt(origin, `/polls/${poll.pollId}/submission-status`, passes[0], passes[0], signal));
      checks.databaseUnavailableObserved = confirmsUnavailable(observations.databaseDowntime, true) && confirmsUnavailable(observations.databaseStatusDowntime, true);
      checks.databaseBothPathsReturn503 = observations.databaseDowntime.status === 503 && observations.databaseStatusDowntime.status === 503;
      // A timeout could leave work pending. Never treat it as confirmed absence
      // or recover the DB and silently let a delayed vote become a new effect.
      check(checks.databaseUnavailableObserved, "database-failure-not-definitive");
      step("dbRestart", 4, acceptedReceipts);
      await timed("databaseRestart", () => controls.startDatabase());
      step("reconnect", 4, acceptedReceipts);
      let afterDatabase: Counts | undefined;
      await timed("databaseReconnect", async () => {
        for (let index = 0; index < 30; index++) {
          signal.throwIfAborted();
          try {
            const response = await fetch(`${origin}/__crowd`, { signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]) });
            if (response.ok) { afterDatabase = counts(await response.json()); return; }
          } catch { signal.throwIfAborted(); }
          await pause(100, undefined, { signal });
        }
        check(false, "database-did-not-reconnect");
      });
      checks.databaseOutageAddedNoVote = isDeepStrictEqual(beforeDatabase, afterDatabase);
      check(checks.databaseOutageAddedNoVote, "database-downtime-effect");
      await status(normal, poll, passes[0], true);
      await status(normal, poll, passes[2], true);
      await status(normal, poll, passes[3], false);
      checks.databaseRestartPreservedReceipt = isDeepStrictEqual(third, receipt(await normal("accepted-database-retry", votePath, thirdInput), poll, true));
      check(checks.databaseRestartPreservedReceipt, "database-receipt-changed");
      checks.earliestReceiptSurvivesBothOutages = isDeepStrictEqual(first, receipt(await normal("earliest-database-retry", votePath, firstInput), poll, true));
      check(checks.earliestReceiptSurvivesBothOutages, "earliest-receipt-changed");
      const fourth = receipt(await normal("new-database-retry", votePath, pendingDatabaseInput), poll, false);
      acceptedReceipts++;
      await status(normal, poll, passes[3], true);
      checks.databaseDowntimeSameReferenceRecovered = true;

      step("closing", 5, acceptedReceipts);
      actual = await timed("closeAndTally", () => closeAndCount(normal, poll));
      step("late", 5, acceptedReceipts);
      const beforeLate = counts(await normal("before-late-counts", "/__crowd"));
      const late = await normal("late-new-vote", votePath, input(passes[4], poll, 1), true);
      checks.lateNewSubmissionRefused = !late?.ballot && late?.submission?.status !== "AcceptedHere";
      check(checks.lateNewSubmissionRefused, "late-acceptance");
      await status(normal, poll, passes[4], false);
      checks.closedRetryPreservedReceipt = isDeepStrictEqual(first, receipt(await normal("closed-exact-retry", votePath, firstInput), poll, true));
      check(checks.closedRetryPreservedReceipt, "closed-receipt-changed");
      await status(normal, poll, passes[0], true);
      stored = counts(await normal("final-counts", "/__crowd"));
      checks.lateAttemptAddedNoVote = isDeepStrictEqual(beforeLate, stored);
      checks.exactStoredCounts = isDeepStrictEqual(stored, { ballots: 4, ballotAcceptedEvents: 4, participationReceipts: 0 });
      const receipts = [first, second, third, fourth];
      step("history", 5, acceptedReceipts);
      checks.distinctAcceptedRights = new Set(receipts.map(value => value.nullifier)).size === 4;
      const { events } = await normal("acceptance-history", `/questions/${poll.questionId}/history`);
      Object.assign(checks, audit(receipts.map(value => value.ballotCommitment), events, expected, actual));
      checks.unavailableRepliesContainNoPassValues = !observations.apiDowntime.protectedValueEchoed && !observations.databaseDowntime.protectedValueEchoed && !observations.databaseStatusDowntime.protectedValueEchoed;
      checks.databaseErrorSanitized = !observations.databaseDowntime.internalErrorExposed && !observations.databaseStatusDowntime.internalErrorExposed;
      checks.databaseErrorNoStore = observations.databaseDowntime.noStore && observations.databaseStatusDowntime.noStore;
      checks.acceptanceStatusNeverClaimsCountInclusion = true;
      step("cleanup", 6, acceptedReceipts);
    });
    cleanupCompleted = true;
  } catch (error) {
    failures.push(error instanceof CheckFailed ? error.message : "owned-service-lifecycle");
  }
  timingsMs.total = Math.round(performance.now() - started);
  const passed = !failures.length && cleanupCompleted && Object.keys(checks).length >= 15 && Object.values(checks).every(Boolean);
  return {
    schema: "pc-local-service-outage-v1", passed, localDemoOnly: true,
    expectedAcceptedVotes: 4, acceptedReceipts, stored, tally: { expected, actual }, checks, failures, observations, timingsMs, cleanupCompleted,
    limitations: ["Same host and retained disposable database", "Orderly owned-process stops, not power loss or an in-flight crash",
      "Existing demo simulateDeadline closes the poll", "Unconfirmed local status is not proof of global absence", "No independent recovery or production privacy claim"]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void (async () => {
    if (process.argv.length !== 2) throw new Error("No service target arguments are supported");
    connectProgress();
    const result = await runOutageScenario();
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.passed) process.exitCode = 1;
  })().catch(() => {
    process.stdout.write('{"schema":"pc-local-service-outage-v1","passed":false,"failure":"owned-sandbox-unavailable"}\n');
    process.exitCode = 1;
  });
}
