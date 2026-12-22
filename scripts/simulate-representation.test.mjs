import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { percent, representationStudy, representationTables } from "./simulate-representation.mjs";
import { renderRepresentation } from "./representation-explorer.mjs";

const study = representationStudy();
const html = renderRepresentation(study, percent);
const cli = fileURLToPath(new URL("./simulate-representation.mjs", import.meta.url));

test("every design uses its original invitation count across 16 inclusion scenarios", () => {
  assert.equal(study.scope, "SyntheticOnly");
  assert.equal(study.population, 1_000);
  assert.equal(study.oneLabelRatio, 2);
  assert.deepEqual(study.plans.map(p => [p.invited, p.threshold, p.reserveCents]), [
    [400, 224, 200_000], [800, 421, 300_000], [1000, 514, 350_000]
  ]);
  for (const { scenarios } of study.plans) {
    assert.equal(scenarios.length, 16);
    for (const k of [460, 500, 540, 650]) {
      const rows = scenarios.filter(r => r.eligibleYes === k);
      assert.deepEqual(rows.map(r => r.rate), [0.4, 0.8, 0.95, 1]);
      for (const { yes, no, unresolved } of rows) {
        assert.ok(Math.abs(yes + no + unresolved - 1) < 1e-12);
        const falseClaim = k === 500 ? yes + no : k > 500 ? no : yes;
        assert.ok(falseClaim < 0.01);
      }
    }
  }
});

test("400 included replies cannot retroactively become a draw of 400", () => {
  const [lottery, , all] = study.plans;
  assert.ok(Math.abs(lottery.sameReplies.yes - 0.036611631898601) < 1e-14);
  assert.ok(all.sameReplies.yes > 0 && all.sameReplies.yes < 1e-40);
  assert.ok(lottery.sameReplies.unresolved < all.sameReplies.unresolved);
  assert.ok(study.stress.brokenLottery.yes > 0.999999);
});

test("rare wrong claims per run do not imply reliable claims conditional on receiving one", () => {
  const { allYesMissing, nobodyIncluded } = study.stress;
  assert.ok(allYesMissing.no < 0.000021);
  assert.ok(allYesMissing.no / (allYesMissing.yes + allYesMissing.no) > 0.999999);
  assert.ok(nobodyIncluded.yes > 0 && nobodyIncluded.yes === nobodyIncluded.no);
  for (const { scenarios } of study.plans) {
    const tie = scenarios.find(r => r.eligibleYes === 500 && r.rate === 1);
    assert.ok(tie.yes + tie.no > 0.008 && tie.yes + tie.no < 0.01);
  }
});

test("tables distinguish small probabilities and reject malformed probabilities", () => {
  for (const p of [NaN, Infinity, -1, 1.2, "1", null]) assert.throws(() => percent(p), RangeError);
  assert.equal(percent(0), "<0.01%");
  assert.equal(percent(1, 4), ">99.9999%");
  const tables = representationTables(study);
  assert.match(tables, /216 to 816/);
  assert.ok(tables.includes("| 800 | <0.01% | <0.01% | 11.59% | 93.90% | 6.10% |"));
});

test("offline page connects both stories and all 48 control settings to their own numbers", () => {
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<(script|form|iframe|object|embed|link)\b|https?:|\son\w+=|NaN|Infinity|undefined/i);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(html.match(/<input type="radio"/g).length, 13);
  assert.equal(html.match(/<div class="outcome"/g).length, 48);
  assert.equal(html.match(/ checked/g).length, 4);
  for (const id of ["s0", "n800", "k540", "p95"]) assert.ok(html.includes(`id="${id}" checked`));
  for (const [i, total] of study.worlds[1].worldYes.entries()) {
    assert.ok(html.includes(`#s${i}:checked ~ #story${i}`));
    assert.ok(html.includes(`= ${total} yes.`));
  }
  for (const plan of study.plans) {
    for (const row of plan.scenarios) {
      const rate = row.rate * 100;
      const key = `r${plan.invited}-${row.eligibleYes}-${rate}`;
      assert.ok(html.includes(`#n${plan.invited}:checked ~ #k${row.eligibleYes}:checked ~ #p${rate}:checked ~ .display #${key}`));
      const result = html.split(`id="${key}">`)[1].split('<div class="outcome"')[0];
      for (const p of [row.yes, row.no, row.unresolved]) {
        assert.ok(result.includes(`<b>${percent(p).replace("<", "&lt;").replace(">", "&gt;")}</b>`));
      }
      assert.ok(result.includes(`reach ${plan.threshold} for a side`));
    }
  }
});

function invoke(...args) {
  const run = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 10_000 });
  assert.ifError(run.error);
  return run;
}

test("CLI outputs only the deterministic synthetic fixtures in the requested format", () => {
  for (const [args, expected] of [[[], representationTables(study)], [["--html"], html],
    [["--json"], JSON.stringify(study, null, 2)]]) {
    const result = invoke(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected + "\n");
  }
  for (const args of [["--input", "replies.csv"], ["--json", "--html"], ["--release"], ["--html", "extra"]]) {
    const result = invoke(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Usage:/);
  }
});
