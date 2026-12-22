import { pathToFileURL } from "node:url";
import { capacity, evaluateRule, rules, target } from "./utility-model.mjs";
import { observerTable, observerTrials } from "./observer-trials.mjs";

const names = {
  silent: "No report",
  exact: "Exact cutoff",
  two: "Binary, 2×",
  four: "Binary, 4×",
  uncertain: "Allow inconclusive, 2×"
};

export function utilityStudy() {
  return {
    scope: "SyntheticOnly", capacity, target,
    policies: rules.map(evaluateRule),
    observers: observerTrials()
  };
}

const percent = (n, d) => d ? (100 * n / d).toFixed(2) + "%" : "N/A";
const multiple = r => r === "unbounded" ? "Unbounded" : r + "×";

export function utilityTables(study = utilityStudy()) {
  const lines = [
    "| Rule at 11 or 12 | Correct | Wrong | Inconclusive | No report | Wrong among decisions |",
    "| --- | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const { rule, rows } of study.policies) {
    const r = rows[target];
    const values = [r.correct, r.wrong, r.inconclusive, r.silent].map(v => percent(v, r.denominator));
    lines.push(`| ${names[rule]} | ${values.join(" | ")} | ${percent(r.wrong, r.correct + r.wrong)} |`);
  }
  lines.push("", "| Rule | One shared result | Two independent results | Wrong at 9 or 14 | Correct at 9 or 14 |",
    "| --- | ---: | ---: | ---: | ---: |");
  for (const { rule, ratio, independentPair, rows } of study.policies) {
    const r = rows[target + 2];
    lines.push(`| ${names[rule]} | ${multiple(ratio)} | ${multiple(independentPair)} | ${percent(r.wrong, r.denominator)} | ${percent(r.correct, r.denominator)} |`);
  }
  const o = study.observers.overlap;
  lines.push("", observerTable(study.observers), "",
    "| Information the reader sees | Cases where A's answer follows |",
    "| --- | ---: |",
    `| All three together | ${o.totalOnly}/${o.worlds} |`,
    `| B and C together | ${o.subtotalOnly}/${o.worlds} |`,
    `| Both totals | ${o.combined}/${o.worlds} |`,
    `| Same full total twice | ${o.repeatedTotal}/${o.worlds} |`);
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.length) console.log(utilityTables());
  else if (args.length === 1 && args[0] === "--json") console.log(JSON.stringify(utilityStudy(), null, 2));
  else if (args.length === 1 && args[0] === "--html") {
    const { renderStudy } = await import("./utility-explorer.mjs");
    console.log(renderStudy(utilityStudy()));
  } else throw new Error("Usage: node scripts/simulate-utility.mjs [--json | --html]");
}
