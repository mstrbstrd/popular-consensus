import { test } from "node:test";
import assert from "node:assert/strict";
import { funding } from "./scale-funding.mjs";

test("an affordable forecast can leave paid places unfunded", () => {
  const plan = funding(10_000, 5_000);
  assert.deepEqual(plan, {
    currency: "CAD", invited: 10_000, expectedCompletions: 5_000, budgetCents: 2_500_000,
    fixedCents: 100_000, invitationPerPersonCents: 10, rewardPerCompletionCents: 200,
    processingPerCompletionCents: 40, expectedVariableCents: 1_300_000, expectedSpendCents: 1_400_000,
    requiredReserveCents: 2_600_000, shortfallCents: 100_000, funded: false,
    breakEvenCents: 280, affordableInvitations: 9_600
  });
  assert.ok(Object.isFrozen(plan));
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan);
});

test("every paid place requires funding before invitations, even at zero forecast turnout", () => {
  assert.equal(funding(9_600, 0).funded, true);
  assert.equal(funding(9_601, 0).funded, false);
  for (const invited of [100, 1_000, 10_000, 100_000, 1_000_000]) {
    const reserve = 100_000 + 250 * invited;
    const full = funding(invited, invited, reserve);
    assert.equal(full.expectedSpendCents, reserve);
    assert.equal(full.funded, true);
    assert.equal(full.affordableInvitations, invited);
    const empty = funding(invited, 0, reserve - 1);
    assert.equal(empty.expectedSpendCents, 100_000 + 10 * invited);
    assert.equal(empty.requiredReserveCents, reserve);
    assert.equal(empty.breakEvenCents, null);
    assert.equal(empty.funded, false);
    assert.equal(empty.shortfallCents, 1);
    assert.equal(empty.affordableInvitations, invited - 1);
  }
});

test("each completed civic response adds the full fee and processing even with no budget", () => {
  const first = funding(100, 0, 0);
  assert.equal(first.affordableInvitations, 0);
  for (let count = 1; count <= 100; count++) {
    const plan = funding(100, count, 0);
    assert.equal(plan.expectedSpendCents - first.expectedSpendCents, count * (200 + 40));
    assert.equal(plan.breakEvenCents, Math.ceil(plan.expectedSpendCents / count));
  }
});

test("fractional forecasts round spend once and round the independent break-even price up", () => {
  assert.equal(funding(100, 0.01).expectedSpendCents, 101_002);
  assert.equal(funding(100, 0.01).breakEvenCents, 10_100_240);
  assert.equal(funding(100, 25.321).expectedSpendCents, 107_077);
  assert.equal(funding(100, 25.321).breakEvenCents, 4_229);
});

test("reject invalid populations, impossible forecasts and unsafe money", () => {
  for (const bad of [null, false, "1", -1, NaN, Infinity]) {
    assert.throws(() => funding(bad, 0), RangeError);
    assert.throws(() => funding(100, bad), RangeError);
    assert.throws(() => funding(100, 10, bad), RangeError);
  }
  for (const n of [0, 1.5, 1_000_001]) assert.throws(() => funding(n, 0), RangeError);
  for (const e of [undefined, 100.01, Number.MIN_VALUE]) assert.throws(() => funding(100, e), RangeError);
  for (const b of [0.1, 2 ** 53]) assert.throws(() => funding(100, 10, b), RangeError);
});
