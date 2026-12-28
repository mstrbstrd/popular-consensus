import Fastify, { type FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@pc/db";
import { registerHelpRequestRoutes } from "./help-requests";

function preparedPair() {
  return { requestId: `hrq_${randomBytes(16).toString("hex")}`, capability: `pc_help_${randomBytes(32).toString("base64url")}` };
}
function caseIdFor(requestId: string) { return `help_${requestId.slice(4)}`; }

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("local help request storage", () => {
  let app: FastifyInstance;
  const filedAt = new Date("2026-12-28T18:00:00.000Z");
  function server(now = filedAt) {
    const next = Fastify({ logger: false });
    registerHelpRequestRoutes(next, { store: prisma.localHelpRequest, isLocalDemo: () => true, now: () => now });
    return next;
  }
  beforeEach(async () => { await prisma.localHelpRequest.deleteMany(); app = server(); });
  afterEach(async () => { await app.close(); });
  afterAll(async () => { await prisma.localHelpRequest.deleteMany(); await prisma.$disconnect(); });

  it("files without an account and produces no public, ballot, result or deadline effect", async () => {
    const publicState = async () => ({
      events: await prisma.registryEvent.count(), activities: await prisma.activityFeedItem.count(),
      ballots: await prisma.ballot.count(), results: await prisma.result.count(),
      questions: await prisma.question.findMany({ select: { id: true, status: true, version: true, closesAt: true, challengeWindowEndsAt: true }, orderBy: { id: "asc" } })
    });
    const before = await publicState();
    const pair = preparedPair();
    const response = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem" } });
    expect(response.statusCode).toBe(201);
    expect(await publicState()).toEqual(before);
    const receipt = response.json().receipt;
    const stored = await prisma.localHelpRequest.findUniqueOrThrow({ where: { id: receipt.caseId } });
    expect(stored).toMatchObject({ filedAt, status: "Recorded", questionRef: null, questionVersion: null, questionBodyHash: null });
    expect(JSON.stringify(stored)).not.toContain(pair.capability);
    expect(response.body).not.toContain(pair.capability);
  });

  it("recovers a lost filing reply and keeps original time through restart and exact retry", async () => {
    const pair = preparedPair();
    const payload = { ...pair, reasonCode: "MissingConfirmation" };
    // The caller discards the first response but already holds its checking pair.
    await app.inject({ method: "POST", url: "/demo/help-requests", payload });
    const caseId = caseIdFor(pair.requestId);
    await app.close();
    app = server(new Date("2027-01-02T12:00:00.000Z"));
    for (let attempt = 0; attempt < 2; attempt++) {
      const checked = await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId, capability: pair.capability } });
      expect(checked.statusCode).toBe(200);
      expect(checked.json().receipt).toMatchObject({ caseId, filedAt: filedAt.toISOString(), status: "Recorded", reviewerAssigned: false });
      expect(checked.body).not.toContain(pair.capability);
    }
    const retry = await app.inject({ method: "POST", url: "/demo/help-requests", payload });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().receipt.filedAt).toBe(filedAt.toISOString());
    expect(await prisma.localHelpRequest.count()).toBe(1);
    expect((await prisma.localHelpRequest.findUniqueOrThrow({ where: { id: caseId } })).filedAt).toEqual(filedAt);
  });

  it("collapses concurrent exact attempts and rejects changed meaning without another filing", async () => {
    const pair = preparedPair();
    const payload = { ...pair, reasonCode: "AccessProblem", questionRef: "question-synthetic-context", questionVersion: 2, questionBodyHash: `sha256:${"d".repeat(64)}` };
    const replies = await Promise.all(Array.from({ length: 4 }, () => app.inject({ method: "POST", url: "/demo/help-requests", payload })));
    expect(replies.map((reply) => reply.statusCode).sort()).toEqual([200, 200, 200, 201]);
    expect(replies.every((reply) => JSON.stringify(reply.json()) === JSON.stringify(replies[0].json()))).toBe(true);
    expect(await prisma.localHelpRequest.count()).toBe(1);
    const original = await prisma.localHelpRequest.findUniqueOrThrow({ where: { id: caseIdFor(pair.requestId) } });
    for (const changed of [{ reasonCode: "QuestionConcern" }, { questionVersion: 3 }]) {
      const reply = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...payload, ...changed } });
      expect(reply.statusCode).toBe(409);
    }
    const wrong = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...payload, capability: preparedPair().capability } });
    const unknown = await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId: caseIdFor(preparedPair().requestId), capability: pair.capability } });
    expect(wrong.statusCode).toBe(404);
    expect(wrong.json()).toEqual(unknown.json());
    expect(await prisma.localHelpRequest.count()).toBe(1);
    expect(await prisma.localHelpRequest.findUnique({ where: { id: original.id } })).toEqual(original);
  });

  it("stores unverified versioned context without requiring the referenced question to exist", async () => {
    const questionRef = "question-synthetic-missing-context";
    expect(await prisma.question.findUnique({ where: { id: questionRef } })).toBeNull();
    const response = await app.inject({ method: "POST", url: "/demo/help-requests", payload: {
      ...preparedPair(), reasonCode: "QuestionConcern", questionRef, questionVersion: 4, questionBodyHash: `sha256:${"c".repeat(64)}`
    } });
    expect(response.statusCode).toBe(201);
    expect(response.json().receipt.contextStatus).toBe("FilerSuppliedUnverified");
    expect(await prisma.localHelpRequest.findUnique({ where: { id: response.json().receipt.caseId } })).toMatchObject({
      questionRef, questionVersion: 4, questionBodyHash: `sha256:${"c".repeat(64)}`
    });
  });
});
