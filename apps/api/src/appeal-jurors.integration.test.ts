import { prisma } from "@pc/db";
import { PublicApiV0ChallengeAppealsResponseSchema, PublicApiV0CommunityExportResponseSchema } from "@pc/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  const reserve = (userId: string, enabled = true, actor = owner) =>
    post(`/communities/${group}/appeal-jurors`, { actor, userId, grant: enabled, role: "Reserve" });
  const appeal = (id: string) => prisma.challengeAppeal.findUniqueOrThrow({ where: { id } });
  async function appoint(username: string, primary = false) {
    const userId = "user-" + username;
    expect((await post("/users", { username, displayName: "Appeal reviewer" })).statusCode).toBe(200);
    expect((await post(`/communities/${group}/join`, { userId })).statusCode).toBe(200);
    expect((await (primary ? grant(userId) : reserve(userId))).statusCode).toBe(200);
    return userId;
  }
  const select = (id: string, jurorId = member, selectedBy = guide) =>
    post(`/challenge-appeals/${id}/juror-selection`, { selectedBy, jurorId, selectionReason: "Refer the next eligible juror." });
  const disclose = (id: string, hasConflict: boolean, jurorId = member) =>
    post(`/juror-assignments/${id}/conflict-disclosure`, {
      jurorId, hasConflict, disclosure: hasConflict ? "I know the challenger." : "No known conflict."
    });
  const rule = (id: string, juror = member) =>
    post(`/challenge-appeals/${id}/ruling`, { juror, ruling: "Upheld", resolution: "The original finding stands." });

  beforeEach(async () => { await resetDemoData(); });
  afterEach(() => { vi.useRealTimers(); });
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

  it("keeps appointments disjoint and never takes a bond with only reserves available", async () => {
    expect((await reserve(member, true, guide)).statusCode).toBe(403);
    expect((await reserve(member)).json()).toEqual({ userId: member, appealJuror: true, role: "Reserve" });
    expect((await grant()).statusCode).toBe(409);
    expect((await grant(member, false)).statusCode).toBe(409);
    const board = await app.inject({ method: "GET", url: "/question-reviews?userId=" + owner });
    expect(board.json().groups.find((g: { id: string }) => g.id === group).members)
      .toContainEqual(expect.objectContaining({ id: member, appealJuror: true, appealJurorRole: "Reserve" }));
    const file = await openChallenge();
    expect((await file()).statusCode).toBe(409);
    expect(await prisma.bond.count({ where: { bondType: "Appeal" } })).toBe(0);
    expect((await reserve(member, false)).statusCode).toBe(200);
    expect((await grant()).statusCode).toBe(200);
    expect((await file()).statusCode).toBe(409);
  });

  it("escalates only after all primaries withdraw and the persisted deadline passes, then pays once", async () => {
    const reserve1 = await appoint("first_reserve");
    const reserve2 = await appoint("second_reserve");
    expect((await grant()).statusCode).toBe(200);
    const second = await appoint("second_primary", true);
    const id = await hearing();
    const { questionId, challengeId } = await appeal(id);
    const read = async () => (await app.inject({ method: "GET", url: "/questions/" + questionId + "?userId=" + owner })).json().question.challenges[0];
    const settle = () => post(`/questions/${questionId}/challenges/${challengeId}/settle`, { curator: guide });
    expect((await select(id, reserve1)).statusCode).toBe(403);
    const firstPick = (await select(id)).json().assignment;
    expect((await disclose(firstPick.id, false)).statusCode).toBe(200);
    const first = await disclose(firstPick.id, true);
    expect(first.json()).toMatchObject({ assignment: { status: "Withdrawn", conflictStatus: "ConflictDeclared" }, escalationAt: null });
    expect((await select(id, reserve1)).statusCode).toBe(403);
    const secondPick = (await select(id, second)).json().assignment;
    const late = await appoint("late_reserve");
    const withdrawal = Date.parse((await read()).appealClosesAt) + 1;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(withdrawal);
    const last = await disclose(secondPick.id, true, second);
    const deadline = withdrawal + 3600_000;
    const escalationAt = new Date(deadline).toISOString();
    expect(last.json()).toMatchObject({ escalationAt,
      assignment: { status: "Withdrawn", conflictStatus: "ConflictDeclared" },
      disclosureArtifact: { value: { role: "Primary", disclosedAt: withdrawal, escalationAt } } });
    expect(await read()).toMatchObject({ appealPending: true, escalationAt });
    expect((await settle()).statusCode).toBe(409);
    expect((await select(id, member)).statusCode).toBe(403);
    expect((await rule(id, second)).statusCode).toBe(403);
    vi.setSystemTime(deadline - 1);
    expect((await select(id, reserve1)).statusCode).toBe(409);
    expect((await select(id, reserve2)).statusCode).toBe(403);
    expect((await post(`/challenge-appeals/${id}/juror-selection`, {
      selectedBy: guide, jurorId: reserve1, selectionReason: "Force an early selection.", escalationAt: withdrawal
    })).statusCode).toBe(400);
    expect(await prisma.bond.count({ where: { questionId, status: "Escrowed" } })).toBe(3);
    vi.setSystemTime(deadline);
    expect((await select(id, late)).statusCode).toBe(403);
    const picks = await Promise.all([select(id, reserve1), select(id, reserve1)]);
    expect(picks.map(p => p.statusCode).sort()).toEqual([200, 409]);
    const picked = picks.find(p => p.statusCode === 200)!.json();
    expect(picked.selectionArtifact.value).toMatchObject({
      role: "Reserve", escalationAt, selectedAt: deadline, selectionRule: "first-eligible-reserve-after-escalation",
      withdrawals: [
        { jurorId: member, selectionHash: firstPick.selectionHash, conflictDisclosureHash: first.json().disclosureArtifact.hash },
        { jurorId: second, selectionHash: secondPick.selectionHash, conflictDisclosureHash: last.json().disclosureArtifact.hash }
      ],
      ineligibleActors: expect.arrayContaining([second, member, owner, guide, challenger])
    });
    expect((await rule(id, reserve1)).statusCode).toBe(409);
    vi.setSystemTime(deadline + 1000);
    expect((await disclose(picked.assignment.id, true, reserve1)).json().escalationAt).toBe(escalationAt);
    const next = (await select(id, reserve2)).json();
    expect(next.selectionArtifact.value).toMatchObject({ role: "Reserve", escalationAt });
    expect((await disclose(next.assignment.id, false, reserve2)).statusCode).toBe(200);
    expect((await settle()).statusCode).toBe(409);
    const verdict = await rule(id, reserve2);
    expect(verdict.json().resolutionArtifact.value).toMatchObject({ juror: reserve2, role: "Reserve", escalationAt });
    expect(await prisma.bond.count({ where: { questionId, status: "Escrowed" } })).toBe(3);
    expect((await settle()).statusCode).toBe(200);
    expect((await settle()).statusCode).toBe(409);
    expect(await read()).toMatchObject({ appealPending: false, escalationAt: null, finalRuling: "Sustained" });
    const records = await app.inject({ method: "GET", url: "/questions/" + questionId + "/challenge-appeals?userId=" + owner });
    expect(PublicApiV0ChallengeAppealsResponseSchema.parse(records.json()).appeals[0])
      .toMatchObject({ status: "Upheld", escalationAt, resolvedBy: reserve2 });
    const exported = await app.inject({ method: "GET", url: "/communities/" + group + "/export?userId=" + guide });
    PublicApiV0CommunityExportResponseSchema.parse(exported.json());
    const { bundle, protocol, exportArtifact } = exported.json();
    expect(protocol.authority.appealJurorSelection.reserveRule).toBe("first-eligible-reserve-after-escalation");
    expect(exportArtifact.artifact.challengeAppeals[0]).toMatchObject({ escalationAt, resolvedBy: reserve2 });
    for (const evidence of [last.json().disclosureArtifact, picked.selectionArtifact, next.selectionArtifact, verdict.json().resolutionArtifact]) {
      expect(bundle.artifacts).toContainEqual(expect.objectContaining({ hash: evidence.hash, value: evidence.value }));
    }
    expect(await prisma.reputationEvent.findMany({ where: { sourceId: id } })).toEqual([
      expect.objectContaining({ account: reserve2, reason: "JurorService" })
    ]);
  });

  it("starts the deadline on a final owner revocation, including an unassigned primary, and blocks replacements", async () => {
    expect((await grant()).statusCode).toBe(200);
    const second = await appoint("alternate_primary", true);
    const backup = await appoint("preappointed_backup");
    const a = await hearing(), b = await hearing();
    expect((await select(a)).statusCode).toBe(200);
    expect((await grant(member, false)).statusCode).toBe(200);
    expect((await appeal(a)).escalationAt).toBeNull();
    expect((await select(a, second)).statusCode).toBe(200);
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    expect((await grant(second, false)).statusCode).toBe(200);
    const deadline = now + 3600_000;
    for (const id of [a, b]) {
      expect((await appeal(id)).escalationAt?.getTime()).toBe(deadline);
      expect((await select(id, backup)).statusCode).toBe(409);
    }
    vi.setSystemTime(deadline + 1);
    expect((await reserve(backup, false)).statusCode).toBe(200);
    expect((await reserve(backup)).statusCode).toBe(200);
    expect((await grant()).statusCode).toBe(200);
    for (const id of [a, b]) {
      expect((await appeal(id)).escalationAt?.getTime()).toBe(deadline);
      expect((await select(id, backup)).statusCode).toBe(403);
      expect((await select(id, member)).statusCode).toBe(403);
      expect(await prisma.bond.findFirst({ where: { challengeAppealId: id } })).toMatchObject({ status: "Escrowed" });
    }
  });

  it("keeps a result challenged while a reserve waits and rejects conflicted or revoked reserves", async () => {
    expect((await grant()).statusCode).toBe(200);
    expect((await reserve(guide)).statusCode).toBe(200);
    expect((await reserve(challenger)).statusCode).toBe(200);
    const first = await appoint("reserve_first");
    const next = await appoint("reserve_next");
    const questionId = "question-geese-demo";
    const accepted = await post("/questions/" + questionId + "/accept", { curator: guide });
    const poll = "/polls/" + accepted.json().poll.id;
    const { credential } = (await post("/credentials/demo-resident", { holderAlias: "reserve-voter" })).json();
    expect((await post(poll + "/vote", {
      credentialId: credential.credentialId, credentialSecret: credential.secret, choice: "support"
    })).statusCode).toBe(200);
    expect((await post(poll + "/close", { curator: guide, simulateDeadline: true })).statusCode).toBe(200);
    expect((await post(poll + "/tally", { curator: guide })).statusCode).toBe(200);
    const opened = await post(poll + "/results/challenges", {
      challenger, reasonCode: "TallyProofFailure", evidence: "One supporting record needs review."
    });
    const path = poll + "/results/challenges/" + opened.json().resultChallenge.id;
    expect((await post(path + "/ruling", { juror: guide, ruling: "Rejected", resolution: "Reviewed supporting records." })).statusCode).toBe(200);
    const id = (await post(path + "/appeals", { appellantId: challenger, appeal: "Check the last record." })).json().appeal.id;
    const picked = (await select(id)).json().assignment;
    const recusal = (await disclose(picked.id, true)).json();
    const question = await app.inject({ method: "GET", url: "/questions/" + questionId + "?userId=" + owner });
    expect(question.json().question.poll.resultChallenges[0]).toMatchObject({ appealPending: true, escalationAt: recusal.escalationAt });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(recusal.escalationAt));
    expect((await post(poll + "/finalize", { curator: guide })).statusCode).toBe(409);
    expect((await post(path + "/settle", { curator: guide })).statusCode).toBe(409);
    expect((await select(id, guide, owner)).statusCode).toBe(403);
    expect((await select(id, challenger)).statusCode).toBe(403);
    const assignment = (await select(id, first)).json().assignment;
    expect((await disclose(assignment.id, false, first)).statusCode).toBe(200);
    expect((await reserve(first, false)).statusCode).toBe(200);
    expect((await rule(id, first)).statusCode).toBe(403);
    const replacement = (await select(id, next)).json().assignment;
    expect((await disclose(replacement.id, false, next)).statusCode).toBe(200);
    expect((await rule(id, next)).statusCode).toBe(200);
    expect((await post(path + "/settle", { curator: guide })).statusCode).toBe(200);
    expect((await post(poll + "/finalize", { curator: guide })).statusCode).toBe(200);
  });
});
