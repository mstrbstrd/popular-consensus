import type { Prisma } from "@pc/db";

// Outside review is for public cases only. The referring group approves
// another group in advance. Only that home group's owner can nominate people.
export async function eligibleCouncil(
  tx: Prisma.TransactionClient,
  caseGroupId: string, audience: string, challengedAt: Date,
  excluded: string[], source: Prisma.CommunityMembershipSourceWhereInput,
  role: "Council" | "Arbitrator" = "Council", priorHomes: string[] = []
) {
  if (audience !== "Public") return [];
  const partners = await tx.appealCouncilPartner.findMany({
    where: {
      communityId: caseGroupId, approvedAt: { lt: challengedAt }, community: { visibility: "Public" },
      homeCommunity: {
        kind: "Group", registryStatus: "Active", visibility: "Public",
        emergencySuspensions: { none: { status: "Active" } }
      }
    },
    select: {
      homeCommunityId: true, approvedBy: true, approvedAt: true,
      homeCommunity: { select: {
        createdBy: true,
        memberships: { where: { role: "Owner", status: "Active" }, select: { userId: true } }
      } }
    }
  });
  if (!partners.length) return [];
  const caseOwners = await tx.communityMember.findMany({
    where: { communityId: caseGroupId, status: "Active", role: "Owner" }, select: { userId: true }
  });
  const owners = new Set(caseOwners.map(m => m.userId));
  const priorMembers = priorHomes.length ? await tx.communityMember.findMany({
    where: { communityId: { in: priorHomes }, status: "Active" }, select: { userId: true }
  }) : [];
  const conflictedOwners = new Set([...owners, ...excluded, ...priorMembers.map(m => m.userId)]);
  const approved = partners.filter(({ homeCommunityId, homeCommunity, approvedBy }) =>
    homeCommunityId !== caseGroupId && !priorHomes.includes(homeCommunityId) && owners.has(approvedBy) && !conflictedOwners.has(homeCommunity.createdBy) &&
    !homeCommunity.memberships.some(m => conflictedOwners.has(m.userId)));
  if (!approved.length) return [];
  // Serialize the decision with revocations by the outside owner. The
  // receiving group's lock already protects local changes and assignments.
  await tx.$queryRaw`SELECT j."userId" FROM "AppealJuror" j
    JOIN "AppealCouncilPartner" p ON p."homeCommunityId" = j."communityId"
    WHERE p."communityId" = ${caseGroupId} AND j."role" = ${role}
    ORDER BY j."communityId", j."userId" FOR SHARE OF j`;
  const homeIds = approved.map(p => p.homeCommunityId);
  const nominees = await tx.appealJuror.findMany({
    where: {
      communityId: { in: homeIds }, role, appointedAt: { lt: challengedAt },
      membership: { status: "Active", user: { memberships: { none: { communityId: { in: [caseGroupId, ...priorHomes] }, status: "Active" } } } },
      userId: { notIn: excluded }
    },
    orderBy: [{ appointedAt: "asc" }, { userId: "asc" }, { communityId: "asc" }]
  });
  const direct = await tx.communityMembershipSource.findMany({
    where: { ...source, communityId: { in: homeIds }, userId: { in: nominees.map(n => n.userId) } },
    select: { communityId: true, userId: true }
  });
  const byHome = new Map(approved.map(p => [p.homeCommunityId, p]));
  const members = new Map<string, Set<string>>();
  for (const { communityId, userId } of direct) {
    if (!members.has(communityId)) members.set(communityId, new Set());
    members.get(communityId)!.add(userId);
  }
  return nominees.flatMap(n => {
    const partner = byHome.get(n.communityId);
    if (!partner || n.appointedBy === partner.approvedBy ||
        !partner.homeCommunity.memberships.some(m => m.userId === n.appointedBy) ||
        !members.get(n.communityId)?.has(n.userId)) return [];
    return [{ ...n, approvedBy: partner.approvedBy, approvedAt: partner.approvedAt }];
  });
}
