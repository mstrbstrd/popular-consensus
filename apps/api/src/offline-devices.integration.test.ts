import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { prisma } from "@pc/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSessionToken, newSessionToken } from "./auth";
import { purgeExpired } from "./offline-mail";
import { resetDemoData } from "./seed";
import { buildServer } from "./server";

// Sign real wire data independently of the browser. Ciphertext is deliberately
// opaque to the API. The browser and live simulation exercise decryption.
const binary = (bytes: number) => randomBytes(bytes).toString("base64url");
function pair() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]);
  return {
    keyId: createHash("sha256").update(raw).digest("hex"), publicKey: raw.toString("base64url"),
    proof: (fields: (string | number)[]) => sign("sha256", Buffer.from(JSON.stringify(fields)),
      { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")
  };
}
function identity(userId: string) {
  const { keyId, publicKey, proof } = pair();
  const backup = { iv: binary(12), ciphertext: binary(154) };
  function issue(count = 3) {
    const signer = pair();
    const deviceId = signer.keyId, deviceKey = signer.publicKey;
    const certificate = proof(["pc-cert-2", userId, keyId, deviceId, deviceKey]);
    const fresh = () => {
      const { keyId: prekeyId, publicKey: prekey } = pair();
      return { prekeyId, prekey, proof: signer.proof(["pc-prekey-2", userId, keyId, deviceId, prekeyId, prekey]) };
    };
    const registration = { deviceId, deviceKey, certificate, prekeys: Array.from({ length: count }, fresh) };
    return { deviceId, registration, fresh, sign: signer.proof };
  }
  return { userId, keyId, publicKey, backup, issue };
}
type Owner = ReturnType<typeof identity>;
type Device = ReturnType<Owner["issue"]>;

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("multi-device encrypted inbox", () => {
  let app: ReturnType<typeof buildServer>;
  const alice = identity("demo-proposer"), bob = identity("demo-resident"), eve = identity("demo-curator");
  const headers = new Map<string, { authorization: string }>();
  beforeEach(async () => {
    await resetDemoData();
    for (const { userId } of [alice, bob, eve]) {
      const token = newSessionToken();
      const aaAccountAddress = "0x" + "0".repeat(40);
      await prisma.authController.create({ data: { id: userId, userId, aaAccountAddress,
        kind: "Wallet", label: "Testing", signatureScheme: "fake" } });
      await prisma.authSession.create({ data: { userId, id: "multi-" + userId, aaAccountAddress,
        tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
      headers.set(userId, { authorization: "Bearer " + token });
    }
    app = buildServer();
  });
  afterEach(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await app.close(); });
  afterAll(() => prisma.$disconnect());

  const get = (actor: Owner, path: string) => app.inject({
    method: "GET", url: "/inbox" + path, headers: headers.get(actor.userId)
  });
  const read = (actor: Owner, device?: Device, peer?: Owner) => get(actor, "/offline?" +
    new URLSearchParams({ userId: actor.userId, ...(device && { deviceId: device.deviceId }), ...(peer && { peerId: peer.userId }) }));
  async function mailbox(actor: Owner, device?: Device, peer?: Owner) {
    const response = await read(actor, device, peer);
    expect(response.statusCode).toBe(200);
    return response.json();
  }
  const post = (actor: Owner, path: string, body: object) => app.inject({
    method: "POST", url: "/inbox/offline/" + path, headers: headers.get(actor.userId), payload: { actor: actor.userId, ...body }
  });
  const enable = (owner: Owner, device: Device, overrides: object = {}) => post(owner, "enable", {
    keyId: owner.keyId, publicKey: owner.publicKey, backup: owner.backup, registration: device.registration, ...overrides
  });
  const link = (owner: Owner, device: Device, replace = false, expectedDeviceIds?: string[]) =>
    post(owner, "link", { keyId: owner.keyId, registration: device.registration, replace, expectedDeviceIds });
  const revoke = (owner: Owner, device: Device) =>
    post(owner, "revoke", { keyId: owner.keyId, deviceId: device.deviceId });
  async function setup(count = 3) {
    const a = alice.issue(count), b = bob.issue(count);
    expect((await enable(alice, a)).statusCode).toBe(200);
    expect((await enable(bob, b)).statusCode).toBe(200);
    return { a, b };
  }
  async function packet(device: Device, length = 24) {
    const { targets } = await mailbox(alice, device, bob);
    const header = {
      clientId: randomUUID(), senderId: alice.userId, recipientId: bob.userId, senderKeyId: alice.keyId,
      recipientKeyId: bob.keyId, senderDeviceId: device.deviceId, ttlHours: 720
    };
    const parcels = [...targets.sender, ...targets.recipient].map(({ deviceId, prekeyId }) => {
      const ephemeral = pair().publicKey, iv = binary(12), ciphertext = binary(length);
      const signature = device.sign(["pc-parcel-2", header.clientId, header.senderId, header.recipientId, header.senderKeyId,
        header.recipientKeyId, header.senderDeviceId, header.ttlHours, deviceId, prekeyId, ephemeral, iv, ciphertext]);
      return { deviceId, prekeyId, ephemeral, iv, ciphertext, signature };
    });
    return { ...header, parcels };
  }
  const send = (body: object) => post(alice, "messages", body);

  it("binds certificates and one-time keys to the owner and keeps backups private", async () => {
    const a = alice.issue();
    expect((await enable(alice, a, { actor: bob.userId })).statusCode).toBe(403);
    expect((await enable(alice, a, { backup: { ...alice.backup, code: "forbidden" } })).statusCode).toBe(400);
    expect((await enable(alice, bob.issue())).statusCode).toBe(400);
    expect((await enable(alice, a, { registration: { ...a.registration, prekeys: [bob.issue().fresh()] } })).statusCode).toBe(400);
    expect(await prisma.offlineDevice.count()).toBe(0);
    expect((await enable(alice, a)).statusCode).toBe(200);
    expect((await enable(alice, a)).statusCode).toBe(200);
    expect((await enable(alice, alice.issue())).statusCode).toBe(409);
    const box = await mailbox(alice);
    expect(box.device).toMatchObject({ version: 2, keyId: alice.keyId, retentionHours: 24 });
    expect(box.devices).toMatchObject([{ deviceId: a.deviceId, remaining: 3 }]);
    expect(box.backup).toEqual(alice.backup);
    expect(box.availablePrekeyIds).toEqual([]);
    expect((await read(bob, a)).statusCode).toBe(409);
    for (const response of [await get(alice, ""), await get(eve, "/people?q=proposer"), await read(eve, undefined, alice)]) {
      expect(response.body).not.toContain(alice.backup.ciphertext);
      expect(response.body).not.toContain(a.registration.prekeys[0].prekey);
      expect(response.headers["cache-control"]).toContain("no-store");
    }
    expect((await link(alice, bob.issue(), true)).statusCode).toBe(400);
    expect((await revoke(alice, a)).statusCode).toBe(409);
  });

  it("sends one parcel per endpoint and retains the original signer for other readers after revocation", async () => {
    const { a, b } = await setup();
    const a2 = alice.issue(), b2 = bob.issue();
    expect((await link(alice, a2)).statusCode).toBe(200);
    expect((await link(bob, b2)).statusCode).toBe(200);
    const body = await packet(a);
    const sent = await send(body);
    expect(sent.statusCode).toBe(200);
    expect(sent.json().message).toMatchObject({ clientId: body.clientId, senderDeviceId: a.deviceId });
    expect(sent.body).not.toContain("ciphertext");
    expect((await send(body)).json()).toEqual(sent.json());
    expect(await prisma.offlineMessage.count()).toBe(1);
    expect(await prisma.offlineParcel.count()).toBe(4);
    for (const [owner, d] of [[alice, a], [alice, a2], [bob, b], [bob, b2]] as const) {
      const box = await mailbox(owner, d);
      expect(box.messages).toHaveLength(1);
      expect(box.availablePrekeyIds).toHaveLength(2);
      for (const parcel of body.parcels) {
        if (parcel.deviceId === d.deviceId) expect(box.messages[0].parcel).toEqual(parcel);
        else expect(JSON.stringify(box)).not.toContain(parcel.ciphertext);
      }
    }
    expect((await mailbox(bob)).messages).toEqual([]);
    expect((await get(bob, "")).json().unread).toBe(1);
    expect((await revoke(alice, a)).statusCode).toBe(200);
    expect((await read(alice, a)).statusCode).toBe(409);
    expect((await send(body)).statusCode).toBe(409);
    expect((await mailbox(bob, b2)).messages[0].signer).toMatchObject({ deviceId: a.deviceId, certificate: a.registration.certificate });
    expect(await prisma.offlineParcel.count()).toBe(3);
    expect((await link(alice, a, true)).statusCode).toBe(409);
    expect((await link(alice, a2, true)).statusCode).toBe(409);
    expect((await mailbox(alice, a2)).messages).toHaveLength(1);
    expect((await post(bob, "delete", { keyId: bob.keyId, clientId: body.clientId })).statusCode).toBe(200);
    expect(await prisma.offlineParcel.count()).toBe(0);
    expect((await mailbox(alice, a2)).messages).toEqual([]);
  });

  it("rejects forged, incomplete and stale packets without consuming any prekey", async () => {
    const { a } = await setup();
    const body = await packet(a);
    expect((await post(eve, "messages", body)).statusCode).toBe(403);
    expect((await send({ ...body, plaintext: "forbidden" })).statusCode).toBe(400);
    expect((await send({ ...body, ttlHours: 1 })).statusCode).toBe(400);
    expect((await send({ ...body, parcels: [body.parcels[0], body.parcels[0]] })).statusCode).toBe(409);
    expect((await send({ ...body, parcels: [body.parcels[0], { ...body.parcels[1], ciphertext: binary(32) }] })).statusCode).toBe(400);
    expect((await link(bob, bob.issue())).statusCode).toBe(200);
    const stale = await send(body);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toBe("Device list or prekeys changed. Refresh before sending.");
    expect(await prisma.offlinePrekey.count()).toBe(9);
    expect(await prisma.offlineReceipt.count()).toBe(0);
    expect((await send(await packet(a))).statusCode).toBe(200);
    expect(await prisma.offlinePrekey.count()).toBe(6);
  });

  it("consumes a concurrent claim once, rejects spent key replay and resumes after signed top-up", async () => {
    const { a, b } = await setup(1);
    const packets = await Promise.all([packet(a), packet(a)]);
    const results = await Promise.all(packets.map(send));
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(await prisma.offlineParcel.count()).toBe(2);
    expect(await prisma.offlinePrekey.count()).toBe(0);
    expect((await mailbox(alice, a, bob)).targets).toBeNull();
    for (const [owner, device] of [[alice, a], [bob, b]] as const) {
      const topUp = (prekeys: object[]) => post(owner, "prekeys", { keyId: owner.keyId, deviceId: device.deviceId, prekeys });
      expect((await topUp(device.registration.prekeys)).statusCode).toBe(409);
      expect((await topUp([{ ...device.fresh(), proof: binary(64) }])).statusCode).toBe(400);
      expect((await topUp(Array.from({ length: 64 }, device.fresh))).statusCode).toBe(200);
      expect((await topUp([device.fresh()])).statusCode).toBe(409);
    }
    expect((await send(await packet(a))).statusCode).toBe(200);
    expect(await prisma.offlinePrekey.count()).toBe(126);
  });

  it("replaces only the confirmed roster and never issues old mail to a newly restored device", async () => {
    const { a, b } = await setup();
    const b2 = bob.issue(), replacement = bob.issue();
    await send(await packet(a));
    expect((await link(bob, b2)).statusCode).toBe(200);
    expect((await mailbox(bob, b2)).messages).toEqual([]);
    expect((await link(bob, replacement, true, [b.deviceId])).statusCode).toBe(409);
    expect((await post(bob, "disable", { keyId: bob.keyId, expectedDeviceIds: [b.deviceId] })).statusCode).toBe(409);
    expect((await link(bob, replacement, true, [b.deviceId, b2.deviceId])).statusCode).toBe(200);
    expect((await read(bob, b)).statusCode).toBe(409);
    expect((await read(bob, b2)).statusCode).toBe(409);
    expect((await mailbox(bob, replacement)).messages).toEqual([]);
    expect((await get(bob, "")).json().unread).toBe(0);
    expect((await mailbox(alice, a)).messages).toHaveLength(1);
    expect((await link(alice, alice.issue(), true)).statusCode).toBe(200);
    expect(await prisma.offlineMessage.count()).toBe(0);
    expect((await post(bob, "disable", { keyId: bob.keyId, expectedDeviceIds: [replacement.deviceId] })).statusCode).toBe(200);
    expect((await mailbox(bob)).backup).toBeNull();
    expect((await enable(bob, b)).statusCode).toBe(409);
    expect((await enable(bob, bob.issue())).statusCode).toBe(409);
    expect((await post(bob, "enable", { keyId: bob.keyId, publicKey: bob.publicKey })).statusCode).toBe(409);
    expect((await mailbox(bob)).device).toBeNull();
  });

  it("bounds key uploads across devices without blocking reads and revocation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { a } = await setup();
    const topUp = () => post(alice, "prekeys", { keyId: alice.keyId, deviceId: a.deviceId, prekeys: [a.fresh()] });
    for (let i = 1; i < 20; i++) expect((await topUp()).statusCode).toBe(200);
    expect((await topUp()).statusCode).toBe(429);
    expect((await mailbox(alice, a)).availablePrekeyIds).toHaveLength(22);
    expect((await post(alice, "disable", { keyId: alice.keyId })).statusCode).toBe(200);
    const fresh = identity(alice.userId);
    expect((await enable(fresh, fresh.issue())).statusCode).toBe(429);
    vi.setSystemTime(Date.now() + 60_000);
    expect((await enable(fresh, fresh.issue())).statusCode).toBe(200);
  });

  it("accepts maximum-size ciphertext for ten endpoints, caps the roster and cascades expiration", async () => {
    vi.stubEnv("PC_CROWD_SANDBOX", "true");
    vi.stubEnv("PC_OFFLINE_FAST_TIMERS", "true");
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const { a, b } = await setup();
    for (const owner of [alice, bob]) {
      for (let i = 1; i < 5; i++) expect((await link(owner, owner.issue())).statusCode).toBe(200);
      expect((await link(owner, owner.issue())).statusCode).toBe(409);
    }
    const body = await packet(a, 8016);
    expect(body.parcels).toHaveLength(10);
    const sent = await send(body);
    expect(sent.statusCode).toBe(200);
    expect(Date.parse(sent.json().message.expiresAt)).toBe(start + 20000);
    expect(await prisma.offlineParcel.count()).toBe(10);
    expect((await post(bob, "retention", { keyId: bob.keyId, retentionHours: 1 })).statusCode).toBe(200);
    expect(Date.parse((await mailbox(bob, b)).messages[0].expiresAt)).toBe(start + 8000);
    vi.setSystemTime(start + 8000);
    expect((await mailbox(alice, a)).messages).toEqual([]);
    await purgeExpired();
    expect(await prisma.offlineParcel.count()).toBe(0);
    expect((await send(body)).statusCode).toBe(409);
  });

  it("preserves V1 defaults and old mail while refusing mixed or downgraded sends", async () => {
    for (const { userId, keyId, publicKey } of [alice, eve]) {
      await prisma.offlineDevice.create({ data: { userId, keyId, publicKey } });
    }
    const letter = { clientId: randomUUID(), senderId: alice.userId, recipientId: eve.userId, ttlHours: 24,
      iv: binary(12), ciphertext: binary(20) };
    await prisma.offlineMessage.create({ data: { ...letter, createdAt: new Date(), expiresAt: new Date(Date.now() + 10000) } });
    const legacy = await mailbox(eve);
    expect(legacy.device.version).toBe(1);
    expect(legacy.messages).toMatchObject([letter]);
    expect((await enable(alice, alice.issue())).statusCode).toBe(409);
    const b = bob.issue();
    await enable(bob, b);
    expect((await send({ ...letter, clientId: randomUUID(), senderKeyId: alice.keyId, recipientKeyId: bob.keyId,
      recipientId: bob.userId })).statusCode).toBe(409);
    expect((await post(bob, "messages", { ...letter, clientId: randomUUID(), senderId: bob.userId,
      senderKeyId: bob.keyId, recipientKeyId: eve.keyId })).statusCode).toBe(409);
    expect((await mailbox(bob, b, alice)).targets).toBeNull();
  });
});
