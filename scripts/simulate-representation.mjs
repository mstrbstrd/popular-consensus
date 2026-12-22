import { pathToFileURL } from "node:url";
import { matchedWorlds } from "./representation-bounds.mjs";
import { calibration, invitationSizes, messageChances, population, trial } from "./representation-model.mjs";
import { funding } from "./scale-funding.mjs";

export function representationStudy() {
  const worlds = matchedWorlds();
  const { yes, no } = worlds[1];
  const plans = invitationSizes.map(invited => {
    const scenarios = [];
    for (const eligibleYes of [460, 500, 540, 650]) {
      for (const rate of [0.4, 0.8, 0.95, 1]) {
        scenarios.push({ eligibleYes, rate, ...trial(invited, eligibleYes, rate, rate) });
      }
    }
    return {
      ...calibration(invited), reserveCents: funding(invited, invited).requiredReserveCents,
      sameReplies: messageChances(invited, yes, no), scenarios
    };
  });
  return {
    scope: "SyntheticOnly", population, oneLabelRatio: 2, worlds, plans,
    stress: {
      allYesMissing: trial(400, 540, 0, 1),
      nobodyIncluded: messageChances(400, 0, 0),
      brokenLottery: messageChances(400, 300, 100)
    }
  };
}

export function percent(p, decimals = 2) {
  if (!Number.isFinite(p) || p < 0 || p > 1) throw new RangeError("Invalid probability");
  const limit = 10 ** -decimals;
  if (100 * p < limit) return "<" + limit.toFixed(decimals) + "%";
  if (100 * p > 100 - limit) return ">" + (100 - limit).toFixed(decimals) + "%";
  return (100 * p).toFixed(decimals) + "%";
}

export function representationTables({ worlds, plans, stress } = representationStudy()) {
  const lines = [
    "### What do the included replies establish?", "",
    "| Coverage | Yes / no | Included yes share | Weighted yes share | Possible yes totals | Two compatible totals |",
    "| --- | ---: | ---: | ---: | ---: | ---: |"
  ];
  for (const row of worlds) {
    lines.push(`| ${row.name} | ${row.yes} / ${row.no} | ${percent(row.rawSupport)} | ${percent(row.weightedSupport)} | ${row.lowerYes} to ${row.upperYes} | ${row.worldYes.join(" or ")} |`);
  }
  lines.push("", "### Where is the cutoff for each invitation plan?", "",
    "| Invited | Cutoff | One side at cutoff | At one less | Either claim at a tie, full inclusion | Reserve (CAD) |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const plan of plans) {
    const tie = plan.scenarios.find(r => r.eligibleYes === 500 && r.rate === 1);
    lines.push(`| ${plan.invited} | ${plan.threshold} | ${percent(plan.probability, 4)} | ${percent(plan.previous, 4)} | ${percent(tie.yes + tie.no, 4)} | ${plan.reserveCents / 100} |`);
  }
  lines.push("", "### How often does the evidence favour yes when 54% support the estimate?", "",
    "| Invited | 40% inclusion | 80% inclusion | 95% inclusion | 100% inclusion | Unresolved at 100% inclusion |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { invited, scenarios } of plans) {
    const rows = scenarios.filter(r => r.eligibleYes === 540);
    lines.push(`| ${invited} | ${rows.map(r => percent(r.yes)).join(" | ")} | ${percent(rows.at(-1).unresolved)} |`);
  }
  lines.push("", "### What happens when assumptions change?", "",
    "| Case | Favours yes | Favours no | Unresolved |",
    "| --- | ---: | ---: | ---: |");
  const find = (plan, k, rate) => plan.scenarios.find(r => r.eligibleYes === k && r.rate === rate);
  for (const [label, result] of [
    ["46% yes, 800 invited, all included", find(plans[1], 460, 1)],
    ["65% yes, 800 invited, 80% inclusion", find(plans[1], 650, 0.8)],
    ["216 yes and 184 no from 400 invited", plans[0].sameReplies],
    ["216 yes and 184 no from 1000 invited", plans[2].sameReplies],
    ["54% yes, 400 invited, only no included", stress.allYesMissing],
    ["400 invited, no contributions", stress.nobodyIncluded],
    ["Invalid selection, 46% yes, 300 yes and 100 no chosen", stress.brokenLottery]
  ]) {
    lines.push(`| ${label} | ${percent(result.yes, 4)} | ${percent(result.no, 4)} | ${percent(result.unresolved, 4)} |`);
  }
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.length) console.log(representationTables());
  else if (args.length === 1 && args[0] === "--json") console.log(JSON.stringify(representationStudy(), null, 2));
  else if (args.length === 1 && args[0] === "--html") {
    const { renderRepresentation } = await import("./representation-explorer.mjs");
    console.log(renderRepresentation(representationStudy(), percent));
  } else throw new Error("Usage: node scripts/simulate-representation.mjs [--json | --html]");
}
