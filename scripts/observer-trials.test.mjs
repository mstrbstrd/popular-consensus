import test from "node:test";
import assert from "node:assert/strict";
import { observerTable, observerTrials, pairedViews } from "./observer-trials.mjs";

test("five pairs hold the scheduled decision fixed while exposing different extra details", () => {
  const expected = [
    ["Answer", "yes", 12, 13],
    ["Participation", "replies", 20, 19],
    ["Permission", "permitted", 20, 19],
    ["Withdrawal", "revision", 1, 2],
    ["Payment", "paid", 38, 40]
  ];
  const fixed = { slot: "scheduled", investigate: true };
  const pairs = pairedViews();
  const results = observerTrials().paired;
  assert.equal(pairs.length, expected.length);
  assert.equal(results.length, expected.length);
  for (const [index, [fact, key, left, right]] of expected.entries()) {
    const pair = pairs[index];
    assert.equal(pair.fact, fact);
    assert.deepEqual(pair.fixed, [fixed, fixed]);
    assert.deepEqual(pair.extra, [{ ...fixed, [key]: left }, { ...fixed, [key]: right }]);
    assert.notDeepEqual(pair.inside[0], pair.inside[1]);
    assert.deepEqual(results[index], {
      fact, channel: pair.channel, extraDiffers: true, fixedDiffers: false, insideDiffers: true
    });
  }
});

test("the payer can distinguish settlement without an answer, permission or change in earnings", () => {
  const payment = pairedViews().find(pair => pair.fact === "Payment");
  assert.deepEqual(payment.inside, [{ earned: 2, paid: 0 }, { earned: 2, paid: 2 }]);
});

test("in six worlds neither total alone settles A's answer, while the pair always does", () => {
  // Totals 0 and 3 settle A. Totals 1 and 2 are ambiguous. The subtotal
  // excludes A, so every subtotal has both possible values of A.
  assert.deepEqual(observerTrials().overlap, {
    worlds: 8, totalOnly: 2, subtotalOnly: 0, combined: 8, repeatedTotal: 2, newDisclosures: 6
  });
});

test("reproducing the summary does not expose internal records or inherit changed fixtures", () => {
  const before = observerTrials();
  assert.deepEqual(JSON.parse(JSON.stringify(before)), before);
  const trial = pairedViews().find(pair => pair.fact === "Payment");
  trial.inside[0].paid = 77;
  trial.fixed[0].slot = "other";
  assert.deepEqual(observerTrials(), before);
  assert.doesNotMatch(JSON.stringify(before), /"inside"|"earned"|"paid"|"reply"/);
  const table = observerTable(before);
  assert.equal(table.split("\n").length, 7);
  for (const row of before.paired) {
    assert.ok(table.includes(`| ${row.fact} | ${row.channel} | Different | Same | Different |`));
  }
});
