import test from "node:test";
import assert from "node:assert/strict";
import { drive, schedule, sustainedOptions, windows } from "./sustained.ts";
import { plannedCounts } from "./plan.ts";

test("sustained schedules bound the work and accept no service target", () => {
  for (const args of [["--rate","41"], ["--rate","4"], ["--seconds","10"], ["--seconds","17"],
    ["--seconds","315"], ["--seed","-1"], ["--rate","10","--rate","10"], ["--users","600"], ["--url","http://localhost"]]) {
    assert.throws(() => sustainedOptions(["--profile","sustained",...args]));
  }
  const options = sustainedOptions(["--profile","sustained"]);
  assert.equal(options.users, 5400);
  const people = schedule(options);
  assert.equal(new Set(people.map(p => p.id)).size, 5400);
  assert.equal(plannedCounts(people).reduce((a,b) => a + b), 4050);
  assert.deepEqual(people, schedule(options));
  people.forEach((person, i) => assert.equal(Math.floor(person.arriveMs / 1000), Math.floor(i / 30)));
});

test("failed visits remain visible after they leave the active set", async () => {
  const people = schedule(sustainedOptions(["--profile","sustained","--rate","5","--seconds","15"])).slice(0, 2);
  let started = 0;
  await assert.rejects(drive(people, performance.now(), new AbortController().signal, async () => {
    if (++started === 1) throw new Error("visit failed");
  }), /visit failed/);
  assert.equal(started, 2);
});

test("empty windows, skipped arrivals and traffic compressed into one burst cannot pass", () => {
  const plan = sustainedOptions(["--profile","sustained","--seconds","30","--rate","10"]);
  const stream = windows(plan);
  assert.equal(stream.report().sustained, false);
  for (let i = 0; i < plan.users; i++) {
    stream.arrive(0, 1);
    stream.observe("vote", 0, 11, true);
  }
  assert.equal(stream.report().sustained, false);
  const good = windows(plan);
  for (let i = 0; i < plan.users; i++) {
    good.arrive(i * 100, 42);
    good.observe("vote", i * 100, i < 150 ? 12 : 27, true);
  }
  assert.equal(good.report().sustained, true);
  assert.deepEqual(good.report().intervals.map(w => w.voteP95Ms), [12,27]);
  good.observe("vote", 30_005, 33, false);
  assert.equal(good.report().drain.unexpected, 1);
  assert.equal(good.report().sustained, false);
});
