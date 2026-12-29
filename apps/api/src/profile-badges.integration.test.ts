import { prisma } from "@pc/db";
import type { ProfileBadge } from "@pc/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("public profile badges", () => {
  const app = buildServer();
  const group = "community-vancouver", owner = "demo-proposer", resident = "demo-resident", guide = "demo-curator";
  const challenger = "demo-challenger", questionId = "question-geese-demo";

  async function badges(userId: string): Promise<ProfileBadge[]> {
    const response = await app.inject({ method: "GET", url: "/profiles/resolve?userId=" + userId });
    expect(response.statusCode).toBe(200);
    return response.json().badges;
  }

  beforeEach(async () => { await resetDemoData(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("shows separate current roles and omits private ownership, inherited membership and revoked appointments", async () => {
    const guideBadges = await badges(guide);
    expect(guideBadges.filter(b => b.label === "Group admin")).toHaveLength(4);
    expect(guideBadges).toContainEqual(expect.objectContaining({ label: "Moderator", group: { id: group, name: "Neighbourhood Square" } }));
    expect(await badges(resident)).toEqual([]); // Owns the private co-op.
    async function change(endpoint: string, grant: boolean) {
      const result = await app.inject({ method: "POST", url: "/communities/" + group + "/" + endpoint,
        payload: { actor: owner, userId: resident, grant } });
      expect(result.statusCode).toBe(200);
    }
    await change("question-moderators", true);
    await change("appeal-jurors", true);
    expect((await badges(resident)).map(b => b.label)).toEqual(["Appeal juror", "Moderator"]);
    await change("question-moderators", false);
    expect((await badges(resident)).map(b => b.label)).toEqual(["Appeal juror"]);
    await prisma.communityMembershipSource.updateMany({
      where: { communityId: group, userId: resident }, data: { sourceType: "ChildCommunity" }
    });
    expect(await badges(resident)).toEqual([]);
  });

  it("shows reserve appointments only while the public group role is active", async () => {
    const appoint = (grant: boolean) => app.inject({ method: "POST", url: "/communities/" + group + "/appeal-jurors",
      payload: { actor: owner, userId: resident, grant, role: "Reserve" } });
    expect((await appoint(true)).statusCode).toBe(200);
    expect(await badges(resident)).toMatchObject([
      { category: "Role", label: "Reserve juror", group: { id: group, name: "Neighbourhood Square" } }
    ]);
    await prisma.community.update({ where: { id: group }, data: { visibility: "Private" } });
    expect(await badges(resident)).toEqual([]);
    await prisma.community.update({ where: { id: group }, data: { visibility: "Public" } });
    expect((await appoint(false)).statusCode).toBe(200);
    expect(await badges(resident)).toEqual([]);
  });

  it("waits for settlement, excludes overturned findings and never reveals restricted outcomes", async () => {
    const id = "profile-test";
    const decision = new Date(Date.now() - 2000);
    const settledAt = new Date(Date.now() - 1000);
    const challenge = {
      id, challenger, questionId, challengeBondId: "test-bond", reasonCode: "UndisclosedSponsor",
      evidenceHash: "test-evidence", jurorPoolId: "test-pool", ruling: "Sustained", appealClosesAt: decision
    };
    await prisma.challenge.create({ data: challenge });
    const conduct = async () => (await badges(owner)).filter(b => b.category === "Conduct");
    expect(await conduct()).toEqual([]);
    expect(await badges(challenger)).toEqual([]);
    await prisma.challengeAppeal.create({ data: {
      id, questionId, challengeId: id, appellantId: owner, targetType: "QuestionChallenge",
      appealBondId: "test-appeal", appealHash: "test", appealedRuling: "Sustained"
    } });
    expect(await conduct()).toEqual([]);
    await prisma.challengeAppeal.update({ where: { id }, data: {
      status: "Overturned", resolvedBy: resident, resolutionHash: "test", resolvedAt: decision
    } });
    expect((await badges(owner)).some(b => b.label === "Appeal won")).toBe(false);
    await prisma.challenge.update({ where: { id }, data: { settledAt, finalRuling: "Rejected" } });
    expect(await conduct()).toEqual([]);
    expect(await badges(challenger)).toEqual([]);
    expect((await badges(owner)).some(b => b.label === "Appeal won")).toBe(true);
    expect((await badges(resident)).map(b => b.label)).toEqual(["Jury service"]);
    await prisma.challenge.create({ data: { ...challenge, id: "second", settledAt, finalRuling: "Sustained" } });
    expect(await conduct()).toMatchObject([{ label: "Disclosure challenge upheld", count: 1, latestAt: settledAt.getTime() }]);
    expect((await badges(challenger)).map(b => b.label)).toEqual(["Challenge won"]);
    for (const audience of ["Members", "Followers"]) {
      await prisma.question.update({ where: { id: questionId }, data: { audience } });
      expect(await conduct()).toEqual([]);
      expect(await badges(challenger)).toEqual([]);
      expect(await badges(resident)).toEqual([]);
      expect((await badges(owner)).some(b => b.label === "Appeal won")).toBe(false);
    }
    await prisma.question.update({ where: { id: questionId }, data: { audience: "Public" } });
    await prisma.community.update({ where: { id: group }, data: { visibility: "Private" } });
    expect(await badges(challenger)).toEqual([]);
    expect(await badges(owner)).toEqual([]);
  });

  it("counts only questions that reached a public vote", async () => {
    const result = await app.inject({ method: "POST", url: "/questions/" + questionId + "/accept", payload: { curator: guide } });
    expect(result.statusCode).toBe(200);
    expect((await badges(owner)).find(b => b.label === "Poll author")).toMatchObject({ count: 1 });
    await prisma.question.update({ where: { id: questionId }, data: { audience: "Members" } });
    expect((await badges(owner)).find(b => b.label === "Poll author")).toBeUndefined();
  });
});
