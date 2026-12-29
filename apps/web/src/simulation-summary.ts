import type { Progress, Scenario } from "./simulation-types";

export type Result = {
  counts: number[];
  rows: [string, string][];
  checks: string[];
};

export type Replay = {
  duration: number;
  frames: (Progress & { ms: number })[];
  result: Result;
};

export const numberOf = (count: number) => count.toLocaleString("en-US");

type Totals = { tally: { actual: number[]; expected: number[] }; stored: { ballots: number; ballotAcceptedEvents: number } };
type Crowd = Totals & {
  intended: { vote: number; retry: number; double: number; change: number; late: number };
  peakSessions: number;
  server: { peakRequests: number };
  completed: number;
  config: { users: number };
  phases: { participants: { operations: { vote: { ms: { p95: number } } } } };
};
type Journey = {
  viewport: "desktop" | "phone";
  confirmation: "normal" | "lost" | "malformed";
  phase: "baseline" | "pressure";
  timingsMs: { ballotSettled: number; statusChecked: number };
};
type Browser = {
  visits: Journey[];
  pressure: { client: { attempts: number } };
  correctness: { expectedCounts: number[]; actualCounts: number[] };
};

// The same presentation is used for the opt-in local runner and recorded
// fixtures. Only aggregated, checked values from a completed run go here.
export function summarize(scenario: Scenario, report: object): Result {
  const rows: Result["rows"] = [];
  const checks: string[] = [];
  const browser = report as Browser;
  const totals = report as Totals;
  const [counts, expected] = scenario === "browser"
    ? [browser.correctness.actualCounts, browser.correctness.expectedCounts]
    : [totals.tally.actual, totals.tally.expected];
  const sum = counts.reduce((a, b) => a + b, 0);
  if (counts.length !== 3 || expected.length !== 3 || counts.some((n, i) => !Number.isSafeInteger(n) || n < 0 || n !== expected[i])
      || (scenario !== "browser" && (totals.stored.ballots !== sum || totals.stored.ballotAcceptedEvents !== sum))) {
    throw new Error("Unverified count");
  }
  if (scenario === "browser") {
    for (const visit of browser.visits) {
      const label = visit.viewport === "desktop" ? "Desktop" : "Phone width";
      const test = visit.phase === "baseline" ? "baseline" : visit.confirmation === "normal" ? "with readers"
        : visit.confirmation === "lost" ? "lost reply" : "incomplete reply";
      const time = visit.confirmation === "normal" ? visit.timingsMs.ballotSettled : visit.timingsMs.statusChecked;
      rows.push([label + " · " + test, time + " ms " + (visit.confirmation === "normal" ? "to confirm" : "to recover")]);
    }
    checks.push(numberOf(browser.pressure.client.attempts) + " background feed requests completed.",
      "Both interrupted replies were resolved by checking, without a second vote.");
  } else if (scenario === "recovery") {
    const r = report as { beforeStop: { accepted: number }; whileDown: { transportFailures: number };
      openRetry: { replayed: number; newlyAccepted: number }; afterClose: { lateRefused: number }; recoveryPeakVotes: number };
    rows.push(["Before the outage", r.beforeStop.accepted + " accepted"], ["While offline", r.whileDown.transportFailures + " interrupted"],
      ["After restart", r.openRetry.newlyAccepted + " new votes"], ["Original receipts", r.openRetry.replayed + " preserved"],
      ["After closing", r.afterClose.lateRefused + " refused"]);
    checks.push(r.recoveryPeakVotes + " vote requests overlapped during recovery.", "No late first delivery changed the count.");
  } else if (scenario === "network") {
    const r = report as { cases: { exactRetryReplayed: boolean }[] };
    r.cases.forEach((item, i) => rows.push([["Before delivery", "Lost reply", "Timed out"][i],
      item.exactRetryReplayed ? "Recovered original" : "Accepted on retry"]));
    checks.push("Each interruption left one ballot.", "Changing the answer on retry was refused.");
  } else if (scenario === "outage") {
    const r = report as { timingsMs: { apiRestart: number; databaseRestart: number; databaseReconnect: number } };
    rows.push(["API restart", r.timingsMs.apiRestart + " ms"], ["Database restart", r.timingsMs.databaseRestart + " ms"],
      ["Database reconnect", r.timingsMs.databaseReconnect + " ms"]);
    checks.push("The server reported uncertainty during the database outage.", "Earlier receipts still matched after both restarts.");
  } else {
    const r = report as Crowd;
    const i = r.intended;
    rows.push(["Completed visits", numberOf(r.completed) + " / " + numberOf(r.config.users)],
      ["Peak active visits", numberOf(r.peakSessions)], ["Peak API requests", numberOf(r.server.peakRequests)],
      ["Vote response · p95", r.phases.participants.operations.vote.ms.p95 + " ms"]);
    checks.push(numberOf(i.double + 2 * i.retry) + " repeat deliveries preserved the original votes.",
      numberOf(i.change) + " changed submissions" + (i.late ? " and " + numberOf(i.late) + " late first votes" : "") + " were refused.");
  }
  checks.push(numberOf(sum) + " ballots matched the planned totals and acceptance history.");
  return { counts, rows, checks };
}
