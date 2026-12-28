import Fastify from "fastify";
import { randomBytes } from "node:crypto";
import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { registerHelpRequestRoutes, type LocalHelpRequestDependencies } from "./help-requests";

type StoredRequest = Parameters<LocalHelpRequestDependencies["store"]["create"]>[0]["data"];
const clock = new Date("2026-12-28T18:00:00.000Z");
function preparedPair() {
  return { requestId: `hrq_${randomBytes(16).toString("hex")}`, capability: `pc_help_${randomBytes(32).toString("base64url")}` };
}
function caseIdFor(requestId: string) { return `help_${requestId.slice(4)}`; }
function memoryStore() {
  const rows = new Map<string, StoredRequest>();
  return {
    rows,
    create: vi.fn(async ({ data }: { data: StoredRequest }) => {
      if (rows.has(data.id)) throw new Error("Unique request reference");
      rows.set(data.id, data); return data;
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null)
  };
}

describe("local help request boundary", () => {
  it("records a free prepared request without account fields and stores only the capability hash", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true, now: () => clock });
    try {
      const pair = preparedPair();
      const response = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem" } });
      expect(response.statusCode).toBe(201);
      expect(response.headers["cache-control"]).toBe("no-store");
      const receipt = response.json().receipt;
      expect(receipt).toMatchObject({ caseId: caseIdFor(pair.requestId), filedAt: clock.toISOString(), status: "Recorded", scope: "LocalRehearsal", reviewerAssigned: false, contextStatus: "NotProvided" });
      expect(response.body).not.toContain(pair.capability);
      const stored = store.rows.get(receipt.caseId)!;
      expect(stored.capabilityHash).toMatch(/^[a-f0-9]{64}$/);
      expect(stored).toMatchObject({ questionRef: null, questionVersion: null, questionBodyHash: null, reasonCode: "AccessProblem" });
      expect(JSON.stringify(stored)).not.toContain(pair.capability);
      expect(Object.keys(stored).sort()).toEqual(["id", "questionRef", "questionVersion", "questionBodyHash", "reasonCode", "capabilityHash", "filedAt", "status"].sort());
      expect((await app.inject({ method: "GET", url: "/demo/help-requests" })).statusCode).toBe(404);
    } finally { await app.close(); }
  });

  it("uses the prepared reference after a lost reply and retains the original filing time on exact retry", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    let now = clock;
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true, now: () => now });
    try {
      const pair = preparedPair();
      const payload = { ...pair, reasonCode: "MissingConfirmation" };
      // Discard the first response; the sender already has this private pair.
      await app.inject({ method: "POST", url: "/demo/help-requests", payload });
      now = new Date("2027-01-03T18:00:00.000Z");
      const checked = await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId: caseIdFor(pair.requestId), capability: pair.capability } });
      expect(checked.statusCode).toBe(200);
      expect(checked.json().receipt.filedAt).toBe(clock.toISOString());
      const retry = await app.inject({ method: "POST", url: "/demo/help-requests", payload });
      expect(retry.statusCode).toBe(200);
      expect(retry.json()).toEqual(checked.json());
      expect(store.rows.size).toBe(1);
      expect(store.create).toHaveBeenCalledTimes(1);
    } finally { await app.close(); }
  });

  it("collapses simultaneous exact filings into one recorded request", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true, now: () => clock });
    try {
      const payload = { ...preparedPair(), reasonCode: "AccessProblem" };
      const replies = await Promise.all(Array.from({ length: 4 }, () => app.inject({ method: "POST", url: "/demo/help-requests", payload })));
      expect(replies.map((reply) => reply.statusCode).sort()).toEqual([200, 200, 200, 201]);
      expect(replies.every((reply) => JSON.stringify(reply.json()) === JSON.stringify(replies[0].json()))).toBe(true);
      expect(store.rows.size).toBe(1);
    } finally { await app.close(); }
  });

  it("refuses a changed meaning under the same pair and denies an incorrect capability neutrally", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true });
    try {
      const pair = preparedPair();
      await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem" } });
      const original = store.rows.get(caseIdFor(pair.requestId));
      for (const changed of [
        { reasonCode: "QuestionConcern" },
        { questionRef: "question-different-context", questionVersion: 2, questionBodyHash: `sha256:${"a".repeat(64)}` }
      ]) {
        const reply = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem", ...changed } });
        expect(reply.statusCode).toBe(409);
      }
      const wrong = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, capability: preparedPair().capability, reasonCode: "AccessProblem" } });
      const unknown = await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId: caseIdFor(preparedPair().requestId), capability: pair.capability } });
      expect(wrong.statusCode).toBe(404);
      expect(wrong.json()).toEqual(unknown.json());
      expect(store.rows.size).toBe(1);
      expect(store.rows.get(caseIdFor(pair.requestId))).toEqual(original);
    } finally { await app.close(); }
  });

  it("checks without refiling and gives identical denial for a wrong or unknown case", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true, now: () => clock });
    try {
      const pair = preparedPair();
      await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "MissingConfirmation" } });
      const caseId = caseIdFor(pair.requestId);
      store.create.mockClear();
      const check = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/demo/help-requests/status", payload });
      const known = await check({ caseId, capability: pair.capability });
      expect(known.statusCode).toBe(200);
      expect(known.json().receipt).toMatchObject({ caseId, filedAt: clock.toISOString(), reviewerAssigned: false });
      expect(known.body).not.toContain(pair.capability);
      const wrong = await check({ caseId, capability: preparedPair().capability });
      const absent = await check({ caseId: caseIdFor(preparedPair().requestId), capability: pair.capability });
      expect(wrong.statusCode).toBe(404);
      expect(absent.statusCode).toBe(wrong.statusCode);
      expect(absent.json()).toEqual(wrong.json());
      expect(store.create).not.toHaveBeenCalled();
      expect(store.rows.size).toBe(1);
    } finally { await app.close(); }
  });

  it("refuses private answers, identities, free text and partial context without recording anything", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true });
    try {
      const pair = preparedPair();
      for (const extra of [
        { answer: "synthetic-private-answer" }, { userId: "synthetic-member" },
        { credentialSecret: "synthetic-secret" }, { message: "An unstructured witness must not be collected." },
        { questionRef: "account-synthetic" }, { questionRef: "question-synthetic" },
        { questionRef: "question-synthetic", questionVersion: 1 }
      ]) {
        const response = await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem", ...extra } });
        expect(response.statusCode).toBe(400);
        expect(response.body).not.toMatch(/synthetic|unstructured witness/);
      }
      expect(store.create).not.toHaveBeenCalled();
      const context = await app.inject({ method: "POST", url: "/demo/help-requests", payload: {
        ...pair, reasonCode: "QuestionConcern", questionRef: "question-not-known-here", questionVersion: 7, questionBodyHash: `sha256:${"a".repeat(64)}`
      } });
      expect(context.statusCode).toBe(201);
      expect(context.json().receipt.contextStatus).toBe("FilerSuppliedUnverified");
    } finally { await app.close(); }
  });

  it("does not access stored requests outside the local demo", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => false });
    try {
      for (const path of ["/demo/help-requests", "/demo/help-requests/status"]) {
        expect((await app.inject({ method: "POST", url: path, payload: {} })).statusCode).toBe(404);
      }
      expect(store.create).not.toHaveBeenCalled();
      expect(store.findUnique).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });

  it("keeps prepared capabilities and context out of request logs", async () => {
    let logs = "";
    const stream = new Writable({ write(chunk, _encoding, done) { logs += chunk.toString(); done(); } });
    const app = Fastify({ logger: { level: "trace", stream } });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true });
    try {
      const pair = preparedPair();
      const response = await app.inject({ method: "POST", url: "/demo/help-requests", payload: {
        ...pair, reasonCode: "AccessProblem", questionRef: "question-synthetic-private-context", questionVersion: 1, questionBodyHash: `sha256:${"b".repeat(64)}`
      } });
      const { caseId } = response.json().receipt;
      await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId, capability: pair.capability } });
      expect(logs).not.toContain(pair.capability);
      expect(logs).not.toContain(pair.requestId);
      expect(logs).not.toContain(caseId);
      expect(logs).not.toContain("question-synthetic-private-context");
    } finally { await app.close(); }
  });

  it("keeps hashes scoped to the case even if a client accidentally reuses a capability", async () => {
    const app = Fastify({ logger: false });
    const store = memoryStore();
    registerHelpRequestRoutes(app, { store, isLocalDemo: () => true });
    try {
      const first = preparedPair();
      const second = { ...preparedPair(), capability: first.capability };
      for (const pair of [first, second]) {
        expect((await app.inject({ method: "POST", url: "/demo/help-requests", payload: { ...pair, reasonCode: "AccessProblem" } })).statusCode).toBe(201);
      }
      expect(store.rows.get(caseIdFor(first.requestId))!.capabilityHash).not.toBe(store.rows.get(caseIdFor(second.requestId))!.capabilityHash);
      for (const pair of [first, second]) {
        expect((await app.inject({ method: "POST", url: "/demo/help-requests/status", payload: { caseId: caseIdFor(pair.requestId), capability: pair.capability } })).statusCode).toBe(200);
      }
    } finally { await app.close(); }
  });
});
