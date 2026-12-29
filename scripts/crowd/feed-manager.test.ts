import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { FeedManager, feedResponse } from "../../apps/web/src/feed-manager.ts";

const host = "127.0.0.1:3000";
const headers = { host, origin: "http://" + host, "content-type": "application/json", "x-pc-simulation": "1" };
const root = "/local/demo";
const request = (method: string, body?: unknown, query = "", overrides = {}) =>
  new Request("http://" + host + "/api/simulations/feed" + query, {
    method, headers: { ...headers, ...overrides }, body: JSON.stringify(body)
  });

function fixture(timeout?: number) {
  const launches: string[] = [], signals: unknown[] = [];
  const child = new ChildProcess();
  child.kill = signal => { signals.push(signal); return true; };
  const manager = new FeedManager(cwd => { launches.push(cwd); return child; }, timeout);
  const start = () => feedResponse(request("POST", { scenario: "feed" }), manager, root);
  const cancel = (id: string) => feedResponse(request("DELETE", { id }), manager, root);
  const read = () => manager.read(new URLSearchParams())!;
  const send = (input: unknown) => child.emit("message", input);
  const fill = () => {
    for (let topic = 0; topic < 3; topic++) send({ kind: "open", topic });
    for (let person = 0; person < 300; person++) {
      const topic = person % 3;
      send({ kind: "vote", topic, person });
      if (person < 54) send({ kind: "comment", topic, person, line: Math.floor(person / 3) });
    }
  };
  return { manager, child, send, fill, signals, launches, start, cancel, read };
}

test("reading the feed never starts a trial, and only the local preset may launch", async () => {
  const { manager, launches } = fixture();
  const preset = { scenario: "feed" };
  const get = await feedResponse(request("GET"), manager, root);
  assert.deepEqual(await get.json(), { enabled: true, run: null });
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.equal((await feedResponse(request("POST", preset), manager)).status, 403);
  for (const overrides of [{ origin: "" }, { origin: "http://localhost:3000" }, { host: "example.invalid" },
    { "x-pc-simulation": "" }, { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await feedResponse(request("POST", preset, "", overrides), manager, root)).status, 403);
  }
  for (const input of [{ scenario: "mixed" }, { ...preset, users: 100 }, null, { scenario: ["feed"] }]) {
    assert.equal((await feedResponse(request("POST", input), manager, root)).status, 400);
  }
  assert.equal((await feedResponse(request("POST", preset, "?from=1"), manager, root)).status, 400);
  assert.deepEqual(launches, []);
});

test("resuming needs a matching run and offset and emits only sanitized activity", async () => {
  const { manager, send, child, start } = fixture();
  const { run } = await (await start()).json();
  send({ kind: "open", topic: 2 });
  send({ kind: "vote", person: 5, topic: 2, choice: "hidden", ts: 0 });
  send({ kind: "comment", person: 5, topic: 2, line: 0, body: "hidden" });
  const get = async (suffix: string) => (await (await feedResponse(request("GET", undefined, suffix), manager, root)).json()).run;
  const current = await get("");
  assert.deepEqual(current.opened, [2]);
  assert.equal(current.events.length, 2);
  assert.ok(current.events[0].ts >= run.startedAt);
  assert.doesNotMatch(JSON.stringify(current), /hidden/);
  const query = "?id=" + run.id + "&from=";
  assert.deepEqual(await get(query + 1), { ...current, offset: 1, events: current.events.slice(1) });
  assert.deepEqual((await get(query + 2)).events, []);
  for (const suffix of [query + 3, query + "-1", query + "1.5", "?id=stale&from=1", "?from=1"]) {
    assert.deepEqual(await get(suffix), current);
  }
  child.emit("close", 0);
  assert.equal((await get("")).status, "failed");
});

test("only a complete, successful run publishes three aggregate results after worker cleanup", () => {
  for (const mode of ["success", "exit-error", "missing", "duplicate", "bad-count", "fraction"]) {
    const { manager, send, fill, read, child } = fixture();
    manager.start(root);
    fill();
    const counts = [51, 39, 10];
    for (const topic of [1, 0]) send({ kind: "result", topic, counts });
    if (mode !== "missing") send({ kind: "result", topic: mode === "duplicate" ? 1 : 2,
      counts: mode === "bad-count" ? [50, 50, 1] : mode === "fraction" ? [0.5, 99.5, 0] : counts });
    assert.equal(read().counts, undefined);
    child.emit("close", mode === "exit-error" ? 1 : 0);
    assert.equal(read().status, mode === "success" ? "passed" : "failed");
    assert.deepEqual(read().counts, mode === "success" ? [counts, counts, counts] : undefined);
    assert.equal(read().events.length, 354);
  }
});

test("misordered, duplicate, or invalid writes stop the trial without publishing counts", () => {
  for (const bad of [
    { kind: "vote", person: 1, topic: 1 }, { kind: "open", topic: 0 }, { kind: "open", topic: 3 },
    { kind: "vote", person: 0, topic: 0 }, { kind: "vote", person: 300, topic: 0 },
    { kind: "vote", person: 1, topic: 0 }, { kind: "comment", person: 0, topic: 0, line: 1 },
    { kind: "comment", person: 3, topic: 0, line: 0 }, { kind: "comment", person: 3, topic: 0, line: 18 },
    { kind: "result", topic: 0, counts: [50, 40, 10] }
  ]) {
    const { manager, child, send, signals, read } = fixture();
    manager.start(root);
    send({ kind: "open", topic: 0 });
    send({ kind: "vote", person: 0, topic: 0 });
    send({ kind: "comment", person: 0, topic: 0, line: 0 });
    send(bad);
    assert.deepEqual(signals, ["SIGTERM"]);
    child.emit("close", 0);
    assert.equal(read().status, "failed");
    assert.equal(read().events.length, 2);
    assert.equal(read().counts, undefined);
  }
});

test("only the current run can be stopped and the slot remains occupied until close", async () => {
  const { start, cancel, child, signals, launches, read, send } = fixture();
  assert.equal((await start()).status, 202);
  const id = read().id;
  assert.equal((await start()).status, 409);
  assert.equal((await cancel("another run")).status, 409);
  assert.equal((await cancel(id)).status, 202);
  assert.equal((await start()).status, 409);
  assert.deepEqual(launches, [root]);
  assert.deepEqual(signals, ["SIGTERM"]);
  assert.equal(read().status, "stopping");
  send({ kind: "open", topic: 0 });
  assert.deepEqual(read().opened, []);
  child.emit("close", 1);
  assert.equal(read().status, "cancelled");
  assert.equal((await start()).status, 202);
  assert.equal((await cancel(id)).status, 409);
  child.emit("close", 1);
});

test("timeout and launch errors mark the run failed", async () => {
  const { manager, signals, child, read } = fixture(5);
  manager.start(root);
  await pause(25);
  assert.deepEqual(signals, ["SIGTERM"]);
  child.emit("close", 0);
  assert.equal(read().status, "failed");
  const broken = new FeedManager(() => { throw new Error("Unavailable"); });
  broken.start(root);
  assert.equal(broken.read(new URLSearchParams())?.status, "failed");
});
