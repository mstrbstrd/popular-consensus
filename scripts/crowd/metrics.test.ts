import assert from "node:assert/strict";
import test from "node:test";
import { latency, measure } from "./metrics.ts";

test("nearest-rank tail timings include the full sample", () => {
  const samples = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.deepEqual(latency(samples), { p50: 50, p95: 95, p99: 99, max: 100 });
  assert.deepEqual(latency([6.9]), { p50: 7, p95: 7, p99: 7, max: 7 });
});

test("the runner never follows redirects or accepts an off-sandbox path", async t => {
  const origin = "http://127.0.0.1:45678";
  assert.throws(() => measure("https://example.invalid"));
  assert.throws(() => measure("http://127.0.0.1:3000@other.invalid"));
  const { request } = measure(origin);
  const stub = t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    return Response.json({ ok: true });
  });
  for (const path of ["https://example.invalid", "//example.invalid/path", "/\\example.invalid"]) {
    await assert.rejects(request("bad", path));
  }
  assert.equal(stub.mock.callCount(), 0);
  await request("ok", "/feed");
  assert.equal(stub.mock.callCount(), 1);
});

test("only planned refusals pass, and even failures leave aggregate-only diagnostics", async t => {
  const { request, report } = measure("http://127.0.0.1:45678");
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "hidden-body" }, { status: 409 }));
  await request("planned", "/private-url", { marker: "hidden-input" }, true);
  await assert.rejects(request("vote", "/private-url"), /http-vote/);
  await assert.rejects(request("change", "/polls/example/vote", {}, true), /cache-change/);
  const summary = report();
  assert.equal(summary.attempts, 3);
  assert.equal(summary.unexpected, 2);
  assert.deepEqual(summary.operations.planned.statuses, { "409": 1 });
  assert.doesNotMatch(JSON.stringify(summary), /private-url|hidden-input|hidden-body/);
});

test("overlapping client calls are measured while the bodies are still pending", async t => {
  const { request, report } = measure("http://127.0.0.1:45678");
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  await Promise.all([request("read", "/feed"), request("read", "/feed")]);
  assert.equal(report().clientPeakRequests, 2);
});
