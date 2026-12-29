import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { check, type measure } from "./metrics.ts";
import type { Person } from "./plan.ts";
import type { Poll } from "./poll.ts";

type Call = ReturnType<typeof measure>["request"];
type Pass = { credentialId: string; credentialSecret: string; requestId: string };
type Receipt = { ballotCommitment: string; nullifier: string };

export async function enroll(call: Call, poll: Poll, person: Person): Promise<Pass> {
  const username = "practice_" + person.id;
  const { user } = await call("account", "/users", { username, displayName: "Practice member " + person.id });
  check(user?.id === "user-" + username, "wrong-account");
  const { credential } = await call("pass", "/credentials/demo-resident", {
    holderAlias: user.id, schemaId: poll.credentialSchemaId, issuerId: poll.issuerId
  });
  check(credential?.holderAlias === user.id && credential.credentialId && credential.secret, "wrong-pass");
  return { credentialId: credential.credentialId, credentialSecret: credential.secret, requestId: randomUUID() };
}

async function help(call: Call) {
  const capability = "pc_help_" + randomBytes(32).toString("base64url");
  const requestId = "hrq_" + randomBytes(16).toString("hex");
  const { receipt } = await call("help", "/demo/help-requests", { capability, requestId, reasonCode: "AccessProblem" });
  check(receipt?.status === "Recorded" && receipt.reviewerAssigned === false && receipt.caseId, "local-help");
  const status = await call("helpStatus", "/demo/help-requests/status", { caseId: receipt.caseId, capability });
  check(status.receipt?.caseId === receipt.caseId && status.receipt.filedAt === receipt.filedAt, "help-status");
}

function validateStatus(body: any, accepted: boolean) {
  check(body?.submission?.status === (accepted ? "AcceptedHere" : "Unconfirmed") &&
    body.submission.countInclusion === "Unconfirmed", "acceptance-only");
}

export async function status(call: Call, poll: Poll, pass: Pass, accepted: boolean) {
  const reply = await call("status", "/polls/" + poll.pollId + "/submission-status", pass);
  validateStatus(reply, accepted);
  check(Object.keys(reply).length === 1 &&
    Object.keys(reply.submission).every(key => ["status", "countInclusion", "message"].includes(key)), "status-fields");
}

function ballot(pass: Pass, poll: Poll, index: number) {
  return { ...pass, response: { type: "single_choice", choice: poll.choices[index] } };
}

function acceptance(reply: any, poll: Poll, replayed: boolean): Receipt {
  validateStatus(reply, true);
  check(reply.replayed === replayed && reply.ballot?.pollId === poll.pollId &&
    reply.ballot.questionId === poll.questionId && typeof reply.ballot.ballotCommitment === "string" &&
    reply.ballot.ballotCommitment && typeof reply.ballot.nullifier === "string" && reply.ballot.nullifier, "vote-receipt");
  return { ballotCommitment: reply.ballot.ballotCommitment, nullifier: reply.ballot.nullifier };
}

function sameReceipt(receipt: Receipt, replay: Receipt) {
  check(receipt.ballotCommitment === replay.ballotCommitment && receipt.nullifier === replay.nullifier, "changed-receipt");
}

export async function visit(call: Call, poll: Poll, person: Person, passes: Map<number, Pass>, signal: AbortSignal): Promise<Receipt | undefined> {
  const path = "/polls/" + poll.pollId;
  const detail = "/questions/" + poll.questionId;
  if (person.readMs) {
    const feed = await call("feed", "/feed?mode=global");
    check(feed.items?.some((item: any) => item.question?.id === poll.questionId), "missing-feed-item");
    await pause(person.readMs, undefined, { signal });
    const { question } = await call("detail", detail);
    check(question?.poll?.id === poll.pollId && question.poll.status === "Open" &&
      !question.poll.result && question.roundGroups?.status === "Announced", "wrong-round");
    if (person.role === "browse") {
      const thread = await call("discussion", detail + "/discussion");
      check(thread.questionId === poll.questionId, "discussion");
      return;
    }
    if (person.role === "help") {
      await help(call);
      return;
    }
  }
  const pass = passes.get(person.id) ?? await enroll(call, poll, person);
  passes.set(person.id, pass);
  if (person.role === "late") {
    await status(call, poll, pass, false);
    return;
  }
  if (person.decideMs) await pause(person.decideMs, undefined, { signal });
  const vote = ballot(pass, poll, person.choice);
  let receipt: Receipt;
  if (person.action === "double") {
    // A second delivery can land between the server's reference and ballot reads.
    // Use a short offset in mixed traffic and simultaneous delivery during a rush.
    const repeat = async () => {
      if (person.readMs) await pause(1 + Math.floor(person.id / 20) % 6, undefined, { signal });
      return call("double", path + "/vote", vote);
    };
    const pair = await Promise.allSettled([call("vote", path + "/vote", vote), repeat()]);
    const replies = pair.map(r => {
      if (r.status === "rejected") throw r.reason;
      return r.value;
    });
    if (replies[0].replayed) replies.reverse();
    receipt = acceptance(replies[0], poll, false);
    sameReceipt(receipt, acceptance(replies[1], poll, true));
  } else {
    receipt = acceptance(await call("vote", path + "/vote", vote), poll, false);
  }
  await pause(person.checkMs, undefined, { signal });
  if (person.action === "retry") {
    // Reuse the original command, as someone unsure of the first response would.
    sameReceipt(receipt, acceptance(await call("retry", path + "/vote", vote), poll, true));
  }
  if (person.action === "change") {
    const refused = await call("changed", path + "/vote", ballot(pass, poll, (person.choice + 1) % 3), true);
    check(refused.error?.includes("different terms"), "change-reason");
  }
  await status(call, poll, pass, true);
  return receipt;
}

export async function checkClosed(call: Call, poll: Poll, person: Person, pass: Pass, receipt?: Receipt) {
  const path = "/polls/" + poll.pollId + "/vote";
  const input = ballot(pass, poll, person.choice);
  if (person.role === "late") {
    const refused = await call("late", path, input, true);
    check(refused.error === "Voting is not open", "late-reason");
    await status(call, poll, pass, false);
  } else if (receipt) {
    sameReceipt(receipt, acceptance(await call("closedRetry", path, input), poll, true));
    await status(call, poll, pass, true);
  }
}
