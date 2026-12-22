// Synthetic decision rules only. All identities, panel assignments, time and
// action ordering are stipulated. Nothing here authenticates a real request.
import { pathToFileURL } from "node:url";

const members = [..."ABCDEFGHI"];
export const panels = Object.freeze({
  assembly: Object.freeze(["ABCDEFGHI", "ABCDEFGHI", "ABCDEFGHI"]),
  council: Object.freeze(["ABC", "ABC", "ABC"]),
  rotation: Object.freeze(["ABC", "DEF", "GHI"])
});

function majority(panel, approvals) {
  return Array.isArray(approvals) &&
    new Set(approvals).size === approvals.length &&
    [...approvals].every(id => panel.includes(id)) &&
    approvals.length > panel.length / 2;
}

// One round concerns one appointment. An independent observer can inspect the
// complete synthetic history. In a real community its visibility needs review.
export function newRound(mechanism, round) {
  if (typeof mechanism !== "string" || !Object.hasOwn(panels, mechanism) ||
      !Number.isInteger(round) || round < 0 || round >= panels[mechanism].length) {
    throw new RangeError("Unknown mechanism or round");
  }
  const panel = [...panels[mechanism][round]];
  const events = [];
  const record = (type, detail = {}) => {
    events.push({ type, tick, ...detail });
    return true;
  };
  let tick = 0;
  let granted = false;
  let revoked = false;
  let pausedAt = null;
  let appeal = "none";

  return {
    snapshot() {
      return structuredClone({ tick, granted, revoked, pausedAt, appeal, events });
    },
    advance() {
      tick += 1;
    },
    grant(approvals) {
      if (tick !== 0 || granted || !majority(panel, approvals)) return false;
      granted = true;
      return record("grant", { approvals: [...approvals] });
    },
    accept(actor, community, question) {
      if (!granted || revoked || tick < 1 || tick >= 4 || tick === pausedAt) return false;
      if (actor !== "delegate" || community !== "north" || !["Q1", "Q2"].includes(question)) return false;
      if (events.some(event => event.question === question)) return false;
      return record("accept", { question });
    },
    pause(approvals) {
      if (!granted || revoked || pausedAt !== null || tick < 1 || tick >= 4) return false;
      if (!majority(panel, approvals)) return false;
      pausedAt = tick;
      return record("pause", { approvals: [...approvals] });
    },
    revoke(approvals) {
      if (!granted || revoked || tick >= 4 || !majority(panel, approvals)) return false;
      revoked = true;
      return record("revoke", { approvals: [...approvals] });
    },
    fileAppeal(actor) {
      if (actor !== "delegate" || !revoked || appeal !== "none") return false;
      appeal = "pending";
      return record("appeal");
    },
    review(actor, decision) {
      if (appeal !== "pending" || actor !== "reviewer") return false;
      if (!["uphold", "reconsider"].includes(decision)) return false;
      appeal = decision;
      // Even a successful appeal requires a fresh decision in a new round.
      return record("review", { decision });
    }
  };
}

export function comparePanels() {
  const results = [];
  for (const [mechanism, rounds] of Object.entries(panels)) {
    const pairs = [];
    for (const [index, first] of members.entries()) {
      for (const second of members.slice(index + 1)) {
        const pair = [first, second];
        const approved = [];
        const blocked = [];
        for (const [round, seats] of rounds.entries()) {
          const bloc = [...seats].filter(id => pair.includes(id));
          const rest = [...seats].filter(id => !pair.includes(id));
          // Two separate worlds. Only the pair supports a proposal in the first.
          // The pair is absent and every remaining seat supports it in the second.
          if (newRound(mechanism, round).grant(bloc)) approved.push(round + 1);
          if (!newRound(mechanism, round).grant(rest)) blocked.push(round + 1);
        }
        pairs.push({ pair: pair.join(""), approved, blocked });
      }
    }
    results.push({
      mechanism, rounds: [...rounds],
      distinctMembers: new Set(rounds.join("")).size,
      approvalsRequired: Math.floor(rounds[0].length / 2) + 1,
      trialsPerCondition: pairs.length * rounds.length,
      minorityApprovals: pairs.reduce((sum, p) => sum + p.approved.length, 0),
      absencesBlocking: pairs.reduce((sum, p) => sum + p.blocked.length, 0),
      maxWinsPerPair: Math.max(...pairs.map(p => p.approved.length)),
      persistentPairs: pairs.filter(p => p.approved.length === rounds.length).length,
      pairs
    });
  }
  return results;
}

export function comparisonTable() {
  return [
    "| Rule | Members seated | Yes required | Pair approves alone | Pair absent blocks | Max wins per pair | Pairs winning all 3 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...comparePanels().map(r => [
      "", r.mechanism, r.distinctMembers, r.approvalsRequired,
      `${r.minorityApprovals}/${r.trialsPerCondition}`, `${r.absencesBlocking}/${r.trialsPerCondition}`,
      r.maxWinsPerPair, r.persistentPairs, ""
    ].join(" | ").trim())
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 2) console.log(comparisonTable());
  else if (process.argv.length === 3 && process.argv[2] === "--json") {
    console.log(JSON.stringify({ scope: "SyntheticOnly", results: comparePanels() }, null, 2));
  } else throw new Error("Usage: node scripts/simulate-delegation.mjs [--json]");
}
