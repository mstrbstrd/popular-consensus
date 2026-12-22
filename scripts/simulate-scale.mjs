import { pathToFileURL } from "node:url";
import { number, percent, renderScale } from "./scale-explorer.mjs";
import { compareSize, sizes } from "./scale-model.mjs";

export function scaleStudy() {
  return {
    scope: "SyntheticOnly", eligibleSupport: 0.54, oneLabelRatio: 2,
    precision: "Numerical sums. Values near 0 and 1 can round to endpoints. See population-scale.md.",
    populations: sizes.map(compareSize)
  };
}

export function scaleTables({ populations } = scaleStudy()) {
  const lines = [
    "### When does the advice disagree with the eligible majority?",
    "",
    "| Members | Equal chances | Either gap | Limited replies | Noise changes advice, equal | Noise changes advice, gap |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const { size, equal, access, limited } of populations) {
    const cells = [equal.results.adviceWrong, access.results.adviceWrong, limited.results.adviceWrong,
      equal.results.changed, access.results.changed];
    lines.push(`| ${number(size)} | ${cells.map(percent).join(" | ")} |`);
  }
  lines.push("", "### What was already wrong before adding privacy noise?", "",
    "| Members | Chances | Expected replies used | Expected B replies used | No B replies used | Mean yes | RMS error (points) | Wrong direction |",
    "| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { size, equal, access } of populations) {
    for (const row of [equal, access]) {
      const label = row === equal ? "Equal" : "Either gap";
      const { meanSupport, supportRMSE, rawWrong } = row.results;
      lines.push(`| ${number(size)} | ${label} | ${number(row.expectedPermitted)} | ${number(row.expectedB)} | ${percent(Math.exp(row.logNoB))} | ${percent(meanSupport)} | ${(100 * supportRMSE).toFixed(2)} | ${percent(rawWrong)} |`);
    }
  }
  lines.push("", "### How often does the advice disagree after coordinated changes?", "",
    "| Members | Unchanged | Up to five switches | Up to 5% of included replies |",
    "| ---: | ---: | ---: | ---: |");
  for (const { size, equal: { results } } of populations) {
    lines.push(`| ${number(size)} | ${percent(results.adviceWrong)} | ${percent(results.fixedWrong)} | ${percent(results.fractionWrong)} |`);
  }
  lines.push("", "### What funding would be needed in Canadian dollars?", "",
    "| Members | Expected spend, equal or permission gap | Expected spend, access gap | Needed upfront | Shortfall | Cost per expected completion, equal |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { size, equal, access } of populations) {
    const c = equal.costs;
    const costs = [c.expectedSpendCents, access.costs.expectedSpendCents, c.requiredReserveCents, c.shortfallCents];
    lines.push(`| ${number(size)} | ${costs.map(v => number(v / 100)).join(" | ")} | ${(c.breakEvenCents / 100).toFixed(2)} |`);
  }
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.length) console.log(scaleTables());
  else if (args.length === 1 && args[0] === "--json") console.log(JSON.stringify(scaleStudy(), null, 2));
  else if (args.length === 1 && args[0] === "--html") {
    console.log(renderScale(scaleStudy()));
  } else throw new Error("Usage: node scripts/simulate-scale.mjs [--json | --html]");
}
