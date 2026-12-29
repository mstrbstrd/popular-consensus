import { setTimeout as pause } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import { check, CheckFailed, latency, measure, timeoutMs } from "./metrics.ts";
import { audit, makePlan, options, plannedCounts, type Config, type Person } from "./plan.ts";
import { checkClosed, enroll, visit } from "./participants.ts";
import { openPoll, closeAndCount, countsFromResult } from "./poll.ts";
import { withSandbox } from "./sandbox.ts";
import { connectProgress, progress } from "./progress.ts";
import { drive, schedule, sustainedOptions, windows, type Sustained } from "./sustained.ts";

const usage = "pnpm simulate:crowd [--profile mixed|rush --users 20..600 | --profile sustained --rate 5..40 --seconds 15..300 (steps of 15)] [--seed 0..4294967295]";
async function simulate(origin: string, config: Config | Sustained, signal: AbortSignal) {
  const people = config.profile === "sustained" ? schedule(config) : makePlan(config);
  const timeline = config.profile === "sustained" ? windows(config) : undefined;
  const expected = plannedCounts(people);
  const roles = (role: Person["role"]) => people.filter(p => p.role === role);
  const voters = roles("vote");
  const intended = {
    vote: voters.length, browse: roles("browse").length, help: roles("help").length, late: roles("late").length,
    double: voters.filter(p => p.action === "double").length, retry: voters.filter(p => p.action === "retry").length,
    change: voters.filter(p => p.action === "change").length
  };
  const failures: Record<string, number> = {};
  const fail = (e: unknown) => {
    const code = e instanceof CheckFailed ? e.message : "unexpected";
    failures[code] = (failures[code] ?? 0) + 1;
  };
  const passes = new Map<number, Awaited<ReturnType<typeof enroll>>>();
  const receipts = new Map<number, NonNullable<Awaited<ReturnType<typeof visit>>>>();
  const phases: Record<string, ReturnType<ReturnType<typeof measure>["report"]>> = {};
  const checks: Record<string, boolean> = {};
  let completed = 0, peakSessions = 0, active = 0;
  let server: { peakRequests: number; peakVotes: number } | undefined;
  let stored: { ballots: number; ballotAcceptedEvents: number; participationReceipts: number } | undefined;
  let actual: number[] = [];
  const durations: number[] = [];
  const lag: number[] = [];
  const setup = measure(origin, signal);
  let current = setup, phase = "setup";
  let arrivals = 0, votes = 0, requests = 0, second = 0;
  const snapshot = () => ({
    finished: completed, total: people.length, active, peak: peakSessions,
    accepted: receipts.size, arrivals, second, votes, requests
  });
  try {
    console.error("Opening a fictional poll and preparing returning voters…");
    progress("poll", snapshot());
    const poll = await openPoll(setup.request);
    const returning = people.filter(p => p.returning && (p.role === "vote" || p.role === "late"));
    progress("passes", snapshot());
    // Limit fixture creation only. Never throttle the measured participants behind this queue.
    for (let i = 0; i < returning.length; i += 10) {
      await Promise.all(returning.slice(i, i + 10).map(async p => {
        try { passes.set(p.id, await enroll(setup.request, poll, p)); } catch (e) { fail(e); }
      }));
      check(!Object.keys(failures).length, "enrollment");
    }
    phases.setup = setup.report();
    const probe = measure(origin, signal).request;
    await probe("reset", "/__crowd");
    console.error("Starting " + config.users + " " + config.profile + " sessions…");
    phase = "participants";
    current = measure(origin, signal, timeline?.observe);
    const scheduled = current.started;
    // Count starts only in this phase. "vote" is each participant's first
    // attempt. Deliberate retries and status checks count only as requests.
    const call = current.request;
    const participantCall: typeof call = process.connected ? (...args) => {
      requests++;
      if (args[0] === "vote") votes++;
      return call(...args);
    } : call;
    const runOne = async (person: Person) => {
      const start = performance.now();
      arrivals++;
      lag.push(Math.max(0, start - scheduled - person.arriveMs));
      peakSessions = Math.max(peakSessions, ++active);
      timeline?.arrive(start - scheduled, active);
      try {
        const receipt = await visit(participantCall, poll, person, passes, signal);
        if (receipt) receipts.set(person.id, receipt);
        completed++;
      } catch (e) { fail(e); }
      finally {
        active--;
        durations.push(performance.now() - start);
      }
    };
    const sample = () => {
      second = Math.floor((performance.now() - scheduled) / 1000);
      progress(arrivals < people.length ? "visiting" : "draining", snapshot());
    };
    const timer = process.connected ? setInterval(sample, 300).unref() : undefined;
    try {
      sample();
      if (timeline) {
        const skipped = await drive(people, scheduled, signal, runOne);
        if (skipped) failures.skipped = skipped;
      } else {
        await Promise.all(people.map(async person => {
          if (person.arriveMs) await pause(Math.max(0, scheduled + person.arriveMs - performance.now()), undefined, { signal });
          await runOne(person);
        }));
      }
    } finally { clearInterval(timer); }
    phases.participants = current.report();
    sample();
    const { peakRequests, peakVotes, counts: before } = await probe("peaks", "/__crowd");
    check(Number.isInteger(peakRequests) && Number.isInteger(peakVotes) && peakRequests >= peakVotes && peakVotes > 0, "observation");
    server = { peakRequests, peakVotes };
    checks.distinctPasses = passes.size === intended.vote + intended.late &&
      new Set([...passes.values()].map(p => p.credentialId)).size === passes.size;
    checks.distinctVoters = new Set([...receipts.values()].map(r => r.nullifier)).size === voters.length;
    console.error("Checking closure, totals and acceptance history…");
    phase = "verification";
    progress("closing", snapshot());
    current = measure(origin, signal);
    actual = await closeAndCount(current.request, poll);
    progress("history", snapshot());
    const verifyOne = async (person: Person) => {
      try {
        const pass = passes.get(person.id);
        if (pass && (person.role === "late" || person.action === "retry")) {
          await checkClosed(current.request, poll, person, pass, receipts.get(person.id));
        }
        if (person.revisit) {
          const result = await current.request("revisit", "/polls/" + poll.pollId + "/results");
          check(isDeepStrictEqual(countsFromResult(result, poll), expected), "revisit-totals");
        }
      } catch (e) { fail(e); }
    };
    // Checking a multi-minute run should not create a new multi-thousand-request burst.
    const groupSize = timeline ? 40 : people.length;
    for (let i = 0; i < people.length; i += groupSize) {
      await Promise.all(people.slice(i, i + groupSize).map(verifyOne));
    }
    const { events } = await current.request("history", "/questions/" + poll.questionId + "/history");
    const { counts } = await probe("final", "/__crowd");
    const { ballots, ballotAcceptedEvents, participationReceipts } = counts;
    stored = { ballots, ballotAcceptedEvents, participationReceipts };
    checks.storedOnce = ballots === voters.length && ballotAcceptedEvents === voters.length &&
      participationReceipts === 0 && isDeepStrictEqual(before, stored);
    Object.assign(checks, audit([...receipts.values()].map(r => r.ballotCommitment), events, expected, actual));
    checks.allSessions = completed === people.length;
    checks.noUnexpectedRequests = [phases.setup, phases.participants, current.report()].every(p => !p.unexpected);
  } catch (e) { fail(e); }
  phases[phase] ??= current.report();
  const correct = !Object.keys(failures).length && !!checks.allSessions && Object.values(checks).every(Boolean);
  const traffic = timeline?.report();
  const minimumOverlap = Math.min(200, config.profile === "sustained" ? config.rate * 5 : Math.ceil(config.users * 2 / 3));
  const overlapReached = !!server && server.peakRequests > 1 &&
    (config.profile === "rush" ? server.peakVotes : peakSessions) >= minimumOverlap;
  // Diagnostic targets for local runs. Keep latency separate from vote integrity.
  const slow = Object.entries(phases.participants?.operations ?? {}).filter(([label, { ms }]) =>
    ms.p99 > 5000 || ms.p95 > (["feed", "detail", "discussion", "status", "helpStatus"].includes(label) ? 1000 : 2000)
  ).map(([label]) => label);
  progress("cleanup", snapshot());
  return {
    schema: "pc-local-crowd-v1", passed: correct && overlapReached && (traffic?.sustained ?? true),
    correct, config, timeoutMs, intended, traffic,
    minimumOverlap, overlapReached, slow,
    localDemoOnly: true, completed, peakSessions, sessionMs: durations.length ? latency(durations) : null,
    arrivalLagMs: lag.length ? latency(lag) : null, server, stored,
    tally: { options: ["support", "oppose", "abstain"], expected, actual, verifiedReceipts: receipts.size },
    checks, failures, phases
  };
}

async function main() {
  let config: Config | Sustained;
  const args = process.argv.slice(2);
  try { config = args.includes("sustained") ? sustainedOptions(args) : options(args); }
  catch { console.error(usage); process.exitCode = 2; return; }
  connectProgress();
  progress("starting", { finished: 0, total: config.users, accepted: 0 });
  const report = await withSandbox((origin, signal) => simulate(origin, config, signal));
  const { server, tally, phases, completed } = report;
  console.error(report.passed ? "Crowd checks passed." : "Crowd checks failed.");
  if (report.traffic) console.error("Sustained coverage across all 15-second intervals · " + report.traffic.sustained);
  console.error(`${completed}/${config.users} sessions completed. Peak active sessions ${report.peakSessions}.`);
  if (server) console.error(`Peak overlapping API requests ${server.peakRequests}, including a peak of ${server.peakVotes} vote requests.`);
  console.error(`Expected votes [${tally.expected.join(", ")}]. Counted [${tally.actual.join(", ")}].`);
  const ms = phases.participants?.operations.vote?.ms;
  if (ms) console.error(`Vote round trips in ms · median ${ms.p50} · p95 ${ms.p95} · p99 ${ms.p99}.`);
  if (report.slow.length) console.error("Above local timing targets · " + report.slow.join(", "));
  if (!report.passed) console.error({ failures: report.failures, checks: report.checks, overlapReached: report.overlapReached });
  if (!process.stdout.isTTY) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (!report.passed) process.exitCode = 1;
}

main().catch(() => {
  console.error("Local crowd sandbox failed. Check the PostgreSQL tools, Prisma client and loopback access.");
  process.exitCode = 1;
});
