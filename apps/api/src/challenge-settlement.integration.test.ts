import { prisma } from "@pc/db";
import { GovernanceParameterInputSchema } from "@pc/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildServer, sweepAppealDeadlines } from "./server";
import { resetDemoData } from "./seed";
import { hashSessionToken, newSessionToken } from "./auth";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("deferred challenge settlement", () => {
  const app = buildServer();
  const communityId = "community-vancouver", proposer = "demo-proposer", challenger = "demo-challenger";
  const curator = "demo-curator", juror = "demo-resident";
  const post = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });

  beforeEach(async () => {
    await resetDemoData();
    expect((await post(`/communities/${communityId}/appeal-jurors`, { actor: proposer, userId: juror, grant: true })).statusCode).toBe(200);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function dispute(ruling = "Rejected", audience = "Public") {
    const created = await post("/questions", {
      proposer, communityId, audience, title: "Should the library extend summer hours?",
      body: "Review covering weekends in July.", sponsorDisclosure: "No sponsor."
    });
    const questionId: string = created.json().question.id;
    const path = "/questions/" + questionId;
    const submit = () => post(path + "/challenges", { challenger, reasonCode: "MisleadingWording", evidence: "A weekend is missing." });
    const opened = await Promise.all([submit(), submit()]);
    expect(opened.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const { id: challengeId, challengeBondId } = opened.find(r => r.statusCode === 200)!.json().challenge;
    const target = path + "/challenges/" + challengeId;
    const ruled = await post(target + "/ruling", { juror: curator, ruling, resolution: "Reviewed the published schedule." });
    expect(ruled.statusCode).toBe(200);
    const close = Date.parse(ruled.json().challenge.appealClosesAt);
    expect(close - Date.parse(ruled.json().challenge.ruledAt)).toBe(3600_000);
    const settle = () => post(target + "/settle", { curator });
    const file = (appellantId: string) => post(target + "/appeals", { appellantId, appeal: "Reconsider the summer calendar." });
    const bonds = () => prisma.bond.findMany({ where: { questionId } });
    const read = async () => (await app.inject({ method: "GET", url: path + "?userId=" + proposer })).json().question.challenges[0];
    return { questionId, challengeId, challengeBondId, path, target, submit, settle, file, bonds, read, close };
  }

  async function decide(appealId: string, ruling: string) {
    const path = "/challenge-appeals/" + appealId;
    const assigned = await post(path + "/juror-selection", {
      selectedBy: curator, jurorId: juror, selectionReason: "Forward to the standing juror."
    });
    expect(assigned.statusCode).toBe(200);
    expect((await post("/juror-assignments/" + assigned.json().assignment.id + "/conflict-disclosure", {
      jurorId: juror, hasConflict: false, disclosure: "No conflicts."
    })).statusCode).toBe(200);
    expect((await post(path + "/ruling", {
      juror, ruling, resolution: "Checked the summer calendar."
    })).statusCode).toBe(200);
  }

  it("rejects late filings, client clocks and early release, then pays once even under concurrent retries", async () => {
    const review = await dispute();
    expect((await review.submit()).statusCode).toBe(409);
    expect((await post(review.target + "/settle", { curator: challenger })).statusCode).toBe(403);
    expect((await post(review.target + "/settle", { curator, now: review.close })).statusCode).toBe(400);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close - 1);
    expect((await review.settle()).statusCode).toBe(409);
    expect(await prisma.registryEvent.count({ where: { eventType: "BondSettled", subjectId: review.challengeBondId } })).toBe(0);
    vi.setSystemTime(review.close);
    const [late, first, second] = await Promise.all([review.file(challenger), review.settle(), review.settle()]);
    expect(late.statusCode).toBe(409);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);
    expect(await review.read()).toMatchObject({ settledAt: new Date(review.close).toISOString(), appealPending: false, finalRuling: "Rejected" });
    expect(await review.bonds()).toHaveLength(2);
    expect(await prisma.registryEvent.count({ where: { eventType: "BondSettled", subjectId: review.challengeBondId } })).toBe(1);
    expect(await prisma.bond.findFirst({ where: { questionId: review.questionId, bondType: "Proposal" } })).toMatchObject({
      status: "Escrowed", refundedPc: 0, rewardPc: 20
    });
    vi.setSystemTime(review.close + 30_000);
    expect((await post(review.path + "/accept", { curator })).statusCode).toBe(200);
    const ledger = await app.inject({ method: "GET", url: `/communities/${communityId}/treasury/ledger?questionId=${review.questionId}` });
    expect(ledger.json().entries).toContainEqual(expect.objectContaining({
      challengeId: review.challengeId, entryType: "Reward", accountId: proposer, amountPc: 20,
      createdAt: new Date(review.close).toISOString()
    }));
    expect((await review.settle()).statusCode).toBe(409);
    expect((await review.file(challenger)).statusCode).toBe(409);
  });

  it("keeps a timely appeal open past the deadline and pays the opposite side only on settlement", async () => {
    const review = await dispute();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close - 1);
    const appeal = await review.file(challenger);
    expect(appeal.statusCode).toBe(200);
    vi.setSystemTime(review.close + 5_000);
    expect((await review.settle()).statusCode).toBe(409);
    expect(await review.read()).toMatchObject({ appealPending: true, settledAt: null, finalRuling: null });
    await decide(appeal.json().appeal.id, "Overturned");
    expect(await review.read()).toMatchObject({ appealPending: false, settledAt: null, finalRuling: null });
    const held = await review.bonds();
    expect(held).toHaveLength(3);
    for (const bond of held) expect(bond).toMatchObject({ status: "Escrowed", treasuryPc: 0, rewardPc: 0, refundedPc: 0, slashedPc: 0 });
    const settled = await review.settle();
    expect(settled.statusCode).toBe(200);
    expect(settled.json().challenge).toMatchObject({ ruling: "Rejected", finalRuling: "Sustained" });
    expect(await review.bonds()).toEqual(expect.arrayContaining([
      expect.objectContaining({ bondType: "Proposal", slashedPc: 100, treasuryPc: 5 }),
      expect.objectContaining({ bondType: "Challenge", refundedPc: 50, rewardPc: 45 }),
      expect.objectContaining({ bondType: "Appeal", refundedPc: 50 })
    ]));
    expect((await review.settle()).statusCode).toBe(409);
    expect(await prisma.reputationEvent.count({ where: { account: challenger, reason: { in: ["SuccessfulChallenge", "SuccessfulAppeal"] } } })).toBe(2);
  });

  it("holds a remand through both appeals and blocks amendments until settlement", async () => {
    const review = await dispute("Remanded");
    const amend = () => post(review.path + "/amendments", { proposer, body: "Include the first and last weekends in July." });
    const first = await review.file(proposer);
    const second = await review.file(challenger);
    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close);
    await decide(first.json().appeal.id, "Upheld");
    expect((await amend()).statusCode).toBe(409);
    expect((await review.settle()).statusCode).toBe(409);
    expect(await prisma.bond.count({ where: { questionId: review.questionId, status: "Escrowed" } })).toBe(4);
    await decide(second.json().appeal.id, "Upheld");
    expect((await amend()).statusCode).toBe(409);
    expect((await review.settle()).statusCode).toBe(200);
    expect((await amend()).statusCode).toBe(200);
    expect((await review.submit()).statusCode).toBe(200);
    expect((await review.settle()).statusCode).toBe(409);
    expect(await prisma.bond.count({ where: { questionId: review.questionId, bondType: "Appeal", status: "Slashed" } })).toBe(2);
  });

  it("preserves both appeal clocks on remand and returns each deposit once if neither side gets a ruling", async () => {
    const review = await dispute("Remanded");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close - 5000);
    const first = (await review.file(proposer)).json().appeal;
    vi.setSystemTime(review.close - 1000);
    const second = (await review.file(challenger)).json().appeal;
    vi.setSystemTime(Date.parse(first.refundAt));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect(await review.read()).toMatchObject({ appealId: second.id, appealPending: true, settledAt: null });
    const early = (await review.bonds()).filter(b => b.status === "Refunded");
    expect(early).toHaveLength(1);
    expect(early[0]).toMatchObject({ challengeAppealId: first.id, owner: proposer, refundedPc: 50 });
    vi.setSystemTime(Date.parse(second.refundAt));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    const deposits = await review.bonds();
    expect(deposits).toHaveLength(4);
    for (const row of deposits) expect(row).toMatchObject({
      status: "Refunded", refundedPc: row.amountPc, slashedPc: 0, rewardPc: 0, treasuryPc: 0
    });
    expect(await review.read()).toMatchObject({ finalRuling: "Expired", appealPending: false, settledAt: second.refundAt });
    expect(await prisma.registryEvent.count({
      where: { subjectId: { in: deposits.map(b => b.id) }, eventType: "BondSettled" }
    })).toBe(4);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
  });

  const retry = { actor: proposer, title: "Open the library on summer Saturdays?", body: "Open every Saturday in July." };
  const week = 7 * 24 * 3600_000;
  async function expiredQuestion(audience = "Public") {
    const review = await dispute("Rejected", audience);
    const { appeal } = (await review.file(challenger)).json();
    const deadline = Date.parse(appeal.refundAt);
    vi.useFakeTimers({ toFake: ["Date"] });
    // Recover from an outage. The clock starts when the decision period ended.
    vi.setSystemTime(deadline + 3600_000);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    const submit = (changes = {}) => post(review.path + "/resubmit", { ...retry, ...changes });
    return { ...review, submit, deadline, eligible: deadline + week };
  }

  it("admits one fresh review exactly seven days after expiry and preserves the original dispute through publication", async () => {
    const { questionId, path, submit, deadline, eligible } = await expiredQuestion();
    const read = (suffix: string) => app.inject({ method: "GET", url: path + suffix });
    const before = (await read("/history")).json();
    const appeals = (await read("/challenge-appeals")).json().appeals;
    const original = await prisma.question.findUniqueOrThrow({ where: { id: questionId }, include: { poll: true } });
    const originalBonds = await prisma.bond.findMany({ where: { questionId }, orderBy: { id: "asc" } });
    const eligibleAt = new Date(eligible).toISOString(), expiredAt = new Date(deadline).toISOString();
    expect(before.resubmission).toMatchObject({ eligibleAt, expiredAt, successorQuestionId: null });
    expect((await submit({ actor: challenger })).statusCode).toBe(403);
    for (const changes of [{ now: eligible }, { audience: "Public" }, { communityId }, { proposer },
      { title: "  " }, { body: "  " }, { title: "a".repeat(241) }, { body: "a".repeat(10001) }]) {
      expect((await submit(changes)).statusCode).toBe(400);
    }
    vi.stubEnv("PC_RESUBMISSION_DELAY_SECONDS", "7");
    vi.setSystemTime(eligible - 1);
    const refused = await submit();
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ eligibleAt });
    expect(await prisma.questionSubmission.count()).toBe(0);
    vi.setSystemTime(eligible);
    expect((await read("?userId=" + proposer)).json().question.resubmission.ready).toBe(true);
    const attempts = await Promise.all([submit(), submit()]);
    expect(attempts.map(r => r.statusCode).sort()).toEqual([202, 409]);
    const filed = attempts.find(r => r.statusCode === 202)!.json();
    expect(filed).toMatchObject({ expiredAt, eligibleAt, submission: {
      originalQuestionId: questionId, mine: true, canRedirect: false, createdAt: eligibleAt,
      status: "Pending", submissionHash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/)
    } });
    const { id, submissionHash } = filed.submission;
    expect(await prisma.question.count({ where: { title: retry.title } })).toBe(0);
    expect((await read("/history")).json()).toEqual(before);
    expect((await read("?userId=" + proposer)).json().question.resubmission).toMatchObject({
      ready: false, submissionId: id, submissionStatus: "Pending", submissionHash
    });
    const board = await app.inject({ method: "GET", url: "/question-reviews?userId=" + curator });
    expect(board.json().submissions).toContainEqual(expect.objectContaining({
      originalQuestionId: questionId, submissionHash, id, title: retry.title, status: "Pending", canRedirect: false
    }));
    const decide = (actor: string) => post("/question-reviews/" + id + "/decision", { actor, action: "Publish" });
    expect((await decide(proposer)).statusCode).toBe(403);
    expect((await post("/question-reviews/" + id + "/decision", {
      actor: curator, action: "Suggest", destinationId: "community-world", code: "OffTopic", reason: "Try this group."
    })).statusCode).toBe(409);
    const approvals = await Promise.all([decide(curator), decide(curator)]);
    expect(approvals.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const nextId = approvals.find(r => r.statusCode === 200)!.json().questionId;
    expect(nextId).not.toBe(questionId);
    const next = (await app.inject({ method: "GET", url: "/questions/" + nextId })).json().question;
    expect(next).toMatchObject({
      title: retry.title, communityId, proposer, status: "Submitted", audience: "Public",
      sponsorDisclosureHash: original.sponsorDisclosureHash, version: 1, challenges: [], poll: { status: "Configured" },
      resubmission: { originalQuestionId: questionId, eligibleAt: null }
    });
    expect(next.poll.id).not.toBe(original.poll!.id);
    expect(next.proposalBondId).not.toBe(original.proposalBondId);
    expect((await read("/history")).json()).toEqual({
      ...before, resubmission: { ...before.resubmission, successorQuestionId: nextId }
    });
    expect((await read("/challenge-appeals")).json().appeals).toEqual(appeals);
    expect(await prisma.question.findUniqueOrThrow({ where: { id: questionId }, include: { poll: true } })).toEqual(original);
    expect(await prisma.bond.findMany({ where: { questionId }, orderBy: { id: "asc" } })).toEqual(originalBonds);
    expect((await submit()).statusCode).toBe(409);
    expect((await post("/questions/" + nextId + "/resubmit", retry)).statusCode).toBe(409);
    expect((await post(path + "/accept", { curator })).statusCode).toBe(409);
  });

  it("rechecks account, membership and audience for a restricted resubmission", async () => {
    const { path, submit, eligible } = await expiredQuestion("Members");
    vi.setSystemTime(eligible);
    const token = newSessionToken();
    await prisma.authSession.create({ data: {
      id: "another-session", userId: challenger, tokenHash: hashSessionToken(token),
      aaAccountAddress: "0x" + "0".repeat(40), expiresAt: new Date(eligible + week)
    } });
    expect((await app.inject({ method: "POST", url: path + "/resubmit", headers: {
      authorization: "Bearer " + token
    }, payload: retry })).statusCode).toBe(403);
    const membership = (status: string) => prisma.communityMembershipSource.updateMany({
      where: { communityId, userId: proposer }, data: { status }
    });
    await membership("Inactive");
    expect((await submit()).statusCode).toBe(403);
    await membership("Active");
    const submission = (await submit()).json().submission;
    expect(submission.audience).toBe("Members");
    const publish = () => post("/question-reviews/" + submission.id + "/decision", { actor: curator, action: "Publish" });
    await membership("Inactive");
    expect((await publish()).statusCode).toBe(403);
    await membership("Active");
    const nextId = (await publish()).json().questionId;
    for (const id of [path, "/questions/" + nextId]) {
      expect((await app.inject({ method: "GET", url: id + "/history" })).statusCode).toBe(403);
      const question = (await app.inject({ method: "GET", url: id + "?userId=" + proposer })).json().question;
      expect(question.audience).toBe("Members");
    }
  });

  it("shortens the cooling period only when the disposable crowd sandbox is explicitly enabled", async () => {
    const { submit, deadline } = await expiredQuestion();
    vi.stubEnv("PC_CROWD_SANDBOX", "true");
    vi.stubEnv("PC_RESUBMISSION_DELAY_SECONDS", "14");
    vi.setSystemTime(deadline + 13_999);
    expect((await submit()).statusCode).toBe(409);
    vi.setSystemTime(deadline + 14_000);
    expect((await submit()).statusCode).toBe(202);
  });

  it("keeps a longer filing window open after one remand expires, with a neutral outcome for a split record", async () => {
    const review = await dispute("Remanded");
    const close = review.close + 120 * 3600_000;
    // Model the original group's long filing interval without changing the independent arbitration clocks.
    await prisma.challenge.update({ where: { id: review.challengeId }, data: { appealClosesAt: new Date(close) } });
    const first = (await review.file(proposer)).json().appeal;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(first.refundAt));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect((await review.settle()).statusCode).toBe(409);
    expect((await review.bonds()).filter(b => b.status === "Refunded")).toHaveLength(1);
    vi.setSystemTime(close - 1);
    const second = (await review.file(challenger)).json().appeal;
    await decide(second.id, "Upheld");
    expect((await review.settle()).statusCode).toBe(409);
    vi.setSystemTime(close);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect(await review.read()).toMatchObject({
      finalRuling: "Expired", settledAt: new Date(close).toISOString(), appealPending: false
    });
    expect((await review.bonds()).filter(b => b.status === "Refunded")).toHaveLength(4);
    expect((await prisma.challengeAppeal.findUniqueOrThrow({ where: { id: second.id } })).status).toBe("Upheld");
  });

  it("settles an existing verdict instead of issuing refunds if the curator disappears", async () => {
    const review = await dispute("Sustained");
    const { id, refundAt } = (await review.file(proposer)).json().appeal;
    await decide(id, "Upheld");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(refundAt));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect(await review.read()).toMatchObject({ finalRuling: "Sustained", appealStatus: "Upheld", appealExpired: false });
    expect(await review.bonds()).toEqual(expect.arrayContaining([
      expect.objectContaining({ bondType: "Proposal", status: "Slashed" }),
      expect.objectContaining({ bondType: "Appeal", status: "Slashed" }),
      expect.objectContaining({ bondType: "Challenge", status: "Refunded", rewardPc: 45 })
    ]));
    expect((await review.settle()).statusCode).toBe(409);
    expect(await sweepAppealDeadlines()).toEqual({ processed: 0, failed: 0 });
  });

  it("honors an emergency pause on verdict payouts without delaying neutral refunds", async () => {
    const decided = await dispute("Sustained");
    const first = (await decided.file(proposer)).json().appeal;
    await decide(first.id, "Upheld");
    const unanswered = await dispute("Rejected");
    const second = (await unanswered.file(challenger)).json().appeal;
    const pause = await prisma.communityEmergencySuspension.create({ data: {
      id: "test-pause", communityId, reasonHash: "pause", suspendedBy: proposer
    } });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse(second.refundAt));
    expect((await sweepAppealDeadlines()).failed).toBe(0);
    expect((await decided.bonds()).every(b => b.status === "Escrowed")).toBe(true);
    expect((await unanswered.bonds()).every(b => b.status === "Refunded")).toBe(true);
    await prisma.communityEmergencySuspension.update({ where: { id: pause.id }, data: {
      status: "Resolved", resolvedBy: proposer, resolvedAt: new Date()
    } });
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    expect(await decided.read()).toMatchObject({ finalRuling: "Sustained", appealStatus: "Upheld" });
  });

  it("returns principal when a winning proposal has already missed its voting deadline", async () => {
    const review = await dispute("Sustained");
    const appeal = await review.file(proposer);
    await decide(appeal.json().appeal.id, "Overturned");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close + 24 * 3600_000);
    expect((await review.settle()).statusCode).toBe(200);
    expect(await review.bonds()).toContainEqual(expect.objectContaining({ bondType: "Proposal", status: "Refunded", refundedPc: 100, rewardPc: 20 }));
    expect((await post(review.path + "/accept", { curator })).statusCode).toBe(409);
    expect((await review.submit()).statusCode).toBe(409);
  });

  it("keeps the original terms and deposited amounts after a group changes its rules", async () => {
    const review = await dispute();
    await prisma.governanceParameterSet.create({ data: {
      ...GovernanceParameterInputSchema.parse({
        proposalBondPc: 900, challengeBondPc: 800, appealBondPc: 700, protocolFeePc: 80,
        failedChallengeProposerRewardPc: 300, challengeWindowHours: 72
      }),
      id: "replacement", communityId, proposalHash: "replacement", proposedBy: curator, effectiveAt: new Date(), status: "Active"
    } });
    const appeal = await review.file(challenger);
    expect(appeal.json().stakedPc).toBe("50");
    await decide(appeal.json().appeal.id, "Upheld");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(review.close);
    expect((await review.settle()).statusCode).toBe(200);
    expect((await post(review.path + "/accept", { curator })).statusCode).toBe(200);
    expect(await review.bonds()).toEqual(expect.arrayContaining([
      expect.objectContaining({ bondType: "Proposal", refundedPc: 100, rewardPc: 20 }),
      expect.objectContaining({ bondType: "Challenge", slashedPc: 50, treasuryPc: 5 }),
      expect.objectContaining({ bondType: "Appeal", slashedPc: 50, treasuryPc: 5 })
    ]));
  });

  it("finishes an older pending appeal without reopening its pre-upgrade payout", async () => {
    const review = await dispute("Sustained");
    const appeal = await review.file(proposer);
    // Simulate the legacy shape. Its first verdict already disbursed the bonds.
    const settledAt = new Date();
    await prisma.challenge.update({
      where: { id: review.challengeId }, data: { ruledAt: null, appealClosesAt: null }
    });
    await prisma.bond.updateMany({
      where: { questionId: review.questionId, bondType: "Proposal" },
      data: { status: "Slashed", slashedPc: 100, treasuryPc: 5, settledAt }
    });
    await prisma.bond.update({
      where: { id: review.challengeBondId }, data: { status: "Refunded", refundedPc: 50, rewardPc: 45, settledAt }
    });
    await decide(appeal.json().appeal.id, "Overturned");
    expect((await review.settle()).statusCode).toBe(409);
    expect((await review.submit()).statusCode).toBe(409);
    expect((await post(review.path + "/accept", { curator })).statusCode).toBe(200);
    expect(await review.bonds()).toEqual(expect.arrayContaining([
      expect.objectContaining({ bondType: "Proposal", slashedPc: 100, refundedPc: 0, settledAt }),
      expect.objectContaining({ bondType: "Challenge", refundedPc: 50, rewardPc: 45, settledAt }),
      expect.objectContaining({ bondType: "Appeal", refundedPc: 50 })
    ]));
    const proposal = (await review.bonds()).find(b => b.bondType === "Proposal")!;
    expect(await prisma.registryEvent.count({ where: { eventType: "BondSettled", subjectId: proposal.id } })).toBe(0);
  });
});
