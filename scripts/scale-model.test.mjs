import { test } from "node:test";
import assert from "node:assert/strict";
import { binomial, compareSize, logAdvice } from "./scale-model.mjs";

function near(actual, expected, tolerance = 1e-13) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} differs from ${expected}`);
}

test("invalid distributions, margins, labels and populations fail before evaluation", () => {
  for (const value of [null, undefined, NaN, Infinity, true, "100", 0.5, 1_000_001, -1_000_001]) {
    assert.throws(() => binomial(value, 0.4), RangeError);
    assert.throws(() => logAdvice(value, true), RangeError);
    assert.throws(() => compareSize(value), RangeError);
  }
  for (const p of [null, NaN, Infinity, true, "0.4", -0.01, 1.01]) {
    assert.throws(() => binomial(10, p), RangeError);
  }
  for (const label of [null, undefined, 0, 1, "false"]) {
    assert.throws(() => logAdvice(0, label), RangeError);
  }
  assert.throws(() => binomial(-1, 0.5), RangeError);
  assert.throws(() => compareSize(101), RangeError);
});

test("mode scaling preserves the binomial recurrence, mass and moments", () => {
  assert.deepEqual(binomial(0, 0.4), { first: 0, weights: [1] });
  assert.deepEqual(binomial(10, 0), { first: 0, weights: [1] });
  assert.deepEqual(binomial(10, 1), { first: 10, weights: [1] });
  for (const [n, p] of [[9, 0.5], [100, 0.1], [1_000, 0.4], [10_000, 0.04], [10_000, 0.96]]) {
    const { first, weights } = binomial(n, p);
    assert.ok(first >= 0 && first + weights.length <= n + 1);
    let mass = 0, centeredMean = 0, variance = 0;
    for (const [i, w] of weights.entries()) {
      const k = first + i;
      assert.ok(w > 0);
      if (i) near(w / weights[i - 1], (n - k + 1) * p / (k * (1 - p)));
      mass += w;
      centeredMean += w * (k - n * p);
      variance += w * (k - n * p) ** 2;
    }
    near(mass, 1);
    near(centeredMean, 0, 1e-11);
    near(variance, n * p * (1 - p), 1e-10);
  }
});

// Independent point masses. Omitted noise beyond ±240 weighs less than 1e-35.
function directProbability(margin, seek) {
  const q = 1 / Math.sqrt(2);
  let probability = 0;
  for (let z = -240; z <= 240; z++) {
    if ((margin + z > 0) === seek) probability += (1 - q) / (1 + q) * q ** Math.abs(z);
  }
  return probability;
}

test("the strict cutoff matches both geometric tails, including at ties", () => {
  for (let margin = -100; margin <= 100; margin++) {
    for (const seek of [true, false]) {
      near(logAdvice(margin, seek), Math.log(directProbability(margin, seek)));
      near(logAdvice(margin, seek), logAdvice(1 - margin, !seek));
    }
  }
  near(Math.exp(logAdvice(0, true)), Math.SQRT2 - 1);
});

test("one replacement moves at most two steps and the log likelihood bound is tight", () => {
  for (const margin of [-1_000_000, -5000, -3, -2, -1, 0, 1, 2, 5000, 999_998]) {
    for (const seek of [true, false]) {
      for (const step of [1, 2]) {
        const difference = logAdvice(margin + step, seek) - logAdvice(margin, seek);
        assert.ok(Math.abs(difference) <= step * Math.LN2 / 2 + 1e-10);
      }
    }
  }
  near(logAdvice(0, true) - logAdvice(-2, true), Math.LN2);
  near(logAdvice(1, false) - logAdvice(3, false), Math.LN2);
  assert.ok(logAdvice(-1_000_000, true) < -346_000);
  assert.ok(logAdvice(1_000_000, false) < -346_000);
});

// Add one independent person at a time, without a mode or tail truncation.
function trials(a, b, pB) {
  const weights = [1];
  for (let i = 0; i < a + b; i++) {
    const p = i < a ? 0.4 : pB;
    weights.push(0);
    for (let k = i + 1; k > 0; k--) weights[k] = weights[k] * (1 - p) + weights[k - 1] * p;
    weights[0] *= 1 - p;
  }
  return weights;
}

test("100 members match direct enumeration of yes, no and advice after either switch rule", () => {
  const study = compareSize(100);
  const hold = Array.from({ length: 201 }, (_, i) => directProbability(i - 100, false));
  for (const [name, pB] of [["equal", 0.4], ["access", 0.1], ["permission", 0.1]]) {
    const yes = trials(36, 18, pB);
    const no = trials(44, 2, pB);
    let raw = 0, advice = 0, changed = 0, fixed = 0, fraction = 0, mean = 0, mse = 0;
    for (const [y, py] of yes.entries()) {
      for (const [n, pn] of no.entries()) {
        const p = py * pn;
        const total = y + n;
        const wrong = switches => hold[100 + 2 * Math.max(0, y - switches) - total];
        if (total) {
          mean += p * y / total;
          mse += p * (y / total - 0.54) ** 2;
        }
        if (y <= n) raw += p;
        advice += p * wrong(0);
        changed += p * (y > n ? wrong(0) : 1 - wrong(0));
        fixed += p * wrong(5);
        fraction += p * wrong(Math.floor(total * 0.05));
      }
    }
    const r = study[name].results;
    const nonempty = 1 - yes[0] * no[0];
    near(r.meanSupport, mean / nonempty);
    near(r.supportRMSE, Math.sqrt(mse / nonempty));
    near(r.rawWrong, raw);
    near(r.adviceWrong, advice);
    near(r.changed, changed);
    near(r.spoiled, (changed + advice - raw) / 2);
    near(r.corrected, (changed + raw - advice) / 2);
    near(r.fixedWrong, fixed);
    near(r.fractionWrong, fraction);
  }
});

test("larger fixtures match independent binomial convolutions, including rare errors", () => {
  // Reference values from separately convolving the four binomial distributions.
  // Relative tolerance keeps a zero from passing for an error near 4e-11.
  const thousand = compareSize(1_000);
  const tenThousand = compareSize(10_000);
  for (const [scenario, raw, advice, changed, fixed, fraction] of [
    [thousand.equal, 0.02095627737425, 0.02458975346336, 0.01016925400496, 0.08954657870272, 0.6818001152936],
    [thousand.access, 0.8725587089980, 0.8638204590850, 0.04102115933194, 0.9608325467089, 0.9994369343158],
    [tenThousand.equal, 3.374747850754e-11, 3.960538996183e-11, 1.520789722947e-11, 1.502650083215e-10, 0.9477330641374],
    [tenThousand.access, 0.9997684185225, 0.9997560464642, 5.608262191245e-5, 0.9998940823873, 1],
    [tenThousand.limited, 0.05384067373432, 0.05758943363592, 0.01632515864677, 0.1411605199000, 0.6469704810414]
  ]) {
    const expected = { rawWrong: raw, adviceWrong: advice, changed, fixedWrong: fixed, fractionWrong: fraction };
    for (const [key, value] of Object.entries(expected)) near(scenario.results[key], value, value * 1e-10);
  }
});
