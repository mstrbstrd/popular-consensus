import { runDelivery, type DeliveryNotice } from "./feed-delivery.ts";
import { deliverySteps, deviceSteps } from "../../apps/web/src/feed-delivery.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { memberName, topics } from "../../apps/web/src/fictional-feed.ts";
import { cases, cast, reviewGroups } from "../../apps/web/src/feed-cast.ts";
import { caseBonds, checkLedger, runCases, schedule } from "./feed-cases.ts";
import { civicFixture } from "../../e2e/fixtures/feed-fixture.ts";
import { checkedSettlement } from "../../apps/web/src/feed-wallet-validation.ts";
import type { CivicEvent } from "../../apps/web/src/feed-types.ts";
import { measure } from "./metrics.ts";
import { visit } from "./participants.ts";
import { closeVoting, publishCount, openPoll } from "./poll.ts";
import { openFunding, runFundingTimeline, type FundingNotice } from "./feed-funding.ts";
import { fundingFixture } from "../../e2e/fixtures/feed-fixture.ts";
import { withSandbox } from "./sandbox.ts";
import { checkDiscussion, rehearsalBallots, visitors } from "./feed.ts";

test("each real feed run schedules 400 different fictional voters and 72 ordered comments", () => {
  const members = new Set<string>();
  assert.equal(topics.length, 4);
  for (const [topic, spec] of topics.entries()) {
    const people = visitors(topic);
    assert.equal(people.length, 100);
    for (const { person } of people) {
      assert.equal(person % 4, topic);
      members.add(memberName(person));
    }
    assert.equal(spec.comments.length, 18);
    assert.deepEqual(people.flatMap(person => person.line ?? []), spec.comments.map((_, i) => i));
  }
  assert.equal(members.size, 400);
});

test("verification requires the stored discussion to match every published comment and author", () => {
  const expected = topics[0].comments.map((body, i) => ({ id: "comment-" + i, body, authorId: "visitor-" + i }));
  const discussion = expected.map(post => ({ ...post, questionId: "poll", status: "Published", kind: "Comment" }));
  const thread = { questionId: "poll", discussion };
  checkDiscussion("poll", expected, thread);
  assert.throws(() => checkDiscussion("other", expected, thread));
  assert.throws(() => checkDiscussion("poll", expected, { ...thread, discussion: discussion.slice(1) }));
  for (const change of [{ body: "" }, { authorId: "other" }, { questionId: "other" }, { kind: "Question" },
    { status: "Hidden" }, discussion[1]]) {
    const altered = [{ ...discussion[0], ...change }, ...discussion.slice(1)];
    assert.throws(() => checkDiscussion("poll", expected, { ...thread, discussion: altered }));
  }
});

test("the cast is distinct from voters and each moderation step has a qualified actor", () => {
  const people = Array.from({ length: 400 }, (_, index) => memberName(index));
  assert.equal(new Set([...people, ...cast.map(p => p.name)]).size, 400 + cast.length);
  const participants = new Set(schedule.map(s => s.event.actor));
  for (const group of reviewGroups) {
    const roster = [...group.primaryJurors, ...group.reserveJurors, ...group.councilJurors];
    participants.add(group.owner);
    assert.equal(new Set(roster).size, roster.length);
    for (const account of roster) participants.add(account);
  }
  assert.equal(participants.size, cast.length);
  assert.equal(schedule.length, 89);
  const next = cases.map(() => 0);
  for (const [index, { caseId, step, event }] of schedule.entries()) {
    assert.equal(event.at, index);
    assert.equal(step, next[caseId]++);
    const spec = cases[caseId], author = spec.steps[0].actor;
    const group = reviewGroups.find(g => g.name === (event.group ?? spec.group));
    assert.ok(group && cast[event.actor]);
    if (["Appeal", "Redirect", "BondedAppeal", "EarlyResubmission", "Resubmit"].includes(event.op)) assert.equal(event.actor, author);
    if (["Decline", "Suggest", "Publish", "Uphold", "Reopen", "CheckQueue"].includes(event.op)) {
      assert.ok(group.moderators.includes(event.actor));
      assert.notEqual(event.actor, author);
      if (["Uphold", "Reopen", "Publish"].includes(event.op)) {
        assert.notEqual(event.actor, spec.steps.find(s => s.op === "Decline")?.actor);
      }
    }
    if (["Sustained", "Rejected", "Open", "Settle", "SelectJuror", "Escalate", "Council"].includes(event.op)) {
      assert.equal(event.actor, event.op === "Settle" && spec.steps.some(s => s.op === "Arbitrate") ? group.arbitrator : group.owner);
    }
    const previous = spec.steps.slice(0, step);
    const withdrawals = previous.filter(s => s.op === "WithdrawJuror").map(s => s.actor);
    if (event.op === "SelectJuror") assert.equal(event.juror, group.primaryJurors[withdrawals.length]);
    if (event.op === "Escalate") {
      assert.deepEqual(withdrawals, [...group.primaryJurors, ...group.reserveJurors].slice(0, withdrawals.length));
      assert.equal(event.juror, group.reserveJurors[withdrawals.length - group.primaryJurors.length]);
    }
    if (event.op === "Council") {
      assert.notEqual(group.councilHome, group.name);
      assert.equal(event.juror, group.councilJurors[0]);
    }
    if (["WithdrawJuror", "ClearConflict", "CouncilVote", "Upheld", "Overturned"].includes(event.op)) {
      if (previous.some(s => s.op === "Arbitrate")) assert.equal(event.actor, group.arbitrator);
      else if (previous.some(s => s.op === "Council")) {
        assert.ok(group.councilJurors.includes(event.actor));
        if (event.vote) assert.ok(previous.some(s => s.op === "ClearConflict" && s.actor === event.actor));
      } else assert.equal(event.actor, previous.reverse().find(s => s.juror !== undefined)?.juror);
      assert.ok(!withdrawals.includes(event.actor));
      for (const party of spec.steps.filter(s => ["Submit", "Challenge", "Sustained", "BondedAppeal"].includes(s.op))) {
        assert.notEqual(event.actor, party.actor);
      }
    }
  }
  assert.deepEqual(cases.map(c => c.steps.at(-1)?.op), ["Open", "Open", "Uphold", "Open", "Settle", "Open", "Settle", "CheckQueue"]);
  assert.deepEqual(schedule.slice(-4).map(s => s.event.op), ["Refund", "EarlyResubmission", "Resubmit", "CheckQueue"]);
});

test("local bond snapshots strip IDs, reject mismatched parties and reconcile the entire paid appeal", () => {
  const users = cast.map((_, i) => "profile-" + i);
  const { steps } = cases.find(c => c.steps.some(s => s.op === "BondedAppeal"))!;
  const author = steps[0].actor, challenger = steps.find(s => s.op === "Challenge")!.actor;
  const refs = { questionId: "question", challengeId: "challenge", appealId: "appeal" };
  const proposal = { questionId: refs.questionId, bondType: "Proposal", owner: users[author], status: "Slashed",
    amountPc: 100, slashedPc: 100, refundedPc: 0, rewardPc: 0, treasuryPc: 5 };
  const challenge = { questionId: refs.questionId, challengeId: refs.challengeId, bondType: "Challenge",
    owner: users[challenger], status: "Refunded", amountPc: 50, slashedPc: 0, refundedPc: 50, rewardPc: 95, treasuryPc: 0 };
  const appeal = { ...proposal, challengeId: refs.challengeId, challengeAppealId: refs.appealId,
    bondType: "Appeal", amountPc: 5, slashedPc: 5 };
  const rows = [challenge, proposal, appeal, { ...proposal, questionId: "different" }];
  const bonds = caseBonds(rows, users, refs, steps);
  assert.deepEqual(bonds, [
    { account: author, type: "Proposal", amount: 100, refunded: 0, slashed: 100, reward: 0, treasury: 5 },
    { account: challenger, type: "Challenge", amount: 50, refunded: 50, slashed: 0, reward: 95, treasury: 0 },
    { account: author, type: "Appeal", amount: 5, refunded: 0, slashed: 5, reward: 0, treasury: 5 }
  ]);
  assert.deepEqual(caseBonds(rows, users, { submissionId: "draft" }, steps), []);
  for (const change of [{ owner: users[challenger] }, { amountPc: 0 }, { slashedPc: -5 }, { status: "Refunded" },
    { challengeAppealId: "other" }, { challengeId: "other" }, { questionId: "other" }]) {
    assert.throws(() => caseBonds([challenge, proposal, { ...appeal, ...change }], users, refs, steps));
  }
  assert.throws(() => caseBonds([...rows, appeal], users, refs, steps));
  const participantNetPc = { [users[author]]: -105, [users[challenger]]: 95 };
  const totals = { participantNetPc, escrowedPc: 155, refundedPc: 50, rewardedPc: 95, treasuryPc: 10, openEscrowPc: 0 };
  checkLedger(totals, bonds, users, true);
  for (const change of [{ participantNetPc: {} }, { participantNetPc: { ...participantNetPc, unknown: 0 } },
    { escrowedPc: 0 }, { refundedPc: 100 }, { rewardedPc: 0 }, { treasuryPc: 0 }, { openEscrowPc: 5 }]) {
    assert.throws(() => checkLedger({ ...totals, ...change }, bonds, users, true));
  }
  const pending = caseBonds([challenge, proposal, { ...appeal, status: "Escrowed", slashedPc: 0, treasuryPc: 0 }], users, refs, steps);
  const open = { ...totals, treasuryPc: 5, openEscrowPc: 5 };
  checkLedger(open, pending, users, false);
  assert.throws(() => checkLedger(open, pending, users, true));
});

test("a failed cast setup cannot publish any scripted activity", async () => {
  let emitted = false;
  await assert.rejects(runCases(async () => ({ user: { id: "other" } }), "local-schema", performance.now(),
    new AbortController().signal, async () => { emitted = true; }), /civic-profile/);
  assert.equal(emitted, false);
});

test("all notices agree with the disposable API, original transfer receipts and funded balances", {
  skip: process.env.RUN_CROWD_SANDBOX_TESTS !== "true", timeout: 210_000
}, async () => {
  await withSandbox(async (origin, signal) => {
    const { request, report } = measure(origin, signal);
    const poll = await openPoll(request);
    const expected = civicFixture();
    const sent: CivicEvent[] = [];
    // Start in the past to exercise the real HTTP calls without the spectator pacing.
    await runCases(request, poll.credentialSchemaId, performance.now() - 180_000, signal, async notice => {
      const wanted = expected[sent.length];
      const { kind, ...event } = notice;
      assert.equal(kind, "civic");
      // Contract addresses, block numbers, transaction and artifact hashes
      // vary by run. Validate those before comparing the independent balances.
      const checked = checkedSettlement(sent, event.caseId, event.step, event.bonds, notice);
      assert.ok(checked);
      const compare = (e: Omit<CivicEvent, "ts">) => ({
        resubmission: e.resubmission && {
          expiryHash: !!e.resubmission.expiryHash, eligibleAt: !!e.resubmission.eligibleAt,
          attemptedAt: !!e.resubmission.attemptedAt, submittedAt: !!e.resubmission.submittedAt,
          submissionHash: !!e.resubmission.submissionHash, queueCheckedAt: !!e.resubmission.queueCheckedAt
        },
        filedAt: !!e.filedAt, arbitrationAt: !!e.arbitrationAt, refundAt: !!e.refundAt,
        arbitratorAssignedAt: !!e.arbitratorAssignedAt, decidedAt: !!e.decidedAt,
        panelSelections: e.panelSelections?.length, councilBallot: e.councilBallot && { ...e.councilBallot, hash: !!e.councilBallot.hash }
      });
      assert.deepEqual({ ...event, ...compare(event), wallet: { ...event.wallet, block: 0, tx: !!event.wallet.tx },
        directory: !!event.directory, evidence: !!event.evidence, ts: 0,
        escalatesAt: !!event.escalatesAt, escalatedAt: !!event.escalatedAt,
        councilAt: !!event.councilAt, councilAssignedAt: !!event.councilAssignedAt,
        appealClosesAt: !!event.appealClosesAt, settledAt: !!event.settledAt },
      { ...wanted, ...compare(wanted), wallet: { ...wanted.wallet, block: 0, tx: !!wanted.wallet.tx },
        directory: !!wanted.directory, evidence: !!wanted.evidence, ts: 0,
        escalatesAt: !!wanted.escalatesAt, escalatedAt: !!wanted.escalatedAt,
        councilAt: !!wanted.councilAt, councilAssignedAt: !!wanted.councilAssignedAt,
        appealClosesAt: !!wanted.appealClosesAt, settledAt: !!wanted.settledAt });
      sent.push({ ...event, ts: Date.now() });
    });
    assert.equal(sent.length, expected.length);
    assert.equal(sent.filter(e => e.wallet.tx).length, 53);
    assert.equal(sent.filter(e => e.evidence).length, 41);
    const [refund, early, fresh, checked] = sent.slice(-4);
    assert.equal(report().operations["too-early"].statuses["409"], 1);
    assert.equal(report().operations.resubmit.statuses["202"], 1);
    assert.equal(checked.resubmission?.expiryHash, refund.evidence);
    assert.equal(checked.resubmission?.eligibleAt, refund.settledAt! + 14000);
    assert.ok(early.resubmission!.attemptedAt! < checked.resubmission!.eligibleAt);
    assert.ok(fresh.resubmission!.submittedAt! >= checked.resubmission!.eligibleAt);
    assert.equal(checked.resubmission?.submissionHash, fresh.resubmission?.submissionHash);
    assert.deepEqual(checked.wallet.balances, refund.wallet.balances);
    assert.deepEqual(checked.bonds, refund.bonds);
    assert.deepEqual(checked.reputation, refund.reputation);
    assert.equal(report().unexpected, 0);
  });
});

test("a real result challenge, two early refusals, collection after 48h and a seven-day timeout share one clock", {
  skip: process.env.RUN_CROWD_SANDBOX_TESTS !== "true", timeout: 60_000
}, async () => {
  await withSandbox(async (origin, signal, { advanceTo }) => {
    const { request, report } = measure(origin, signal);
    const messages: FundingNotice[] = [];
    const threads = [];
    for (const topic of [0, 1, 2, 3]) {
      const poll = await openPoll(request);
      const funding = await openFunding(request, poll, topic, async e => { messages.push(e); });
      assert.ok(funding);
      for (const i of [6, 8, 18, 29, 32, 48, 55, 68]) {
        const { user } = await request("backer", "/users", { username: "supporter_" + topic + "_" + i, displayName: "Test supporter" });
        await funding.visit(i, user.id);
      }
      const choices = rehearsalBallots(topic);
      assert.equal(choices.length, 100);
      assert.ok(choices.filter(choice => choice === (topic === 2 ? 1 : 0)).length > 50);
      for (let n = 0; n < 3; n++) {
        await visit(request, poll, { id: topic * 10 + n, role: "vote", action: "once", choice: topic === 2 ? 1 : 0,
          returning: false, arriveMs: 0, readMs: 0, decideMs: 0, checkMs: 0, revisit: false }, new Map(), signal);
      }
      await closeVoting(request, poll);
      await funding.close();
      assert.equal(messages.at(-1)?.status, topic === 0 ? "Funded" : "AwaitingVote");
      threads.push({ funding, publish: () => publishCount(request, poll) });
    }
    const observed = await runFundingTimeline(threads, advanceTo, async () => {});
    assert.deepEqual(observed, [[3, 0, 0], [3, 0, 0], [0, 3, 0], [3, 0, 0]]);
    const { operations, unexpected } = report();
    assert.equal(unexpected, 0);
    assert.equal(operations["early-finalize"].statuses["409"], 4);
    assert.equal(operations["file-result-challenge"].attempts, 1);
    const closedAt = messages.at(-1)!.closedAt!;
    const expected = fundingFixture();
    for (const topic of [0, 1, 2, 3]) {
      const history = messages.filter(m => m.topic === topic);
      const wanted = expected.filter(m => m.topic === topic);
      assert.equal(history.length, wanted.length);
      for (const [i, e] of history.entries()) {
        const entry = wanted[i];
        assert.equal(e.status, entry.status);
        assert.equal(e.committedPc, entry.committedPc);
        assert.equal(e.collectedPc, entry.collectedPc);
        assert.equal(e.backers, entry.backers);
        assert.equal(e.day, entry.day);
        assert.equal(e.hour, entry.hour);
        assert.equal(e.earlyBlocked, entry.earlyBlocked);
        for (const key of ["challengeEvidenceHash","challengeResolutionHash","resultArtifactHash","lateResultArtifactHash"] as const) {
          if (entry[key]) assert.match(e[key]!, /^sha256:[0-9a-f]{64}$/);
          else assert.equal(e[key], undefined);
        }
        if (e.day !== undefined) {
          assert.equal(e.closedAt, closedAt);
          assert.equal(e.releaseAt, closedAt + 604_800_000);
          assert.equal(e.releasedAt, e.day === 7 ? e.releaseAt : undefined);
        }
        if (e.hour !== undefined) {
          assert.equal(e.publishedAt, closedAt + 3_600_000);
          assert.equal(e.challengeEndsAt, e.publishedAt! + 172_800_000);
          assert.equal(e.decidedAt, e.hour === 48 ? e.challengeEndsAt : undefined);
        }
      }
    }
  });
});


test("two signed-in sandbox members link and recover devices, retire one-use keys and expire both messages", {
  skip: process.env.RUN_CROWD_SANDBOX_TESTS !== "true", timeout: 100000
}, async () => {
  await withSandbox(async (origin, signal) => {
    const all: DeliveryNotice[] = [];
    await runDelivery(origin, signal, async notice => { all.push(notice); });
    assert.deepEqual(all.map(n => n.stage), [...deviceSteps, ...deliverySteps]);
    assert.ok(all.every(n => Object.keys(n).sort().join() === "kind,stage,ts"));
    const notices = all.filter(n => n.kind === "delivery");
    assert.deepEqual(notices.map(n => n.stage), deliverySteps);
    assert.ok(notices.every(n => Object.keys(n).sort().join() === "kind,stage,ts"));
    assert.ok(notices[4].ts - notices[2].ts >= 8000);
    assert.ok(notices[5].ts < notices[3].ts + 20000);
    assert.ok(notices[6].ts - notices[3].ts >= 20000);
  });
});
