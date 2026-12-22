import { pathToFileURL } from "node:url";
import { assistant, band, buyer, closes, comparisonFixture, members, newStudy, opens, request } from "./consent-model.mjs";

const readers = [buyer, assistant];
const times = [opens - 1, opens, closes - 1, closes];
const profiles = ["ObservableInThisExperiment", "PrivatePermission"];

// Hold 19 decisions fixed. Move the remaining decision through all positions.
// Each read starts in a fresh world, including the all-yes positive controls.
function permissionTrials(privacy) {
  const rows = [];
  for (const individual of [false, true]) {
    for (const collective of [false, true]) {
      for (const review of [false, true]) {
        const row = { individual, collective, review, requests: 0, released: 0 };
        for (let i = 0; i < members.length; i++) {
          const fixture = comparisonFixture(privacy);
          fixture.consents[i].approved = individual;
          fixture.community.approved = collective;
          fixture.review.approved = review;
          for (const reader of readers) {
            for (const time of times) {
              const study = newStudy(fixture);
              study.advance(time);
              const response = study.read(reader, request);
              row.requests++;
              if (response.status === "Released") row.released++;
            }
          }
        }
        rows.push(row);
      }
    }
  }
  return { privacy, rows };
}

// Compare what the reader observes when just one permission changes. All
// other conditions are known to be met in this deliberately severe example.
function permissionVisibility(privacy) {
  let differences = 0;
  for (const [index] of members.entries()) {
    const fixture = comparisonFixture(privacy);
    for (const reader of readers) {
      const outputs = [false, true].map(approved => {
        fixture.consents[index].approved = approved;
        const study = newStudy(fixture);
        study.advance(opens);
        return JSON.stringify(study.read(reader, request));
      });
      if (outputs[0] !== outputs[1]) differences++;
    }
  }
  return { privacy, comparisons: members.length * readers.length, differences };
}

function withdrawalTrials() {
  const outcomes = [];
  for (const withdrawFirst of [true, false]) {
    const row = { withdrawFirst, runs: 0, firstCopies: 0, laterCopies: 0 };
    for (const member of members) {
      for (const first of readers) {
        for (const next of readers) {
          const study = newStudy(comparisonFixture());
          study.advance(opens);
          const handoff = study.queue(first, request);
          if (withdrawFirst) study.withdraw(member);
          if (handoff().status === "Released") row.firstCopies++;
          if (!withdrawFirst) study.withdraw(member);
          if (study.read(next, request).status === "Released") row.laterCopies++;
          row.runs++;
        }
      }
    }
    outcomes.push(row);
  }
  return outcomes;
}

// Separate arithmetic counterexamples, never a report interface. With 19
// binary answers held fixed there are 20 possible counts among those 19.
// One change can be visible even when the response is a refusal or a band.
export function answerVisibility() {
  const rules = [
    ["Exact count", yes => yes],
    ["Hide unanimous counts", yes => yes === 0 || yes === 20 ? "Unavailable" : yes],
    ["Three bands", band],
    ["No result", () => "Unavailable"]
  ];
  return rules.map(([rule, observe]) => {
    const otherYes = [];
    for (let yes = 0; yes <= 19; yes++) {
      if (observe(yes) !== observe(yes + 1)) otherYes.push(yes);
    }
    return { rule, comparisons: 20, differences: otherYes.length, otherYes };
  });
}

// Hypothetical second release, never allowed in the model. For each pair of
// visible outputs, count compatible choices of the departing person. The
// observer knows exactly one person left and all other answers stayed fixed.
function revisedReportVisibility() {
  const rules = [
    ["Two exact counts", (before, after) => [before, after]],
    ["Two bands", (before, after) => [band(before), band(after)]],
    ["Original band only", before => [band(before)]]
  ];
  return rules.map(([rule, observe]) => {
    const worlds = [];
    for (let remaining = 0; remaining <= 19; remaining++) {
      for (const choice of [0, 1]) {
        worlds.push({ choice, view: JSON.stringify(observe(remaining + choice, remaining)) });
      }
    }
    const determined = worlds.filter(world =>
      !worlds.some(other => other.view === world.view && other.choice !== world.choice)
    ).length;
    return { rule, determined, worlds: worlds.length };
  });
}

export function runConsentStudy() {
  return {
    scope: "SyntheticOnly",
    permissions: profiles.map(permissionTrials),
    visibility: profiles.map(permissionVisibility),
    withdrawal: withdrawalTrials(),
    answers: answerVisibility(),
    revisedReports: revisedReportVisibility()
  };
}

export function consentTables(results = runConsentStudy()) {
  const lines = [
    "| Individual | Community | Review | Observable permission | Private permission |",
    "| --- | --- | --- | ---: | ---: |"
  ];
  const [observed, privateCase] = results.permissions;
  for (const [i, row] of observed.rows.entries()) {
    const approvals = [row.individual, row.collective, row.review].map(x => x ? "Yes" : "No");
    const strict = privateCase.rows[i];
    lines.push(`| ${approvals.join(" | ")} | ${row.released}/${row.requests} | ${strict.released}/${strict.requests} |`);
  }
  lines.push("", "| Permission assumption | Different responses when one person changes permission |",
    "| --- | ---: |");
  for (const [i, row] of results.visibility.entries()) {
    lines.push(`| ${i === 0 ? "Observable" : "Private"} | ${row.differences}/${row.comparisons} |`);
  }
  lines.push("", "| First event | First requests delivered | Later requests delivered |", "| --- | ---: | ---: |");
  for (const row of results.withdrawal) {
    lines.push(`| ${row.withdrawFirst ? "Withdrawal" : "Delivery"} | ${row.firstCopies}/${row.runs} | ${row.laterCopies}/${row.runs} |`);
  }
  lines.push("", "| Result rule | Different responses when one answer changes |", "| --- | ---: |");
  for (const row of results.answers) lines.push(`| ${row.rule} | ${row.differences}/${row.comparisons} |`);
  lines.push("", "| Hypothetical disclosure | Cases revealing the departing person's answer |", "| --- | ---: |");
  for (const row of results.revisedReports) lines.push(`| ${row.rule} | ${row.determined}/${row.worlds} |`);
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 2) console.log(consentTables());
  else if (process.argv.length === 3 && process.argv[2] === "--json") {
    console.log(JSON.stringify(runConsentStudy(), null, 2));
  } else throw new Error("Usage: node scripts/simulate-consent.mjs [--json]");
}
