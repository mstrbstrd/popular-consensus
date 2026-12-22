// Study 03. Exact probability weights for 21 synthetic totals, never a sampler.
// There is no API, input dataset, release authority or payment flow here.
export const capacity = 20;
export const target = 12;
export const rules = Object.freeze(["silent", "exact", "two", "four", "uncertain"]);
const outcomes = ["estimate", "hold", "inconclusive", "silent"];

// Every member gets at most one place. Slot states are invented, already
// adjudicated and final at handoff. A blank or declined place casts no vote.
const states = ["empty", "declined", "withdrawn", "permitted-no", "permitted-yes"];
export function support(slots) {
  if (!Array.isArray(slots) || slots.length !== capacity) throw new RangeError("Expected 20 budgeted places");
  let total = 0;
  for (const slot of slots) {
    if (!states.includes(slot)) throw new RangeError("Unresolved place");
    if (slot === "permitted-yes") total++;
  }
  return total;
}

// For geometric noise with mass proportional to R^(-|k|), the smaller
// tail across a cut at h weighs 1 / ((R+1) R^d). d is the number of steps
// from the nearer boundary total. For cuts 10, 12 and 14 it never exceeds 13.
// Using one denominator per rule keeps every weight an exact safe integer.
function atLeast(total, cut, ratio, denominator) {
  const distance = total < cut ? cut - 1 - total : total - cut;
  const tail = denominator / ((ratio + 1) * ratio ** distance);
  return total < cut ? tail : denominator - tail;
}

export function weights(rule, total) {
  if (!rules.includes(rule)) throw new RangeError("Unknown study rule");
  if (!Number.isInteger(total) || total < 0 || total > capacity) throw new RangeError("Invalid support total");
  if (rule === "silent") return { denominator: 1, estimate: 0, hold: 0, inconclusive: 0, silent: 1 };
  if (rule === "exact") {
    const estimate = Number(total >= target);
    return { denominator: 1, estimate, hold: 1 - estimate, inconclusive: 0, silent: 0 };
  }
  const ratio = rule === "four" ? 4 : 2;
  const gap = rule === "uncertain" ? 2 : 0;
  const denominator = (ratio + 1) * ratio ** 13;
  const estimate = atLeast(total, target + gap, ratio, denominator);
  const hold = denominator - atLeast(total, target - gap, ratio, denominator);
  return { denominator, estimate, hold, inconclusive: denominator - estimate - hold, silent: 0 };
}

// Check both directions of every one-place change and every visible label.
// The comparison uses a common denominator. Any newly possible output has an
// unbounded ratio. Missing output is itself a label, even under silence.
export function maximumRatio(rows) {
  if (!Array.isArray(rows) || rows.length !== capacity + 1) throw new RangeError("Expected all 21 totals");
  for (const [index, row] of rows.entries()) {
    if (row?.total !== index || !Number.isSafeInteger(row.denominator) || row.denominator <= 0 ||
        !outcomes.every(key => Number.isSafeInteger(row[key]) && row[key] >= 0) ||
        outcomes.reduce((sum, key) => sum + row[key], 0) !== row.denominator) {
      throw new RangeError("Incomplete or invalid outcome distribution");
    }
  }
  let maximum = 1;
  for (let index = 1; index < rows.length; index++) {
    const a = rows[index - 1];
    const b = rows[index];
    if (a.denominator !== b.denominator) throw new RangeError("Inconsistent denominators");
    for (const label of outcomes) {
      const low = Math.min(a[label], b[label]);
      const high = Math.max(a[label], b[label]);
      if (high === 0) continue;
      if (low === 0) return "unbounded";
      maximum = Math.max(maximum, high / low);
    }
  }
  return maximum;
}

export function evaluateRule(rule) {
  const rows = Array.from({ length: capacity + 1 }, (_, count) => {
    const total = support(Array(capacity).fill("empty").fill("permitted-yes", 0, count));
    const w = weights(rule, total);
    const correct = total >= target ? w.estimate : w.hold;
    const wrong = total >= target ? w.hold : w.estimate;
    return { total, ...w, correct, wrong };
  });
  const ratio = maximumRatio(rows);
  // A second independent draw can repeat the same maximizing label.
  // A single draw shown twice only has the original outcomes.
  const independentPair = ratio === "unbounded" ? ratio : ratio ** 2;
  return { rule, ratio, independentPair, rows };
}
