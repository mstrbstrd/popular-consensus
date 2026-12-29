import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { classifyOutageReply, confirmsUnavailable, runOutageScenario } from "./outage.ts";

test("a stopped API requires observed transport failure; a DB timeout never proves a failed vote ended", () => {
  const unavailable = classifyOutageReply(null, "", []);
  assert.equal(confirmsUnavailable(unavailable, false), true);
  assert.equal(confirmsUnavailable(unavailable, true), false);
  assert.equal(confirmsUnavailable({ ...unavailable, kind: "timeout" }, false), false);
  const database = classifyOutageReply(503, '{"error":"Temporarily unavailable"}', []);
  assert.equal(confirmsUnavailable(database, true), true);
  assert.equal(confirmsUnavailable(database, false), false);
});

test("successful or acceptance-bearing replies cannot pass unavailability checks", () => {
  for (const status of [200, 500]) {
    const reply = classifyOutageReply(status, '{"submission":{"status":"AcceptedHere"}}', []);
    assert.equal(confirmsUnavailable(reply, false), false);
    assert.equal(confirmsUnavailable(reply, true), false);
  }
  assert.equal(confirmsUnavailable(classifyOutageReply(200, '{}', []), true), false);
  assert.equal(confirmsUnavailable(classifyOutageReply(503, '{"error":"Already voted"}', []), true), false);
});

test("error inspection reports only booleans and never retains internal error or secret bytes", () => {
  const secret = randomBytes(32).toString("hex");
  const reply = classifyOutageReply(500, JSON.stringify({ message: `Prisma invocation ${secret}` }), [secret]);
  assert.equal(reply.internalErrorExposed, true);
  assert.equal(reply.protectedValueEchoed, true);
  assert.equal(JSON.stringify(reply).includes(secret), false);
  assert.equal(JSON.stringify(reply).includes("Prisma"), false);
});

test("actual owned API/database outages preserve exact votes and receipts", {
  skip: process.env.RUN_CROWD_SANDBOX_TESTS !== "true", timeout: 180_000
}, async () => {
  const result = await runOutageScenario();
  assert.equal(result.passed, true);
  assert.equal(result.cleanupCompleted, true);
  assert.deepEqual(result.stored, { ballots: 4, ballotAcceptedEvents: 4, participationReceipts: 0 });
  assert.deepEqual(result.tally.actual, [2, 1, 1]);
});
