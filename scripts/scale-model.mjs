// Study 04. Probability calculations over a closed synthetic community.
// No records, permission decisions, random draws or real release functions.
import { funding } from "./scale-funding.mjs";

export const sizes = Object.freeze([100, 1_000, 10_000, 100_000, 1_000_000]);

const logQ = -Math.LN2 / 2;
const logDenominator = Math.log1p(Math.SQRT1_2);

// Strictly positive recommends seeking an estimate. Compute the smaller tail
// directly, even when the larger probability rounds to 1 in floating point.
export function logAdvice(margin, seek) {
  if (!Number.isInteger(margin) || Math.abs(margin) > 1_000_000 || typeof seek !== "boolean") {
    throw new RangeError("Expected a study margin and a binary recommendation");
  }
  const distance = margin > 0 ? margin : 1 - margin;
  const logTail = distance * logQ - logDenominator;
  return seek === (margin > 0) ? Math.log1p(-Math.exp(logTail)) : logTail;
}

// Scale from the mode, avoiding factorials and a potentially tiny P(X=0).
// Beyond each retained endpoint the ratio of successive masses decreases.
// Stop at relative weight < 1e-21. Even 1e6 omitted terms total < 1e-15.
export function binomial(count, p) {
  if (!Number.isInteger(count) || count < 0 || count > 1_000_000 ||
      !Number.isFinite(p) || p < 0 || p > 1) {
    throw new RangeError("Invalid binomial parameters");
  }
  if (!count || p === 0 || p === 1) return { first: p === 1 ? count : 0, weights: [1] };
  const mode = Math.floor((count + 1) * p);
  let first = mode;
  const weights = [1];
  let w = 1;
  for (let k = mode; k > 0; k--) {
    w *= k / (count - k + 1) * (1 - p) / p;
    if (w < 1e-21) break;
    first--;
    weights.push(w);
  }
  weights.reverse();
  w = 1;
  for (let k = mode; k < count; k++) {
    w *= (count - k) / (k + 1) * p / (1 - p);
    if (w < 1e-21) break;
    weights.push(w);
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  return { first, weights: weights.map(x => x / sum) };
}

function combined(countA, pA, countB, pB) {
  if (pA === pB) return binomial(countA + countB, pA);
  const a = binomial(countA, pA);
  const b = binomial(countB, pB);
  const weights = new Float64Array(a.weights.length + b.weights.length - 1);
  for (let i = 0; i < a.weights.length; i++) {
    for (let j = 0; j < b.weights.length; j++) weights[i + j] += a.weights[i] * b.weights[j];
  }
  return { first: a.first + b.first, weights };
}

// The target in this fixture is always "seek" (54 of every 100 eligible).
// Tables are synthetic diagnostics only. No turnout test gates the label.
function outcomes(yes, no) {
  let mass = 0, nonempty = 0, mean = 0, squaredError = 0;
  let rawWrong = 0, corrected = 0, spoiled = 0, fixedWrong = 0, fractionWrong = 0;
  const tail = Array.from({ length: 128 }, (_, d) => Math.exp(logAdvice(d, false)));
  // For |distance| >= 128 the smaller tail is below 4e-20.
  const hold = m => {
    if (m >= tail.length) return 0;
    if (m <= 1 - tail.length) return 1;
    return m > 0 ? tail[m] : 1 - tail[1 - m];
  };
  for (let i = 0; i < yes.weights.length; i++) {
    const y = yes.first + i;
    for (let j = 0; j < no.weights.length; j++) {
      const n = no.first + j;
      const p = yes.weights[i] * no.weights[j];
      const total = y + n;
      const margin = y - n;
      mass += p;
      if (total) {
        const share = y / total;
        nonempty += p;
        mean += p * share;
        squaredError += p * (share - 0.54) ** 2;
      }
      if (margin > 0) spoiled += p * hold(margin);
      else {
        rawWrong += p;
        if (1 - margin < tail.length) corrected += p * tail[1 - margin];
      }
      fixedWrong += p * hold(margin - 2 * Math.min(y, 5));
      fractionWrong += p * hold(margin - 2 * Math.min(y, Math.floor(total / 20)));
    }
  }
  if (!(Math.abs(mass - 1) < 1e-9 && nonempty > 0)) throw new Error("Invalid probability mass");
  return {
    meanSupport: mean / nonempty, supportRMSE: Math.sqrt(squaredError / nonempty),
    rawWrong: rawWrong / mass, corrected: corrected / mass, spoiled: spoiled / mass,
    adviceWrong: (rawWrong - corrected + spoiled) / mass, changed: (corrected + spoiled) / mass,
    fixedWrong: fixedWrong / mass, fractionWrong: fractionWrong / mass
  };
}

function scenario(size, completeA, completeB, consentB, reuse) {
  const unit = size / 100;
  const pA = completeA * 0.8;
  const pB = completeB * consentB;
  const expectedA = 80 * unit * pA;
  const expectedB = 20 * unit * pB;
  const expectedCompletions = 80 * unit * completeA + 20 * unit * completeB;
  if (reuse && (reuse.pA !== pA || reuse.pB !== pB)) throw new Error("Different inclusion chances");
  return {
    completeA, completeB, consentA: 0.8, consentB, pA, pB,
    expectedA, expectedB, expectedPermitted: expectedA + expectedB,
    expectedYes: 36 * unit * pA + 18 * unit * pB,
    expectedNo: 44 * unit * pA + 2 * unit * pB,
    bShareOfExpected: expectedB / (expectedA + expectedB),
    logNoB: 20 * unit * Math.log1p(-pB),
    costs: funding(size, expectedCompletions),
    results: reuse?.results ?? outcomes(
      combined(36 * unit, pA, 18 * unit, pB), combined(44 * unit, pA, 2 * unit, pB))
  };
}

export function compareSize(size) {
  if (!sizes.includes(size)) throw new RangeError("Unknown synthetic population");
  const equal = scenario(size, 0.5, 0.5, 0.8);
  const access = scenario(size, 0.5, 0.125, 0.8);
  const permission = scenario(size, 0.5, 0.5, 0.2, access);
  // All are invited. This control limits expected replies, never the fee owed.
  const rate = Math.min(0.5, 500 / size);
  const limited = rate === 0.5 ? equal : scenario(size, rate, rate, 0.8);
  return { size, equal, access, permission, limited };
}
