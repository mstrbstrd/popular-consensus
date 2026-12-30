import { randomUUID } from "node:crypto";
import { prisma } from "@pc/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { config } from "./config";
import { resetDemoData } from "./seed";
import { buildServer, sweepAppealDeadlines } from "./server";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("public poll funding", () => {
  const app = buildServer(), poll = "poll-geese-demo", second = "poll-picnic-demo";
  const author = "demo-proposer", amy = "demo-resident", bob = "demo-challenger", cal = "demo-curator";
  const headers = new Map<string, { authorization: string }>();
  const hour = 3600_000, week = 7 * 24 * hour;
  const iso = (ms: number) => new Date(ms).toISOString();
  function moveClock(timestamp: number) {
    if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(timestamp);
  }
  const path = (id = poll) => "/polls/" + id + "/funding";
  function post(actor: string, suffix: string, body: Record<string, unknown>, id = poll) {
    return app.inject({ url: path(id) + suffix, method: "POST", headers: headers.get(actor), payload: { actor, ...body } });
  }
  const purpose = "Buy folding chairs for the picnic.";
  const goal = (goalPc = 100, id = poll) => post(author, "", { goalPc, purpose }, id);
  const pledge = (actor: string, amountPc: number, id = poll, requestId = randomUUID()) =>
    post(actor, "/pledge", { amountPc, authorize: true, requestId }, id);
  const get = (actor?: string, id = poll) =>
    app.inject({ method: "GET", url: path(id) + (actor ? "?userId=" + actor : ""), headers: actor ? headers.get(actor) : {} });
  const wallet = async (actor: string, id = poll) => (await get(actor, id)).json().wallet;
  const conditional = (goalPc = 100, id = poll) => post(author, "", { purpose, goalPc, requirePassingVote: true }, id);
  const reserve = (actor: string, amountPc: number) => post(actor, "/pledge", {
    amountPc, authorize: true, requirePassingVote: true, requestId: randomUUID()
  });
  const coordinate = (op: string, extra: Record<string, unknown> = {}) => app.inject({
    method: "POST", url: "/polls/" + poll + "/" + op, headers: headers.get(cal), payload: { curator: cal, ...extra }
  });
  async function publish(choices: string[], delay = 0) {
    for (const [i, choice] of choices.entries()) {
      const issued = await app.inject({ method: "POST", url: "/credentials/demo-resident", payload: { holderAlias: "pledgervote-" + i } });
      const { credentialId, secret } = issued.json().credential;
      const cast = await app.inject({ method: "POST", url: "/polls/" + poll + "/vote", payload: {
        credentialId, credentialSecret: secret, choice
      } });
      expect(cast.statusCode).toBe(200);
    }
    expect((await coordinate("close", { simulateDeadline: true })).statusCode).toBe(200);
    if (delay) moveClock(Date.parse((await get()).json().campaign.closedAt) + delay);
    return coordinate("tally");
  }
  const challenge = () => app.inject({ method: "POST", url: "/polls/" + poll + "/results/challenges", payload: {
    challenger: bob, reasonCode: "TallyProofFailure", evidence: "Review the announcement."
  } });
  const rule = (id: string, ruling: "Sustained" | "Rejected") => app.inject({ method: "POST",
    url: "/polls/" + poll + "/results/challenges/" + id + "/ruling",
    payload: { juror: cal, ruling, resolution: "Reviewed the publication." }
  });
  async function open(question = "question-geese-demo") {
    expect((await app.inject({
      method: "POST", url: "/questions/" + question + "/accept", payload: { curator: cal }, headers: headers.get(cal)
    })).statusCode).toBe(200);
  }
  beforeEach(async () => {
    await resetDemoData();
    for (const userId of [author, amy, bob, cal]) {
      const token = newSessionToken();
      await prisma.authSession.create({ data: {
        id: "funding-session-" + userId, userId, tokenHash: hashSessionToken(token),
        aaAccountAddress: "0x" + "0".repeat(40), expiresAt: new Date(Date.now() + 3 * week)
      } });
      headers.set(userId, { authorization: "Bearer " + token });
    }
    await open();
  });
  afterEach(() => { vi.useRealTimers(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("reserves only until the exact goal, collects all pledges once and exposes only aggregate progress", async () => {
    expect((await goal()).json().campaign).toMatchObject({ status: "Open", committedPc: 0, beneficiaryId: author });
    const first = (await pledge(amy, 40)).json();
    expect(first.wallet).toMatchObject({ balancePc: 150, availablePc: 110, reservedPc: 40, pledgePc: 40, paidPc: 0 });
    expect((await wallet(author)).balancePc).toBe(150);
    const publicView = await get();
    expect(publicView.headers["cache-control"]).toContain("no-store");
    expect(publicView.json()).toMatchObject({ wallet: null, campaign: { committedPc: 40, collectedPc: 0, backers: 1 } });
    expect(publicView.body).not.toContain(amy);
    expect(publicView.body).not.toContain(first.wallet.pledgeId);
    const feed = await app.inject({ method: "GET", url: "/feed?mode=global" });
    const item = feed.json().items.find((row: { question?: { poll?: { id: string } } }) => row.question?.poll?.id === poll);
    expect(item.question.funding).toEqual({ goalPc: 100, committedPc: 40, status: "Open" });
    expect(feed.body).not.toContain(first.wallet.pledgeId);
    expect(feed.body).not.toContain("reservedPc");
    expect((await pledge(amy, 20)).statusCode).toBe(409);
    expect((await pledge(bob, 61)).statusCode).toBe(409);
    const last = (await pledge(bob, 60)).json();
    expect(last.campaign).toMatchObject({ status: "Funded", committedPc: 100, collectedPc: 100, backers: 2 });
    expect(last.wallet).toMatchObject({ balancePc: 90, availablePc: 90, paidPc: 60, reservedPc: 0 });
    expect((await pledge(bob, 60)).statusCode).toBe(409);
    expect((await post(author, "/cancel", {})).statusCode).toBe(409);
    expect((await post(amy, "/cancel", { pledgeId: first.wallet.pledgeId })).statusCode).toBe(409);
    expect(await wallet(author)).toMatchObject({ balancePc: 250, reservedPc: 0 });
    expect(await wallet(amy)).toMatchObject({ balancePc: 110, paidPc: 40, reservedPc: 0 });
    expect(await prisma.ballot.count()).toBe(0);
    await prisma.poll.update({ where: { id: poll }, data: { status: "Closed" } });
    expect((await get()).json().campaign.status).toBe("Funded");
    expect((await wallet(author)).balancePc).toBe(250);
  });

  it("requires the correct live session and explicit whole-PC authorization", async () => {
    expect((await app.inject({ method: "POST", url: path(), payload: { actor: author, goalPc: 100, purpose } })).statusCode).toBe(401);
    expect((await post(amy, "", { actor: author, goalPc: 100, purpose })).statusCode).toBe(403);
    expect((await post(amy, "", { goalPc: 100, purpose })).statusCode).toBe(403);
    expect((await goal(0)).statusCode).toBe(400);
    expect((await goal()).statusCode).toBe(200);
    expect((await goal(125)).statusCode).toBe(409);
    expect((await pledge(author, 1)).statusCode).toBe(403);
    for (const amountPc of [0, -1, 1.5, 1_000_001, "10"]) {
      expect((await post(amy, "/pledge", { amountPc, authorize: true, requestId: randomUUID() })).statusCode).toBe(400);
    }
    expect((await post(amy, "/pledge", { amountPc: 10, requestId: randomUUID() })).statusCode).toBe(400);
    expect((await post(amy, "/pledge", { amountPc: 10, authorize: true })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: path() + "?userId=" + amy, headers: headers.get(bob) })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: path() + "?userId=" + amy })).statusCode).toBe(401);
    expect(await prisma.pollPledge.count()).toBe(0);
  });

  it("does not collect cancelled or replayed authorizations and releases all holds on campaign cancellation", async () => {
    await goal();
    const requestId = randomUUID();
    const first = (await pledge(amy, 30, poll, requestId)).json().wallet;
    expect((await post(amy, "/cancel", { pledgeId: first.pledgeId })).json().wallet.availablePc).toBe(150);
    expect((await pledge(amy, 30, poll, requestId)).statusCode).toBe(409);
    expect((await pledge(amy, 40)).json().campaign.committedPc).toBe(40);
    expect((await post(amy, "/cancel", { pledgeId: first.pledgeId })).statusCode).toBe(409);
    expect((await post(author, "/cancel", {})).json().campaign.status).toBe("Cancelled");
    expect((await pledge(bob, 60)).statusCode).toBe(409);
    expect(await wallet(amy)).toMatchObject({ balancePc: 150, availablePc: 150, reservedPc: 0, paidPc: 0 });
    expect((await wallet(author)).balancePc).toBe(150);
  });

  it("releases unmet reservations at deadline or simulated early close without a sweep", async () => {
    await open("question-picnic-demo");
    await goal();
    await goal(130, second);
    await pledge(amy, 40);
    await pledge(amy, 40, second);
    await prisma.pollFunding.update({ where: { pollId: poll }, data: { closesAt: new Date(Date.now() - 1000) } });
    expect((await get()).json().campaign.status).toBe("Expired");
    expect((await pledge(bob, 60)).statusCode).toBe(409);
    expect((await wallet(amy)).reservedPc).toBe(40);
    expect((await app.inject({ method: "POST", url: "/polls/" + second + "/close",
      payload: { curator: cal, simulateDeadline: true }, headers: headers.get(cal) })).statusCode).toBe(200);
    expect((await get(amy, second)).json().campaign).toMatchObject({ status: "Expired", collectedPc: 0 });
    expect(await wallet(amy)).toMatchObject({ balancePc: 150, availablePc: 150, reservedPc: 0, paidPc: 0 });
  });

  it("serializes competing final pledges and simultaneous spending on separate polls", async () => {
    await open("question-picnic-demo");
    await goal(160);
    await goal(160, second);
    const concurrent = await Promise.all([pledge(amy, 100), pledge(amy, 100, second)]);
    expect(concurrent.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const target = concurrent[0].statusCode === 200 ? poll : second;
    const final = await Promise.all([pledge(bob, 60, target), pledge(cal, 60, target)]);
    expect(final.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await wallet(author)).balancePc).toBe(310);
    expect((await wallet(amy)).availablePc).toBe(50);
    expect((await wallet(bob)).balancePc + (await wallet(cal)).balancePc).toBe(240);
    expect(await prisma.pollPledge.count()).toBe(2);
  });

  it("excludes unopened, private and non-demo campaigns", async () => {
    expect((await goal(100, second)).statusCode).toBe(409);
    await prisma.question.update({ where: { id: "question-geese-demo" }, data: { audience: "Members" } });
    expect((await goal()).statusCode).toBe(404);
    expect((await get()).statusCode).toBe(404);
    await prisma.question.update({ where: { id: "question-geese-demo" }, data: { audience: "Public" } });
    await prisma.community.update({ where: { id: "community-vancouver" }, data: { visibility: "Private" } });
    expect((await goal()).statusCode).toBe(404);
    await prisma.community.update({ where: { id: "community-vancouver" }, data: { visibility: "Public" } });
    const previous = config.demoMode;
    try {
      config.demoMode = false;
      expect((await goal()).statusCode).toBe(404);
    } finally {
      config.demoMode = previous;
    }
  });

  it("commits exactly one outcome when the author cancels during the last pledge", async () => {
    await goal(120);
    await pledge(amy, 100);
    const race = await Promise.all([post(author, "/cancel", {}), pledge(bob, 20)]);
    expect(race.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const paid = race[1].statusCode === 200;
    const summary = (await get()).json().campaign;
    expect(summary.status).toBe(paid ? "Funded" : "Cancelled");
    expect(summary.collectedPc).toBe(paid ? 120 : 0);
    expect(await wallet(amy)).toMatchObject({ balancePc: paid ? 50 : 150, reservedPc: 0 });
    expect(await wallet(bob)).toMatchObject({ balancePc: paid ? 130 : 150, reservedPc: 0 });
    expect((await wallet(author)).balancePc).toBe(paid ? 270 : 150);
  });

  it("retains full authorizations through publication and pays exactly once on a verified support majority", async () => {
    await open("question-picnic-demo");
    expect((await conditional(100, second)).statusCode).toBe(409); // Short text.
    expect((await goal(100, second)).statusCode).toBe(200);
    expect((await conditional()).json().campaign.requirePassingVote).toBe(true);
    expect((await pledge(amy, 100)).statusCode).toBe(409); // Goal-only consent.
    expect((await reserve(amy, 70)).statusCode).toBe(200);
    const reached = (await reserve(bob, 30)).json();
    expect(reached.campaign).toMatchObject({ status: "AwaitingVote", committedPc: 100, collectedPc: 0, fundedAt: null });
    expect((await post(author, "/cancel", {})).statusCode).toBe(409);
    expect((await post(bob, "/cancel", { pledgeId: reached.wallet.pledgeId })).statusCode).toBe(409);
    expect((await reserve(cal, 1)).statusCode).toBe(409);
    expect((await coordinate("finalize", { passed: true })).statusCode).toBe(404);
    const publication = await publish(["support", "support", "oppose", "abstain", "abstain"]);
    expect(publication.statusCode).toBe(200);
    expect((await get()).json().campaign.status).toBe("AwaitingVote");
    expect(await wallet(amy)).toMatchObject({ balancePc: 150, reservedPc: 70, availablePc: 80 });
    expect((await pledge(amy, 81, second)).statusCode).toBe(409);
    expect((await wallet(author)).balancePc).toBe(150);
    const unauthenticated = await app.inject({ method: "POST", url: "/polls/" + poll + "/finalize", payload: { curator: cal } });
    expect(unauthenticated.statusCode).toBe(403);
    moveClock(Date.parse(publication.json().result.publishedAt) + 48 * hour);
    const race = await Promise.all([coordinate("finalize"), coordinate("finalize")]);
    expect(race.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await get()).json().campaign).toMatchObject({
      status: "Funded", collectedPc: 100, finalSupport: 2, finalOppose: 1,
      resultArtifactHash: publication.json().result.resultArtifactHash
    });
    expect(await wallet(amy)).toMatchObject({ balancePc: 80, paidPc: 70, reservedPc: 0 });
    expect(await wallet(bob)).toMatchObject({ balancePc: 120, paidPc: 30, reservedPc: 0 });
    expect((await wallet(author)).balancePc).toBe(250);
  });

  it.each([
    { outcome: "opposition", choices: ["oppose"] },
    { outcome: "tie", choices: ["support", "oppose"] },
    { outcome: "all abstentions", choices: ["abstain", "abstain"] }
  ])("releases the full reservation for $outcome even when the caller claims a pass", async ({ choices }) => {
    await conditional();
    await reserve(amy, 100);
    expect((await publish(choices)).statusCode).toBe(200);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    moveClock(Date.parse((await get()).json().campaign.challengeEndsAt));
    expect((await coordinate("finalize", { passed: true, support: 10000, oppose: 0 })).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({ status: "VoteFailed", fundedAt: null, collectedPc: 0 });
    expect(await wallet(amy)).toMatchObject({ balancePc: 150, availablePc: 150, reservedPc: 0, paidPc: 0 });
    expect((await wallet(author)).balancePc).toBe(150);
  });

  it("starts review at publication, rolls back early finalization and allows a decision at exactly 48 hours", async () => {
    expect((await get()).json().challengeWindowSeconds).toBe(172800);
    await conditional();
    await reserve(amy, 100);
    expect((await get()).json().campaign).toMatchObject({ publishedAt: null, challengeEndsAt: null, challengeOpen: false });
    const publication = await publish(["support"], 12 * hour);
    const initial = (await get()).json().campaign;
    const start = Date.parse(initial.closedAt) + 12 * hour, end = start + 48 * hour;
    const clock = {
      publishedAt: iso(start), challengeEndsAt: iso(end), challengeWindowSeconds: 172800, revised: false,
      challengeOpen: true, challengeBlockedBy: null
    };
    expect(publication.json().result.publishedAt).toBe(clock.publishedAt);
    expect(initial).toMatchObject(clock);
    const feed = (await app.inject({ method: "GET", url: "/feed?mode=global" })).json();
    const card = feed.items.find((row: { question?: { poll?: { id: string } } }) => row.question?.poll?.id === poll);
    expect(card.question.funding).toMatchObject(clock);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    moveClock(end - 1);
    const blocked = await coordinate("finalize", { now: end, challengeEndsAt: start, simulateDeadline: true });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toContain(clock.challengeEndsAt);
    expect(await prisma.registryEvent.count({ where: { eventType: "ResultFinalized" } })).toBe(0);
    expect((await prisma.result.findUniqueOrThrow({ where: { pollId: poll } })).finalStatus).toBe("Published");
    expect((await wallet(amy)).reservedPc).toBe(100);
    moveClock(end);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({
      ...clock, status: "Funded", challengeOpen: false, decidedAt: iso(end), collectedPc: 100
    });
    expect(await prisma.registryEvent.count({ where: { eventType: "ResultFinalized" } })).toBe(1);
  });

  it("keeps a longer community review rule through a rejected challenge without restarting the clock", async () => {
    await prisma.governanceParameterSet.create({ data: {
      id: "review-rule", communityId: "community-vancouver", status: "Active", effectiveAt: new Date(Date.now() - 1000),
      proposalHash: "proposal-hash", proposedBy: author, proposalBondPc: 100, challengeBondPc: 50, appealBondPc: 50,
      protocolFeePc: 5, successfulChallengeRewardPc: 45, failedChallengeProposerRewardPc: 20, jurorRewardWeight: 2,
      successfulChallengeReputation: 5, acceptedAmendmentReputation: 2, privacyThreshold: 1, challengeWindowHours: 1,
      resultChallengeWindowHours: 72, pollDurationHours: 24, reputationDecayRule: "none-in-mvp"
    } });
    expect((await conditional()).json().campaign.challengeWindowSeconds).toBe(72 * 3600);
    await reserve(amy, 100);
    const published = Date.parse((await publish(["support"])).json().result.publishedAt);
    const end = published + 72 * hour;
    await prisma.governanceParameterSet.update({ where: { id: "review-rule" }, data: { status: "Inactive" } });
    moveClock(published + 49 * hour);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    const id = (await challenge()).json().resultChallenge.id;
    expect((await rule(id, "Rejected")).statusCode).toBe(200);
    expect((await get()).json().campaign.challengeBlockedBy).toBe("Settlement");
    moveClock(end - 1);
    expect((await coordinate("results/challenges/" + id + "/settle")).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({
      publishedAt: iso(published), revised: false, challengeEndsAt: iso(end), challengeWindowSeconds: 72 * 3600,
      challengeBlockedBy: null, challengeOpen: true
    });
    expect((await coordinate("finalize")).statusCode).toBe(409);
    moveClock(end);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await wallet(author)).balancePc).toBe(250);
  });

  it.each([120, 144])("releases on day seven when publication at hour %i leaves no time to collect", async hours => {
    await conditional();
    await reserve(amy, 100);
    expect((await publish(["support"], hours * hour)).statusCode).toBe(200);
    const initial = (await get()).json().campaign;
    const release = Date.parse(initial.releaseAt);
    expect(Date.parse(initial.challengeEndsAt)).toBeGreaterThanOrEqual(release);
    moveClock(release - 1);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await wallet(amy)).availablePc).toBe(50);
    moveClock(release);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({
      status: "Released", challengeOpen: false, collectedPc: 0, decidedAt: null, releasedAt: initial.releaseAt
    });
    expect((await wallet(amy)).availablePc).toBe(150);
    expect((await wallet(author)).balancePc).toBe(150);
  });

  it.each([true, false])("keeps ordinary finalization unchanged with goal-only funding=%s", async funded => {
    if (funded) {
      await goal();
      await pledge(amy, 100);
    }
    const original = (await prisma.poll.findUniqueOrThrow({ where: { id: poll } })).resultChallengeEndsAt;
    expect((await publish(["support"])).statusCode).toBe(200);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll } })).resultChallengeEndsAt).toEqual(original);
    expect((await wallet(author)).balancePc).toBe(funded ? 250 : 150);
  });

  it("withholds a decision when the registry has no publication for the current result", async () => {
    await conditional();
    await reserve(amy, 100);
    await publish(["support"]);
    const clock = (await get()).json().campaign;
    await prisma.registryEvent.updateMany({ where: { subjectId: "question-geese-demo", eventType: "ResultPublished" },
      data: { newHash: "different-artifact" } });
    moveClock(Date.parse(clock.challengeEndsAt));
    expect((await get()).json().campaign).toMatchObject({ publishedAt: null, challengeEndsAt: null });
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await wallet(amy)).reservedPc).toBe(100);
    moveClock(Date.parse(clock.releaseAt));
    expect((await wallet(amy)).reservedPc).toBe(0);
  });

  it("accepts a challenge one millisecond before the deadline and restarts review on a correction", async () => {
    await conditional();
    await reserve(amy, 100);
    expect((await publish(["support"])).statusCode).toBe(200);
    const initial = (await get()).json().campaign;
    const end = Date.parse(initial.challengeEndsAt);
    moveClock(end - 1);
    const dispute = await challenge();
    expect(dispute.statusCode).toBe(200);
    const id = dispute.json().resultChallenge.id;
    expect((await get()).json().campaign.challengeBlockedBy).toBe("Challenge");
    moveClock(end + hour);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    const ruling = await rule(id, "Sustained");
    expect(ruling.statusCode).toBe(200);
    const reset = end + 49 * hour;
    expect((await get()).json().campaign).toMatchObject({
      revised: true, publishedAt: iso(end + hour), challengeOpen: true, challengeBlockedBy: "Settlement",
      challengeEndsAt: iso(reset), releaseAt: initial.releaseAt
    });
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await wallet(amy)).reservedPc).toBe(100);
    moveClock(reset - 1);
    expect((await coordinate("results/challenges/" + id + "/settle")).statusCode).toBe(200);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await get()).json().campaign.challengeBlockedBy).toBeNull();
    moveClock(reset);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await get()).json().campaign.resultArtifactHash).toBe(ruling.json().correctedArtifact.hash);
    expect((await wallet(author)).balancePc).toBe(250);
  });

  it.each(["Rejected", "Sustained"] as const)("reopens review when an appeal overturns a %s ruling", async ruling => {
    const submit = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });
    const community = "/communities/community-vancouver";
    const juror = "user-appeal_review";
    expect((await submit("/users", { username: "appeal_review", displayName: "Appeal reviewer" })).statusCode).toBe(200);
    expect((await submit(community + "/join", { userId: juror })).statusCode).toBe(200);
    expect((await submit(community + "/appeal-jurors", { actor: author, userId: juror, grant: true })).statusCode).toBe(200);
    await conditional();
    await reserve(amy, 100);
    const initial = (await publish(["support"])).json().result;
    const published = Date.parse(initial.publishedAt);
    moveClock(published + hour);
    const id = (await challenge()).json().resultChallenge.id;
    expect((await rule(id, ruling)).statusCode).toBe(200);
    const appeal = await submit("/polls/" + poll + "/results/challenges/" + id + "/appeals", {
      appellantId: ruling === "Rejected" ? bob : author, appeal: "Review the record before settlement."
    });
    expect(appeal.statusCode).toBe(200);
    const path = "/challenge-appeals/" + appeal.json().appeal.id;
    const selected = await submit(path + "/juror-selection", {
      selectedBy: cal, jurorId: juror, selectionReason: "Select the next standing juror."
    });
    expect(selected.statusCode).toBe(200);
    expect((await submit("/juror-assignments/" + selected.json().assignment.id + "/conflict-disclosure", {
      jurorId: juror, hasConflict: false, disclosure: "No connection with the parties."
    })).statusCode).toBe(200);
    const restored = published + 50 * hour;
    moveClock(restored);
    expect((await get()).json().campaign).toMatchObject({ challengeBlockedBy: "Appeal", challengeOpen: false });
    expect((await coordinate("finalize")).statusCode).toBe(409);
    const decision = await submit(path + "/ruling", {
      juror, ruling: "Overturned", resolution: "The earlier ruling missed a supporting record."
    });
    expect(decision.statusCode).toBe(200);
    expect((await coordinate("results/challenges/" + id + "/settle")).statusCode).toBe(200);
    const deadline = restored + 48 * hour;
    expect((await get()).json().campaign).toMatchObject({
      publishedAt: iso(restored), challengeEndsAt: iso(deadline), revised: true,
      challengeBlockedBy: null, challengeOpen: true
    });
    moveClock(deadline - 1);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    moveClock(deadline);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({
      status: "Funded", resultArtifactHash: ruling === "Sustained" ? initial.resultArtifactHash : decision.json().correctedArtifact.hash
    });
  });

  it("refunds result appeal bonds without unblocking a disputed conditional payment", async () => {
    const submit = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });
    const group = "/communities/community-vancouver";
    expect((await submit(group + "/appeal-jurors", { actor: author, userId: amy, grant: true })).statusCode).toBe(200);
    await conditional();
    await reserve(amy, 100);
    expect((await publish(["support"])).statusCode).toBe(200);
    const releaseAt = (await get()).json().campaign.releaseAt;
    const id = (await challenge()).json().resultChallenge.id;
    expect((await rule(id, "Rejected")).statusCode).toBe(200);
    const target = "results/challenges/" + id;
    const appeal = (await submit("/polls/" + poll + "/" + target + "/appeals", {
      appellantId: bob, appeal: "Please verify all published ballots."
    })).json().appeal;
    moveClock(Date.parse(appeal.refundAt));
    expect(await sweepAppealDeadlines()).toEqual({ processed: 1, failed: 0 });
    const receipt = await submit("/challenge-appeals/" + appeal.id + "/refund", { actor: bob });
    expect(receipt.json()).toMatchObject({
      appeal: { status: "Expired", resolvedBy: null },
      resultChallenge: { id, finalRuling: "Expired", settledAt: appeal.refundAt }
    });
    const deposits = await prisma.bond.findMany({ where: { resultChallengeId: id } });
    expect(deposits).toHaveLength(2);
    for (const row of deposits) expect(row).toMatchObject({
      owner: bob, status: "Refunded", refundedPc: row.amountPc, treasuryPc: 0, slashedPc: 0, rewardPc: 0
    });
    expect((await coordinate(target + "/settle")).statusCode).toBe(409);
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await challenge()).statusCode).toBe(409);
    expect((await get()).json().campaign).toMatchObject({ challengeBlockedBy: "Expired", releaseAt, collectedPc: 0 });
    expect((await wallet(amy)).reservedPc).toBe(100);
    moveClock(Date.parse(releaseAt));
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await get()).json().campaign).toMatchObject({ status: "Released", releaseAt, collectedPc: 0 });
    expect((await wallet(amy)).availablePc).toBe(150);
    expect((await wallet(author)).balancePc).toBe(150);
    // A renewed question is unrelated to the earlier vote and payment.
    const original = "/questions/question-geese-demo";
    const draft = { actor: author, title: "Should we try again next year?", body: "Consider next year's picnic." };
    expect((await submit(original + "/resubmit", draft)).statusCode).toBe(409);
    moveClock(Date.parse(appeal.refundAt) + week);
    const filed = await submit(original + "/resubmit", draft);
    expect(filed.statusCode).toBe(202);
    const publication = await submit("/question-reviews/" + filed.json().submission.id + "/decision", {
      actor: cal, action: "Publish"
    });
    expect(publication.statusCode).toBe(200);
    const questionId = publication.json().questionId;
    const history = (await app.inject({ method: "GET", url: original + "/history" })).json();
    expect(history.resultChallenges).toContainEqual(expect.objectContaining({ id, finalRuling: "Expired" }));
    expect(history.resubmission.successorQuestionId).toBe(questionId);
    const fresh = await prisma.poll.findUniqueOrThrow({ where: { questionId }, include: {
      funding: true, ballots: true, result: true, resultChallenges: true
    } });
    expect(fresh).toMatchObject({ status: "Configured", funding: null, ballots: [], result: null, resultChallenges: [] });
    expect((await get()).json().campaign).toMatchObject({ status: "Released", releaseAt, collectedPc: 0 });
  });

  it("rolls back result finalization if the persisted count reference differs from the publication", async () => {
    await conditional();
    await reserve(amy, 100);
    const publication = await publish(["support"]);
    const original = publication.json().result.aggregateCountsHash;
    moveClock(Date.parse(publication.json().result.publishedAt) + 48 * hour);
    await prisma.result.update({ where: { pollId: poll }, data: { aggregateCountsHash: "changed-reference" } });
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await prisma.result.findUniqueOrThrow({ where: { pollId: poll } })).finalStatus).toBe("Published");
    expect((await wallet(amy)).reservedPc).toBe(100);
    await prisma.result.update({ where: { pollId: poll }, data: { aggregateCountsHash: original } });
    expect((await coordinate("finalize")).statusCode).toBe(200);
  });

  it("leaves an unavailable count pending without publishing or collecting", async () => {
    await conditional();
    await reserve(amy, 100);
    expect((await publish([])).statusCode).toBe(409);
    expect((await get()).json().campaign).toMatchObject({
      status: "AwaitingVote", publishedAt: null, challengeEndsAt: null, challengeOpen: false
    });
    expect((await wallet(amy)).reservedPc).toBe(100);
    expect((await wallet(author)).balancePc).toBe(150);
    moveClock(Date.parse((await get()).json().campaign.releaseAt));
    expect((await get()).json().campaign).toMatchObject({ status: "Released", decidedAt: null, collectedPc: 0 });
    expect(await wallet(amy)).toMatchObject({ reservedPc: 0, availablePc: 150 });
    expect(await prisma.result.count()).toBe(0);
  });

  it("lets a passing poll expire without charging when the monetary goal was missed", async () => {
    await conditional();
    await reserve(amy, 99);
    expect((await publish(["support"])).statusCode).toBe(200);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    expect((await get()).json().campaign.status).toBe("Expired");
    expect(await wallet(amy)).toMatchObject({ balancePc: 150, availablePc: 150, reservedPc: 0 });
  });

  it("uses the actual early closure and releases at exactly seven days, even with a published majority", async () => {
    expect((await get(author)).json().releaseDelaySeconds).toBe(604800);
    const before = (await conditional()).json().campaign;
    expect(before.closedAt).toBeNull();
    expect(Date.parse(before.releaseAt)).toBe(Date.parse(before.closesAt) + week);
    expect((await reserve(amy, 100)).json().campaign.status).toBe("AwaitingVote");
    const early = Date.now() + 15_000;
    moveClock(early);
    expect((await publish(["support"])).statusCode).toBe(200);
    const deadline = early + week;
    const receipt = {
      closedAt: new Date(early).toISOString(), releaseAt: new Date(deadline).toISOString(),
      releaseDelaySeconds: 604800, collectedPc: 0, resultArtifactHash: null
    };
    expect((await get()).json().campaign).toMatchObject({ ...receipt, status: "AwaitingVote", releasedAt: null });
    moveClock(deadline - 1);
    expect(await wallet(amy)).toMatchObject({ reservedPc: 100, availablePc: 50 });
    moveClock(deadline);
    const expired = { ...receipt, status: "Released", releasedAt: receipt.releaseAt, decidedAt: null, fundedAt: null };
    expect((await get()).json().campaign).toMatchObject(expired);
    expect(await wallet(amy)).toMatchObject({ reservedPc: 0, availablePc: 150, paidPc: 0, pledgePc: 0, pledgeId: null });
    expect((await coordinate("finalize", { now: early, releaseAt: deadline + week })).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject(expired);
    expect((await wallet(author)).balancePc).toBe(150);
    expect((await prisma.result.findUniqueOrThrow({ where: { pollId: poll } })).finalStatus).toBe("Finalized");
    const feed = (await app.inject({ method: "GET", url: "/feed?mode=global" })).json();
    const card = feed.items.find((row: { question?: { poll?: { id: string } } }) => row.question?.poll?.id === poll);
    expect(card.question.funding).toMatchObject({ status: "Released", releasedAt: receipt.releaseAt, committedPc: 100 });
  });

  it("uses the scheduled close without curator intervention and never extends the clock on a late close", async () => {
    const campaign = (await conditional()).json().campaign;
    await reserve(amy, 100);
    const close = Date.parse(campaign.closesAt);
    moveClock(close + week - 1);
    expect((await get()).json().campaign).toMatchObject({ status: "AwaitingVote", closedAt: campaign.closesAt });
    moveClock(close + week);
    expect(await wallet(amy)).toMatchObject({ availablePc: 150, reservedPc: 0, balancePc: 150 });
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll } })).status).toBe("Open");
    expect((await coordinate("close", { closedAt: close + week })).statusCode).toBe(200);
    expect((await get()).json().campaign).toMatchObject({
      status: "Released", closedAt: campaign.closesAt, releasedAt: campaign.releaseAt, collectedPc: 0
    });
  });

  it("leaves an unresolved dispute intact while returning all conditional credits to the backer", async () => {
    await conditional();
    await reserve(amy, 100);
    await publish(["support"]);
    const challenge = await app.inject({ method: "POST", url: "/polls/" + poll + "/results/challenges", payload: {
      challenger: bob, reasonCode: "TallyProofFailure", evidence: "Check the published count."
    } });
    expect(challenge.statusCode).toBe(200);
    moveClock(Date.parse((await get()).json().campaign.releaseAt));
    expect((await coordinate("finalize")).statusCode).toBe(409);
    expect((await get()).json().campaign.status).toBe("Released");
    expect(await wallet(amy)).toMatchObject({ availablePc: 150, reservedPc: 0, paidPc: 0 });
    expect((await prisma.resultChallenge.findUniqueOrThrow({ where: { id: challenge.json().resultChallenge.id } })).ruling).toBe("Pending");
  });

  it("can spend released credits elsewhere on the first action after downtime despite concurrent late finalization", async () => {
    await conditional();
    await reserve(amy, 100);
    await publish(["support"]);
    const release = Date.parse((await get()).json().campaign.releaseAt);
    moveClock(release + 1000);
    const created = await app.inject({ method: "POST", url: "/questions", headers: headers.get(author), payload: {
      proposer: author, communityId: "community-vancouver", title: "Should we start a community supper?",
      body: "Pool demo credits for the community supper."
    } });
    const question = created.json().question;
    await open(question.id);
    expect((await goal(150, question.poll.id)).statusCode).toBe(200);
    const [spent, late] = await Promise.all([pledge(amy, 150, question.poll.id), coordinate("finalize")]);
    expect([spent.statusCode, late.statusCode]).toEqual([200, 200]);
    expect(await wallet(amy)).toMatchObject({ availablePc: 0, balancePc: 0, paidPc: 0, reservedPc: 0 });
    expect((await wallet(amy, question.poll.id)).paidPc).toBe(150);
    expect((await wallet(author)).balancePc).toBe(300);
    expect((await get()).json().campaign.status).toBe("Released");
  });

  it.each(["support", "oppose"])("preserves a verified %s decision made one millisecond before release", async choice => {
    await conditional();
    await reserve(amy, 100);
    await publish([choice]);
    const due = Date.parse((await get()).json().campaign.releaseAt);
    moveClock(due - 1);
    expect((await coordinate("finalize")).statusCode).toBe(200);
    moveClock(due + week);
    expect((await get()).json().campaign).toMatchObject({
      status: choice === "support" ? "Funded" : "VoteFailed", decidedAt: new Date(due - 1).toISOString(),
      collectedPc: choice === "support" ? 100 : 0, releasedAt: null, resultArtifactHash: expect.any(String)
    });
    expect((await wallet(amy)).balancePc).toBe(choice === "support" ? 50 : 150);
  });
});
