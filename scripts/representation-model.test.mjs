import { test } from "node:test";
import assert from "node:assert/strict";
import { calibration, invitationDistribution, invitationSizes, messageChances, population, trial }
  from "./representation-model.mjs";

function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

function checkMessage(actual, yes, no, unresolved) {
  // Relative errors matter. For example, rounding a rare label to zero must fail.
  for (const [label, expected] of Object.entries({ yes, no, unresolved })) {
    near(actual[label], expected, expected * 1e-11);
  }
  near(actual.yes + actual.no + actual.unresolved, 1);
}

test("reject unknown invitation plans, impossible counts and invalid inclusion rates", () => {
  const invalid = [null, undefined, NaN, Infinity, true, "400", -1, 0.5, 1_001];
  for (const x of [...invalid, 0, 100, 401, 999]) {
    assert.throws(() => calibration(x), RangeError);
    assert.throws(() => invitationDistribution(x, 500), RangeError);
    assert.throws(() => messageChances(x, 0, 0), RangeError);
    assert.throws(() => trial(x, 500, 1, 1), RangeError);
  }
  for (const x of invalid) {
    assert.throws(() => invitationDistribution(400, x), RangeError);
    assert.throws(() => trial(400, x, 1, 1), RangeError);
    assert.throws(() => messageChances(400, x, 0), RangeError);
    assert.throws(() => messageChances(400, 0, x), RangeError);
  }
  assert.throws(() => messageChances(400, 201, 200), RangeError);
  for (const rate of [null, undefined, NaN, Infinity, false, "0.8", -0.01, 1.01]) {
    assert.throws(() => trial(400, 540, rate, 1), RangeError);
    assert.throws(() => trial(400, 540, 1, rate), RangeError);
  }
});

test("uniform invitation counts have finite-population support, mean, variance and reflection symmetry", () => {
  assert.equal(population, 1_000);
  assert.deepEqual(invitationSizes, [400, 800, 1_000]);
  for (const n of invitationSizes) {
    for (const k of [0, 1, 400, 499, 500, 540, 999, 1_000]) {
      const p = k / population;
      const weights = invitationDistribution(n, k);
      assert.equal(weights.length, n + 1);
      assert.deepEqual(weights, invitationDistribution(n, population - k).reverse());
      let total = 0, mean = 0, variance = 0;
      for (const [x, weight] of weights.entries()) {
        if (x > k || n - x > population - k) assert.equal(weight, 0);
        else assert.ok(weight > 0);
        total += weight;
        mean += weight * x;
        variance += weight * (x - n * p) ** 2;
      }
      near(total, 1);
      near(mean, n * p);
      near(variance, n * p * (1 - p) * (population - n) / (population - 1));
    }
  }
});

// Independent reference values from integer subset counts and geometric tails
// summed with 80 decimal digits of precision, rounded here to 15 digits.
test("each fixed cutoff meets the one-sided limit and the preceding integer fails", () => {
  for (const [n, threshold, at, before, tieLabel] of [
    [400, 224, 0.00421927432115835, 0.00570229644838943, 0.00421925388018982],
    [800, 421, 0.00421794490641303, 0.00584972062918649, 0.00421778131637683],
    [1_000, 514, 0.00457645654396020, 0.00647208691207961, 0.00455551258946144]
  ]) {
    const plan = calibration(n);
    assert.ok(Object.isFrozen(plan));
    assert.equal(plan.invited, n);
    assert.equal(plan.threshold, threshold);
    assert.equal(plan.perSide, 0.005);
    near(plan.probability, at);
    near(plan.previous, before);
    assert.ok(plan.probability <= plan.perSide && plan.previous > plan.perSide);
    const tie = trial(n, 500, 1, 1);
    checkMessage(tie, tieLabel, tieLabel, 1 - 2 * tieLabel);
    // Both passing is unresolved, so a label is less likely than passing alone.
    assert.ok(tie.yes < plan.probability);
  }
});

test("full inclusion and 80% independent inclusion match separate calculations in both directions", () => {
  for (const [n, k, rate, yes, no, unresolved] of [
    [400, 540, 1, 0.192300751379612, 2.00898388549548e-5, 0.807679158781533],
    [800, 540, 1, 0.939034924320047, 4.06241850427072e-8, 0.0609650350557681],
    [1_000, 540, 1, 0.999949432456771, 2.20680419369533e-13, 5.05675430083272e-5],
    [400, 600, 1, 0.972038138048478, 2.91353127718826e-9, 0.0279618590379911],
    [800, 600, 1, 0.999999994715093, 1.45727240938948e-21, 5.28490743268740e-9],
    [1_000, 600, 1, 0.999999999999953, 1.91409752084368e-31, 4.70946947575436e-14],
    [400, 540, 0.8, 9.11302120517551e-7, 9.67158136949350e-11, 0.999999088601164],
    [800, 540, 0.8, 6.42346536374040e-10, 7.01699792267545e-18, 0.999999999357653],
    [1_000, 540, 0.8, 3.34590917585143e-11, 3.80706799688678e-21, 0.999999999966541],
    [800, 650, 0.8, 0.342851528172359, 6.07112461927001e-29, 0.657148471827641]
  ]) {
    checkMessage(trial(n, k, rate, rate), yes, no, unresolved);
    checkMessage(trial(n, population - k, rate, rate), no, yes, unresolved);
  }
});

test("selective omissions can increase a label's probability without exceeding the one-sided ceiling", () => {
  const selective = trial(400, 540, 0, 1);
  checkMessage(selective, 1.12816095485481e-34, 2.01087712538684e-5, 0.999979891228747);
  checkMessage(trial(400, 460, 1, 0), selective.no, selective.yes, selective.unresolved);
  assert.ok(selective.no > trial(400, 540, 1, 1).no);
  assert.ok(selective.no < calibration(400).probability);
  checkMessage(trial(400, 500, 1, 0.8), 0.00421927432102819, 9.53885680427215e-9, 0.995780716140115);
  checkMessage(messageChances(400, 0, 0), 1.12818364124158e-34, 1.12818364124158e-34, 1);
});

function compareNeighbors(a, b, limit) {
  for (const label of ["yes", "no", "unresolved"]) {
    const ratio = a[label] / b[label];
    if (!(ratio <= limit + 1e-12 && 1 / ratio <= limit + 1e-12 && ratio > 0)) {
      assert.fail(`${label} likelihood ratio ${ratio} violates ${limit} in one direction`);
    }
  }
}

test("all one-place changes bound every label in both directions for every feasible pair of counts", () => {
  for (const n of invitationSizes) {
    let previous = [];
    let edges = 0;
    for (let y = 0; y <= n; y++) {
      const row = [];
      for (let b = 0; b <= n - y; b++) {
        const current = messageChances(n, y, b);
        row.push(current);
        if (b > 0) {
          compareNeighbors(current, row[b - 1], Math.SQRT2); // missing to no
          edges++;
        }
        if (y > 0) {
          compareNeighbors(current, previous[b], Math.SQRT2); // missing to yes
          compareNeighbors(current, previous[b + 1], 2); // no to yes
          edges += 2;
        }
      }
      previous = row;
    }
    assert.equal(edges, 3 * n * (n + 1) / 2);
    const h = calibration(n).threshold;
    near(messageChances(n, 1, h).yes / messageChances(n, 0, h + 1).yes, 2);
  }
});
