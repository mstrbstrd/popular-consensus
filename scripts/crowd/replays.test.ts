import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { phases } from "../../apps/web/src/simulation-phases.ts";
import type { Replay } from "../../apps/web/src/simulation-summary.ts";
import { scenarios, type Scenario } from "../../apps/web/src/simulation-types.ts";

const file = new URL("../../apps/web/src/simulation-replays.json", import.meta.url);
const replays = JSON.parse(readFileSync(file, "utf8")) as Record<Scenario, Replay>;
const labels = new Set<string>(Object.values(phases));
const metrics = new Set(["ms", "finished", "total", "accepted", "active", "peak", "arrivals", "requests", "second", "votes"]);
const totals = { mixed: 300, rush: 500, sustained: 10_500, network: 5, outage: 6, recovery: 6, browser: 8 };
const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;

test("every simulation has a recorded replay", () => {
  assert.deepEqual(Object.keys(replays).sort(), [...scenarios].sort());
});

for (const scenario of scenarios) {
  test(`${scenario} replay has ordered aggregate frames and a matching final tally`, () => {
    const { duration, frames, result } = replays[scenario];
    assert.ok(count(duration) && duration > 0 && frames.length > 1);
    assert.equal(frames[0].finished, 0);
    for (const [i, { phase, ...frame }] of frames.entries()) {
      assert.ok(labels.has(phase), `Unexpected phase at frame ${i}`);
      for (const [key, value] of Object.entries(frame)) {
        assert.ok(metrics.has(key) && count(value), `Invalid metric at frame ${i}: ${key}`);
      }
      const previous = frames[i - 1];
      assert.ok(frame.ms >= (previous?.ms ?? 0) && frame.ms <= duration);
      assert.equal(frame.total, totals[scenario]);
      assert.ok(frame.finished !== undefined && frame.finished >= (previous?.finished ?? 0));
      assert.ok(frame.accepted !== undefined && frame.accepted >= (previous?.accepted ?? 0));
    }
    assert.ok(result.rows.length && result.rows.every(row => row.length === 2 && row.every(text)));
    assert.ok(result.checks.length && result.checks.every(text));
    assert.ok(result.counts.length === 3 && result.counts.every(count));
    assert.equal(frames.at(-1)?.finished, totals[scenario]);
    assert.equal(frames.at(-1)?.accepted, result.counts.reduce((sum, n) => sum + n, 0));
  });
}
