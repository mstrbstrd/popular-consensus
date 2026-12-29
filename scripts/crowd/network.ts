// Real loopback interruption only. Never fabricates an API result or publishes
// a prepared request, credential, receipt, socket error or private response.
import http from "node:http";
import type { Socket } from "node:net";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { check, CheckFailed, measure } from "./metrics.ts";
import { audit, makePlan } from "./plan.ts";
import { enroll } from "./participants.ts";
import { closeAndCount, openPoll, type Poll } from "./poll.ts";
import { withSandbox } from "./sandbox.ts";
import { connectProgress, steps } from "./progress.ts";

const baseline = "6594af1cf5a45f9053cedf640991b7ab96e5639c";
const modes = ["cutBeforeDelivery", "cutAfterCommit", "timeoutAfterCommit"] as const;
type Mode = typeof modes[number];
type Outcome = {
  name: Mode; clientOutcome: "Disconnected" | "TimedOut"; clientReceivedReply: boolean;
  sourceVoteRequests: number; commitConfirmedBeforeLoss: boolean;
};
export type NetworkCase = Outcome & {
  statusBeforeRetry: "AcceptedHere" | "Unconfirmed"; exactRetryReplayed: boolean;
  countInclusion: "Unconfirmed"; acceptedOnce: boolean;
};

/** Only builds fixed own-sandbox routes. The CLI accepts no target or proxy URL. */
export function networkTarget(origin: string, pollId: string) {
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "network-local-origin");
  const target = new URL(origin);
  check(target.origin === origin && Number(target.port) > 0 && Number(target.port) <= 65535, "network-local-port");
  check(/^[A-Za-z0-9_-]{1,128}$/.test(pollId), "network-poll-reference");
  return { origin, vote: `/polls/${pollId}/vote`, status: `/polls/${pollId}/submission-status` };
}

export function networkOutcomesMatch(cases: readonly NetworkCase[]) {
  return cases.length === modes.length && modes.every((mode, index) => {
    const value = cases[index];
    const before = mode === "cutBeforeDelivery";
    return value?.name === mode && value.clientOutcome === (mode === "timeoutAfterCommit" ? "TimedOut" : "Disconnected")
      && value.clientReceivedReply === false && value.sourceVoteRequests === (before ? 0 : 1)
      && value.commitConfirmedBeforeLoss === !before
      && value.statusBeforeRetry === (before ? "Unconfirmed" : "AcceptedHere")
      && value.exactRetryReplayed === !before && value.countInclusion === "Unconfirmed" && value.acceptedOnce === true;
  });
}

type Vote = { credentialId: string; credentialSecret: string; requestId: string; response: { type: "single_choice"; choice: string } };

async function interruptedVote(origin: string, poll: Poll, body: Vote, mode: Mode, stop: AbortSignal): Promise<Outcome> {
  stop.throwIfAborted();
  const target = networkTarget(origin, poll.pollId);
  const encoded = JSON.stringify(body);
  check(Buffer.byteLength(encoded) <= 4096, "network-bounded-vote");
  const statusBody = JSON.stringify({ credentialId: body.credentialId, credentialSecret: body.credentialSecret, requestId: body.requestId });
  const sockets = new Set<Socket>();
  const life = new AbortController();
  const sourceSignal = AbortSignal.any([stop, life.signal, AbortSignal.timeout(10_000)]);
  let finish!: () => void;
  const finished = new Promise<void>(resolve => { finish = resolve; });
  let used = false, failed = false, sourceVoteRequests = 0;
  let committedAt: number | undefined;
  const server = http.createServer((request, response) => {
    // This is not a forwarding API. Only one exact, preconfigured request may
    // reach one fixed vote route on the freshly created owned sandbox.
    if (used || request.method !== "POST" || request.url !== "/cut") { request.socket.destroy(); return; }
    used = true;
    void (async () => {
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of request) {
        const bytes = Buffer.from(chunk);
        length += bytes.length;
        check(length <= 4096, "network-bounded-client-body");
        chunks.push(bytes);
      }
      const incoming = Buffer.concat(chunks);
      const matching = incoming.toString("utf8") === encoded;
      incoming.fill(0); for (const chunk of chunks) chunk.fill(0);
      check(matching, "network-fixed-client-body");
      if (mode === "cutBeforeDelivery") {
        request.socket.destroy(); finish(); return;
      }
      await new Promise<void>((resolve, reject) => {
        sourceVoteRequests++;
        const upstream = http.request(origin + target.vote, {
          method: "POST", signal: sourceSignal,
          headers: { "content-type": "application/json", "content-length": Buffer.byteLength(encoded) }
        }, source => {
          // A real response is consumed but never forwarded. The independent
          // status read below confirms the same request committed before loss.
          const accepted = source.statusCode === 200;
          source.on("error", () => reject(new CheckFailed("network-upstream-read")));
          source.once("end", () => accepted ? resolve() : reject(new CheckFailed("network-upstream-not-accepted")));
          source.resume();
        });
        upstream.on("error", () => reject(new CheckFailed("network-upstream-unavailable")));
        upstream.end(encoded);
      });
      const checked = await fetch(origin + target.status, {
        method: "POST", signal: sourceSignal, redirect: "error",
        headers: { "content-type": "application/json" }, body: statusBody
      });
      check(checked.status === 200 && checked.headers.get("cache-control")?.includes("no-store"), "network-commit-status-response");
      const status = await checked.json() as { submission?: { status?: string; countInclusion?: string } };
      check(status.submission?.status === "AcceptedHere" && status.submission.countInclusion === "Unconfirmed", "network-confirmed-commit");
      committedAt = performance.now();
      if (mode === "cutAfterCommit") {
        request.socket.destroy(); finish(); return;
      }
      // No headers or body are written downstream. The real client's deadline,
      // rather than a fabricated timeout response, must end this interaction.
      if (request.socket.destroyed) finish();
      else request.socket.once("close", finish);
      void response;
    })().catch(() => { failed = true; request.socket.destroy(); finish(); });
  });
  server.on("connection", socket => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); });
  server.on("clientError", (_error, socket) => { failed = true; socket.destroy(); finish(); });
  const abort = () => { failed = true; life.abort(); for (const socket of sockets) socket.destroy(); finish(); };
  stop.addEventListener("abort", abort, { once: true });
  const watchdog = setTimeout(abort, 15_000);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", () => reject(new CheckFailed("network-listener-unavailable")));
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    check(address && typeof address !== "string", "network-listener-address");
    const deadline = AbortSignal.timeout(3000);
    let clientReceivedReply = false, lossAt: number | undefined;
    try {
      const reply = await fetch(`http://127.0.0.1:${address.port}/cut`, {
        method: "POST", headers: { "content-type": "application/json" }, body: encoded,
        redirect: "error", signal: AbortSignal.any([stop, deadline])
      });
      clientReceivedReply = true;
      await reply.body?.cancel();
    } catch { lossAt = performance.now(); }
    await finished;
    stop.throwIfAborted();
    check(!failed && used && lossAt !== undefined && !clientReceivedReply, "network-real-interruption");
    return {
      name: mode, clientOutcome: deadline.aborted ? "TimedOut" : "Disconnected", clientReceivedReply,
      sourceVoteRequests, commitConfirmedBeforeLoss: committedAt !== undefined && committedAt <= lossAt
    };
  } finally {
    clearTimeout(watchdog); stop.removeEventListener("abort", abort); life.abort();
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

function accepted(body: any, poll: Poll, replayed: boolean) {
  check(body?.replayed === replayed && body.submission?.status === "AcceptedHere" && body.submission.countInclusion === "Unconfirmed"
    && body.ballot?.pollId === poll.pollId && body.ballot.questionId === poll.questionId
    && typeof body.ballot.ballotCommitment === "string" && body.ballot.ballotCommitment, "network-acceptance");
  return body.ballot.ballotCommitment as string;
}

export async function runNetworkRehearsal() {
  const step = steps(5);
  step("starting", 0, 0);
  return withSandbox(async (origin, signal) => {
    step("poll", 0, 0);
    const measured = measure(origin, signal);
    const call = measured.request;
    const poll = await openPoll(call);
    const people = makePlan({ users: 20, profile: "rush", seed: 42 }).slice(0, 4);
    const passes = await Promise.all(people.map(person => enroll(call, poll, person)));
    const cases: NetworkCase[] = [];
    const commitments: string[] = [];
    const commands: Vote[] = [];
    const effects = async () => (await call("stored", "/__crowd")).counts as { ballots: number; ballotAcceptedEvents: number; participationReceipts: number };
    const initial = await effects();
    check(isDeepStrictEqual(initial, { ballots: 0, ballotAcceptedEvents: 0, participationReceipts: 0 }), "network-empty-fixture");
    for (const [index, mode] of modes.entries()) {
      step(mode === "cutBeforeDelivery" ? "beforeDelivery" : mode === "cutAfterCommit" ? "afterCommit" : "timeout",
        1 + cases.length, commitments.length);
      const pass = passes[index];
      const command: Vote = { ...pass, response: { type: "single_choice", choice: poll.choices[index] } };
      commands.push(command);
      const cut = await interruptedVote(origin, poll, command, mode, signal);
      step("retry", 1 + cases.length, commitments.length);
      // The user's first recovery action is a real permitted status check, never
      // an assumption that a disconnected request failed or an automatic re-vote.
      const checked = await call("statusFirst", `/polls/${poll.pollId}/submission-status`, pass);
      const expectedStatus = index === 0 ? "Unconfirmed" : "AcceptedHere";
      check(checked.submission?.status === expectedStatus && checked.submission.countInclusion === "Unconfirmed", "network-status-first");
      const before = await effects();
      const expectedBefore = index === 0 ? 0 : index + 1;
      check(before.ballots === expectedBefore && before.ballotAcceptedEvents === expectedBefore, "network-cut-effects");
      const retried = await call("exactRetry", `/polls/${poll.pollId}/vote`, command);
      const commitment = accepted(retried, poll, index !== 0);
      commitments.push(commitment);
      const again = await call("repeatRetry", `/polls/${poll.pollId}/vote`, command);
      check(accepted(again, poll, true) === commitment, "network-stable-receipt");
      const changed = await call("changed", `/polls/${poll.pollId}/vote`, {
        ...command, response: { type: "single_choice", choice: poll.choices[(index + 1) % 3] }
      }, true);
      check(changed.error?.includes("different terms"), "network-changed-refusal");
      const after = await effects();
      const acceptedOnce = after.ballots === index + 1 && after.ballotAcceptedEvents === index + 1 && after.participationReceipts === 0;
      check(acceptedOnce, "network-one-effective-acceptance");
      cases.push({ ...cut, statusBeforeRetry: expectedStatus, exactRetryReplayed: retried.replayed,
        countInclusion: "Unconfirmed", acceptedOnce });
    }
    step("closing", 4, commitments.length);
    const counts = await closeAndCount(call, poll);
    for (const [index, command] of commands.entries()) {
      const reply = await call("closedExactRetry", `/polls/${poll.pollId}/vote`, command);
      check(accepted(reply, poll, true) === commitments[index], "network-closed-stable-receipt");
    }
    const late = await call("late", `/polls/${poll.pollId}/vote`, {
      ...passes[3], response: { type: "single_choice", choice: poll.choices[0] }
    }, true);
    check(late.error === "Voting is not open", "network-late-refusal");
    const lateStatus = await call("lateStatus", `/polls/${poll.pollId}/submission-status`, passes[3]);
    check(lateStatus.submission?.status === "Unconfirmed" && lateStatus.submission.countInclusion === "Unconfirmed", "network-late-status");
    const stored = await effects();
    step("history", 4, commitments.length);
    const { events } = await call("history", `/questions/${poll.questionId}/history`);
    const checks = {
      ...audit(commitments, events, [1, 1, 1], counts), interruptions: networkOutcomesMatch(cases),
      storedOnce: isDeepStrictEqual(stored, { ballots: 3, ballotAcceptedEvents: 3, participationReceipts: 0 }),
      lateRefused: true, changedRefused: true, closedExactRetries: true, noFalseInclusion: true,
      noUnexpectedRequests: measured.report().unexpected === 0
    };
    step("cleanup", 5, commitments.length);
    return { schema: "pc-local-network-v1", baseline, localLoopbackOnly: true,
      passed: Object.values(checks).every(Boolean), cases, stored, tally: { expected: [1, 1, 1], actual: counts }, checks,
      serviceDowntimeSimulated: false, productionReliabilityEstablished: false, requests: measured.report() };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 2) {
    process.stdout.write(JSON.stringify({ schema: "pc-local-network-v1", passed: false, failure: "NoTargetArgumentsAccepted" }) + "\n");
    process.exitCode = 2;
  } else {
    connectProgress();
    void runNetworkRehearsal().then(report => {
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      if (!report.passed) process.exitCode = 1;
    }).catch(error => {
      const failure = error instanceof CheckFailed ? error.message : "SandboxOrInterruptionUnavailable";
      process.stdout.write(JSON.stringify({ schema: "pc-local-network-v1", baseline, passed: false, failure, localLoopbackOnly: true }) + "\n");
      process.exitCode = 1;
    });
  }
}
