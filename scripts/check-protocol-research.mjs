import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { comparisonTable } from "./simulate-delegation.mjs";
import { consentTables } from "./simulate-consent.mjs";
import { utilityTables } from "./simulate-utility.mjs";
import { scaleTables } from "./simulate-scale.mjs";
import { representationTables } from "./simulate-representation.mjs";

const read = path => readFileSync(new URL("../docs/" + path, import.meta.url), "utf8");
const fields = ["invariant", "decisions", "setup", "allow", "deny", "evidence", "question", "answer"];

export function loadResearch() {
  return {
    catalog: JSON.parse(read("protocol-foundation/invariants.json")),
    register: read("protocol-foundation/decisions.md"),
    cases: JSON.parse(read("protocol-research/scenarios.json")),
    threats: read("protocol-research/threat-model.md"),
    study: read("protocol-research/delegation.md"),
    consent: read("protocol-research/privacy-consent.md"),
    utility: read("protocol-research/privacy-utility.md"),
    scale: read("protocol-research/population-scale.md"),
    representation: read("protocol-research/representation.md")
  };
}

// Cache only the deterministic reference string across repeated reviews.
let expectedScale;
let expectedRepresentation;

// Check traceability and the reported calculation. This cannot sign off on the
// meaning of a case, promote a claim or substitute for the foundation check.
export function validateResearch({ catalog, register, cases, threats, study, consent, utility, scale, representation }) {
  assert.equal(catalog.status, "DraftNotIntegrated");
  const ids = catalog.invariants.map(row => row.id);
  assert.ok(ids.length && ids.length === new Set(ids).size, "Invalid foundation IDs");
  const decisions = [...register.matchAll(/^\| (DEC-\d+) \|/gm)].map(m => m[1]);
  assert.ok(decisions.length && decisions.length === new Set(decisions).size, "Missing or duplicate decision IDs");
  const referenced = new Set();
  assert.ok(Array.isArray(cases), "Expected an array of proposed scenarios");
  const seen = new Set();
  for (const row of cases) {
    assert.deepEqual(Object.keys(row).sort(), [...fields].sort(), "Unexpected or missing scenario field");
    const id = row.invariant;
    assert.ok(ids.includes(id) && !seen.has(id), "Unknown or duplicate scenario " + id);
    seen.add(id);
    for (const field of fields.filter(key => key !== "decisions")) {
      assert.equal(typeof row[field], "string", id + " needs text for " + field);
      assert.ok(row[field].trim(), id + " needs " + field);
    }
    assert.notEqual(row.allow.trim(), row.deny.trim(), id + " needs contrasting outcomes");
    assert.ok(row.question.trim().endsWith("?"), id + " needs a member question");
    assert.ok(Array.isArray(row.decisions) && row.decisions.length, id + " needs decisions");
    assert.equal(new Set(row.decisions).size, row.decisions.length, "Duplicate decision in " + id);
    for (const decision of row.decisions) {
      assert.ok(decisions.includes(decision), id + " references unknown decision " + decision);
      referenced.add(decision);
    }
  }
  assert.deepEqual(seen, new Set(ids), "Incomplete scenario coverage");
  assert.deepEqual(referenced, new Set(decisions), "Unmapped decision");
  const exercises = threats.split("\n").filter(line => line.startsWith("### ")).join("\n");
  assert.deepEqual(new Set(exercises.match(/\b[A-Z]{3}-\d{2}\b/g)), seen, "Threat exercise IDs do not match scenarios");
  const tables = study.split("\n").filter(line => line.startsWith("|")).join("\n");
  assert.equal(tables, comparisonTable(), "Delegation results changed. Review the raw trials and interpretation.");
  const section = consent.split(/<!-- consent-results:(?:start|end) -->/);
  assert.equal(section.length, 3, "Expected one consent results section");
  assert.equal(section[1].trim(), consentTables(), "Consent results changed. Review the cases and member notice.");
  const comparison = utility.split("<!-- utility-results:start -->");
  assert.equal(comparison.length, 2, "Expected one utility results section");
  const end = comparison[1].split("<!-- utility-results:end -->");
  assert.equal(end.length, 2, "Missing or duplicate utility results end marker");
  assert.equal(end[0].trim(), utilityTables(), "Utility results changed. Review the trade-offs and worksheet.");
  const sections = scale.split(/<!-- scale-results:(start|end) -->/);
  assert.ok(sections.length === 5 && sections[1] === "start" && sections[3] === "end",
    "Expected one ordered scale results section");
  expectedScale ??= scaleTables();
  assert.equal(sections[2].trim(), expectedScale, "Scale results changed. Review participation, advice and funding.");
  const results = representation.split(/<!-- representation-results:(start|end) -->/);
  assert.ok(results.length === 5 && results[1] === "start" && results[3] === "end",
    "Expected one ordered representation results section");
  expectedRepresentation ??= representationTables();
  assert.equal(results[2].trim(), expectedRepresentation, "Representation results changed. Review the majority claim.");
  return { scenarios: seen.size, decisions: referenced.size };
}

function brief(data, id) {
  const row = data.cases.find(item => item.invariant === id);
  assert.ok(row, "Unknown scenario " + id);
  const rule = data.catalog.invariants.find(item => item.id === id);
  return [
    `Investigate ${id} · ${rule.requirement}`,
    "This is a proposed synthetic study. Use invented inputs only.",
    "Read docs/protocol-foundation/constitution.md, the decision register and docs/protocol-research/threat-model.md.",
    ...(/^(USE|PRV)-/.test(id) ? [
      "Read docs/protocol-research/privacy-consent.md and privacy-boundaries.md. " +
      "Treat permission, participation and answers as separate facts. Check what the availability of a report reveals. " +
      "Compare privacy-utility.md for the costs of errors, missing decisions, payment metadata and linked reports."
    ] : []),
    ...(/^(USE|PRV|MTH|ECO)-/.test(id) ? [
      "Read docs/protocol-research/population-scale.md. Distinguish access from permission. " +
      "Check who is missing, whose fees are secured and whether the recommendation can describe the population."
    ] : []),
    ...(/^(USE|PRV|MTH|PUR|AUT)-/.test(id) ? [
      "Read docs/protocol-research/representation.md. Try opposite majorities with identical replies. " +
      "Check how people were invited, who can link their records and what happens when evidence is inconclusive."
    ] : []),
    "Open decisions include " + row.decisions.join(", ") + ".",
    "Scenario\n" + row.setup,
    "Required behaviour\n" + row.allow,
    "Forbidden outcome and response\n" + row.deny,
    "Evidence to collect\n" + row.evidence,
    "Outstanding work\n" + rule.remainingWork,
    "Question for members\n" + row.question,
    "Compare plausible approaches against the same cases, including a simple baseline. " +
      "Stop a candidate on a violated requirement. Keep missing evidence open. " +
      "Preserve counterexamples, assumptions and dissent. Request independent reproduction. " +
      "Use docs/protocol-research/review.md to report findings and choices for people. " +
      "Do not alter the rule, infer ratification or claim runtime enforcement."
  ].join("\n\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = loadResearch();
  const { scenarios, decisions } = validateResearch(data);
  const args = process.argv.slice(2);
  if (!args.length) {
    console.log(`${scenarios} proposed scenarios cover ${decisions} open decisions. All five synthetic studies reproduced.`);
    console.log("No runtime guarantees, user studies or approval assessed.");
  } else if (args.length === 2 && args[0] === "--brief") {
    console.log(brief(data, args[1]));
  } else if (args.length === 1 && args[0] === "--questions") {
    console.log("Fictional trials for discussion. These examples describe proposed rules.\n");
    for (const row of data.cases) console.log(row.invariant + "\n" + row.setup + "\n" + row.question + "\n");
  } else {
    throw new Error("Usage: node scripts/check-protocol-research.mjs [--brief ID | --questions]");
  }
}
