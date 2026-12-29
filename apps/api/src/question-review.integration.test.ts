import { prisma } from "@pc/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { config } from "./config";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("community question review before posting", () => {
  const app = buildServer();
  const group = "community-vancouver", owner = "demo-proposer", guide = "demo-curator";
  const author = "demo-resident", member = "demo-challenger";
  const title = "Should the orchard have its own book exchange?";
  const body = "An unpublished suggestion for a book exchange on the west fence.";
  const rule = "Only practical questions about this group belong here.";
  const decline = { action: "Decline", code: "Unserious", reason: "Please describe a decision the group could carry out." };
  const suggestion = (destinationId: string) => ({
    action: "Suggest", code: "OffTopic", reason: "The orchard group manages the proposed site.", destinationId
  });
  const post = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });
  const settings = (actor = owner, enabled = true, text = rule) =>
    post(`/communities/${group}/question-review`, { actor, enabled, rule: text });
  const appoint = (grant: boolean, actor = owner) =>
    post(`/communities/${group}/question-moderators`, { actor, userId: member, grant });
  const decide = (id: string, actor: string, decision: Record<string, unknown> = { action: "Publish" }) =>
    post(`/question-reviews/${id}/decision`, { actor, ...decision });
  const respond = (id: string, actor: string, action: "Redirect" | "Withdraw") =>
    post(`/question-reviews/${id}/response`, { actor, action });
  const explanation = "The orchard committee already approved the location.";
  const finding = "The group can decide how to run the exchange.";
  const appeal = (id: string, actor = author, reason = explanation) =>
    post(`/question-reviews/${id}/appeal`, { actor, reason });
  const ruleOnAppeal = (id: string, actor: string, action = "Reopen", reason = finding) =>
    post(`/question-reviews/${id}/appeal-decision`, { actor, action, reason });
  const submit = (fields: Record<string, unknown> = {}) =>
    post("/questions", { title, body, proposer: author, communityId: group, ...fields });
  async function pending(fields: Record<string, unknown> = {}) {
    const response = await submit(fields);
    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({ submission: { id: expect.any(String), status: "Pending" } });
    return response.json().submission.id as string;
  }
  async function board(userId: string) {
    const response = await app.inject({ method: "GET", url: `/question-reviews?userId=${userId}` });
    expect(response.statusCode).toBe(200);
    return response.json<{
      groups: { id: string; role: string; members: { id: string; moderator: boolean }[] }[];
      submissions: { id: string; communityId: string; status: string; questionId: string | null }[];
      destinations: { id: string }[];
    }>();
  }
  async function destination() {
    const response = await post("/communities", {
      name: "Orchard group", slug: "orchard-group", creatorId: member, description: "Shared orchard projects."
    });
    expect(response.statusCode).toBe(200);
    return response.json().community.id as string;
  }
  async function publicState() {
    return {
      questions: await prisma.question.count(), polls: await prisma.poll.count(),
      bonds: await prisma.bond.count(), posts: await prisma.activityFeedItem.count(),
      artifacts: await prisma.artifact.count(), ballots: await prisma.ballot.count()
    };
  }

  beforeEach(async () => { await resetDemoData(); });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("keeps review opt-in and limited to one group, without releasing pending submissions on disable", async () => {
    const other = await destination();
    expect((await submit({ title: "First ordinary post" })).statusCode).toBe(200);
    expect((await settings(guide)).statusCode).toBe(403);
    expect((await settings(owner, true, "  ")).statusCode).toBe(400);
    expect((await settings(owner, true, "a".repeat(281))).statusCode).toBe(400);
    expect((await settings()).statusCode).toBe(200);
    const id = await pending();
    expect((await submit({ communityId: other, title: "An unrelated post" })).statusCode).toBe(200);
    expect((await settings(owner, false)).statusCode).toBe(200);
    expect((await submit({ title: "Another ordinary post" })).statusCode).toBe(200);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({ id, status: "Pending", rule }));
    expect(await prisma.question.count({ where: { title } })).toBe(0);
  });

  it("limits review grants to direct active membership without assigning broader guide powers", async () => {
    await settings();
    const id = await pending();
    expect((await appoint(true, guide)).statusCode).toBe(403);
    expect((await decide(id, member)).statusCode).toBe(403);
    expect((await appoint(true)).statusCode).toBe(200);
    const ownGroup = (await board(owner)).groups.find(g => g.id === group);
    expect(ownGroup?.members).toContainEqual(expect.objectContaining({ id: member, moderator: true }));
    expect((await board(member)).groups).toContainEqual(expect.objectContaining({ id: group, role: "Moderator" }));
    expect((await settings(member, false)).statusCode).toBe(403);
    expect((await post("/questions/question-geese-demo/accept", { curator: member })).statusCode).toBe(403);
    expect((await appoint(false)).statusCode).toBe(200);
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await decide(id, member)).statusCode).toBe(403);
    expect((await appoint(true)).statusCode).toBe(200);
    await prisma.communityMembershipSource.updateMany({
      where: { communityId: group, userId: member }, data: { status: "Inactive" }
    });
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await decide(id, member)).statusCode).toBe(403);
    expect([400, 403, 404, 409]).toContain((await appoint(true)).statusCode);
  });

  it("requires a reason and keeps declined submissions and feedback out of public feeds and unrelated boards", async () => {
    await settings();
    const before = await publicState();
    const id = await pending();
    expect((await board(guide)).submissions).toContainEqual(expect.objectContaining({ id, title, body, mine: false }));
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await decide(id, guide, { ...decline, reason: "no" })).statusCode).toBe(400);
    expect((await decide(id, guide, { ...decline, reason: "a".repeat(401) })).statusCode).toBe(400);
    expect((await decide(id, guide, { action: "Decline", reason: decline.reason })).statusCode).toBe(400);
    expect((await decide(id, guide, decline)).statusCode).toBe(200);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({
      id, status: "Declined", reason: decline.reason, code: decline.code, mine: true, questionId: null
    }));
    expect((await decide(id, owner)).statusCode).toBe(409);
    expect(await publicState()).toEqual(before);
    for (const url of ["/questions", "/feed?mode=global", `/feed?mode=community&communityId=${group}`,
      `/feed?mode=profile&profileUserId=${author}`, `/question-reviews?userId=${member}`]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode).toBe(200);
      for (const text of [title, body, decline.reason]) expect(response.body).not.toContain(text);
    }
  });

  it("accepts one free appeal, reserves it for an independent moderator and rechecks publication", async () => {
    await settings();
    const before = await publicState();
    const id = await pending();
    expect((await appeal(id)).statusCode).toBe(409);
    await decide(id, guide, decline);
    expect((await appeal(id, owner)).statusCode).toBe(403);
    expect((await appeal(id, author, " no  ")).statusCode).toBe(400);
    expect((await appeal(id, author, "a".repeat(401))).statusCode).toBe(400);
    const filed = await Promise.all([appeal(id), appeal(id)]);
    expect(filed.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(filed.find(r => r.statusCode === 200)?.json()).toEqual({ status: "Appealed" });
    expect((await board(guide)).submissions).toHaveLength(0);
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await board(owner)).submissions).toContainEqual(expect.objectContaining({
      id, status: "Appealed", appeal: {
        originalCode: decline.code, originalReason: decline.reason, reason: explanation, outcome: null, ruling: null
      }
    }));
    for (const actor of [guide, author, member]) expect((await ruleOnAppeal(id, actor)).statusCode).toBe(403);
    expect((await ruleOnAppeal(id, owner, "Publish")).statusCode).toBe(400);
    expect((await ruleOnAppeal(id, owner, "Reopen", "  ")).statusCode).toBe(400);
    expect((await decide(id, owner)).statusCode).toBe(409);
    const rulings = await Promise.all([ruleOnAppeal(id, owner), ruleOnAppeal(id, owner)]);
    expect(rulings.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(rulings.find(r => r.statusCode === 200)?.json()).toEqual({ status: "Pending" });
    expect(await publicState()).toEqual(before);
    expect((await board(guide)).submissions).toHaveLength(0);
    expect((await decide(id, guide, decline)).statusCode).toBe(403);
    expect((await decide(id, guide)).statusCode).toBe(403);
    expect((await decide(id, owner)).statusCode).toBe(200);
    expect(await publicState()).toMatchObject({
      questions: before.questions + 1, polls: before.polls + 1, bonds: before.bonds + 1
    });
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({
      id, status: "Published", reason: null, appeal: {
        originalCode: decline.code, originalReason: decline.reason, reason: explanation, outcome: "Reopen", ruling: finding
      }
    }));
    const feed = await app.inject({ method: "GET", url: `/feed?mode=community&communityId=${group}` });
    expect(feed.body).toContain(title);
    for (const text of [decline.reason, explanation, finding]) expect(feed.body).not.toContain(text);
  });

  it("checks current grants and keeps an upheld decline final even for an author who owns the group", async () => {
    await settings();
    await appoint(true);
    const before = await publicState();
    const id = await pending({ proposer: owner });
    await decide(id, guide, decline);
    expect((await appeal(id, owner)).statusCode).toBe(200);
    expect((await ruleOnAppeal(id, owner)).statusCode).toBe(403);
    await appoint(false);
    expect((await ruleOnAppeal(id, member)).statusCode).toBe(403);
    await appoint(true);
    const reason = "Only orchard maintenance belongs in this group.";
    expect((await ruleOnAppeal(id, member, "Uphold", reason)).json()).toEqual({ status: "Upheld" });
    expect((await board(owner)).submissions).toContainEqual(expect.objectContaining({
      id, status: "Upheld", appeal: expect.objectContaining({ outcome: "Uphold", ruling: reason })
    }));
    expect((await ruleOnAppeal(id, member)).statusCode).toBe(409);
    expect((await decide(id, member)).statusCode).toBe(409);
    expect((await appeal(id, owner)).statusCode).toBe(409);
    expect(await publicState()).toEqual(before);
  });

  it("retains both explanations after another decline and lets an author withdraw an unresolved appeal", async () => {
    await settings();
    const id = await pending();
    await decide(id, guide, decline);
    await appeal(id);
    await ruleOnAppeal(id, owner);
    const reason = "The group has since voted to close the orchard.";
    expect((await decide(id, owner, { ...decline, reason })).statusCode).toBe(200);
    expect((await appeal(id)).statusCode).toBe(409);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({
      id, status: "Declined", reason, appeal: expect.objectContaining({ originalReason: decline.reason, ruling: finding })
    }));
    const another = await pending({ title: "Should the orchard start a jam club?" });
    await decide(another, guide, decline);
    await appeal(another);
    expect((await respond(another, author, "Withdraw")).statusCode).toBe(200);
    expect((await ruleOnAppeal(another, owner)).statusCode).toBe(409);
    expect((await board(owner)).submissions.map(s => s.id)).not.toContain(another);
  });

  it("forbids self-review and lets only the author withdraw", async () => {
    await settings();
    const id = await pending({ proposer: owner });
    expect((await decide(id, owner)).statusCode).toBe(403);
    expect((await decide(id, owner, decline)).statusCode).toBe(403);
    expect((await respond(id, guide, "Withdraw")).statusCode).toBe(403);
    expect((await respond(id, owner, "Withdraw")).statusCode).toBe(200);
    expect((await decide(id, guide)).statusCode).toBe(409);
    expect((await board(owner)).submissions).toContainEqual(expect.objectContaining({ id, status: "Withdrawn" }));
    expect((await board(guide)).submissions).toHaveLength(0);
    await appoint(true);
    expect((await board(member)).submissions).toHaveLength(0);
    expect(await prisma.question.count({ where: { title } })).toBe(0);
  });

  it("does not send a draft to a group that lost its only direct reviewer", async () => {
    await settings();
    const other = await destination();
    const id = await pending();
    expect((await decide(id, guide, suggestion(other))).statusCode).toBe(200);
    await prisma.communityMembershipSource.updateMany({
      where: { communityId: other, userId: member }, data: { status: "Inactive" }
    });
    expect((await board(guide)).destinations.map(d => d.id)).not.toContain(other);
    expect((await respond(id, author, "Redirect")).statusCode).toBe(400);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({ id, status: "Suggested" }));
    expect((await respond(id, author, "Withdraw")).statusCode).toBe(200);
  });

  it("moves only with the author’s consent and requires a separate destination decision even when screening is off", async () => {
    await settings();
    const other = await destination();
    const id = await pending();
    expect((await decide(id, guide, suggestion(other))).statusCode).toBe(200);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({ id, status: "Suggested", destinationId: other }));
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await respond(id, guide, "Redirect")).statusCode).toBe(403);
    const attempts = await Promise.all([respond(id, author, "Redirect"), respond(id, author, "Redirect")]);
    expect(attempts.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({ id, status: "Redirected" }));
    const target = (await board(member)).submissions;
    expect(target).toHaveLength(1);
    expect(target[0]).toMatchObject({ communityId: other, status: "Pending", title, body, questionId: null });
    expect(target[0].id).not.toBe(id);
    expect((await decide(target[0].id, guide)).statusCode).toBe(403);
    expect(await prisma.question.count({ where: { title } })).toBe(0);
    expect((await decide(target[0].id, member)).statusCode).toBe(200);
    const created = await prisma.question.findMany({ where: { title }, include: { poll: true } });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      communityId: other, proposer: author, audience: "Public", status: "Submitted", poll: { status: "Configured" }
    });
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({
      id: target[0].id, status: "Published", questionId: created[0].id
    }));
    const feed = await app.inject({ method: "GET", url: `/feed?mode=community&communityId=${other}` });
    expect(feed.body).toContain(title);
    expect(feed.body).not.toContain(suggestion(other).reason);
  });

  it("keeps restricted drafts in place and checks destination eligibility again at handoff", async () => {
    await settings();
    const other = await destination(), privateGroup = "community-housing-coop";
    const profile = (await prisma.userAccount.findUniqueOrThrow({ where: { id: author } })).profileCommunityId!;
    const choices = (await board(owner)).destinations.map(d => d.id);
    expect(choices).not.toContain(privateGroup);
    expect(choices).not.toContain(profile);
    for (const audience of ["Members", "Followers"]) {
      const id = await pending({ audience });
      expect((await board(owner)).submissions).toContainEqual(expect.objectContaining({ id, canRedirect: false }));
      expect([400, 403, 409]).toContain((await decide(id, owner, suggestion(other))).statusCode);
    }
    const id = await pending();
    for (const destinationId of [group, privateGroup, profile]) {
      expect([400, 403, 404, 409]).toContain((await decide(id, guide, suggestion(destinationId))).statusCode);
    }
    expect((await decide(id, guide, suggestion(other))).statusCode).toBe(200);
    await prisma.community.update({ where: { id: other }, data: { visibility: "Private" } });
    expect([400, 403, 404, 409]).toContain((await respond(id, author, "Redirect")).statusCode);
    expect((await board(member)).submissions).toHaveLength(0);
    expect((await respond(id, author, "Withdraw")).statusCode).toBe(200);
    expect(await prisma.question.count({ where: { title } })).toBe(0);
  });

  it("creates only one question, poll and bond on concurrent approval, leaving poll opening to the normal process", async () => {
    await settings();
    await appoint(true);
    const before = await publicState();
    const id = await pending();
    expect(await publicState()).toEqual(before);
    const approvals = await Promise.all([decide(id, member), decide(id, member)]);
    expect(approvals.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(await publicState()).toMatchObject({
      questions: before.questions + 1, polls: before.polls + 1, bonds: before.bonds + 1, posts: before.posts + 1
    });
    const created = await prisma.question.findFirstOrThrow({ where: { title }, include: { poll: true } });
    expect(created).toMatchObject({ proposer: author, status: "Submitted", poll: { status: "Configured" } });
    expect((await post(`/questions/${created.id}/accept`, { curator: member })).statusCode).toBe(403);
    expect((await post(`/questions/${created.id}/accept`, { curator: guide })).statusCode).toBe(200);
  });

  it("preserves the private group's members-only boundary even if the submitted audience says public", async () => {
    const coop = "community-housing-coop";
    expect((await post(`/communities/${coop}/join`, { userId: member })).statusCode).toBe(200);
    expect((await post(`/communities/${coop}/question-review`, { actor: author, enabled: true, rule })).statusCode).toBe(200);
    const id = await pending({ proposer: member, communityId: coop, audience: "Public" });
    expect((await board(author)).submissions).toContainEqual(expect.objectContaining({ id, audience: "Members", canRedirect: false }));
    expect((await board(guide)).submissions).toHaveLength(0);
    expect([400, 403, 409]).toContain((await decide(id, author, suggestion(group))).statusCode);
    expect((await decide(id, author)).statusCode).toBe(200);
    expect(await prisma.question.findFirstOrThrow({ where: { title } })).toMatchObject({ communityId: coop, audience: "Members" });
    expect((await app.inject({ method: "GET", url: "/feed?mode=global" })).body).not.toContain(title);
  });

  it("authorizes the session rather than trusting a supplied owner or reviewer identifier", async () => {
    await settings();
    const id = await pending();
    async function signedIn(userId: string) {
      const token = newSessionToken();
      await prisma.authSession.create({ data: {
        id: "session-review-" + userId, userId, tokenHash: hashSessionToken(token),
        aaAccountAddress: "0x" + "0".repeat(40), expiresAt: new Date(Date.now() + 60_000)
      } });
      return { authorization: "Bearer " + token };
    }
    const previous = config.requireAuth;
    config.requireAuth = true;
    try {
      expect((await decide(id, owner)).statusCode).toBe(401);
      const headers = await signedIn(member);
      const read = await app.inject({ method: "GET", url: `/question-reviews?userId=${owner}`, headers });
      expect([200, 403]).toContain(read.statusCode);
      expect(read.body).not.toContain(title);
      const spoof = await app.inject({
        method: "POST", url: `/question-reviews/${id}/decision`, headers, payload: { actor: owner, action: "Publish" }
      });
      expect(spoof.statusCode).toBe(403);
      expect(await prisma.question.count({ where: { title } })).toBe(0);
      const allowed = await app.inject({
        method: "POST", url: `/question-reviews/${id}/decision`, headers: await signedIn(owner),
        payload: { actor: owner, action: "Publish" }
      });
      expect(allowed.statusCode).toBe(200);
      expect(await prisma.question.findFirstOrThrow({ where: { title } })).toMatchObject({ proposer: author });
    } finally {
      config.requireAuth = previous;
    }
  });
});
