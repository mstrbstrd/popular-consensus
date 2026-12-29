import { profileBadges, type ProfileEvidence } from "@pc/shared";
import { cases, reviewGroups } from "./feed-cast";
import type { CivicEvent } from "./feed-types";

// The first event follows successful setup of the public groups and rosters.
// Only actual events can earn a badge. The script also contains future steps.
export function liveProfileBadges(events: CivicEvent[], account: number) {
  if (!events.length) return [];
  const evidence: ProfileEvidence[] = [];
  for (const { name, owner, moderators, primaryJurors, reserveJurors } of reviewGroups) {
    const group = { id: name, name };
    if (owner === account) evidence.push({ kind: "Admin", group });
    if (moderators.includes(account)) evidence.push({ kind: "Moderator", group });
    if (reviewGroups.some(g => g.councilHome === name && g.councilJurors.includes(account))) {
      evidence.push({ kind: "CouncilJuror", group });
    }
    if (reviewGroups.some(g => g.arbitrationHome === name && g.arbitrator === account)) evidence.push({ kind: "Arbitrator", group });
    if (primaryJurors.includes(account)) evidence.push({ kind: "AppealJuror", group });
    if (reserveJurors.includes(account)) evidence.push({ kind: "ReserveJuror", group });
  }
  const heard = new Set<number>();
  for (const { caseId, step, bonds, ts, settledAt } of events) {
    const item = cases[caseId];
    const action = item.steps[step];
    const proposal = bonds.find(b => b.type === "Proposal");
    if (action.op === "Open" && proposal?.account === account) evidence.push({ kind: "PollAuthor", at: ts });
    if (action.op === "Arbitrate") heard.delete(caseId);
    if (action.actor === account && (action.vote || action.op.startsWith("Arbitrator"))) heard.add(caseId);
    if (action.op !== "Settle" || settledAt === undefined) continue;
    if (heard.has(caseId)) evidence.push({ kind: "AppealReview", at: settledAt });
    const name = action.group ?? item.group;
    if (proposal?.slashed) {
      if (proposal.account === account) evidence.push({
        kind: "Finding", at: settledAt, group: { id: name, name }, reason: item.challengeReason ?? ""
      });
      if (bonds.some(b => b.type === "Challenge" && b.account === account && b.refunded > 0)) {
        evidence.push({ kind: "ChallengeWon", at: settledAt });
      }
    }
    if (bonds.some(b => b.type === "Appeal" && b.account === account && b.refunded > 0)) {
      evidence.push({ kind: "AppealWon", at: settledAt });
    }
  }
  return profileBadges(evidence, events.at(-1)!.ts);
}
