import assert from "node:assert/strict";
import test from "node:test";
import { audit, makePlan, options, plannedCounts } from "./plan.ts";

test("bounded local scenarios only, no external target or unbounded load", () => {
  for (const args of [["--url","https://example.invalid"], ["--users","601"], ["--users","-1"], ["--users","20.5"],
      ["--seed","1e9"], ["--users"], ["--profile","bad"], ["--users","30","--users","40"]]) {
    assert.throws(() => options(args));
  }
  assert.deepEqual(options(["--users","500","--profile","rush","--seed","0"]), { users: 500, profile: "rush", seed: 0 });
});

test("mixed arrivals and planned ballots are reproducible before any requests", () => {
  const people = makePlan(options([]));
  assert.deepEqual(makePlan(options([])), people);
  assert.notDeepEqual(makePlan(options(["--seed","43"])), people);
  assert.equal(new Set(people.map(p => p.id)).size, 300);
  assert.equal(people.filter(p => p.role === "help").length, 15);
  assert.equal(people.filter(p => p.role === "late").length, 15);
  assert.equal(people.filter(p => p.role === "browse").length, 45);
  assert.equal(plannedCounts(people).reduce((a, b) => a + b), 225);
  assert.ok(people.some(p => p.arriveMs > 0 && p.decideMs > 0 && !p.returning));
  assert.ok(people.some(p => p.returning));
  const rush = makePlan(options(["--profile","rush"]));
  assert.ok(rush.every(p => p.returning && p.arriveMs === 0 && p.role === "vote"));
  assert.equal(plannedCounts(rush).reduce((a, b) => a + b), 300);
});

test("check acceptance set and each count even if headline turnout matches", () => {
  const run = (keys: string[], counts = [1, 0, 1], accepted = ["a", "b"]) =>
    audit(accepted, keys.map(newHash => ({ eventType: "BallotAccepted", newHash })), [1, 0, 1], counts);
  assert.deepEqual(run(["b","a"]), { unique: true, matchingHistory: true, matchingTotals: true });
  assert.equal(run(["a","b"], [0, 1, 1]).matchingTotals, false);
  assert.equal(run(["a","b"], [1, 0, 1, 0]).matchingTotals, false);
  assert.equal(run(["a","b"], undefined, ["a","a"]).unique, false);
  for (const keys of [["a"], ["a","a"], ["b","x"], ["a","b","a"]]) assert.equal(run(keys).matchingHistory, false);
});
