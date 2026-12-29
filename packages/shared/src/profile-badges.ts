// A public projection of current roles and recorded outcomes. Never used
// for access control, voting weight or settlement.
type Group = { id: string; name: string };
type Role = "Admin" | "Moderator" | "AppealJuror" | "ReserveJuror" | "CouncilJuror" | "Arbitrator";
type Achievement = "PollAuthor" | "ChallengeWon" | "AppealWon" | "AppealReview";
export type ProfileEvidence =
  | { kind: Role; group: Group }
  | { kind: Achievement; at: number }
  | { kind: "Finding"; group: Group; at: number; reason: string };

export type ProfileBadge = {
  category: "Role" | "Achievement" | "Conduct";
  label: string;
  description: string;
  group?: Group;
  count?: number;
  latestAt?: number;
  expiresAt?: number;
};

const roles = {
  Admin: ["Group admin", "Owns this group and manages its review settings."],
  Moderator: ["Moderator", "Can review questions in this group."],
  AppealJuror: ["Appeal juror", "Appointed to hear bonded appeals after a conflict check."],
  Arbitrator: ["Final arbitrator", "Appointed by this group to hear unresolved public appeals independently of earlier reviewers."],
  CouncilJuror: ["Appeals council", "Nominated by this group to hear unresolved public appeals from other communities after a conflict check."],
  ReserveJuror: ["Reserve juror", "Can hear an appeal after the primary jurors withdraw, the escalation deadline passes and conflicts are checked."]
} as const;
const achievements = {
  PollAuthor: ["Poll author", "Public questions that reached a vote."],
  ChallengeWon: ["Challenge won", "Public challenges that succeeded at settlement."],
  AppealWon: ["Appeal won", "Bonded appeals that changed a ruling at settlement."],
  AppealReview: ["Jury service", "Independent appeals decided through settlement."]
} as const;

const conductWindow = 90 * 24 * 60 * 60 * 1000;

export function profileBadges(evidence: ProfileEvidence[], asOf: number): ProfileBadge[] {
  const current: ProfileBadge[] = [];
  const earned = new Map<Achievement, number[]>();
  const findings = new Map<string, Extract<ProfileEvidence, { kind: "Finding" }>[]>();
  for (const entry of evidence) {
    if (!("at" in entry)) {
      const [label, description] = roles[entry.kind];
      current.push({ category: "Role", label, description, group: entry.group });
    } else if (entry.at > asOf) continue;
    else if (entry.kind === "Finding") {
      if (entry.at + conductWindow <= asOf) continue;
      const rows = findings.get(entry.group.id) ?? [];
      rows.push(entry);
      findings.set(entry.group.id, rows);
    } else {
      const dates = earned.get(entry.kind) ?? [];
      dates.push(entry.at);
      earned.set(entry.kind, dates);
    }
  }
  const badges: ProfileBadge[] = [];
  for (const rows of findings.values()) {
    const [{ group, reason }] = rows;
    const latestAt = rows.reduce((last, row) => Math.max(last, row.at), 0);
    badges.push({
      category: "Conduct", group, count: rows.length, latestAt, expiresAt: latestAt + conductWindow,
      label: rows.length > 1 ? "Repeated findings" : reason === "UndisclosedSponsor" ? "Disclosure challenge upheld" : "Proposal challenge upheld",
      description: "Final rulings against this author’s proposals in the past 90 days. Each finding expires separately."
    });
  }
  for (const [kind, dates] of earned) {
    const [label, description] = kind === "AppealReview" && dates.length >= 2
      ? ["Trusted reviewer", "Served as independent juror on at least two settled appeals."]
      : kind === "PollAuthor" && dates.length >= 3
        ? ["Regular author", "At least three public questions reached a vote."]
        : achievements[kind];
    badges.push({ category: "Achievement", label, description, count: dates.length,
      latestAt: dates.reduce((last, date) => Math.max(last, date), 0) });
  }
  // Preserve a distinct entry for every group, even if names match.
  return [...badges.sort((a, b) => Number(b.category === "Conduct") - Number(a.category === "Conduct") || b.latestAt! - a.latestAt!),
    ...current.sort((a, b) => a.group!.name.localeCompare(b.group!.name) || a.label.localeCompare(b.label))];
}
