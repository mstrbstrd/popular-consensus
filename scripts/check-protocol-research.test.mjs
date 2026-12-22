import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadResearch, validateResearch } from "./check-protocol-research.mjs";

const data = loadResearch();
const cli = fileURLToPath(new URL("./check-protocol-research.mjs", import.meta.url));

test("all proposed cases trace to the foundation and its open decisions", () => {
  assert.deepEqual(validateResearch(data), { scenarios: 16, decisions: 11 });
});

const mutations = [
  ["a missing case", d => d.cases.pop(), /Incomplete scenario/],
  ["a repeated case", d => d.cases.push(d.cases[0]), /duplicate scenario/],
  ["an invented invariant", d => { d.cases[0].invariant = "NEW-99"; }, /Unknown/],
  ["a missing outcome", d => { delete d.cases[0].deny; }, /missing scenario field/],
  ["a copied outcome", d => { d.cases[0].deny = d.cases[0].allow; }, /contrasting outcomes/],
  ["empty evidence", d => { d.cases[0].evidence = " "; }, /needs evidence/],
  ["a missing answer", d => { d.cases[0].answer = null; }, /needs text for answer/],
  ["a missing question", d => { d.cases[0].question = "Ask later"; }, /member question/],
  ["an enforcement label", d => { d.cases[0].runtimeEnforcement = "Enforced"; }, /Unexpected/],
  ["a repeated decision", d => d.cases[0].decisions.push(d.cases[0].decisions[0]), /Duplicate decision/],
  ["an unknown decision", d => { d.cases[0].decisions = ["DEC-99"]; }, /unknown decision/],
  ["a case without decisions", d => { d.cases[0].decisions = []; }, /needs decisions/],
  ["a new unmapped decision", d => { d.register += "\n| DEC-99 | New | Review |"; }, /Unmapped/],
  ["a missing threat exercise reference", d => { d.threats = d.threats.replaceAll("PUR-01", ""); }, /Threat exercise/],
  ["an outdated published result", d => { d.study = d.study.replace("9/108", "1/108"); }, /Delegation results/],
  ["an outdated consent result", d => { d.consent = d.consent.replace("80/160", "79/160"); }, /Consent results/],
  ["a missing consent section", d => { d.consent = ""; }, /consent results section/],
  ["an altered decision comparison", d => { d.utility = d.utility.replace("66.67%", "96.67%"); }, /Utility results/],
  ["missing decision evidence", d => { d.utility = ""; }, /utility results section/],
  ["duplicate decision evidence", d => { d.utility += d.utility; }, /utility results section/],
  ["altered scale result", d => { d.scale = d.scale.replace("94.77%", "10.77%"); }, /Scale results/],
  ["altered funding result", d => { d.scale = d.scale.replace("2,501,000", "2,101,000"); }, /Scale results/],
  ["missing scale section", d => { d.scale = ""; }, /scale results section/],
  ["reversed scale markers", d => { d.scale = d.scale.replace("scale-results:start", "scale-results:end"); }, /scale results section/],
  ["duplicate scale section", d => { d.scale += d.scale; }, /scale results section/],
  ["altered population bounds", d => { d.representation = d.representation.replace("216 to 816", "216 to 516"); }, /Representation results/],
  ["altered lottery cutoff", d => { d.representation = d.representation.replace("| 800 | 421 |", "| 800 | 401 |"); }, /Representation results/],
  ["missing representation section", d => { d.representation = ""; }, /representation results section/],
  ["duplicate representation section", d => { d.representation += d.representation; }, /representation results section/],
  ["unordered representation markers", d => { d.representation = d.representation.replace("representation-results:start", "representation-results:end"); }, /representation results section/]
];
for (const [name, mutate, reason] of mutations) {
  test("reject " + name, () => {
    const copy = structuredClone(data);
    mutate(copy);
    assert.throws(() => validateResearch(copy), reason);
  });
}

function invoke(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", timeout: 10000 });
  assert.ifError(result.error);
  return result;
}

test("the research brief includes the rule, evidence, boundaries and unresolved work", () => {
  const result = invoke("--brief", "USE-01");
  assert.equal(result.status, 0, result.stderr);
  const row = data.cases.find(item => item.invariant === "USE-01");
  for (const text of [row.setup, row.allow, row.deny, row.evidence, row.question, ...row.decisions]) {
    assert.ok(result.stdout.includes(text));
  }
  assert.match(result.stdout, /Outstanding work/);
  assert.match(result.stdout, /synthetic study/);
  assert.match(result.stdout, /privacy-consent\.md/);
  assert.match(result.stdout, /privacy-utility\.md/);
  assert.match(result.stdout, /population-scale\.md/);
  assert.match(result.stdout, /representation\.md/);
});

test("facilitator cards omit the answer key", () => {
  const result = invoke("--questions");
  assert.equal(result.status, 0, result.stderr);
  for (const row of data.cases) {
    assert.ok(result.stdout.includes(row.question));
    assert.ok(!result.stdout.includes(row.answer));
  }
});

test("unknown requests fail without generating a different study", () => {
  for (const args of [["--brief", "NEW-99"], ["--approve"], ["--questions", "extra"]]) {
    const result = invoke(...args);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
  }
});
