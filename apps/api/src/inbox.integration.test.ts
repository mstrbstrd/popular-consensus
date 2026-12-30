import { createECDH, createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@pc/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { dataSignal } from "./chat-signals";
import { purgeExpired, timersMs } from "./offline-mail";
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

it("uses real message timers unless both sandbox switches are enabled", () => {
  try {
    const normal = { 1: 3600_000, 24: 86400_000, 168: 604800_000, 720: 2592000_000 };
    vi.stubEnv("PC_CROWD_SANDBOX", "false");
    vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
    expect(timersMs()).toEqual(normal);
    vi.stubEnv("PC_CROWD_SANDBOX", "true");
    vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "false");
    expect(timersMs()).toEqual(normal);
    vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
    expect(timersMs()).toEqual({ 1: 8000, 24: 20000, 168: 40000, 720: 60000 });
  } finally { vi.unstubAllEnvs(); }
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
  afterEach(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await app.close(); });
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
      users: [{ id: bob, displayName: "Demo Resident", username: "demo_resident", offline: null }]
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

  describe("encrypted offline mail", () => {
    function device(bytes = createECDH("prime256v1").generateKeys()) {
      return { publicKey: bytes.toString("base64url"), keyId: createHash("sha256").update(bytes).digest("hex") };
    }
    const a = device(), b = device(), c = device();
    const mail = async (user: string, peer = "") => (await get(user, "/offline?userId=" + user + (peer ? "&peerId=" + peer : ""))).json();
    const enable = (user: string, key: typeof a, retentionHours?: number) =>
      post(user, "offline/enable", { ...key, retentionHours });
    const envelope = (ttlHours = 24) => ({
      clientId: randomUUID(), senderId: alice, recipientId: bob, senderKeyId: a.keyId, recipientKeyId: b.keyId,
      ttlHours, iv: randomBytes(12).toString("base64url"), ciphertext: randomBytes(34).toString("base64url")
    });
    const send = (payload: object, user = alice) => post(user, "offline/messages", payload);
    const set = (user: string, keyId: string, retentionHours: number) =>
      post(user, "offline/retention", { keyId, retentionHours });

    it("requires session, current keys, explicit consent and a canonical envelope", async () => {
      expect((await get("visitor", "/offline")).statusCode).toBe(401);
      expect((await get(alice, "/offline?userId=" + bob)).statusCode).toBe(403);
      expect((await post(alice, "offline/enable", { actor: bob, ...a })).statusCode).toBe(403);
      expect((await enable(alice, { ...a, keyId: b.keyId })).statusCode).toBe(400);
      const invalid = Buffer.alloc(65);
      invalid[0] = 4;
      expect((await enable(alice, device(invalid))).statusCode).toBe(400);
      expect((await enable(alice, a, 100)).statusCode).toBe(400);
      expect((await mail(alice)).device).toBeNull();
      expect((await enable(alice, a)).statusCode).toBe(200);
      expect((await enable(alice, a)).statusCode).toBe(200);
      expect((await enable(alice, b)).statusCode).toBe(409);
      expect((await enable(other, a)).statusCode).toBe(409);
      expect((await send(envelope())).statusCode).toBe(409);
      expect((await enable(bob, b)).statusCode).toBe(200);
      expect((await mail(alice, bob)).peer).toMatchObject({ id: bob, offline: { ...b, retentionHours: 24 } });
      expect((await get(bob, "/people?q=proposer")).json().users[0].offline).toEqual({ ...a, version: 1, retentionHours: 24 });
      expect((await send(envelope(), other)).statusCode).toBe(403);
      expect((await send({ ...envelope(), recipientId: alice })).statusCode).toBe(403);
      expect((await send({ ...envelope(), senderKeyId: b.keyId })).statusCode).toBe(409);
      expect((await send({ ...envelope(), recipientKeyId: c.keyId })).statusCode).toBe(409);
      for (const extra of [
        { body: "no plaintext" }, { expiresAt: new Date() }, { ttlHours: 0 }, { clientId: "x" },
        { iv: "x=" }, { ciphertext: "plain text" }, { ciphertext: "A".repeat(10689) }
      ]) expect((await send({ ...envelope(), ...extra })).statusCode).toBe(400);
      expect(await prisma.offlineMessage.count()).toBe(0);
    });

    it("retains one shared ciphertext across logout, limits alerts to generic text and isolates live chat", async () => {
      await enable(alice, a, 168);
      await enable(bob, b, 24);
      const events = await prisma.registryEvent.count();
      const chat = (await invite()).json().chat;
      await post(bob, "chats/" + chat.id + "/answer", { answer });
      const env = envelope(720);
      const replies = await Promise.all([send(env), send(env)]);
      expect(replies.map(r => r.statusCode)).toEqual([200, 200]);
      const letter = replies[0].json().message;
      expect(replies[1].json().message).toEqual(letter);
      expect(letter).toMatchObject({ ...env, senderPublicKey: a.publicKey, recipientPublicKey: b.publicKey, peer: { id: bob } });
      expect(Date.parse(letter.expiresAt) - Date.parse(letter.createdAt)).toBe(86400_000);
      expect((await send({ ...env, ttlHours: 24 })).statusCode).toBe(409);
      expect((await mail(alice)).messages).toEqual([letter]);
      expect((await mail(other)).messages).toEqual([]);
      expect((await inbox(bob)).chats[0].status).toBe("Connected");
      await app.inject({ method: "POST", url: "/auth/logout", headers: headers[bob] });
      expect((await get(bob, "/offline")).statusCode).toBe(401);
      await login(bob, "returning");
      headers[bob] = headers.returning;
      const response = await get(bob, "/offline");
      expect(response.headers["cache-control"]).toContain("no-store");
      expect(response.json().messages).toMatchObject([{ ...env, peer: { id: alice, offline: a } }]);
      const incoming = await inbox(bob);
      expect(incoming.unread).toBe(1);
      expect(incoming.notifications[0]).toMatchObject({ kind: "message", peerId: alice, text: "You have an encrypted offline message." });
      expect(JSON.stringify(incoming)).not.toContain(env.ciphertext);
      expect((await get(bob, "/count")).json()).toEqual({ unread: 1 });
      await post(bob, "read", { ids: [incoming.notifications[0].id] });
      expect((await inbox(bob)).unread).toBe(0);
      await post(bob, "settings", { messages: false });
      expect((await inbox(bob)).notifications).toEqual([]);
      expect(await prisma.offlineMessage.count()).toBe(1);
      expect(await prisma.registryEvent.count()).toBe(events);
    });

    it("excludes unread mail at the exact deadline before cleanup, then purges ciphertext and rejects late retries", async () => {
      vi.stubEnv("PC_CROWD_SANDBOX", "true");
      vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
      vi.useFakeTimers({ toFake: ["Date"] });
      const start = Date.now();
      await enable(alice, a, 168);
      await enable(bob, b);
      const env = envelope(1);
      const row = (await send(env)).json().message;
      expect(Date.parse(row.expiresAt)).toBe(start + 8000);
      vi.setSystemTime(start + 7999);
      expect((await mail(bob)).messages).toHaveLength(1);
      expect((await inbox(bob)).unread).toBe(1);
      vi.setSystemTime(start + 8000);
      expect((await mail(bob)).messages).toEqual([]);
      expect((await mail(alice)).messages).toEqual([]);
      expect((await inbox(bob)).unread).toBe(0);
      expect((await send(env)).statusCode).toBe(409);
      expect(await prisma.offlineMessage.count()).toBe(1);
      await purgeExpired();
      expect(await prisma.offlineMessage.count()).toBe(0);
      expect((await send(env)).statusCode).toBe(409);
      expect(await prisma.offlineReceipt.count()).toBe(1);
      vi.setSystemTime(start + 60_000);
      await purgeExpired();
      expect(await prisma.offlineReceipt.count()).toBe(0);
      expect((await prisma.inboxSettings.findUniqueOrThrow({ where: { userId: alice } })).offlineWindow).toBeNull();
    });

    it("removes expired ciphertext on server startup and while both inboxes are idle", async () => {
      vi.stubEnv("PC_CROWD_SANDBOX", "true");
      vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
      await enable(alice, a);
      await enable(bob, b);
      async function expire() {
        const env = envelope();
        expect((await send(env)).statusCode).toBe(200);
        await prisma.offlineMessage.update({ where: { clientId: env.clientId }, data: { expiresAt: new Date(0) } });
      }
      const removed = async () => expect(await prisma.offlineMessage.count()).toBe(0);
      await expire();
      await app.listen({ port: 0, host: "127.0.0.1" });
      await vi.waitFor(removed, { timeout: 2500 });
      await expire();
      await vi.waitFor(removed, { timeout: 3500 });
    }, 10000);

    it("applies both retention limits from acceptance and never lengthens existing deadlines", async () => {
      vi.stubEnv("PC_CROWD_SANDBOX", "true");
      vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
      vi.useFakeTimers({ toFake: ["Date"] });
      const start = Date.now();
      await enable(alice, a, 168);
      await enable(bob, b, 720);
      const env = envelope(720);
      expect(Date.parse((await send(env)).json().message.expiresAt)).toBe(start + 40_000);
      vi.setSystemTime(start + 10_000);
      expect((await set(bob, a.keyId, 1)).statusCode).toBe(409);
      expect((await set(bob, b.keyId, 24)).statusCode).toBe(200);
      expect((await set(bob, b.keyId, 720)).statusCode).toBe(200);
      const clipped = (await mail(alice)).messages[0];
      expect(clipped.ttlHours).toBe(720);
      expect(Date.parse(clipped.expiresAt)).toBe(start + 20_000);
      expect((await send(env)).json().message).toEqual(clipped);
      expect((await set(alice, a.keyId, 1)).statusCode).toBe(200);
      expect(await prisma.offlineMessage.count()).toBe(0);
      expect((await mail(bob)).messages).toEqual([]);
    });

    it("serializes simultaneous block and delivery, clears both directions, and requires fresh consent after opt-out", async () => {
      await enable(alice, a);
      await enable(bob, b);
      await enable(other, c);
      const keep = { ...envelope(), recipientId: other, recipientKeyId: c.keyId };
      await send(keep);
      await send(envelope());
      await send({ ...envelope(), recipientId: alice, recipientKeyId: a.keyId, senderId: bob, senderKeyId: b.keyId }, bob);
      const [delivery, blocked] = await Promise.all([send(envelope()), post(bob, "block", { userId: alice, blocked: true })]);
      expect(blocked.statusCode).toBe(200);
      expect([200, 403]).toContain(delivery.statusCode);
      expect((await send(envelope())).statusCode).toBe(403);
      expect((await mail(bob, alice)).peer).toBeNull();
      expect((await mail(alice, bob)).peer).toBeNull();
      expect((await mail(alice)).messages).toMatchObject([keep]);
      await post(bob, "block", { userId: alice, blocked: false });
      expect((await mail(bob)).messages).toEqual([]);
      expect((await send(envelope())).statusCode).toBe(200);
      expect((await post(bob, "settings", { allowMessages: false, keyId: null })).statusCode).toBe(409);
      expect((await post(bob, "settings", { allowMessages: false, keyId: c.keyId })).statusCode).toBe(409);
      expect((await inbox(bob)).settings.allowMessages).toBe(true);
      expect((await post(bob, "settings", { allowMessages: false, keyId: b.keyId })).statusCode).toBe(200);
      expect((await enable(bob, b)).statusCode).toBe(403);
      expect((await mail(bob)).device).toBeNull();
      expect((await send(envelope())).statusCode).toBe(403);
      await post(bob, "settings", { allowMessages: true });
      expect((await send(envelope())).statusCode).toBe(409);
      expect((await mail(alice)).messages).toMatchObject([keep]);
    });

    it("scopes deletion, checks stale revocations and keeps live messaging independent", async () => {
      await enable(alice, a);
      await enable(bob, b);
      await enable(other, c);
      const env = envelope();
      await send(env);
      await send(envelope());
      await post(other, "offline/delete", { clientId: env.clientId, keyId: c.keyId });
      expect((await mail(bob)).messages).toHaveLength(2);
      await post(bob, "offline/delete", { clientId: env.clientId, keyId: b.keyId });
      expect((await mail(alice)).messages).toHaveLength(1);
      expect((await send(env)).statusCode).toBe(409);
      await post(alice, "offline/delete", { keyId: a.keyId });
      expect((await mail(bob)).messages).toHaveLength(0);
      expect((await send(envelope())).statusCode).toBe(200);
      const chat = (await invite()).json().chat;
      expect((await post(bob, "offline/disable", { keyId: b.keyId })).statusCode).toBe(200);
      expect((await inbox(bob)).chats[0].id).toBe(chat.id);
      expect((await mail(alice)).messages).toEqual([]);
      expect((await mail(bob)).device).toBeNull();
      const replacement = device();
      await enable(bob, replacement);
      expect((await post(bob, "offline/disable", { keyId: b.keyId })).statusCode).toBe(409);
      expect((await send(envelope())).statusCode).toBe(409);
      expect((await mail(bob)).device.keyId).toEqual(replacement.keyId);
    });

    it("permits simultaneous revocations with two-way mail", async () => {
      await enable(alice, a);
      await enable(bob, b);
      expect((await send(envelope())).statusCode).toBe(200);
      expect((await send({ ...envelope(), recipientId: alice, recipientKeyId: a.keyId, senderId: bob, senderKeyId: b.keyId }, bob)).statusCode).toBe(200);
      const results = await Promise.all([
        post(alice, "offline/disable", { keyId: a.keyId }),
        post(bob, "offline/disable", { keyId: b.keyId })
      ]);
      expect(results.map(r => r.statusCode)).toEqual([200, 200]);
      expect(await prisma.offlineDevice.count()).toBe(0);
      expect(await prisma.offlineMessage.count()).toBe(0);
    });

    it("limits active mail on both sides and frees capacity at expiry", async () => {
      await enable(alice, a);
      await enable(bob, b);
      await enable(other, c);
      const createdAt = new Date(), expiresAt = new Date(+createdAt + 3600_000);
      const records = Array.from({ length: 200 }, () => {
        const { senderKeyId, recipientKeyId, ...row } = envelope();
        return { ...row, createdAt, expiresAt };
      });
      await prisma.offlineMessage.createMany({ data: records });
      expect((await send({ ...envelope(), recipientId: other, recipientKeyId: c.keyId })).statusCode).toBe(429);
      const incoming = { ...envelope(), senderId: other, senderKeyId: c.keyId };
      expect((await send(incoming, other)).statusCode).toBe(429);
      await prisma.offlineMessage.update({ where: { clientId: records[0].clientId }, data: { expiresAt: new Date() } });
      expect((await send(incoming, other)).statusCode).toBe(200);
    });

    it("limits delivery attempts per account across delete, retries, and new device registration", async () => {
      await enable(alice, a);
      await enable(bob, b);
      await prisma.inboxSettings.create({ data: { userId: alice, offlineWindow: new Date(), offlineCount: 29 } });
      const env = envelope();
      expect((await send(env)).statusCode).toBe(200);
      expect((await send(env)).statusCode).toBe(200);
      expect((await send(envelope())).statusCode).toBe(429);
      await post(alice, "offline/disable", { keyId: a.keyId });
      await enable(alice, a);
      expect((await send(envelope())).statusCode).toBe(429);
      expect(await prisma.offlineMessage.count()).toBe(0);
    });
  });
});
