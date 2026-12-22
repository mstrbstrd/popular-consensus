// Study 05. Internal diagnostics for synthetic binary populations only.
// Every unobserved place can have either view, regardless of why it is absent.
export function populationBounds(size, yes, no) {
  if (!Number.isInteger(size) || size < 1 || size > 1_000_000) {
    throw new RangeError("Expected 1 to 1,000,000 eligible members");
  }
  if (!Number.isInteger(yes) || !Number.isInteger(no) || yes < 0 || no < 0 || yes + no > size) {
    throw new RangeError("Included counts must fit the eligible population");
  }
  const lowerYes = yes;
  const upperYes = size - no;
  let conclusion = "Unresolved";
  if (lowerYes > size / 2) conclusion = "Yes";
  else if (upperYes < size / 2) conclusion = "No";
  else if (lowerYes === upperYes) conclusion = "Tie";
  return { lowerYes, upperYes, conclusion };
}

// Both hidden worlds share every observed count, even within each group.
// The public 80/20 proportions and the group counts are invented for comparison.
export function matchedWorlds() {
  return [
    { name: "Unequal coverage", b: { size: 200, yes: 18, no: 2, missingYes: [162, 82] } },
    { name: "Balanced coverage", b: { size: 200, yes: 72, no: 8, missingYes: [108, 28] } }
  ].map(({ name, b }) => {
    const a = { size: 800, yes: 144, no: 176, missingYes: [216, 216] };
    const size = a.size + b.size;
    const yes = a.yes + b.yes;
    const no = a.no + b.no;
    const rawSupport = yes / (yes + no);
    const weightedSupport = (a.size * a.yes / (a.yes + a.no) + b.size * b.yes / (b.yes + b.no)) / size;
    const worldYes = a.missingYes.map((missing, i) => yes + missing + b.missingYes[i]);
    return {
      name, yes, no, rawSupport, weightedSupport,
      ...populationBounds(size, yes, no), worldYes, groups: [a, b]
    };
  });
}
