import { prisma } from "@pc/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { config } from "./config";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("standing jurors for bonded appeals", () => {
  const app = buildServer();
  const group = "community-vancouver", owner = "demo-proposer", guide = "demo-curator";
  const member = "demo-resident", challenger = "demo-challenger", alternate = "user-backup_juror";
  const post = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });
  const grant = (userId = member, enabled = true, actor = owner) =>
    post(`/communities/${group}/appeal-jurors`, { actor, userId, grant: enabled });
  const select = (id: string, jurorId = member, selectedBy = guide) =>
    post(`/challenge-appeals/${id}/juror-selection`, { selectedBy, jurorId, selectionReason: "Refer the next eligible juror." });
  const disclose = (id: string, hasConflict: boolean, jurorId = member) =>
    post(`/juror-assignments/${id}/conflict-disclosure`, {
      jurorId, hasConflict, disclosure: hasConflict ? "I know the challenger." : "No known conflict."
    });
  const rule = (id: string, juror = member) =>
    post(`/challenge-appeals/${id}/ruling`, { juror, ruling: "Upheld", resolution: "The original finding stands." });

  beforeEach(async () => { await resetDemoData(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function openChallenge() {
    const created = await post("/questions", {
      title: "Should the club sponsor a free open day?", body: "A local registry question about a festival.",
      sponsorDisclosure: "No sponsor.", proposer: owner, communityId: group
    });
    expect(created.statusCode).toBe(200);
    const path = `/questions/${created.json().question.id}/challenges`;
    const opened = await post(path, { reasonCode: "UndisclosedSponsor", evidence: "A vendor will pay.", challenger });
    expect(opened.statusCode).toBe(200);
    const challenge = path + "/" + opened.json().challenge.id;
    const resolve = () => post(challenge + "/ruling", { ruling: "Sustained", juror: guide, resolution: "The vendor is a sponsor." });
    const rulings = await Promise.all([resolve(), resolve()]);
    expect(rulings.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(await prisma.reputationEvent.count({ where: { sourceId: opened.json().challenge.id, account: guide } })).toBe(1);
    return () => post(challenge + "/appeals", { appellantId: owner, appeal: "The vendor only loaned equipment." });
  }

  async function hearing() {
    const file = await openChallenge();
    const responses = await Promise.all([file(), file()]);
    expect(responses.map(r => r.statusCode).sort()).toEqual([200, 409]);
    return responses.find(r => r.statusCode === 200)!.json().appeal.id as string;
  }

  it("limits appointments to owners and direct members without conferring other powers", async () => {
    expect((await grant(owner)).statusCode).toBe(403);
    expect((await grant(member, true, guide)).statusCode).toBe(403);
    expect((await grant("missing")).statusCode).toBe(403);
    expect((await grant()).statusCode).toBe(200);
    expect((await post("/questions/question-geese-demo/accept", { curator: member })).statusCode).toBe(403);
    const board = await app.inject({ method: "GET", url: "/question-reviews?userId=" + member });
    expect(board.json().groups).not.toContainEqual(expect.objectContaining({ id: group }));
    const ownerBoard = await app.inject({ method: "GET", url: "/question-reviews?userId=" + owner });
    const groupRow = ownerBoard.json().groups.find((g: { id: string }) => g.id === group);
    expect(groupRow.members).toContainEqual(expect.objectContaining({ id: member, moderator: false, appealJuror: true }));
    const guideBoard = await app.inject({ method: "GET", url: "/question-reviews?userId=" + guide });
    expect(guideBoard.body).not.toContain("appealJuror");
    const previous = config.requireAuth;
    config.requireAuth = true;
    try { expect((await grant()).statusCode).toBe(401); }
    finally { config.requireAuth = previous; }
    await prisma.communityMembershipSource.updateMany({
      where: { communityId: group, userId: member }, data: { status: "Inactive" }
    });
    expect((await grant()).statusCode).toBe(403);
  });

  it("rejects late, self-selected, revoked and reappointed jurors without consuming the bond", async () => {
    const first = await openChallenge();
    expect((await first()).statusCode).toBe(409);
    expect((await grant()).statusCode).toBe(200);
    expect((await first()).statusCode).toBe(409);
    expect(await prisma.challengeAppeal.count()).toBe(0);
    expect(await prisma.bond.count({ where: { bondType: "Appeal" } })).toBe(0);
    expect(await prisma.registryEvent.count({ where: { eventType: "ChallengeAppealed" } })).toBe(0);
    const id = await hearing();
    expect((await select(id, member, member)).statusCode).toBe(403);
    expect((await select(id, member, challenger)).statusCode).toBe(403);
    expect((await rule(id)).statusCode).toBe(403);
    const selected = await select(id);
    expect(selected.statusCode).toBe(200);
    const assignmentId = selected.json().assignment.id;
    expect((await disclose(assignmentId, false, guide)).statusCode).toBe(403);
    expect((await post(`/juror-assignments/${assignmentId}/conflict-disclosure`, { jurorId: member })).statusCode).toBe(400);
    expect((await disclose(assignmentId, false)).statusCode).toBe(200);
    expect((await grant(member, false)).statusCode).toBe(200);
    expect((await rule(id)).statusCode).toBe(403);
    expect((await grant()).statusCode).toBe(200);
    expect((await select(id)).statusCode).toBe(403);
    expect((await rule(id)).statusCode).toBe(403);
    expect(await prisma.jurorAssignment.findUnique({ where: { id: assignmentId } })).toMatchObject({ status: "Withdrawn" });
    expect(await prisma.bond.findFirst({ where: { challengeAppealId: id } })).toMatchObject({ status: "Escrowed" });
    expect(await prisma.reputationEvent.count({ where: { sourceId: id } })).toBe(0);
  });

  it("enforces the pre-challenge order and moves a recused juror's case to the next eligible member", async () => {
    expect((await grant()).statusCode).toBe(200);
    expect((await post("/users", { username: "backup_juror", displayName: "Backup reviewer" })).statusCode).toBe(200);
    expect((await post(`/communities/${group}/join`, { userId: alternate })).statusCode).toBe(200);
    expect((await grant(alternate)).statusCode).toBe(200);
    const id = await hearing();
    expect((await select(id, alternate)).statusCode).toBe(403);
    const picks = await Promise.all([select(id), select(id)]);
    expect(picks.map(pick => pick.statusCode).sort()).toEqual([200, 409]);
    const assignment = picks.find(pick => pick.statusCode === 200)!.json().assignment;
    expect((await disclose(assignment.id, false)).statusCode).toBe(200);
    expect((await disclose(assignment.id, true)).statusCode).toBe(200);
    expect((await disclose(assignment.id, false)).statusCode).toBe(403);
    expect((await select(id)).statusCode).toBe(403);
    expect((await rule(id)).statusCode).toBe(403);
    const next = await select(id, alternate);
    expect(next.statusCode).toBe(200);
    expect(next.json().selectionArtifact.value.ineligibleActors).toContain(member);
    expect((await disclose(next.json().assignment.id, false, alternate)).statusCode).toBe(200);
    expect((await rule(id, alternate)).statusCode).toBe(200);
    expect((await disclose(next.json().assignment.id, true, alternate)).statusCode).toBe(409);
    expect((await select(id, alternate)).statusCode).toBe(409);
    expect(await prisma.reputationEvent.findMany({ where: { sourceId: id } })).toEqual([
      expect.objectContaining({ account: alternate, reason: "JurorService" })
    ]);
  });
});
