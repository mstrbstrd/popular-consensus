// Local spectator feed. Only fictional indexes, checked test-wallet and
// review records and reputation leave before the final counts pass.
import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { releaseTopic } from "../../apps/web/src/feed-funding.ts";
import { feedVoters, memberName, topics, votesPerTopic } from "../../apps/web/src/fictional-feed.ts";
import { openFunding, type FundingNotice } from "./feed-funding.ts";
import { runCases, type CivicNotice } from "./feed-cases.ts";
import { check, CheckFailed, measure } from "./metrics.ts";
import { visit } from "./participants.ts";
import { audit } from "./plan.ts";
import { closeVoting, publishCount, openPoll, type Poll, type Request } from "./poll.ts";
import { connectProgress } from "./progress.ts";
import { withSandbox } from "./sandbox.ts";

type Notice =
  | CivicNotice
  | FundingNotice
  | { kind: "open"; topic: number }
  | { kind: "vote"; topic: number; person: number }
  | { kind: "comment"; topic: number; person: number; line: number }
  | { kind: "result"; topic: number; counts: number[] };

async function send(notice: Notice) {
  await new Promise<void>((resolve, reject) => {
    if (!process.connected || !process.send) return reject(new Error("Feed unavailable"));
    process.send(notice, (error: Error | null) => error ? reject(error) : resolve());
  });
}

export function visitors(topic: number) {
  const people = Array.from({ length: votesPerTopic }, (_, i) => i * topics.length + topic);
  for (let i = people.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [people[i], people[j]] = [people[j], people[i]];
  }
  // Stagger the threads so new comments arrive throughout the run.
  const lines = new Map(topics[topic].comments.map((_, i, all) => [Math.floor(i * people.length / all.length) + topic, i]));
  return people.map((person, i) => ({ person, line: lines.get(i) }));
}

type Comment = { id: string; authorId: string; body: string };
export function checkDiscussion(questionId: string, expected: Comment[], thread: any) {
  check(thread?.questionId === questionId && Array.isArray(thread.discussion) &&
    thread.discussion.length === expected.length, "discussion-count");
  const remaining = new Map(expected.map(post => [post.id, post]));
  for (const post of thread.discussion) {
    const saved = remaining.get(post?.id);
    check(saved && post.questionId === questionId && post.kind === "Comment" && post.status === "Published" &&
      post.authorId === saved.authorId && post.body === saved.body, "discussion-mismatch");
    remaining.delete(saved.id);
  }
  check(remaining.size === 0, "discussion-missing");
}

// Give the conditional campaigns opposite outcomes on every rehearsal.
// Shuffle before voting. The actual tally still has to match every receipt.
export function rehearsalBallots(topic: number): (0 | 1 | 2)[] {
  const strong = randomInt(52, 65), abstain = randomInt(5, 14);
  const choices: (0 | 1 | 2)[] = Array.from({ length: votesPerTopic }, (_, i) =>
    i < abstain ? 2 : (i < abstain + strong) === (topic !== 2) ? 0 : 1);
  for (let i = choices.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices;
}

async function runThread(call: Request, poll: Poll, topic: number, start: number, signal: AbortSignal) {
  const plan = visitors(topic), choices = rehearsalBallots(topic);
  const funding = await openFunding(call, poll, topic, send);
  const commitments: string[] = [];
  const expected = [0, 0, 0];
  const comments: Comment[] = [];
  const discussion = `/questions/${poll.questionId}/discussion`;
  for (const [index, { person, line }] of plan.entries()) {
    // One independent stream per question. Never overlap two commenters
    // within a thread or publish an event merely because its time arrived.
    const at = start + (index * topics.length + topic) * 270;
    await pause(Math.max(0, at - performance.now()), undefined, { signal });
    const username = "visitor_" + person, displayName = memberName(person);
    const { user } = await call("account", "/users", { username, displayName });
    check(user?.id === "user-" + username && user.displayName === displayName, "wrong-member");
    const feed = await call("feed", `/feed?mode=community&communityId=${poll.communityId}&userId=${user.id}`);
    check(feed.items?.some((item: any) => item.itemType === "question" && item.question?.id === poll.questionId &&
      item.question.title === topics[topic].title && item.question.poll?.id === poll.pollId &&
      item.question.poll.status === "Open" && !item.question.poll.result), "feed-question");
    const { credential } = await call("pass", "/credentials/demo-resident", {
      holderAlias: user.id, schemaId: poll.credentialSchemaId, issuerId: poll.issuerId
    });
    check(credential?.holderAlias === user.id && credential.credentialId && credential.secret, "wrong-pass");
    const pass = { credentialId: credential.credentialId, credentialSecret: credential.secret, requestId: randomUUID() };
    const choice = choices[index];
    const receipt = await visit(call, poll, {
      id: person, role: "vote", action: "once", choice, returning: false, arriveMs: 0,
      readMs: 0, decideMs: 300 + randomInt(300), checkMs: 0, revisit: false
    }, new Map([[person, pass]]), signal);
    check(receipt, "missing-receipt");
    expected[choice]++;
    commitments.push(receipt.ballotCommitment);
    await send({ kind: "vote", topic, person });
    await funding?.visit(index, user.id);
    if (line !== undefined) {
      await pause(200, undefined, { signal });
      const body = topics[topic].comments[line];
      const { post } = await call("comment", discussion, { authorId: user.id, kind: "Comment", body });
      check(typeof post?.id === "string" && post.questionId === poll.questionId && post.status === "Published" &&
        post.authorId === user.id && post.kind === "Comment" && post.body === body, "comment-rejected");
      comments.push({ id: post.id, authorId: user.id, body });
      await send({ kind: "comment", topic, person, line });
    }
  }
  await closeVoting(call, poll);
  async function publish() {
    const counts = await publishCount(call, poll);
    const { events } = await call("history", `/questions/${poll.questionId}/history`);
    check(Object.values(audit(commitments, events, expected, counts)).every(Boolean), "acceptance-history");
    return counts;
  }
  // The footbridge gets no published tally until after the release deadline.
  const counts = topic === releaseTopic ? undefined : await publish();
  await funding?.close();
  check(comments.length === topics[topic].comments.length, "missing-comments");
  checkDiscussion(poll.questionId, comments, await call("discussion", discussion));
  return { counts, funding, publish };
}

async function run() {
  connectProgress();
  const results = await withSandbox(async (origin, signal, { advanceTo }) => {
    const controller = new AbortController();
    const stop = AbortSignal.any([signal, controller.signal]);
    const { request } = measure(origin, stop);
    const polls: Poll[] = [];
    for (const [topic, spec] of topics.entries()) {
      polls.push(await openPoll(request, spec));
      await send({ kind: "open", topic });
    }
    const start = performance.now();
    try {
      const [threads] = await Promise.all([
        Promise.all(polls.map((poll, topic) => runThread(request, poll, topic, start, stop))),
        runCases(request, polls[0].credentialSchemaId, start, stop, send)
      ]);
      const tallies: number[][] = [];
      // Finish all timely results before advancing the disposable API clock.
      for (const [topic, { funding, counts, publish }] of threads.entries()) {
        check(funding, "missing-campaign");
        await pause(2100, undefined, { signal: stop });
        if (topic === releaseTopic) {
          await funding.waitForRelease(advanceTo, () => pause(1650, undefined, { signal: stop }));
        }
        const votes = counts ?? await publish();
        await funding.finalize(votes);
        tallies.push(votes);
      }
      const { counts } = await request("final", "/__crowd");
      check(counts?.ballots === feedVoters && counts.ballotAcceptedEvents === feedVoters && counts.participationReceipts === 0, "stored-once");
      return tallies;
    } finally { controller.abort(); }
  });
  for (const [topic, counts] of results.entries()) await send({ kind: "result", topic, counts });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.send || process.argv.length !== 2) process.exitCode = 2;
  else void run().catch(error => {
    console.error(error instanceof CheckFailed ? error.message : "Local feed simulation stopped.");
    process.exitCode = 1;
  });
}
