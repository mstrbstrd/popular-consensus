import { test } from "node:test";
import assert from "node:assert/strict";
import { maximumRatio, rules, support, weights } from "./utility-model.mjs";
import { utilityStudy, utilityTables } from "./simulate-utility.mjs";
import { renderStudy } from "./utility-explorer.mjs";

const { policies } = utilityStudy();
const labels = ["estimate", "hold", "inconclusive", "silent"];
const byRule = name => policies.find(p => p.rule === name);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-13, a + " differs from " + b);

test("changing any one place can change the permitted affirmative count by at most one", () => {
  for (let i = 0; i < 20; i++) {
    for (let otherYes = 0; otherYes <= 19; otherYes++) {
      const slots = Array(19).fill("permitted-no").fill("permitted-yes", 0, otherYes);
      slots.splice(i, 0, "empty");
      for (const state of ["withdrawn", "empty", "declined", "permitted-no", "permitted-yes"]) {
        slots[i] = state;
        assert.equal(support(slots), otherYes + Number(state === "permitted-yes"));
      }
    }
  }
});

test("invalid places, ambiguous states and unsupported rules never select a policy", () => {
  const places = Array(20).fill("empty");
  for (const value of [null, Array(20), places.slice(1), [...places, "empty"], ["unknown", ...places.slice(1)]]) {
    assert.throws(() => support(value), RangeError);
  }
  for (const value of [true, -1, 21, "1", Infinity, NaN, 5.2]) assert.throws(() => weights("two", value), RangeError);
  for (const rule of ["other", "toString", ["two"], null]) assert.throws(() => weights(rule, 0), RangeError);
});

test("all 105 distributions conserve mass and distinguish no decision from an error", () => {
  assert.deepEqual(rules, ["silent", "exact", "two", "four", "uncertain"]);
  for (const { rule, rows } of policies) {
    assert.equal(rows.length, 21);
    for (const [i, r] of rows.entries()) {
      assert.equal(r.total, i);
      assert.ok(Number.isSafeInteger(r.denominator) && r.denominator >= 1);
      for (const k of labels) assert.ok(Number.isSafeInteger(r[k]) && r[k] >= 0);
      assert.equal(labels.reduce((s, k) => s + r[k], 0), r.denominator);
      assert.equal(r.correct + r.wrong + r.inconclusive + r.silent, r.denominator);
      assert.equal(r.correct, i < 12 ? r.hold : r.estimate);
      assert.equal(r.silent, rule === "silent" ? r.denominator : 0);
      if (rule === "exact") assert.equal(r.correct, r.denominator);
      if (i) assert.ok(rows[i - 1].estimate <= r.estimate);
    }
  }
});

test("independent enumeration of geometric masses matches both tails and the middle band", () => {
  // Sum point masses directly. Outside ±80 the missing mass is below 1e-23.
  for (const [name, q, gap] of [["two", 0.5, 0], ["four", 0.25, 0], ["uncertain", 0.5, 2]]) {
    for (const row of byRule(name).rows) {
      const totals = { estimate: 0, hold: 0, inconclusive: 0 };
      for (let noise = -80; noise <= 80; noise++) {
        const noisy = row.total + noise;
        const outcome = noisy >= 12 + gap ? "estimate" : noisy < 12 - gap ? "hold" : "inconclusive";
        totals[outcome] += ((1 - q) / (1 + q)) * q ** Math.abs(noise);
      }
      for (const [k, p] of Object.entries(totals)) near(row[k] / row.denominator, p);
    }
  }
});

test("both directions and all output pairs meet the reported ratios with equality somewhere", () => {
  const expected = [1, "unbounded", 2, 4, 2];
  for (const [index, { rows, ratio, independentPair }] of policies.entries()) {
    assert.equal(ratio, expected[index]);
    for (const twice of [false, true]) {
      const limit = twice ? independentPair : ratio;
      assert.equal(limit, [1, "unbounded", twice ? 4 : 2, twice ? 16 : 4, twice ? 4 : 2][index]);
      let tight = false;
      for (let i = 1; i <= 20; i++) {
        for (const [a, b] of [[rows[i-1], rows[i]], [rows[i], rows[i-1]]]) {
          assert.equal(a.denominator, b.denominator);
          for (const x of labels) for (const y of labels) {
            // Shared copies can only agree. Independent draws can differ.
            const mass = r => twice ? BigInt(r[x]) * BigInt(r[y]) : x === y ? BigInt(r[x]) : 0n;
            const left = mass(a), right = mass(b);
            if (!left) continue;
            if (limit === "unbounded") tight ||= right === 0n;
            else {
              assert.ok(left <= BigInt(limit) * right);
              tight ||= left === BigInt(limit) * right;
            }
          }
        }
      }
      assert.ok(tight);
    }
  }
});

test("a turnout-dependent silence can destroy an otherwise finite bound", () => {
  const rows = structuredClone(byRule("two").rows);
  const first = rows[0];
  first.estimate = first.hold = 0;
  first.silent = first.denominator;
  assert.equal(maximumRatio(rows), "unbounded");
});

test("missing or inconsistent observations cannot produce a privacy limit", () => {
  for (const change of [
    rows => rows.pop(), rows => rows.reverse(), rows => { delete rows[3].hold; },
    rows => { rows[2].denominator++; }, rows => { rows[1].silent = -1; },
    rows => { rows[0].estimate = NaN; }
  ]) {
    const rows = structuredClone(byRule("two").rows);
    change(rows);
    assert.throws(() => maximumRatio(rows), RangeError);
  }
});

test("boundary error floor, zero-support false signal and cost of deferral", () => {
  for (const [name, r] of [["two", 2], ["four", 4]]) {
    const rows = byRule(name).rows;
    near(rows[0].estimate / rows[0].denominator, 1 / ((r + 1) * r ** 11));
    assert.ok(rows[0].estimate > 0);
    for (const i of [11, 12]) assert.equal(rows[i].wrong * (r + 1), rows[i].denominator);
    for (const i of [9, 14]) assert.equal(rows[i].wrong * (r + 1) * r * r, rows[i].denominator);
  }
  for (const i of [11, 12]) {
    const w = weights("uncertain", i);
    assert.equal(4 * w.inconclusive, 3 * w.denominator);
    assert.equal(12 * Math.min(w.hold, w.estimate), w.denominator);
  }
});

test("the export is deterministic, includes the overlap controls and identifies its scope", () => {
  const study = utilityStudy();
  assert.deepEqual(JSON.parse(JSON.stringify(study)), utilityStudy());
  assert.equal(study.scope, "SyntheticOnly");
  assert.match(utilityTables(study), /Both totals \| 8\/8/);
  assert.match(utilityTables(study), /No report .* N\/A/);
});

test("the offline aid embeds only its fixed synthetic charts and needs no external resources", () => {
  const data = utilityStudy();
  const html = renderStudy(data);
  assert.ok(html.includes(JSON.stringify({ capacity: 20, target: 12, policies: data.policies })));
  assert.doesNotMatch(html, /https?:|<form|<iframe|<script src|localStorage|fetch\(|insideDiffers/);
  assert.equal(html.match(/<script>/g).length, 1);
  assert.ok(html.includes("default-src 'none'"));
  assert.equal(renderStudy(data), html);
});
