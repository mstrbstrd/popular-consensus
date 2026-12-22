import { test } from "node:test";
import assert from "node:assert/strict";
import { matchedWorlds, populationBounds } from "./representation-bounds.mjs";

test("every attainable total and forced outcome matches all binary completions", () => {
  for (let size = 1; size <= 10; size++) {
    for (let yes = 0; yes <= size; yes++) {
      for (let no = 0; no <= size - yes; no++) {
        const missing = size - yes - no;
        const totals = new Set();
        const outcomes = new Set();
        for (let mask = 0; mask < 2 ** missing; mask++) {
          let y = yes, n = no;
          for (let bit = 0; bit < missing; bit++) {
            if (mask & (1 << bit)) y++;
            else n++;
          }
          totals.add(y);
          outcomes.add(y > n ? "Yes" : n > y ? "No" : "Tie");
        }
        const { lowerYes, upperYes, conclusion } = populationBounds(size, yes, no);
        assert.equal(lowerYes, Math.min(...totals));
        assert.equal(upperYes, Math.max(...totals));
        assert.equal(totals.size, upperYes - lowerYes + 1);
        assert.equal(conclusion, outcomes.size === 1 ? [...outcomes][0] : "Unresolved");
      }
    }
  }
});

test("empty evidence, possible ties, forced ties and strict majorities remain distinct", () => {
  assert.deepEqual(populationBounds(1_000_000, 0, 0),
    { lowerYes: 0, upperYes: 1_000_000, conclusion: "Unresolved" });
  assert.equal(populationBounds(1_000, 500, 499).conclusion, "Unresolved");
  assert.equal(populationBounds(1_000, 499, 500).conclusion, "Unresolved");
  assert.equal(populationBounds(1_000, 500, 500).conclusion, "Tie");
  assert.equal(populationBounds(999, 500, 0).conclusion, "Yes");
  assert.equal(populationBounds(999, 0, 500).conclusion, "No");
});

test("reject invalid populations and incompatible reply counts", () => {
  for (const value of [null, undefined, "1", false, NaN, Infinity, -1, 0.5, 1_000_001]) {
    assert.throws(() => populationBounds(value, 0, 0), RangeError);
    assert.throws(() => populationBounds(10, value, 0), RangeError);
    assert.throws(() => populationBounds(10, 0, value), RangeError);
  }
  assert.throws(() => populationBounds(0, 0, 0), RangeError);
  assert.throws(() => populationBounds(10, 6, 5), RangeError);
});

test("identical replies and even balanced coverage allow opposite population majorities", () => {
  const worlds = matchedWorlds();
  assert.deepEqual(worlds.map(r => [r.name, r.yes, r.no, r.lowerYes, r.upperYes]), [
    ["Unequal coverage", 162, 178, 162, 822],
    ["Balanced coverage", 216, 184, 216, 816]
  ]);
  assert.equal(worlds[0].rawSupport, 162 / 340);
  assert.equal(worlds[1].rawSupport, 0.54);
  for (const row of worlds) {
    assert.equal(row.weightedSupport, 0.54);
    assert.equal(row.conclusion, "Unresolved");
    assert.deepEqual(row.worldYes, [540, 460]);
    assert.deepEqual(row.groups.map(g => g.size), [800, 200]);
    assert.deepEqual(row.groups.map(g => g.yes / (g.yes + g.no)), [0.45, 0.9]);
    for (const i of [0, 1]) {
      const totals = row.groups.map(g => {
        assert.ok(g.missingYes[i] >= 0 && g.missingYes[i] <= g.size - g.yes - g.no);
        return g.yes + g.missingYes[i];
      });
      assert.deepEqual(totals, i === 0 ? [360, 180] : [360, 100]);
    }
  }
});
