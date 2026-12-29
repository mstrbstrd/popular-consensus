// PostgreSQL integration is deliberately opt-in; ordinary crowd unit checks do
// not initialize a cluster or launch an API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { withSandbox } from "./sandbox";

const require = createRequire(import.meta.url);
const enabled = process.env.RUN_CROWD_SANDBOX_TESTS === "true";

async function stopped(origin: string) {
  let closed = false;
  try { await fetch(`${origin}/health`, { signal: AbortSignal.timeout(1000) }); } catch { closed = true; }
  assert.equal(closed, true);
}

if (process.argv.includes("--sandbox-abort-fixture")) {
  void withSandbox(async (origin, signal) => {
    process.send?.({ type: "ready", origin });
    return await new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("Interrupted fixture")), { once: true }));
  }).then(() => process.send?.({ type: "unexpected" }), () => process.send?.({ type: "cleaned" }))
    .finally(() => { process.disconnect?.(); });
} else {
  test("the optional browser origin must be one exact loopback origin", async () => {
    for (const frontendOrigin of ["https://example.invalid", "http://127.0.0.1:9000/path", "http://127.0.0.1:0",
      "http://127.0.0.1:98765", "http://127.0.0.1:8000,http://127.0.0.1:9000"]) {
      await assert.rejects(withSandbox(async () => undefined, { frontendOrigin }), /disposable crowd sandbox/);
    }
  });

  test("sandbox refuses a missing configured binary without using a database URL", async () => {
    const previous = process.env.CROWD_PG_BIN;
    process.env.CROWD_PG_BIN = "/dev/null/not-a-postgres-bin";
    try { await assert.rejects(withSandbox(async () => undefined), /disposable crowd sandbox/); }
    finally { if (previous === undefined) delete process.env.CROWD_PG_BIN; else process.env.CROWD_PG_BIN = previous; }
  });

  test("isolated health, aggregate reset and teardown", { skip: !enabled, timeout: 120_000 }, async () => {
    let origin = "";
    await withSandbox(async (value, signal) => {
      origin = value;
      const health = await fetch(`${value}/health`, { signal });
      assert.deepEqual(await health.json(), { ok: true, devMode: true, demoMode: true });
      const blocked = await fetch(`${value}/dev/reset`, { method: "POST", signal });
      assert.equal(blocked.status, 403);
      const first = await (await fetch(`${value}/__crowd`, { signal })).json() as { peakRequests: number; peakVotes: number; counts: unknown };
      assert.ok(first.peakRequests >= 1);
      assert.equal(first.peakVotes, 0);
      assert.deepEqual(first.counts, { ballots: 0, ballotAcceptedEvents: 0, participationReceipts: 0 });
      const next = await (await fetch(`${value}/__crowd`, { signal })).json() as { peakRequests: number; peakVotes: number };
      assert.equal(next.peakRequests, 0);
      assert.equal(next.peakVotes, 0);
    });
    await stopped(origin);
  });

  test("callback failures still tear down the owned API", { skip: !enabled, timeout: 120_000 }, async () => {
    let origin = "";
    await assert.rejects(withSandbox(async value => { origin = value; throw new Error("Synthetic callback failure"); }), /Synthetic callback failure/);
    await stopped(origin);
  });

  test("owned restart controls retain the API address and disposable database state", { skip: !enabled, timeout: 120_000 }, async () => {
    let retained: Parameters<Parameters<typeof withSandbox>[0]>[2] | undefined;
    await withSandbox(async (origin, signal, controls) => {
      retained = controls;
      await controls.stopApi();
      await stopped(origin);
      assert.equal(await controls.startApi(), origin);
      await controls.stopDatabase();
      const down = await fetch(`${origin}/__crowd`, { signal });
      assert.equal(down.status, 503);
      await controls.startDatabase();
      let observed = false;
      for (let index = 0; index < 30; index++) {
        const up = await fetch(`${origin}/__crowd`, { signal });
        if (up.ok) {
          assert.deepEqual((await up.json() as { counts: unknown }).counts, { ballots: 0, ballotAcceptedEvents: 0, participationReceipts: 0 });
          observed = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(observed, true);
    });
    await assert.rejects(retained!.startApi(), /closed/);
    await assert.rejects(retained!.startDatabase(), /closed/);
  });

  test("SIGTERM aborts the callback signal and completes owned teardown", { skip: !enabled, timeout: 120_000 }, async () => {
    const child = fork(fileURLToPath(import.meta.url), ["--sandbox-abort-fixture"], {
      execArgv: ["--import", require.resolve("tsx")], stdio: ["ignore", "ignore", "ignore", "ipc"]
    });
    let origin = "", cleaned = false;
    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Abort fixture timed out")); }, 90_000);
      child.on("message", raw => {
        const message = raw as { type?: string; origin?: string };
        if (message.type === "ready" && typeof message.origin === "string") { origin = message.origin; child.kill("SIGTERM"); }
        if (message.type === "cleaned") cleaned = true;
      });
      child.once("error", () => { clearTimeout(timer); reject(new Error("Abort fixture unavailable")); });
      child.once("exit", () => { clearTimeout(timer); resolve(); });
    });
    try { await done; assert.equal(cleaned, true); assert.ok(origin.startsWith("http://127.0.0.1:")); await stopped(origin); }
    finally { if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM"); }
  });
}
