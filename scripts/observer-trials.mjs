import { isDeepStrictEqual } from "node:util";

// Fictional, prospective invitation. The other 19 seats have 12 permitted
// yes replies and seven permitted no replies. Hold one decision fixed and
// vary the last seat. The observer knows the other seats in these examples.
// These are projections of invented states, never permission to release.
const regular = { reply: "no", optIn: true, withdrawn: false, settled: false };
const declined = { ...regular, optIn: false };
const cases = [
  ["Answer", "Exact yes count", regular, { ...regular, reply: "yes" }],
  ["Participation", "Reply count", declined, { ...declined, reply: null }],
  ["Permission", "Opt-in count", regular, declined],
  ["Withdrawal", "Revision number", regular, { ...regular, withdrawn: true }],
  ["Payment", "Credits settled", regular, { ...regular, settled: true }]
];

function views({ reply, optIn, withdrawn, settled }) {
  const replied = reply !== null;
  const included = replied && optIn && !withdrawn;
  const yes = 12 + Number(included && reply === "yes");
  const fixed = { slot: "scheduled", investigate: yes >= 12 };
  // The member sees their own answer. Intake, consent and payment services
  // have separate views. A payer can still see the settlement status.
  const payer = { earned: replied ? 2 : 0, paid: settled ? 2 : 0 };
  return {
    fixed,
    extra: {
      Answer: { ...fixed, yes },
      Participation: { ...fixed, replies: 19 + Number(replied) },
      Permission: { ...fixed, permitted: 19 + Number(included) },
      Withdrawal: { ...fixed, revision: 1 + Number(withdrawn) },
      Payment: { ...fixed, paid: 38 + payer.paid }
    },
    inside: { Answer: reply, Participation: replied, Permission: optIn, Withdrawal: withdrawn, Payment: payer }
  };
}

// Test fixtures only. Compare the same decision with and without extra fields.
export function pairedViews() {
  return cases.map(([fact, channel, left, right]) => {
    const pair = [views(left), views(right)];
    return {
      fact, channel,
      fixed: pair.map(v => v.fixed),
      extra: pair.map(v => v.extra[fact]),
      inside: pair.map(v => v.inside[fact])
    };
  });
}

// Separate three-member example. The observer knows the groups, but no
// answers. A choice is determined only if no world with the opposite answer
// has the same visible output. Worlds carry no assigned probabilities.
function overlappingReports() {
  const worlds = [];
  for (const a of [0, 1]) {
    for (const b of [0, 1]) {
      for (const c of [0, 1]) worlds.push({ a, total: a + b + c, subtotal: b + c });
    }
  }
  const determined = (world, fields) => !worlds.some(other =>
    world.a !== other.a && fields.every(field => world[field] === other[field])
  );
  const onlyTotal = w => determined(w, ["total"]);
  const onlySubtotal = w => determined(w, ["subtotal"]);
  const both = w => determined(w, ["total", "subtotal"]);
  return {
    worlds: worlds.length,
    totalOnly: worlds.filter(onlyTotal).length,
    subtotalOnly: worlds.filter(onlySubtotal).length,
    combined: worlds.filter(both).length,
    repeatedTotal: worlds.filter(w => determined(w, ["total", "total"])).length,
    newDisclosures: worlds.filter(w => both(w) && !onlyTotal(w) && !onlySubtotal(w)).length
  };
}

export function observerTrials() {
  const differs = ([left, right]) => !isDeepStrictEqual(left, right);
  const paired = pairedViews().map(({ fact, channel, extra, fixed, inside }) => ({
    fact, channel, extraDiffers: differs(extra), fixedDiffers: differs(fixed), insideDiffers: differs(inside)
  }));
  return { paired, overlap: overlappingReports() };
}

export function observerTable(results = observerTrials()) {
  const label = differs => differs ? "Different" : "Same";
  return [
    "| Fact varied | Extra buyer field | With extra field | Decision alone | Internal view |",
    "| --- | --- | --- | --- | --- |",
    ...results.paired.map(r =>
      `| ${r.fact} | ${r.channel} | ${label(r.extraDiffers)} | ${label(r.fixedDiffers)} | ${label(r.insideDiffers)} |`
    )
  ].join("\n");
}
