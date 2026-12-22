import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { percent, renderScale } from "./scale-explorer.mjs";
import { scaleStudy, scaleTables } from "./simulate-scale.mjs";

const study = scaleStudy();
const cli = fileURLToPath(new URL("./simulate-scale.mjs", import.meta.url));

function near(a, b, tolerance = 1e-9) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`);
}

test("all five fixed populations distinguish missing permission, missing access and equal chances", () => {
  assert.equal(study.scope, "SyntheticOnly");
  assert.equal(study.oneLabelRatio, 2);
  assert.equal(study.eligibleSupport, 0.54);
  assert.deepEqual(study.populations.map(row => row.size), [100, 1_000, 10_000, 100_000, 1_000_000]);
  for (const { size, equal, access, permission, limited } of study.populations) {
    near(equal.expectedYes, 0.216 * size);
    near(equal.expectedNo, 0.184 * size);
    near(equal.bShareOfExpected, 0.2);
    near(equal.logNoB, size / 5 * Math.log(0.6));
    near(equal.results.meanSupport, 0.54);
    for (const gap of [access, permission]) {
      near(gap.expectedYes, 0.162 * size);
      near(gap.expectedNo, 0.178 * size);
      near(gap.bShareOfExpected, 1 / 17);
      near(gap.logNoB, size / 5 * Math.log(0.9));
    }
    assert.equal(access.completeB, 0.125);
    assert.equal(permission.completeB, 0.5);
    assert.equal(access.consentB, 0.8);
    assert.equal(permission.consentB, 0.2);
    assert.deepEqual(access.results, permission.results);
    near(access.costs.expectedCompletions, 0.425 * size);
    near(permission.costs.expectedCompletions, 0.5 * size);
    assert.deepEqual(equal.costs, permission.costs);
    assert.equal(permission.costs.expectedSpendCents - access.costs.expectedSpendCents, 18 * size);
    near(limited.expectedPermitted, Math.min(size * 0.4, 400));
    near(limited.results.meanSupport, 0.54);
    for (const row of [equal, access, permission, limited]) {
      assert.equal(row.costs.invited, size);
      assert.equal(row.costs.requiredReserveCents, 100_000 + 250 * size);
      assert.equal(row.costs.funded, size <= 9_600);
      const r = row.results;
      for (const value of Object.values(r)) assert.ok(value >= 0 && value <= 1);
      near(r.adviceWrong, r.rawWrong + r.spoiled - r.corrected);
      near(r.changed, r.spoiled + r.corrected);
      assert.ok(r.fixedWrong + 1e-10 >= r.adviceWrong);
      assert.ok(r.fractionWrong + 1e-10 >= r.adviceWrong);
    }
  }
});

test("increasing scale can worsen advice while the adjustment matters less", () => {
  const first = study.populations[0];
  const last = study.populations.at(-1);
  near(Math.exp(first.access.logNoB), 0.12157665459);
  near(first.equal.results.corrected, 0.06449988346);
  near(first.equal.results.spoiled, 0.10221411109);
  assert.ok(last.equal.results.adviceWrong < 0.0001);
  assert.ok(last.equal.results.fixedWrong < 0.0001);
  assert.ok(last.equal.results.fractionWrong > 0.9999);
  assert.ok(last.access.results.adviceWrong > 0.9999);
  assert.ok(last.access.results.changed < 0.0001);
  near(last.access.results.meanSupport, 0.162 / 0.34, 1e-6);
  near(last.access.results.supportRMSE, 0.54 - 0.162 / 0.34, 1e-5);
  near(last.limited.results.adviceWrong, 0.06116, 1e-5);
  assert.equal(last.equal.costs.shortfallCents, 247_600_000);
});

test("human-readable estimates flag numerical endpoints and reject invalid values", () => {
  assert.equal(percent(0), "<0.01%");
  assert.equal(percent(1), ">99.99%");
  for (const invalid of [-1, 2, NaN, Infinity, "1", null]) assert.throws(() => percent(invalid), RangeError);
  const tables = scaleTables(study);
  assert.ok(tables.includes("| 10,000 | <0.01% | 99.98% | 5.76% |"));
  assert.ok(tables.includes("| 1,000,000 | 1,301,000 | 1,121,000 | 2,501,000 |"));
});

test("offline choices map each population to one panel and one set of figures", () => {
  const html = renderScale(study);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<(script|form|iframe|object|embed|link)\b|https?:|\son\w+=|NaN|Infinity|undefined/i);
  assert.match(html, /aria-controls="size10000" checked/);
  assert.equal(html.match(/ checked/g)?.length, 1);
  assert.equal(html.match(/<article /g)?.length, 5);
  for (const { size, equal, access } of study.populations) {
    assert.ok(html.includes(`id="n${size}" aria-controls="size${size}"`));
    assert.ok(html.includes(`<label for="n${size}">`));
    assert.ok(html.includes(`#n${size}:checked ~ #size${size}`));
    const panel = html.split(`<article id="size${size}"`)[1].split("</article>")[0];
    for (const r of [equal.results, access.results]) {
      const value = percent(r.adviceWrong).replace("<", "&lt;").replace(">", "&gt;");
      assert.ok(panel.includes(`<b>${value}</b>`));
    }
  }
});

function invoke(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 30_000 });
  assert.ifError(result.error);
  return result;
}

test("the CLI reproduces all three formats with the same fixed inputs", () => {
  for (const [args, expected] of [[[], scaleTables(study)], [["--html"], renderScale(study)],
    [["--json"], JSON.stringify(study, null, 2)]]) {
    const result = invoke(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected + "\n");
  }
});

test("the closed study refuses extra flags, alternate inputs and release requests", () => {
  for (const args of [["--input", "private.csv"], ["--html", "extra"], ["--release"], ["--json", "extra"]]) {
    const result = invoke(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage:/);
  }
});
