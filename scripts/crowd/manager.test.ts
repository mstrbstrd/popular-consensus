import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { SimulationManager, simulationResponse } from "../../apps/web/src/simulation-manager.ts";
import { phases } from "../../apps/web/src/simulation-phases.ts";
import { scenarios } from "../../apps/web/src/simulation-types.ts";

const root = "/local/demo";
const host = "127.0.0.1:3000";
const headers = { host, origin: "http://" + host, "content-type": "application/json", "x-pc-simulation": "1" };
const request = (body: unknown, overrides = {}, method = "POST", url = "http://" + host + "/api/simulations") =>
  new Request(url, { method, body: JSON.stringify(body), headers: { ...headers, ...overrides } });

// No subprocess, socket, persistent demo or database involved.
function fixture(timeout?: number) {
  const launched: string[] = [], signals: unknown[] = [];
  const child = new ChildProcess();
  const stdout = new PassThrough();
  Object.defineProperty(child, "stdout", { value: stdout });
  child.kill = signal => { signals.push(signal); return true; };
  const manager = new SimulationManager((cwd, scenario) => {
    assert.equal(cwd, root);
    launched.push(scenario);
    return child;
  }, timeout);
  return { manager, launched, child, signals, stdout };
}

test("runner requires explicit configuration and exact local same-origin JSON mutations", async () => {
  const { manager, launched } = fixture();
  const good = { scenario: "mixed" };
  for (const disabled of [undefined, "", "relative"]) {
    assert.equal((await simulationResponse(request(good), manager, disabled)).status, 403);
  }
  for (const change of [{ origin: "" }, { host: "outside.invalid:3000" }, { origin: "http://localhost:3000" },
    { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "x-pc-simulation": "" }, { "content-type": "text/plain" }]) {
    assert.equal((await simulationResponse(request(good, change), manager, root)).status, 403);
  }
  for (const url of ["http://localhost:3001/api/simulations", "http://outside.invalid:3000/api/simulations"]) {
    assert.equal((await simulationResponse(request(good, {}, "POST", url), manager, root)).status, 403);
  }
  for (const input of [null, [], { scenario: "toString" }, { scenario: "other" }, { ...good, url: "https://example.invalid" },
    { ...good, users: 10 }, { scenario: "a".repeat(200) }]) {
    assert.equal((await simulationResponse(request(input), manager, root)).status, 400);
  }
  assert.deepEqual(launched, []);
});

test("one live slot persists until child closes, and only its exact id can cancel it", async () => {
  const { manager, child, launched, signals } = fixture();
  const start = () => simulationResponse(request({ scenario: "network" }), manager, root);
  const cancel = (id: string) => simulationResponse(request({ id }, {}, "DELETE"), manager, root);
  const poll = () => simulationResponse(request(undefined, {}, "GET"), manager, root);
  const response = await start();
  assert.equal(response.status, 202);
  const { run } = await response.json();
  assert.equal(run.status, "running");
  assert.equal((await start()).status, 409);
  assert.equal((await cancel("prior-run")).status, 409);
  assert.equal((await cancel(run.id)).status, 202);
  assert.equal((await start()).status, 409);
  assert.equal((await (await poll()).json()).run.status, "stopping");
  assert.deepEqual(signals, ["SIGTERM"]);
  assert.deepEqual(launched, ["network"]);
  child.emit("close", 1);
  assert.equal((await (await poll()).json()).run.status, "cancelled");
  assert.equal((await poll()).headers.get("cache-control"), "no-store");
  assert.equal((await start()).status, 202);
  assert.equal((await cancel(run.id)).status, 409);
  child.emit("close", 1);
  assert.equal(manager.run?.status, "failed");
});

test("all seven presets forward bounded numeric progress and only declared phase text", async () => {
  for (const scenario of scenarios) {
    const { manager, child, launched } = fixture();
    const address = "localhost:3001";
    const valid = request({ scenario }, { host: address, origin: "http://" + address }, "POST", "http://" + address + "/api/simulations");
    assert.equal((await simulationResponse(valid, manager, root)).status, 202);
    assert.deepEqual(launched, [scenario]);
    child.emit("message", { type: "progress", phase: phases.poll, total: 7, secret: "private value" });
    child.emit("message", { type: "progress", phase: "private value", total: 8 });
    child.emit("message", { type: "progress", phase: phases.closing, total: -1 });
    assert.deepEqual(manager.run?.progress, { phase: phases.poll, total: 7 });
    for (let i = 0; i < 40; i++) {
      child.emit("message", { type: "progress", phase: i % 2 ? phases.retry : phases.visiting, finished: i });
    }
    if (["mixed", "rush", "sustained"].includes(scenario)) assert.equal(manager.run?.events, undefined);
    else assert.equal(manager.run?.events?.length, 32);
    assert.doesNotMatch(JSON.stringify(manager.run), /private value/);
    child.emit("close", 1);
  }
});

test("only a successful matching aggregate is displayed, never child diagnostics", () => {
  const report = {
    schema: "pc-local-crowd-v1", localDemoOnly: true, passed: true, config: { profile: "mixed" },
    tally: { actual: [1, 0, 0] }, stored: { ballots: 1 }, checks: { matchingHistory: true, matchingTotals: true }
  };
  for (const [code, data] of [[1, report], [0, "private diagnostic"], [0, { ...report, passed: false }],
    [0, { ...report, config: { profile: "rush" } }], [0, { ...report, account: { credentialSecret: "private value" } }]] as const) {
    const { manager, stdout, child } = fixture();
    manager.start(root, "mixed");
    stdout.write(JSON.stringify(data));
    child.emit("close", code);
    assert.equal(manager.run?.status, "failed");
    assert.equal(manager.run?.report, undefined);
  }
  const { manager, stdout, child } = fixture();
  manager.start(root, "mixed");
  stdout.write(JSON.stringify(report));
  child.emit("close", 0);
  assert.equal(manager.run?.status, "passed");
  assert.deepEqual(manager.run?.report, report);
});

test("timeout initiates graceful cleanup and cannot appear to have passed", async () => {
  const { manager, child, signals } = fixture(5);
  manager.start(root, "sustained");
  await pause(25);
  assert.deepEqual(signals, ["SIGTERM"]);
  assert.equal(manager.run?.status, "stopping");
  child.emit("close", 0);
  assert.equal(manager.run?.status, "failed");
});
