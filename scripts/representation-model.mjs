// Study 05. Synthetic probabilities only. No roster, draws, credentials or delivery.
import { logAdvice } from "./scale-model.mjs";

export const population = 1_000;
export const invitationSizes = Object.freeze([400, 800, population]);
const perSide = 0.005;

function checkDesign(invited) {
  if (!invitationSizes.includes(invited)) throw new RangeError("Unknown invitation plan");
}

// All binomial coefficients for this fixed universe fit within the exponent
// range of Number. Count subsets exactly before each final division.
function combinations(n) {
  const row = [1n];
  for (let i = 1; i <= n; i++) row.push(row[i - 1] * BigInt(n - i + 1) / BigInt(i));
  return row;
}
const subsets = combinations(population);

export function invitationDistribution(invited, eligibleYes) {
  checkDesign(invited);
  if (!Number.isInteger(eligibleYes) || eligibleYes < 0 || eligibleYes > population) {
    throw new RangeError("Invalid number of eligible yes supporters");
  }
  const y = combinations(eligibleYes);
  const n = combinations(population - eligibleYes);
  const weights = new Float64Array(invited + 1);
  let total = 0n;
  for (let i = Math.max(0, invited - population + eligibleYes); i <= Math.min(eligibleYes, invited); i++) {
    const count = y[i] * n[invited - i];
    total += count;
    weights[i] = Number(count) / Number(subsets[invited]);
  }
  if (total !== subsets[invited]) throw new Error("Invitation counts do not cover the design");
  return weights;
}

// Study 04's strict positive margin gives count + noise >= threshold after
// shifting by 1 - threshold. Compute each tail directly to retain rare events.
function thresholdChance(count, threshold, pass) {
  return Math.exp(logAdvice(count + 1 - threshold, pass));
}

const plans = new Map();
export function calibration(invited) {
  checkDesign(invited);
  if (plans.has(invited)) return plans.get(invited);
  const tie = invitationDistribution(invited, population / 2);
  const risk = threshold => tie.reduce((sum, p, k) => sum + p * thresholdChance(k, threshold, true), 0);
  let threshold = invited / 2;
  let probability = risk(threshold);
  let previous;
  while (probability > perSide && threshold < invited) {
    previous = probability;
    probability = risk(++threshold);
  }
  if (!(probability <= perSide && previous > perSide)) throw new Error("No qualifying cutoff");
  const plan = Object.freeze({ invited, threshold, perSide, probability, previous });
  plans.set(invited, plan);
  return plan;
}

function normalize(yes, no, unresolved) {
  const mass = yes + no + unresolved;
  if (!(Math.abs(mass - 1) < 1e-10 && yes >= 0 && no >= 0 && unresolved >= 0)) {
    throw new Error("Invalid message distribution");
  }
  return { yes: yes / mass, no: no / mass, unresolved: unresolved / mass };
}

export function messageChances(invited, yes, no) {
  const { threshold } = calibration(invited);
  if (!Number.isInteger(yes) || !Number.isInteger(no) || yes < 0 || no < 0 || yes + no > invited) {
    throw new RangeError("Authorized counts must fit the invitation plan");
  }
  const y = thresholdChance(yes, threshold, true);
  const n = thresholdChance(no, threshold, true);
  const yMiss = thresholdChance(yes, threshold, false);
  const nMiss = thresholdChance(no, threshold, false);
  return normalize(y * nMiss, n * yMiss, y * n + yMiss * nMiss);
}

// For k invited supporters, average the threshold chance over Bin(k, rate).
// One iteration incorporates one independent inclusion choice. Keep pass and
// miss separate because 1 - pass can round to zero even when miss is positive.
function uptake(invited, threshold, rate) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) throw new RangeError("Invalid inclusion rate");
  const pass = Float64Array.from({ length: invited + 1 }, (_, i) => thresholdChance(i, threshold, true));
  const miss = Float64Array.from({ length: invited + 1 }, (_, i) => thresholdChance(i, threshold, false));
  if (rate === 1) return { pass, miss };
  const p = new Float64Array(invited + 1);
  const m = new Float64Array(invited + 1);
  for (let k = 0; k <= invited; k++) {
    p[k] = pass[0];
    m[k] = miss[0];
    for (let i = 0; i < invited - k; i++) {
      pass[i] = (1 - rate) * pass[i] + rate * pass[i + 1];
      miss[i] = (1 - rate) * miss[i] + rate * miss[i + 1];
    }
  }
  return { pass: p, miss: m };
}

// Independent uptake is a usefulness scenario only. The error ceiling in
// representation.md also allows arbitrary omission of truthful contributions.
export function trial(invited, eligibleYes, rateYes, rateNo) {
  const { threshold } = calibration(invited);
  const weights = invitationDistribution(invited, eligibleYes);
  const y = uptake(invited, threshold, rateYes);
  const n = rateNo === rateYes ? y : uptake(invited, threshold, rateNo);
  let yes = 0, no = 0, unresolved = 0;
  for (const [i, weight] of weights.entries()) {
    const j = invited - i;
    yes += weight * y.pass[i] * n.miss[j];
    no += weight * n.pass[j] * y.miss[i];
    unresolved += weight * (y.pass[i] * n.pass[j] + y.miss[i] * n.miss[j]);
  }
  return normalize(yes, no, unresolved);
}
