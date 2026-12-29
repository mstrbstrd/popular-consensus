import { randomUUID } from "node:crypto";
import { prisma } from "@pc/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { config } from "./config";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("public poll funding", () => {
  const app = buildServer(), poll = "poll-geese-demo", second = "poll-picnic-demo";
  const author = "demo-proposer", amy = "demo-resident", bob = "demo-challenger", cal = "demo-curator";
  const headers = new Map<string, { authorization: string }>();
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
        aaAccountAddress: "0x" + "0".repeat(40), expiresAt: new Date(Date.now() + 60_000)
      } });
      headers.set(userId, { authorization: "Bearer " + token });
    }
    await open();
  });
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
});
