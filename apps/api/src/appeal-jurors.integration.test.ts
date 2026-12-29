import { prisma } from "@pc/db";
import { PublicApiV0ChallengeAppealsResponseSchema, PublicApiV0CommunityExportResponseSchema } from "@pc/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "./config";
import { resetDemoData } from "./seed";
import { buildServer, sweepAppealDeadlines } from "./server";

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
  const rule = (id: string, juror = member, ruling = "Upheld") =>
    post(`/challenge-appeals/${id}/ruling`, { juror, ruling,
      resolution: ruling === "Upheld" ? "The original finding stands." : "The record contradicts the finding." });

  beforeEach(async () => { await resetDemoData(); });
  afterEach(() => { vi.useRealTimers(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function openChallenge(audience = "Public") {
    const created = await post("/questions", {
      title: "Should the club sponsor a free open day?", body: "A local registry question about a festival.",
      sponsorDisclosure: "No sponsor.", proposer: owner, communityId: group, audience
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

  async function council(enable = true, homeOwner = "user-library_owner") {
    if (homeOwner === "user-library_owner") expect((await post("/users", { username: "library_owner", displayName: "Library owner" })).statusCode).toBe(200);
    const home = (await post("/communities", {
      name: "Library Circle", slug: "library-circle", creatorId: homeOwner, description: "A separate public association."
    })).json().community.id as string;
    const approve = (grant = true, actor = owner) =>
      post(`/communities/${group}/appeal-council`, { actor, homeCommunityId: home, grant });
    const nominate = (userId: string, grant = true, actor = homeOwner) =>
      post(`/communities/${home}/appeal-jurors`, { actor, userId, grant, role: "Council" });
    async function add(username: string) {
      const userId = "user-" + username;
      expect((await post("/users", { username, displayName: "Library delegate" })).statusCode).toBe(200);
      expect((await post(`/communities/${home}/join`, { userId })).statusCode).toBe(200);
      expect((await nominate(userId)).statusCode).toBe(200);
      return userId;
    }
    const first = await add("delegate_one"), second = await add("delegate_two"), third = await add("delegate_three");
    if (enable) expect((await approve()).statusCode).toBe(200);
    return { home, first, second, third, nominate, approve, add };
  }

  async function guild() {
    const creatorId = "user-guild_owner", arbitrator = "user-final_hearing";
    expect((await post("/users", { username: "guild_owner", displayName: "Mediation owner" })).statusCode).toBe(200);
    const home = (await post("/communities", {
      name: "Mediation Guild", slug: "mediation-guild", creatorId, description: "A separate public association."
    })).json().community.id;
    const appoint = (userId: string, grant = true) =>
      post("/communities/" + home + "/appeal-jurors", { actor: creatorId, userId, grant, role: "Arbitrator" });
    const approve = (grant = true) => post("/communities/" + group + "/appeal-council", { actor: owner, homeCommunityId: home, grant });
    async function add(username: string) {
      const userId = "user-" + username;
      expect((await post("/users", { username, displayName: "Independent arbitrator" })).statusCode).toBe(200);
      expect((await post("/communities/" + home + "/join", { userId })).statusCode).toBe(200);
      expect((await appoint(userId)).statusCode).toBe(200);
      return userId;
    }
    await add("final_hearing");
    expect((await approve()).statusCode).toBe(200);
    return { home, arbitrator, appoint, approve, add };
  }

  const arbitration = async (id: string, userId: string) =>
    (await app.inject({ method: "GET", url: "/challenge-appeals/" + id + "/arbitration?userId=" + userId })).json();
  const refund = (id: string) => post("/challenge-appeals/" + id + "/refund", { actor: challenger });
  function move(timestamp: number) {
    if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(timestamp);
  }

  it("lets only an independent preappointed arbitrator accept a stalled split, disclose and settle the decision", async () => {
    const { first, second, third, home: councilGroup } = await council();
    const { home, arbitrator, add } = await guild();
    const choices = (await app.inject({ method: "GET", url: "/question-reviews?userId=" + owner })).json()
      .groups.find((g: { id: string }) => g.id === group).councilPartners;
    expect(choices).toContainEqual({ id: home, name: "Mediation Guild", enabled: true, arbitrators: 1, delegates: 0 });
    const tied = await add("dual_member");
    expect((await post("/communities/" + councilGroup + "/join", { userId: tied })).statusCode).toBe(200);
    await grant();
    const id = await hearing();
    const { questionId, challengeId, arbitrationAt, refundAt, createdAt } = await appeal(id);
    const settle = () => post("/questions/" + questionId + "/challenges/" + challengeId + "/settle", { curator: arbitrator });
    const start = createdAt.getTime() + 72 * 3600_000, deadline = start + 24 * 3600_000;
    expect(arbitrationAt?.getTime()).toBe(start);
    expect(refundAt?.getTime()).toBe(deadline);
    await reachReserve(id);
    move((await appeal(id)).councilAt!.getTime());
    const { assignments } = (await select(id, first)).json();
    for (const assignment of assignments) expect((await disclose(assignment.id, false, assignment.jurorId)).statusCode).toBe(200);
    expect((await rule(id, first)).json().appeal.status).toBe("Pending");
    expect((await rule(id, second, "Overturned")).json().appeal.status).toBe("Pending");
    move(start - 1);
    expect((await select(id, arbitrator, arbitrator)).statusCode).toBe(403);
    expect(await arbitration(id, arbitrator)).toMatchObject({ active: false, eligible: false, canSettle: false });
    move(start);
    expect((await rule(id, third)).statusCode).toBe(403);
    for (const juror of [owner, guide, first, second, third, member, tied]) expect((await select(id, juror, juror)).statusCode).toBe(403);
    expect(await arbitration(id, arbitrator)).toMatchObject({
      eligible: true, active: true, status: "Pending", assignment: null, evidence: "A vendor will pay.",
      appeal: "The vendor only loaned equipment.", resolution: "The vendor is a sponsor."
    });
    expect(await arbitration(id, first)).not.toHaveProperty("evidence");
    const chosen = (await select(id, arbitrator, arbitrator)).json();
    expect(chosen.selectionArtifact.value).toMatchObject({
      role: "Arbitrator", homeCommunityId: home, arbitrationAt: arbitrationAt!.toISOString(), refundAt: refundAt!.toISOString()
    });
    expect(chosen.selectionArtifact.value.timedOut.map((t: { jurorId: string }) => t.jurorId).sort()).toEqual([first, second, third].sort());
    expect((await rule(id, arbitrator)).statusCode).toBe(409);
    expect((await disclose(chosen.assignment.id, false, arbitrator)).statusCode).toBe(200);
    expect((await settle()).statusCode).toBe(403);
    move(deadline - 1);
    expect((await refund(id)).statusCode).toBe(409);
    const verdict = (await rule(id, arbitrator)).json();
    expect(verdict.appeal).toMatchObject({ status: "Upheld", resolvedBy: arbitrator });
    expect(verdict.resolutionArtifact.value).toMatchObject({ role: "Arbitrator", juror: arbitrator, homeCommunityId: home });
    expect(await arbitration(id, arbitrator)).toMatchObject({ active: false, eligible: false, canSettle: true, resolvedBy: arbitrator });
    move(deadline);
    expect((await refund(id)).statusCode).toBe(409);
    expect((await settle()).json().challenge.finalRuling).toBe("Sustained");
    expect((await settle()).statusCode).toBe(409);
    expect((await prisma.reputationEvent.findMany({ where: { sourceId: id } })).map(e => e.account)).toEqual([arbitrator]);
    const badges = async (userId: string) => (await app.inject({ method: "GET", url: "/profiles/resolve?userId=" + userId })).json().badges;
    expect(await badges(first)).not.toContainEqual(expect.objectContaining({ label: "Jury service" }));
    expect(await badges(arbitrator)).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Final arbitrator" }), expect.objectContaining({ label: "Jury service" })
    ]));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
  });

  it("refunds the original owners exactly once when the arbitrator misses the deadline, even under retries", async () => {
    const { arbitrator } = await guild();
    await grant();
    const id = await hearing();
    const primary = (await select(id)).json().assignment;
    await disclose(primary.id, false);
    const { questionId, challengeId, arbitrationAt, refundAt } = await appeal(id);
    move(arbitrationAt!.getTime());
    expect((await rule(id)).statusCode).toBe(403);
    const chosen = (await select(id, arbitrator, arbitrator)).json();
    expect(chosen.selectionArtifact.value.timedOut[0].jurorId).toBe(member);
    await disclose(chosen.assignment.id, false, arbitrator);
    move(refundAt!.getTime() - 1);
    expect((await refund(id)).statusCode).toBe(409);
    expect((await post("/challenge-appeals/" + id + "/refund", { actor: owner, now: refundAt })).statusCode).toBe(400);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
    move(refundAt!.getTime());
    const [one, two, sweep, late] = await Promise.all([refund(id), refund(id), sweepAppealDeadlines(), rule(id, arbitrator)]);
    expect([one.statusCode, two.statusCode, late.statusCode, sweep.failed]).toEqual([200, 200, 409, 0]);
    expect(two.json()).toEqual(one.json());
    const receipt = one.json();
    expect(receipt).toMatchObject({
      appeal: { status: "Expired", resolvedBy: null, resolvedAt: refundAt!.toISOString() },
      challenge: { id: challengeId, finalRuling: "Expired", settledAt: refundAt!.toISOString() },
      resolutionArtifact: { hash: receipt.appeal.resolutionHash, value: { status: "Expired", appealId: id, questionId } }
    });
    expect(receipt.bonds).toHaveLength(3);
    for (const bond of receipt.bonds) expect(bond).toMatchObject({
      status: "Refunded", refundedPc: bond.amountPc, treasuryPc: 0, rewardPc: 0, slashedPc: 0,
      owner: bond.bondType === "Challenge" ? challenger : owner, settledAt: refundAt!.toISOString()
    });
    expect(await prisma.registryEvent.count({ where: { eventType: "ChallengeAppealExpired", subjectId: questionId } })).toBe(1);
    expect(await prisma.registryEvent.count({ where: { eventType: "BondSettled", subjectId: { in: receipt.bonds.map((b: {id:string}) => b.id) } } })).toBe(3);
    expect(await prisma.reputationEvent.count({ where: { sourceId: id } })).toBe(0);
    const path = "/questions/" + questionId;
    const log = await app.inject({ method: "GET", url: path + "/challenge-appeals" });
    expect(PublicApiV0ChallengeAppealsResponseSchema.parse(log.json()).appeals[0]).toMatchObject({ status: "Expired" });
    expect((await app.inject({ method: "GET", url: path })).json().question).toMatchObject({
      status: "Expired", challenges: [{ appealExpired: true, appealPending: false, appealId: id }]
    });
    expect((await post(path + "/accept", { curator: guide })).statusCode).toBe(409);
    expect((await post(path + "/challenges/" + challengeId + "/settle", { curator: guide })).statusCode).toBe(409);
    expect((await rule(id, arbitrator)).statusCode).toBe(409);
  });

  it("keeps the refund deadline through recusal and revocation, and sweeps a missed deadline after downtime", async () => {
    const { arbitrator, appoint, add } = await guild();
    const backup = await add("arbitrator_two");
    await grant();
    const id = await hearing();
    const { questionId, arbitrationAt, refundAt } = await appeal(id);
    const late = await add("late_arbitrator");
    move(arbitrationAt!.getTime());
    const selected = (await select(id, arbitrator, arbitrator)).json().assignment;
    expect((await disclose(selected.id, true, arbitrator)).statusCode).toBe(200);
    const next = (await select(id, backup, backup)).json().assignment;
    expect((await disclose(next.id, false, backup)).statusCode).toBe(200);
    expect((await appoint(backup, false)).statusCode).toBe(200);
    expect((await rule(id, backup)).statusCode).toBe(403);
    expect((await select(id, late, late)).statusCode).toBe(403);
    expect((await appeal(id)).refundAt).toEqual(refundAt);
    move(refundAt!.getTime() + 7 * 86400_000);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect((await appeal(id)).resolvedAt).toEqual(refundAt);
    expect(await prisma.bond.count({ where: { questionId, status: "Refunded" } })).toBe(3);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
  });

  it("rejects an arbitrator who joined the original group, without extending review on a replacement", async () => {
    const { arbitrator, add } = await guild();
    const backup = await add("replacement_arb");
    await grant();
    const id = await hearing();
    const { arbitrationAt, refundAt } = await appeal(id);
    move(arbitrationAt!.getTime());
    const assignment = (await select(id, arbitrator, arbitrator)).json().assignment;
    expect((await disclose(assignment.id, false, arbitrator)).statusCode).toBe(200);
    expect((await post("/communities/" + group + "/join", { userId: arbitrator })).statusCode).toBe(200);
    expect((await rule(id, arbitrator)).statusCode).toBe(403);
    const replacement = (await select(id, backup, backup)).json().assignment;
    expect((await disclose(replacement.id, false, backup)).statusCode).toBe(200);
    const verdict = await rule(id, backup, "Overturned");
    expect(verdict.json().appeal).toMatchObject({ status: "Overturned", refundAt: refundAt!.toISOString(), resolvedBy: backup });
    expect(await prisma.jurorAssignment.findUniqueOrThrow({ where: { id: assignment.id } })).toMatchObject({ status: "Ineligible" });
  });

  it("preserves legacy appeals and ignores sandbox acceleration outside a disposable rehearsal", async () => {
    await grant();
    vi.stubEnv("PC_CROWD_SANDBOX", "false");
    vi.stubEnv("PC_ARBITRATION_DELAY_SECONDS", "5");
    vi.stubEnv("PC_ARBITRATION_WINDOW_SECONDS", "1");
    try {
      const id = await hearing();
      const { createdAt, refundAt } = await appeal(id);
      expect(refundAt!.getTime() - createdAt.getTime()).toBe(96 * 3600_000);
      await prisma.challengeAppeal.update({ where: { id }, data: { arbitrationAt: null, refundAt: null } });
      move(refundAt!.getTime());
      expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
      expect((await refund(id)).statusCode).toBe(409);
      expect((await select(id)).statusCode).toBe(200);
    } finally { vi.unstubAllEnvs(); }
  });

  it("cannot refer a private dispute outside the group and refunds without an eligible arbitrator", async () => {
    const { arbitrator } = await guild();
    await grant();
    const call = await openChallenge("Members");
    const { id } = (await call()).json().appeal;
    const { arbitrationAt, refundAt } = await appeal(id);
    move(arbitrationAt!.getTime());
    expect((await select(id, arbitrator, arbitrator)).statusCode).toBe(403);
    expect(await arbitration(id, arbitrator)).not.toHaveProperty("evidence");
    move(refundAt!.getTime());
    expect((await post("/challenge-appeals/" + id + "/refund", { actor: arbitrator })).statusCode).toBe(404);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect((await appeal(id)).status).toBe("Expired");
  });

  async function reachReserve(id: string) {
    const assigned = (await select(id)).json().assignment;
    const last = (await disclose(assigned.id, true)).json();
    const deadline = Date.parse(last.escalationAt);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(deadline);
    return deadline;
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

  it("requires two independent public owners and shows only the home group's nominated role", async () => {
    const { home, first, approve, nominate } = await council(false);
    expect((await approve(true, guide)).statusCode).toBe(403);
    expect((await nominate(first, false, owner)).statusCode).toBe(403);
    expect((await post(`/communities/${group}/appeal-council`, { actor: owner, homeCommunityId: group, grant: true })).statusCode).toBe(409);
    const choices = async () => (await app.inject({ method: "GET", url: "/question-reviews?userId=" + owner })).json()
      .groups.find((g: { id: string }) => g.id === group).councilPartners;
    expect(await choices()).toContainEqual({ id: home, name: "Library Circle", enabled: false });
    expect((await approve()).json()).toEqual({ homeCommunityId: home, grant: true });
    expect(await choices()).toContainEqual({ id: home, name: "Library Circle", enabled: true });
    const badges = async () => (await app.inject({ method: "GET", url: "/profiles/resolve?userId=" + first })).json().badges;
    expect(await badges()).toMatchObject([{ category: "Role", label: "Appeals council", group: { id: home } }]);
    expect((await approve(false)).statusCode).toBe(200);
    await prisma.community.update({ where: { id: home }, data: { visibility: "Private" } });
    expect(await choices()).toEqual([]);
    expect(await badges()).toEqual([]);
    expect((await approve()).statusCode).toBe(409);
    expect((await nominate(first)).statusCode).toBe(409);
  });

  it("does not allow an owner to appoint an outside council via another group they control", async () => {
    const { approve } = await council(false, owner);
    expect((await approve()).statusCode).toBe(409);
  });

  it("excludes a council controlled by a party to the case", async () => {
    const { first } = await council(true, challenger);
    await grant();
    const id = await hearing();
    const eligible = await reachReserve(id);
    expect((await appeal(id)).councilAt).toBeNull();
    vi.setSystemTime(eligible + 3600_000);
    expect((await select(id, first)).statusCode).toBe(403);
  });

  it("shares one deadline across reserves and after both withdraw forwards only to the preapproved council", async () => {
    const { home, first, second, third, add } = await council();
    await grant();
    const a = await appoint("reserve_a"), b = await appoint("reserve_b");
    const id = await hearing();
    const late = await add("delegate_late");
    const { questionId, challengeId } = await appeal(id);
    const settle = () => post(`/questions/${questionId}/challenges/${challengeId}/settle`, { curator: guide });
    const started = (await reachReserve(id)) + 5000;
    vi.setSystemTime(started);
    const councilAt = new Date(started + 3600_000).toISOString();
    const firstReserve = (await select(id, a)).json();
    expect(firstReserve).toMatchObject({ councilAt, selectionArtifact: { value: { role: "Reserve", councilAt } } });
    vi.setSystemTime(started + 1000);
    expect((await disclose(firstReserve.assignment.id, true, a)).json().councilAt).toBe(councilAt);
    const secondReserve = (await select(id, b)).json();
    expect(secondReserve.councilAt).toBe(councilAt);
    expect((await disclose(secondReserve.assignment.id, true, b)).json().councilAt).toBe(councilAt);
    vi.setSystemTime(Date.parse(councilAt) - 1);
    expect((await select(id, first)).statusCode).toBe(403);
    const question = (await app.inject({ method: "GET", url: "/questions/" + questionId })).json().question;
    expect(question.challenges[0]).toMatchObject({ appealPending: true, councilAt });
    expect((await settle()).statusCode).toBe(409);
    vi.setSystemTime(new Date(councilAt));
    for (const blocked of [member, guide, a, b, second, late]) expect((await select(id, blocked)).statusCode).toBe(403);
    const picks = await Promise.all([select(id, first), select(id, first)]);
    expect(picks.map(p => p.statusCode).sort()).toEqual([200, 409]);
    const picked = picks.find(p => p.statusCode === 200)!.json();
    expect(picked.selectionArtifact.value).toMatchObject({
      role: "Council", councilAt, homeCommunityId: home, selectedAt: Date.parse(councilAt), approvedBy: owner,
      selectionRule: "first-three-eligible-cross-community-delegates-after-deadline", timedOut: [],
      panel: [first, second, third],
      withdrawals: [{ jurorId: member }, { jurorId: a }, { jurorId: b }]
    });
    expect(picked.assignments.map((a: { jurorId: string }) => a.jurorId)).toEqual([first, second, third]);
    expect(picked.selectionArtifacts).toHaveLength(3);
    for (const [i, jurorId] of [first, second, third].entries()) {
      expect(picked.selectionArtifacts[i].value).toMatchObject({ panel: [first, second, third], jurorId, councilAt });
      expect(picked.assignments[i].selectionHash).toBe(picked.selectionArtifacts[i].hash);
    }
    expect((await rule(id, first)).statusCode).toBe(409);
    expect((await disclose(picked.assignment.id, false, first)).json().disclosureArtifact.value)
      .toMatchObject({ role: "Council", homeCommunityId: home, councilAt });
    expect((await settle()).statusCode).toBe(409);
    const firstVote = (await rule(id, first)).json();
    expect(firstVote).toMatchObject({ appeal: { status: "Pending", resolvedBy: null }, resolutionArtifact: null,
      tally: { upheld: 1, overturned: 0 }, ballotArtifact: { value: { role: "Council", juror: first, ruling: "Upheld" } } });
    expect((await rule(id, first, "Overturned")).statusCode).toBe(409);
    expect((await settle()).statusCode).toBe(409);
    expect((await rule(id, second)).statusCode).toBe(409);
    expect((await disclose(picked.assignments[1].id, false, second)).statusCode).toBe(200);
    const verdict = (await rule(id, second)).json();
    expect(verdict.appeal).toMatchObject({ status: "Upheld", resolvedBy: null });
    expect(verdict.resolutionArtifact.value).toMatchObject({ role: "Council", councilAt, panel: [first, second, third],
      tally: { upheld: 2, overturned: 0 }, threshold: 2, ballots: [
        { juror: first, ballotHash: firstVote.ballotArtifact.hash }, { juror: second, ballotHash: verdict.ballotArtifact.hash }
      ] });
    expect((await disclose(picked.assignments[2].id, false, third)).statusCode).toBe(409);
    expect((await rule(id, third)).statusCode).toBe(409);
    const badges = async (userId: string) => (await app.inject({ method: "GET", url: "/profiles/resolve?userId=" + userId })).json().badges;
    expect(await badges(first)).not.toContainEqual(expect.objectContaining({ label: "Jury service" }));
    expect(await prisma.bond.count({ where: { questionId, status: "Escrowed" } })).toBe(3);
    const settles = await Promise.all([settle(), settle()]);
    expect(settles.map(s => s.statusCode).sort()).toEqual([200, 409]);
    expect((await prisma.reputationEvent.findMany({ where: { sourceId: id } })).map(e => e.account).sort()).toEqual([first, second].sort());
    for (const userId of [first, second]) expect(await badges(userId)).toContainEqual(expect.objectContaining({ label: "Jury service", count: 1 }));
    expect(await badges(third)).not.toContainEqual(expect.objectContaining({ label: "Jury service" }));
  });

  it.each([false, true])("marks an unresponsive reserve as timed out without inventing a recusal, cleared=%s", async cleared => {
    const { home, first, second, third } = await council();
    await grant();
    const standby = await appoint("silent_juror");
    const id = await hearing();
    const { questionId } = await appeal(id);
    await reachReserve(id);
    const { assignment, councilAt } = (await select(id, standby)).json();
    const conflictDisclosureHash = cleared ? (await disclose(assignment.id, false, standby)).json().disclosureArtifact.hash : null;
    vi.setSystemTime(new Date(councilAt));
    expect((await rule(id, standby)).statusCode).toBe(403);
    expect((await disclose(assignment.id, true, standby)).statusCode).toBe(403);
    const referred = (await select(id, first)).json();
    expect(referred.selectionArtifact.value).toMatchObject({
      role: "Council", homeCommunityId: home, councilAt, withdrawals: [{ jurorId: member }],
      timedOut: [{ jurorId: standby, selectionHash: assignment.selectionHash, conflictDisclosureHash }],
      ineligibleActors: expect.arrayContaining([member, standby, guide, challenger, owner])
    });
    const saved = await prisma.jurorAssignment.findUnique({ where: { id: assignment.id } });
    expect(saved).toMatchObject({ status: "TimedOut", conflictStatus: cleared ? "Clear" : "PendingDisclosure", conflictDisclosureHash });
    expect((await rule(id, standby)).statusCode).toBe(403);
    expect((await disclose(referred.assignment.id, false, first)).statusCode).toBe(200);
    const firstVote = (await rule(id, first)).json();
    expect((await disclose(referred.assignments[1].id, false, second)).statusCode).toBe(200);
    expect((await disclose(referred.assignments[2].id, false, third)).statusCode).toBe(200);
    const split = (await rule(id, second, "Overturned")).json();
    expect(split).toMatchObject({ appeal: { status: "Pending" }, resolutionArtifact: null, tally: { upheld: 1, overturned: 1 } });
    expect(await prisma.reputationEvent.count({ where: { sourceId: id } })).toBe(0);
    expect(await prisma.bond.count({ where: { questionId, status: "Escrowed" } })).toBe(3);
    const final = (await rule(id, third, "Overturned")).json();
    expect(final).toMatchObject({ appeal: { status: "Overturned", resolvedBy: null }, tally: { upheld: 1, overturned: 2 } });
    expect((await prisma.reputationEvent.findMany({ where: { sourceId: id } })).map(e => e.account).sort()).toEqual([first, second, third].sort());
    expect(await prisma.question.findUnique({ where: { id: questionId } })).toMatchObject({ status: "Accepted" });
    const response = await app.inject({ method: "GET", url: "/questions/" + questionId + "/challenge-appeals?userId=" + owner });
    expect(PublicApiV0ChallengeAppealsResponseSchema.parse(response.json()).appeals[0]).toMatchObject({ councilAt, resolvedBy: null });
    const exported = await app.inject({ method: "GET", url: "/communities/" + group + "/export?userId=" + guide });
    const { exportArtifact, bundle } = PublicApiV0CommunityExportResponseSchema.parse(exported.json());
    expect(exportArtifact.artifact).toMatchObject({ challengeAppeals: [{ councilAt, resolvedBy: null }] });
    expect(bundle.artifacts).toContainEqual(expect.objectContaining({ hash: referred.selectionArtifact.hash, value: referred.selectionArtifact.value }));
    for (const ballot of [firstVote.ballotArtifact, split.ballotArtifact, final.ballotArtifact]) {
      expect(bundle.artifacts).toContainEqual(expect.objectContaining({ hash: ballot.hash, value: ballot.value }));
    }
  });

  it("starts the second clock at reserve eligibility when the roster is empty and holds escrow if delegates run out", async () => {
    const { first, second, nominate } = await council();
    await grant();
    const id = await hearing();
    const eligible = await reachReserve(id);
    expect((await appeal(id)).councilAt?.getTime()).toBe(eligible + 3600_000);
    vi.setSystemTime(eligible + 3600_000);
    const { assignments } = (await select(id, first)).json();
    const picked = assignments[0];
    expect((await disclose(picked.id, true, first)).statusCode).toBe(200);
    expect((await select(id, first)).statusCode).toBe(403);
    const replacement = assignments[1];
    expect((await disclose(replacement.id, false, second)).statusCode).toBe(200);
    expect((await rule(id, second)).statusCode).toBe(409);
    expect((await nominate(second, false)).statusCode).toBe(200);
    expect((await nominate(second)).statusCode).toBe(200);
    expect((await rule(id, second)).statusCode).toBe(403);
    expect((await select(id, second)).statusCode).toBe(403);
    expect(await prisma.bond.findFirst({ where: { challengeAppealId: id } })).toMatchObject({ status: "Escrowed" });
    expect(await prisma.reputationEvent.count({ where: { sourceId: id } })).toBe(0);
  });

  it("honours a timely reserve ruling and never reopens the appeal for the council", async () => {
    const { first } = await council();
    await grant();
    const standby = await appoint("responsive_reserve");
    const id = await hearing();
    await reachReserve(id);
    const { assignment, councilAt } = (await select(id, standby)).json();
    expect((await disclose(assignment.id, false, standby)).statusCode).toBe(200);
    vi.setSystemTime(Date.parse(councilAt) - 1);
    expect((await rule(id, standby)).statusCode).toBe(200);
    vi.setSystemTime(new Date(councilAt));
    expect((await select(id, first)).statusCode).toBe(409);
    expect((await appeal(id)).resolvedBy).toBe(standby);
  });

  it("does not expire reserve authority for only two distinct delegates across multiple partners", async () => {
    const { first, third, nominate } = await council();
    expect((await nominate(third, false)).statusCode).toBe(200);
    const actor = "user-archive_owner";
    await post("/users", { username: "archive_owner", displayName: "Archive owner" });
    const homeCommunityId = (await post("/communities", {
      name: "Archive Circle", slug: "archive-circle", creatorId: actor, description: "A second partner group."
    })).json().community.id;
    expect((await post(`/communities/${homeCommunityId}/join`, { userId: first })).statusCode).toBe(200);
    expect((await post(`/communities/${homeCommunityId}/appeal-jurors`, {
      actor, userId: first, grant: true, role: "Council"
    })).statusCode).toBe(200);
    expect((await post(`/communities/${group}/appeal-council`, { actor: owner, homeCommunityId, grant: true })).statusCode).toBe(200);
    await grant();
    const standby = await appoint("sole_reserve");
    const id = await hearing();
    const eligible = await reachReserve(id);
    const { assignment, councilAt } = (await select(id, standby)).json();
    expect(councilAt).toBeNull();
    vi.setSystemTime(eligible + 3600_000);
    expect((await select(id, first)).statusCode).toBe(403);
    expect((await disclose(assignment.id, false, standby)).statusCode).toBe(200);
    expect((await rule(id, standby)).json().appeal.status).toBe("Upheld");
  });

  it("serializes concurrent ballots, rejects a double vote and records just one decision", async () => {
    const { first, second, third } = await council();
    await grant();
    const id = await hearing();
    vi.setSystemTime((await reachReserve(id)) + 3600_000);
    const { assignments } = (await select(id, first)).json();
    for (const a of assignments) expect((await disclose(a.id, false, a.jurorId)).statusCode).toBe(200);
    expect((await post(`/challenge-appeals/${id}/ruling`, {
      juror: first, ruling: "Upheld", resolution: "Extra votes.", tally: { upheld: 2, overturned: 0 }
    })).statusCode).toBe(400);
    const duplicate = await Promise.all([rule(id, first), rule(id, first)]);
    expect(duplicate.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await appeal(id)).status).toBe("Pending");
    const competing = await Promise.all([rule(id, second), rule(id, third)]);
    expect(competing.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await appeal(id)).status).toBe("Upheld");
    expect(await prisma.registryEvent.count({ where: { eventType: "CouncilBallotCast" } })).toBe(2);
    expect(await prisma.registryEvent.count({ where: { eventType: "ChallengeAppealRuled" } })).toBe(1);
    expect(await prisma.reputationEvent.count({ where: { sourceId: id } })).toBe(2);
  });

  it.each(["revoke", "recuse"])("replaces a delegate after voting and counts only the remaining valid ballots, %s", async reason => {
    const { first, second, third, nominate, add } = await council();
    const backup = await add("alternate_delegate");
    await grant();
    const id = await hearing();
    const eligible = await reachReserve(id);
    vi.setSystemTime(eligible + 3600_000);
    const { assignments } = (await select(id, first)).json();
    for (const a of assignments) expect((await disclose(a.id, false, a.jurorId)).statusCode).toBe(200);
    const removed = (await rule(id, first)).json().ballotArtifact;
    const valid = (await rule(id, second, "Overturned")).json().ballotArtifact;
    if (reason === "revoke") expect((await nominate(first, false)).statusCode).toBe(200);
    else expect((await disclose(assignments[0].id, true, first)).statusCode).toBe(200);
    expect((await rule(id, third)).statusCode).toBe(409);
    expect((await rule(id, first)).statusCode).toBe(403);
    const replacement = (await select(id, backup)).json();
    expect(replacement.assignments).toHaveLength(1);
    expect(replacement.selectionArtifact.value.panel).toEqual([second, third, backup]);
    expect((await rule(id, backup)).statusCode).toBe(409);
    expect((await disclose(replacement.assignment.id, false, backup)).statusCode).toBe(200);
    expect((await rule(id, second)).statusCode).toBe(409);
    const verdict = (await rule(id, backup, "Overturned")).json().resolutionArtifact.value;
    expect(verdict).toMatchObject({ ruling: "Overturned", tally: { upheld: 0, overturned: 2 },
      ballots: [{ juror: second, ballotHash: valid.hash }, { juror: backup }] });
    expect(await prisma.jurorAssignment.findUnique({ where: { id: assignments[0].id } }))
      .toMatchObject({ status: "Withdrawn", councilVoteHash: removed.hash });
    expect((await prisma.reputationEvent.findMany({ where: { sourceId: id } })).map(e => e.account).sort()).toEqual([second, backup].sort());
  });

  it("audits the loss of council independence on reassignment without fabricating a recusal", async () => {
    const { home, first, second, third, add } = await council();
    const alternate = await add("fourth_delegate");
    await grant();
    const id = await hearing();
    const when = await reachReserve(id);
    vi.setSystemTime(when + 3600_000);
    const { assignments } = (await select(id, first)).json();
    const picked = assignments[0];
    const clear = (await disclose(picked.id, false, first)).json().disclosureArtifact.hash;
    expect((await rule(id, first, "Overturned")).json().appeal.status).toBe("Pending");
    expect((await post(`/communities/${group}/join`, { userId: first })).statusCode).toBe(200);
    expect((await rule(id, first)).statusCode).toBe(403);
    expect((await select(id, alternate, challenger)).statusCode).toBe(403);
    const original = () => prisma.jurorAssignment.findUniqueOrThrow({ where: { id: picked.id } });
    expect((await original()).status).toBe("Selected");
    const picks = await Promise.all([select(id, alternate), select(id, alternate)]);
    expect(picks.map(p => p.statusCode).sort()).toEqual([200, 409]);
    const next = picks.find(p => p.statusCode === 200)!.json();
    expect(next.selectionArtifact.value).toMatchObject({
      role: "Council", homeCommunityId: home, timedOut: [], ineligibleActors: expect.arrayContaining([first]),
      withdrawals: [{ jurorId: member }, { jurorId: first, selectionHash: picked.selectionHash, conflictDisclosureHash: clear,
        homeCommunityId: home, reason: "CouncilEligibilityLost" }]
    });
    expect(await original()).toMatchObject({ status: "Ineligible", conflictStatus: "Clear", conflictDisclosureHash: clear });
    expect(next.selectionArtifact.value.panel).toEqual([second, third, alternate]);
    expect((await disclose(next.assignment.id, false, alternate)).statusCode).toBe(200);
    expect((await disclose(assignments[1].id, false, second)).statusCode).toBe(200);
    expect((await rule(id, first)).statusCode).toBe(403);
    expect((await rule(id, second, "Overturned")).json()).toMatchObject({ appeal: { status: "Pending" }, tally: { upheld: 0, overturned: 1 } });
    expect((await rule(id, alternate, "Overturned")).json().appeal.status).toBe("Overturned");
    expect((await prisma.reputationEvent.findMany({ where: { sourceId: id } })).map(e => e.account).sort()).toEqual([second, alternate].sort());
  });

  it("starts a clock if the last unassigned reserve is revoked and never permits reapproval to change a pending case", async () => {
    const { first, second, approve } = await council();
    await grant();
    const revoked = await appoint("revoked_reserve");
    const id = await hearing();
    const eligible = await reachReserve(id);
    expect((await appeal(id)).councilAt).toBeNull();
    expect((await reserve(revoked, false)).statusCode).toBe(200);
    expect((await appeal(id)).councilAt?.getTime()).toBe(eligible + 3600_000);
    vi.setSystemTime(eligible + 3600_000);
    const picked = (await select(id, first)).json().assignment;
    expect((await disclose(picked.id, false, first)).statusCode).toBe(200);
    expect((await approve(false)).statusCode).toBe(200);
    expect((await approve()).statusCode).toBe(200);
    expect((await rule(id, first)).statusCode).toBe(403);
    expect((await select(id, second)).statusCode).toBe(403);
    expect(await prisma.bond.findFirst({ where: { challengeAppealId: id } })).toMatchObject({ status: "Escrowed" });
  });

  it("keeps late approvals and restricted questions outside the council, and excludes members of the referring group", async () => {
    const { first, second, approve, add } = await council(false);
    await add("fourth_delegate");
    await grant();
    const old = await hearing();
    expect((await approve()).statusCode).toBe(200);
    const restricted = (await (await openChallenge("Members"))()).json().appeal.id;
    const id = await hearing();
    expect((await post(`/communities/${group}/join`, { userId: first })).statusCode).toBe(200);
    for (const blocked of [old, restricted]) {
      const picked = (await select(blocked)).json().assignment;
      expect((await disclose(picked.id, true)).json().councilAt).toBeNull();
    }
    const when = await reachReserve(id);
    vi.setSystemTime(when + 3600_000);
    for (const blocked of [old, restricted, id]) expect((await select(blocked, first)).statusCode).toBe(403);
    expect((await select(id, second)).statusCode).toBe(200);
  });

  it.each(["Reserve", "Upheld", "Overturned"])("keeps result challenges open through reserve revocation and outside referral=%s", async outcome => {
    const delegates = outcome === "Reserve" ? null : await council();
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
    const referred = (await select(id, first)).json();
    const assignment = referred.assignment;
    expect((await disclose(assignment.id, false, first)).statusCode).toBe(200);
    expect((await reserve(first, false)).statusCode).toBe(200);
    expect((await rule(id, first)).statusCode).toBe(403);
    const replacement = (await select(id, next)).json().assignment;
    expect((await disclose(replacement.id, false, next)).statusCode).toBe(200);
    if (delegates) {
      vi.setSystemTime(new Date(referred.councilAt));
      expect((await rule(id, next)).statusCode).toBe(403);
      expect((await post(poll + "/finalize", { curator: guide })).statusCode).toBe(409);
      expect((await post(path + "/settle", { curator: guide })).statusCode).toBe(409);
      const { assignments } = (await select(id, delegates.first)).json();
      expect((await disclose(assignments[0].id, false, delegates.first)).statusCode).toBe(200);
      expect((await rule(id, delegates.first)).json().appeal.status).toBe("Pending");
      expect((await post(path + "/settle", { curator: guide })).statusCode).toBe(409);
      expect((await disclose(assignments[1].id, false, delegates.second)).statusCode).toBe(200);
      const vote = (await rule(id, delegates.second, outcome)).json();
      if (outcome === "Overturned") {
        expect(vote.appeal.status).toBe("Pending");
        expect((await post(poll + "/finalize", { curator: guide })).statusCode).toBe(409);
        expect((await disclose(assignments[2].id, false, delegates.third)).statusCode).toBe(200);
        const verdict = (await rule(id, delegates.third, outcome)).json();
        expect(verdict.appeal.status).toBe("Overturned");
        expect(verdict.correctedArtifact.value.correctionAppealId).toBe(id);
      } else expect(vote.appeal.status).toBe("Upheld");
    } else expect((await rule(id, next)).statusCode).toBe(200);
    expect((await post(path + "/settle", { curator: guide })).statusCode).toBe(200);
    expect((await post(poll + "/finalize", { curator: guide })).statusCode).toBe(200);
  });
});
