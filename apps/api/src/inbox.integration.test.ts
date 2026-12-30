import { prisma } from "@pc/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { dataSignal } from "./chat-signals";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

const offer = [
  "v=0", "o=- 123 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
  "a=candidate:123 1 udp 2113937151 9ab38b5c-abbb.local 51289 typ host generation 0 network-cost 999",
  "a=ice-ufrag:demo", "a=ice-pwd:temporarySignalValueOnly", "a=ice-options:trickle",
  "a=fingerprint:sha-256 " + Array(32).fill("AB").join(":"), "a=setup:actpass", "a=mid:0",
  "a=sctp-port:5000", "a=max-message-size:262144", ""
].join("\r\n");
const answer = offer.replace("actpass", "active").replace("demo", "test");

it("allows a single gathered data channel and rejects non-chat signals", () => {
  expect(dataSignal(offer, "offer")).toBe(true);
  expect(dataSignal(answer, "answer")).toBe(true);
  expect(dataSignal(answer, "offer")).toBe(false);
  expect(dataSignal(offer, "answer")).toBe(false);
  for (const bad of [
    offer.replace("s=-", "s=private message"), offer.replace("IN IP4 0.0.0.0", "IN IP4 https://example.invalid"),
    offer + "m=audio 9 UDP/TLS/RTP/SAVPF 111", offer.replace("host", "relay"),
    offer + "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", offer.replace(/a=candidate:.+\r\n/, ""),
    offer.replace(/a=fingerprint:.+\r\n/, ""), offer + "a=x-text:secret", offer.replace("123", "x\0y"),
    offer.replace("9ab38b5c-abbb.local", "example.invalid"), offer.replace("udp", "https")
  ]) expect(dataSignal(bad, "offer")).toBe(false);
});

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("session-only personal inbox", () => {
  const alice = "demo-proposer", bob = "demo-resident", other = "demo-curator", questionId = "question-geese-demo";
  const headers: Record<string, { authorization: string }> = {};
  let app: ReturnType<typeof buildServer>;
  async function login(userId: string, key = userId) {
    const token = newSessionToken();
    await prisma.authSession.create({ data: {
      userId, id: "inbox-session-" + key, tokenHash: hashSessionToken(token),
      aaAccountAddress: "0x" + "0".repeat(40), expiresAt: new Date(Date.now() + 3600_000)
    } });
    headers[key] = { authorization: "Bearer " + token };
  }
  beforeEach(async () => {
    await resetDemoData();
    for (const id of [alice, bob, other]) {
      await prisma.authController.create({ data: {
        id, userId: id, kind: "Wallet", label: "Testing", signatureScheme: "fake", aaAccountAddress: "0x" + "0".repeat(40)
      } });
      await login(id);
    }
    app = buildServer();
  });
  afterEach(async () => { vi.useRealTimers(); await app.close(); });
  afterAll(() => prisma.$disconnect());
  const get = (key: string, suffix = "") => app.inject({ method: "GET", url: "/inbox" + suffix, headers: headers[key] });
  const inbox = async (key: string) => (await get(key)).json();
  const post = (key: string, path: string, payload: object = {}) => app.inject({
    method: "POST", url: "/inbox/" + path, headers: headers[key], payload: { actor: key, ...payload }
  });
  const invite = (key = alice, recipientId = bob) => post(key, "chats", { recipientId, offer });

  it("refuses actor-only demo access, account switching, hostile origins and unsupported data", async () => {
    expect((await get("anonymous", "?userId=" + alice)).statusCode).toBe(401);
    expect((await get(alice, "/count?userId=" + bob)).statusCode).toBe(403);
    expect((await post("anonymous", "settings", { actor: bob, comments: false })).statusCode).toBe(401);
    expect((await post(alice, "settings", { actor: bob, comments: false })).statusCode).toBe(403);
    expect((await post(alice, "settings", { actor: alice, comments: "false" })).statusCode).toBe(400);
    expect((await post(alice, "chats", { recipientId: bob, offer, body: "message" })).statusCode).toBe(400);
    expect((await post(alice, "chats", { recipientId: bob, offer: "invalid" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/inbox", headers: {
      ...headers[alice], origin: "https://example.invalid"
    } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/inbox/settings", headers: {
      cookie: "pc_auth=" + headers[alice].authorization.slice(7)
    }, payload: { actor: alice, reviews: false } })).statusCode).toBe(403);
    const result = await get(alice);
    expect(result.headers["cache-control"]).toContain("no-store");
    expect(result.json().me).toEqual({ id: alice, displayName: "Demo Proposer", username: "demo_proposer" });
    expect((await get(alice, "/people?q=@demo_res")).json()).toEqual({
      users: [{ id: bob, displayName: "Demo Resident", username: "demo_resident" }]
    });
    expect((await get(alice, "/people?q=demo_challenger")).json()).toEqual({ users: [] });
    expect((await invite(alice, alice)).statusCode).toBe(403);
    expect((await invite(alice, "demo-challenger")).statusCode).toBe(403);
  });

  it("invites only the chosen peer and binds both sides to their accepting sessions", async () => {
    const initial = await prisma.registryEvent.count();
    const chat = (await invite()).json().chat, path = "chats/" + chat.id;
    expect(chat).toMatchObject({ incoming: false, peer: { id: bob }, status: "Pending" });
    expect(chat.offer).toBeUndefined();
    expect((await invite()).statusCode).toBe(409);
    expect((await invite(bob, alice)).statusCode).toBe(409);
    await login(alice, "other-device");
    await login(bob, "second");
    for (const key of ["other-device", other]) {
      expect((await inbox(key)).chats).toEqual([]);
      expect((await post(key, path + "/answer", { actor: key === other ? other : alice, answer })).statusCode).toBe(404);
      expect((await post(key, path + "/close", { actor: key === other ? other : alice })).statusCode).toBe(404);
    }
    expect((await get(bob, "/count")).json()).toEqual({ unread: 1 });
    const invited = await inbox(bob);
    expect(invited.chats[0]).toMatchObject({ offer, peer: { id: alice }, status: "Pending", incoming: true });
    expect(invited.notifications[0]).toMatchObject({ kind: "message", read: false });
    expect((await post(alice, path + "/answer", { answer })).statusCode).toBe(403);
    const attempts = await Promise.all([post(bob, path + "/answer", { answer }), post(bob, path + "/answer", { answer })]);
    expect(attempts.map(a => a.statusCode).sort()).toEqual([200, 409]);
    expect((await inbox("second")).chats).toEqual([]);
    expect((await inbox(bob)).chats[0]).toMatchObject({ status: "Connected", incoming: true });
    expect((await inbox(bob)).unread).toBe(0);
    expect((await inbox(alice)).chats[0]).toMatchObject({ status: "Connected", incoming: false, answer });
    expect((await prisma.registryEvent.count())).toBe(initial);
    expect((await post(alice, path + "/close")).statusCode).toBe(200);
    expect((await inbox(bob)).chats).toEqual([]);
    expect((await inbox(alice)).chats).toEqual([]);
  });

  it("suppresses invite alerts separately from consent and removes blocked peers in both directions", async () => {
    expect((await post(bob, "settings", { messages: false })).statusCode).toBe(200);
    const inviteId = (await invite()).json().chat.id;
    expect((await inbox(bob)).unread).toBe(0);
    expect((await inbox(bob)).chats).toHaveLength(1);
    expect((await post(bob, "settings", { allowMessages: false })).statusCode).toBe(200);
    expect((await inbox(alice)).chats).toEqual([]);
    expect((await invite()).statusCode).toBe(403);
    expect((await invite(bob, alice)).statusCode).toBe(403);
    await post(bob, "settings", { allowMessages: true });
    expect((await post(bob, "chats/" + inviteId + "/answer", { answer })).statusCode).toBe(404);
    const next = (await invite()).json().chat;
    await post(bob, "chats/" + next.id + "/answer", { answer });
    await post(bob, "block", { userId: alice, blocked: true });
    expect((await inbox(bob)).blocked[0]).toMatchObject({ id: alice });
    expect((await inbox(alice)).chats).toEqual([]);
    expect((await get(alice, "/people?q=resident")).json()).toEqual({ users: [] });
    expect((await get(bob, "/people?q=proposer")).json()).toEqual({ users: [] });
    expect((await invite()).statusCode).toBe(403);
    expect((await invite(bob, alice)).statusCode).toBe(403);
    await post(bob, "block", { userId: alice, blocked: false });
    expect((await invite()).statusCode).toBe(200);
  });

  it("expires unaccepted and active invitations, enforces rate limits and removes signed-out users", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const chat = (await invite()).json().chat;
    vi.setSystemTime(start + 120_000);
    expect((await post(bob, "chats/" + chat.id + "/answer", { answer })).statusCode).toBe(404);
    expect((await inbox(bob)).unread).toBe(0);
    const next = (await invite()).json().chat;
    await post(bob, "chats/" + next.id + "/answer", { answer });
    vi.setSystemTime(start + 240_000);
    const connected = (await inbox(alice)).chats[0];
    expect(connected.status).toBe("Connected");
    expect(connected.answer).toBeUndefined();
    expect((await post(bob, "chats/" + next.id + "/answer", { answer })).statusCode).toBe(409);
    vi.setSystemTime(start + 1_920_000);
    expect((await inbox(alice)).chats).toEqual([]);
    for (let i = 0; i < 5; i++) {
      const id = (await invite()).json().chat.id;
      await post(alice, "chats/" + id + "/close");
    }
    expect((await invite()).statusCode).toBe(200);
    expect((await invite()).statusCode).toBe(429);
    await prisma.authSession.delete({ where: { id: "inbox-session-" + alice } });
    expect((await inbox(bob)).chats).toEqual([]);
    expect((await get(alice)).statusCode).toBe(401);
  });

  it("drops outstanding invites on logout without signing other sessions out", async () => {
    await login(alice, "other-session");
    await invite();
    await app.inject({ method: "POST", url: "/auth/logout", headers: headers[alice] });
    expect((await get(alice)).statusCode).toBe(401);
    expect((await post("other-session", "chats", { actor: alice, recipientId: bob, offer })).statusCode).toBe(200);
    expect((await inbox(bob)).chats).toHaveLength(1);
  });

  it("keeps read state per account, removing hidden posts and revoked access on the next refresh", async () => {
    await prisma.discussionPost.createMany({ data: [
      { id: "recent", questionId, authorId: bob, bodyHash: "test" },
      { id: "mine", questionId, authorId: alice, bodyHash: "test" },
      { id: "hidden", questionId, authorId: other, bodyHash: "test", status: "Removed" }
    ] });
    const first = await inbox(alice);
    expect(first.notifications).toHaveLength(1);
    expect(first.notifications[0]).toMatchObject({ questionId, kind: "comment", read: false });
    expect((await inbox(bob)).unread).toBe(0);
    await Promise.all([post(alice, "read", { ids: [first.notifications[0].id, "1".repeat(32)] }), post(alice, "settings", { messages: false })]);
    expect((await prisma.inboxSettings.findUniqueOrThrow({ where: { userId: alice } })).readIds).toEqual([first.notifications[0].id]);
    expect((await inbox(alice)).notifications[0].read).toBe(true);
    expect((await get(alice, "/count")).json()).toEqual({ unread: 0 });
    await post(alice, "settings", { comments: false });
    expect((await inbox(alice)).notifications).toEqual([]);
    await post(alice, "settings", { comments: true });
    expect((await inbox(alice)).settings.messages).toBe(false);
    await prisma.discussionPost.update({ where: { id: "recent" }, data: { status: "Hidden" } });
    expect((await inbox(alice)).notifications).toEqual([]);
    await prisma.discussionPost.update({ where: { id: "recent" }, data: { status: "Published" } });
    await prisma.community.update({ where: { id: "community-vancouver" }, data: { visibility: "Private" } });
    await prisma.communityMember.updateMany({ where: { userId: alice }, data: { status: "Removed" } });
    expect((await inbox(alice)).notifications).toEqual([]);
  });

  it("announces editorial decisions and the exact resubmission deadline to the author only", async () => {
    const expires = new Date();
    vi.useFakeTimers({ toFake: ["Date"] });
    await prisma.question.update({ where: { id: questionId }, data: { status: "Expired" } });
    await prisma.challenge.create({ data: {
      id: "expired", questionId, challenger: bob, finalRuling: "Expired", settledAt: expires, evidenceHash: "test",
      challengeBondId: "test", reasonCode: "MisleadingWording", jurorPoolId: "test"
    } });
    const deadline = +expires + 7 * 86400_000;
    await prisma.authSession.updateMany({ data: { expiresAt: new Date(deadline + 3600_000) } });
    vi.setSystemTime(deadline - 1);
    expect((await inbox(alice)).unread).toBe(0);
    vi.setSystemTime(deadline);
    expect((await inbox(alice)).notifications[0]).toMatchObject({ kind: "review", questionId });
    expect((await inbox(bob)).unread).toBe(0);
    await prisma.questionSubmission.create({ data: {
      id: "fresh", originalQuestionId: questionId, authorId: alice, communityId: "community-vancouver",
      draft: {}, rule: "Be specific", status: "Declined", decidedAt: new Date(), reason: "Private reason"
    } });
    const result = await inbox(alice);
    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0].text).toContain("declined");
    expect(JSON.stringify(result)).not.toContain("Private reason");
    await post(alice, "settings", { reviews: false });
    expect((await inbox(alice)).unread).toBe(0);
  });
});
