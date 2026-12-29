import type { Prisma } from "@pc/db";
import { profileBadges, type ProfileEvidence } from "@pc/shared";

const active = { visibility: "Public", registryStatus: "Active" };
const publicQuestion: Prisma.QuestionWhereInput = {
  audience: "Public", status: { notIn: ["Superseded", "Drafted"] },
  OR: [{ communityId: null }, { community: { is: active } }]
};
const voted = { status: "Selected", councilHomeId: { not: null }, councilVoteHash: { not: null }, conflictStatus: "Clear" };
const outcome = {
  challenger: true, finalRuling: true, settledAt: true,
  appeals: { select: { appellantId: true, status: true, resolvedBy: true,
    jurorAssignments: { where: voted, select: { jurorId: true } } } }
} as const;

// Everyone sees the same public evidence, including the profile owner. Never
// inspect ballots, restricted audiences, editorial drafts or raw point totals.
export async function publicProfileBadges(
  db: Prisma.TransactionClient, userId: string, direct: Prisma.CommunityMemberWhereInput
) {
  const now = new Date();
  const settled = {
    finalRuling: { in: ["Sustained", "Rejected", "Remanded"] },
    settledAt: { lte: now },
    appeals: { none: { status: "Pending" } }
  };
  const participation = [
    { challenger: userId },
    { appeals: { some: { OR: [{ appellantId: userId }, { resolvedBy: userId },
      { jurorAssignments: { some: { ...voted, jurorId: userId } } }] } } }
  ];
  const [memberships, polls, proposals, results] = await Promise.all([
    db.communityMember.findMany({
      where: { AND: [direct, {
        community: { is: { ...active, kind: "Group", emergencySuspensions: { none: { status: "Active" } } } },
        OR: [{ role: { in: ["Owner", "Moderator"] } }, { appealJuror: { isNot: null } },
          { community: { is: { questionModerators: { some: { userId } } } } }]
      }] },
      select: {
        role: true, appealJuror: { select: { role: true } },
        community: { select: { id: true, name: true, questionModerators: { where: { userId }, select: { assignedAt: true } } } }
      }
    }),
    db.question.findMany({
      where: { ...publicQuestion, proposer: userId, poll: { is: { status: { not: "Configured" } } },
        status: { in: ["Open", "Closed", "ResultPublished", "ResultChallenged", "Corrected", "Finalized", "Archived"] } },
      select: { opensAt: true }
    }),
    db.challenge.findMany({
      where: { ...settled, question: { is: publicQuestion },
        OR: [...participation, { question: { is: { proposer: userId } } }] },
      select: { ...outcome, reasonCode: true, question: { select: { proposer: true,
        community: { select: { id: true, name: true, kind: true } } } } }
    }),
    db.resultChallenge.findMany({
      where: { ...settled, poll: { is: { question: { is: publicQuestion } } }, OR: participation },
      select: outcome
    })
  ]);

  const evidence: ProfileEvidence[] = [];
  for (const { role, community, appealJuror } of memberships) {
    const group = { id: community.id, name: community.name };
    if (role === "Owner") evidence.push({ kind: "Admin", group });
    else if (role === "Moderator" || community.questionModerators.length) evidence.push({ kind: "Moderator", group });
    if (appealJuror) evidence.push({
      kind: appealJuror.role === "Arbitrator" ? "Arbitrator" : appealJuror.role === "Council" ? "CouncilJuror" : appealJuror.role === "Reserve" ? "ReserveJuror" : "AppealJuror", group
    });
  }
  for (const poll of polls) evidence.push({ kind: "PollAuthor", at: poll.opensAt.getTime() });
  // A flaw in a tally is never attributed to the person who asked the question.
  for (const { question, finalRuling, settledAt, reasonCode } of proposals) {
    if (question.proposer !== userId || question.community?.kind !== "Group" || finalRuling !== "Sustained" || !settledAt) continue;
    const { id, name } = question.community;
    evidence.push({ kind: "Finding", group: { id, name }, reason: reasonCode, at: settledAt.getTime() });
  }
  for (const challenge of [...proposals, ...results]) {
    if (!challenge.settledAt) continue;
    const at = challenge.settledAt.getTime();
    if (challenge.finalRuling === "Sustained" && challenge.challenger === userId) evidence.push({ kind: "ChallengeWon", at });
    for (const appeal of challenge.appeals) {
      if (appeal.status === "Overturned" && appeal.appellantId === userId) evidence.push({ kind: "AppealWon", at });
      const served = appeal.resolvedBy === userId || appeal.jurorAssignments.some(a => a.jurorId === userId);
      if (served && (appeal.status === "Overturned" || appeal.status === "Upheld")) {
        evidence.push({ kind: "AppealReview", at });
      }
    }
  }
  return profileBadges(evidence, now.getTime());
}
