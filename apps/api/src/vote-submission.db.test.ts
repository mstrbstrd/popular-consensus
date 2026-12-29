import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@pc/db";
import { hashSessionToken } from "./auth";
import { config } from "./config";
import { buildServer } from "./server";
import { resetDemoData } from "./seed";
import { isVoteOrReceiptConflict } from "./vote-submission";

const runDatabaseTests = process.env.RUN_DB_TESTS === "true";
const firstId = "10000000-0000-4000-8000-000000000001";
const anotherId = "10000000-0000-4000-8000-000000000002";

describe.skipIf(!runDatabaseTests)("local demo submission history", () => {
  const app = buildServer();
  beforeEach(async () => { await resetDemoData(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function prepare() {
    expect((await app.inject({ method: "POST", url: "/questions/question-geese-demo/accept", payload: { curator: "demo-curator" } })).statusCode).toBe(200);
    const issued = await app.inject({ method: "POST", url: "/credentials/demo-resident", payload: { holderAlias: "demo-resident" } });
    expect(issued.statusCode).toBe(200);
    const { credential } = issued.json();
    return { credentialId: credential.credentialId, credentialSecret: credential.secret, requestId: firstId };
  }
  function vote(input: object) { return app.inject({ method: "POST", url: "/polls/poll-geese-demo/vote", payload: input }); }
  function check(input: object, headers = {}) { return app.inject({ method: "POST", url: "/polls/poll-geese-demo/submission-status", payload: input, headers }); }
  async function effects() {
    return {
      ballots: await prisma.ballot.findMany({ orderBy: { id: "asc" } }),
      events: await prisma.registryEvent.findMany({ orderBy: { id: "asc" } }),
      transactions: await prisma.protocolTransactionResult.findMany({ orderBy: { id: "asc" } }),
      receipts: await prisma.participationReceipt.findMany({ orderBy: { id: "asc" } }),
      artifacts: await prisma.artifact.findMany({ orderBy: { hash: "asc" } }),
      sessions: await prisma.authSession.findMany({ orderBy: { id: "asc" } })
    };
  }

  it("checks without acting and returns the original acceptance after closing", async () => {
    const pass = await prepare();
    const empty = await effects();
    expect((await check(pass)).json()).toMatchObject({ submission: { status: "Unconfirmed", countInclusion: "Unconfirmed" } });
    expect(await effects()).toEqual(empty);
    const accepted = await vote({ ...pass, choice: "support" });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.headers["cache-control"]).toContain("no-store");
    expect(accepted.json()).toMatchObject({ replayed: false, submission: { status: "AcceptedHere", countInclusion: "Unconfirmed" } });
    expect((await app.inject({ method: "POST", url: "/polls/poll-geese-demo/close", payload: { curator: "demo-curator", simulateDeadline: true } })).statusCode).toBe(200);
    const closed = await effects();
    const retried = await vote({ ...pass, response: { type: "single_choice", choice: "support" } });
    expect(retried.statusCode).toBe(200);
    expect(retried.json().ballot).toEqual(accepted.json().ballot);
    expect(retried.json().replayed).toBe(true);
    const status = await check(pass);
    expect(status.headers["cache-control"]).toContain("no-store");
    expect(status.json()).toMatchObject({ submission: { status: "AcceptedHere", countInclusion: "Unconfirmed" } });
    expect(status.body).not.toMatch(/support|encryptedPayload|nullifier|ballotCommitment|credentialSecret|clientRequestIdHash/);
    expect(await effects()).toEqual(closed);
  });

  it("rejects changed meaning and a second reference for the same right without extra effects", async () => {
    const pass = await prepare();
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(200);
    const first = await effects();
    expect((await vote({ ...pass, choice: "oppose" })).statusCode).toBe(409);
    expect((await vote({ ...pass, choice: "support", representedCommunityId: "different" })).statusCode).toBe(409);
    expect((await vote({ ...pass, choice: "support", requestId: anotherId })).statusCode).toBe(409);
    expect((await check({ ...pass, requestId: anotherId })).json().submission.status).toBe("Unconfirmed");
    expect(await effects()).toEqual(first);
  });

  it("collapses concurrent exact retries to one ballot and one acceptance event", async () => {
    const pass = await prepare();
    const results = await Promise.all([vote({ ...pass, choice: "support" }), vote({ ...pass, choice: "support" })]);
    expect(results.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(await prisma.ballot.count({ where: { pollId: "poll-geese-demo" } })).toBe(1);
    expect(await prisma.registryEvent.count({ where: { subjectId: "question-geese-demo", eventType: "BallotAccepted" } })).toBe(1);
    expect(await prisma.participationReceipt.count({ where: { pollId: "poll-geese-demo" } })).toBe(0);
  });

  it("recovers an exact retry when its first request lookup misses an accepted ballot", async () => {
    const pass = await prepare();
    const command = { ...pass, choice: "support" };
    const accepted = await vote(command);
    expect(accepted.statusCode).toBe(200);
    const before = await effects();
    // Reproduce the visibility window without timing: the request-id read
    // misses, then the nullifier lookup and all rechecks see the real ballot.
    const history = vi.spyOn(prisma.ballot, "findUnique").mockResolvedValueOnce(null);
    try {
      const denied = await vote({ ...command, credentialSecret: "not-the-pass" });
      expect(denied.statusCode).toBe(403);
      expect(history).not.toHaveBeenCalled();

      const retried = await vote(command);
      expect(retried.statusCode).toBe(200);
      expect(retried.headers["cache-control"]).toContain("no-store");
      expect(retried.json()).toMatchObject({
        replayed: true,
        submission: { status: "AcceptedHere", countInclusion: "Unconfirmed" }
      });
      expect(retried.json().ballot).toEqual(accepted.json().ballot);
      expect(history.mock.calls[0]?.[0].where).toHaveProperty("pollId_clientRequestIdHash");
      expect(history.mock.calls.some(([args]) => Boolean(args.where.pollId_nullifier))).toBe(true);
    } finally { history.mockRestore(); }
    expect(await effects()).toEqual(before);
    expect(await prisma.ballot.count({ where: { pollId: "poll-geese-demo" } })).toBe(1);
    expect(await prisma.registryEvent.count({ where: { subjectId: "question-geese-demo", eventType: "BallotAccepted" } })).toBe(1);
  });

  it("checks current pass validity before querying history, using the same neutral denial", async () => {
    const pass = await prepare();
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/credentials/${pass.credentialId}/revoke`, payload: { steward: "demo-curator", reason: "Fictional revoked access check" } })).statusCode).toBe(200);
    const before = await effects();
    const history = vi.spyOn(prisma.ballot, "findFirst");
    try {
      const denied = await check(pass);
      const wrongSecret = await check({ ...pass, credentialSecret: "not-the-pass" });
      expect(denied.statusCode).toBe(403);
      expect(denied.headers["cache-control"]).toContain("no-store");
      expect(wrongSecret.statusCode).toBe(403);
      expect(denied.json()).toEqual(wrongSecret.json());
      expect(history).not.toHaveBeenCalled();
    } finally { history.mockRestore(); }
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(403);
    expect(await effects()).toEqual(before);
  });

  it("withholds history after access to the question is lost", async () => {
    const pass = await prepare();
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(200);
    await prisma.community.update({ where: { id: "community-vancouver" }, data: { visibility: "Private" } });
    await prisma.communityMember.updateMany({ where: { communityId: "community-vancouver", userId: "demo-resident" }, data: { status: "Left" } });
    const before = await effects();
    expect((await check(pass)).statusCode).toBe(403);
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(403);
    expect(await effects()).toEqual(before);
  });

  it("keeps a failed write uncertain instead of reporting a duplicate", async () => {
    const pass = await prepare();
    const before = await effects();
    const write = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("internal database detail"));
    try {
      const lost = await vote({ ...pass, choice: "support" });
      expect(lost.statusCode).toBe(503);
      expect(lost.body).not.toMatch(/already voted|AcceptedHere|internal database detail/);
      expect(lost.headers["cache-control"]).toContain("no-store");
    } finally { write.mockRestore(); }
    expect((await check(pass)).json().submission.status).toBe("Unconfirmed");
    expect(await effects()).toEqual(before);
    const retry = await vote({ ...pass, choice: "support" });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().replayed).toBe(false);
  });

  it("keeps storage errors out of vote and status replies without losing an accepted vote", async () => {
    const pass = await prepare();
    const accepted = await vote({ ...pass, choice: "support" });
    expect(accepted.statusCode).toBe(200);
    const before = await effects();
    const read = vi.spyOn(prisma.poll, "findUnique").mockRejectedValue(new Error("internal database detail"));
    try {
      for (const unavailable of [await check(pass), await vote({ ...pass, choice: "support" })]) {
        expect(unavailable.statusCode).toBe(503);
        expect(unavailable.headers["cache-control"]).toContain("no-store");
        expect(unavailable.body).not.toMatch(/internal database detail|already voted|AcceptedHere|credential|ballotCommitment/);
      }
    } finally { read.mockRestore(); }
    expect((await check(pass)).json().submission.status).toBe("AcceptedHere");
    expect(await effects()).toEqual(before);
  });

  it("cannot insert a delayed recovery when closing wins the race for the poll", async () => {
    const pass = await prepare();
    const command = { ...pass, choice: "support" };
    expect((await check(pass)).json().submission.status).toBe("Unconfirmed");
    // Pause after the API sees an open poll but before its write transaction.
    // Run both real transactions in a fixed order, independent of CPU speed.
    let closeStatus = 0;
    const gate = vi.spyOn(prisma, "$transaction").mockImplementationOnce(async operation => {
      const close = await app.inject({ method: "POST", url: "/polls/poll-geese-demo/close",
        payload: { curator: "demo-curator", simulateDeadline: true } });
      closeStatus = close.statusCode;
      return prisma.$transaction(operation);
    });
    try {
      const delayed = await vote(command);
      expect(closeStatus).toBe(200);
      expect(delayed.statusCode).toBe(409);
      expect(delayed.json().error).toBe("Voting closed before this ballot could be accepted");
    } finally { gate.mockRestore(); }
    expect((await check(pass)).json().submission.status).toBe("Unconfirmed");
    expect((await vote(command)).statusCode).toBe(409);
    expect(await prisma.ballot.count({ where: { pollId: "poll-geese-demo" } })).toBe(0);
    expect(await prisma.registryEvent.count({ where: { subjectId: "question-geese-demo", eventType: "BallotAccepted" } })).toBe(0);
  });

  it("identifies actual ballot and receipt uniqueness errors from the local database", async () => {
    const pass = await prepare();
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(200);
    const pollId = "poll-geese-demo";
    const ballot = await prisma.ballot.findFirstOrThrow({ where: { pollId } });
    const repeat = await prisma.ballot.create({
      data: { ...ballot, id: "another-ballot-id", clientRequestIdHash: null }
    }).then(() => false, isVoteOrReceiptConflict);
    expect(repeat).toBe(true);
    const receipt = { pollId, receiptHash: "synthetic-receipt" };
    await prisma.participationReceipt.create({ data: { ...receipt, id: "original-receipt" } });
    const reused = await prisma.participationReceipt.create({
      data: { ...receipt, id: "another-receipt-id" }
    }).then(() => false, isVoteOrReceiptConflict);
    expect(reused).toBe(true);
  });

  it("does not update authenticated sessions during a status check", async () => {
    const pass = await prepare();
    expect((await vote({ ...pass, choice: "support" })).statusCode).toBe(200);
    const token = "fictional-local-status-session";
    await prisma.authSession.create({ data: {
      id: "fictional-local-status-session", userId: "demo-resident", tokenHash: hashSessionToken(token),
      aaAccountAddress: "fictional-account", expiresAt: new Date(Date.now() + 60_000), lastUsedAt: new Date(0)
    } });
    const before = await effects();
    const previous = config.requireAuth;
    try {
      config.requireAuth = true;
      expect((await check(pass, { authorization: `Bearer ${token}` })).statusCode).toBe(200);
    } finally { config.requireAuth = previous; }
    expect(await effects()).toEqual(before);
  });
});
