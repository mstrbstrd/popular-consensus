import assert from "node:assert/strict";
import test from "node:test";
import {
  createDevice, decryptMessage, discardMessage, encryptMessage, hasPrekey, pinPeer, replenish, restoreDevice, syncLocal,
  type MailDevice
} from "../../apps/web/src/mail-crypto.ts";
import type { Packet, Registration } from "../../apps/web/src/mail-v2.ts";

type Browser = { device: MailDevice; registration: Registration };
function target({ registration }: Browser, index = 0) {
  const { prekeys, ...certificate } = registration;
  return { ...certificate, ...prekeys[index] };
}
const date = (ms: number) => new Date(ms).toISOString();
function delivery(packet: Packet, sender: Browser, destination: Browser, expiry = Date.now() + 60_000) {
  const { parcels, ...header } = packet;
  const { prekeys: _keys, ...signer } = sender.registration;
  const parcel = parcels.find(p => p.deviceId === destination.device.deviceId)!;
  return { ...header, signer, parcel, expiresAt: date(expiry) };
}
const text = "Vote closes on Friday 🗳️\n第二次投票";
async function setup() {
  const [a, b] = await Promise.all([createDevice("alice"), createDevice("bob")]);
  const targets = { sender: [target(a)], recipient: [target(b)] };
  const packet = await encryptMessage(a.device, b.identity, targets, 24, text);
  return { a, b, targets, letter: delivery(packet, a, b) };
}
const changed = (str: string) => (str[0] === "A" ? "B" : "A") + str.slice(1);

test("code unwraps only the same account signing identity and does not recover history", async () => {
  const { a, b, letter } = await setup();
  const { code, registration, identity, backup } = b;
  const encoding = JSON.stringify({ registration, identity, backup, device: b.device });
  assert.equal(encoding.includes(code), false);
  assert.doesNotMatch(encoding, /privateKey|storage|signer/);
  assert.equal(Buffer.from(code, "base64url").length, 32);
  assert.equal(registration.prekeys.length, 32);
  assert.equal(new Set(registration.prekeys.map(k => k.prekeyId)).size, 32);
  await assert.rejects(restoreDevice(identity, backup, a.code));
  await assert.rejects(restoreDevice({ ...identity, userId: "other" }, backup, code));
  await assert.rejects(restoreDevice(identity, { ...backup, ciphertext: changed(backup.ciphertext) }, code));
  assert.equal(await decryptMessage(b.device, a.identity, letter), text);
  const other = await restoreDevice(identity, backup, code);
  assert.equal(other.device.keyId, b.device.keyId);
  assert.notEqual(other.device.deviceId, b.device.deviceId);
  assert.equal(await hasPrekey(other.device, letter.parcel.prekeyId), false);
  await assert.rejects(decryptMessage(other.device, a.identity, letter));
});

test("each destination including the sender gets a separately signed, independently encrypted parcel", async () => {
  const { a, b } = await setup();
  const second = await restoreDevice(b.identity, b.backup, b.code);
  const packet = await encryptMessage(a.device, b.identity, {
    sender: [target(a, 1)], recipient: [target(b, 1), target(second)]
  }, 168, text);
  assert.equal(JSON.stringify(packet).includes(text), false);
  for (const field of ["ephemeral", "iv", "ciphertext", "prekeyId", "signature"] as const) {
    assert.equal(new Set(packet.parcels.map(p => p[field])).size, 3);
  }
  for (const receiver of [a, b, second]) {
    const letter = delivery(packet, a, receiver);
    const peer = receiver === a ? b.identity : a.identity;
    const read = () => decryptMessage(receiver.device, peer, structuredClone(letter));
    assert.equal(await hasPrekey(receiver.device, letter.parcel.prekeyId), true);
    assert.deepEqual(await Promise.all([read(), read()]), [text, text]);
    assert.equal(await hasPrekey(receiver.device, letter.parcel.prekeyId), false);
    assert.equal(await read(), text);
    await discardMessage(receiver.device, letter.clientId);
    await assert.rejects(read());
  }
});

test("a different parcel cannot consume a spent prekey, including racing first opens", async () => {
  const { a, b, targets, letter } = await setup();
  const other = delivery(await encryptMessage(a.device, b.identity, targets, 24, "second"), a, b);
  const results = await Promise.allSettled([letter, other].map(m => decryptMessage(b.device, a.identity, m)));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(await hasPrekey(b.device, letter.parcel.prekeyId), false);
  await assert.rejects(decryptMessage(b.device, a.identity, results[0].status === "rejected" ? letter : other));
});

test("verify the complete signed parcel before consumption and before reading local history", async () => {
  const { a, b, letter } = await setup();
  const { parcel, signer } = letter;
  const invalid = [
    { ...letter, clientId: crypto.randomUUID() }, { ...letter, ttlHours: 720 as const },
    { ...letter, senderId: "other" }, { ...letter, recipientKeyId: a.identity.keyId },
    { ...letter, signer: { ...signer, certificate: changed(signer.certificate) } },
    ...(["ephemeral", "signature", "ciphertext", "iv", "prekeyId", "deviceId"] as const).map(field =>
      ({ ...letter, parcel: { ...parcel, [field]: changed(parcel[field]) } }))
  ];
  for (const item of invalid) await assert.rejects(decryptMessage(b.device, a.identity, item));
  assert.equal(await hasPrekey(b.device, parcel.prekeyId), true);
  assert.equal(await decryptMessage(b.device, a.identity, letter), text);
  for (const item of invalid) await assert.rejects(decryptMessage(b.device, a.identity, item));
  assert.equal(await decryptMessage(b.device, a.identity, letter), text);
});

test("verify destination key chains and reject duplicate targets, invalid text and unapproved identity changes", async () => {
  const { a, b, targets } = await setup();
  const t = target(b);
  for (const field of ["deviceKey", "certificate", "prekeyId", "prekey", "proof"] as const) {
    await assert.rejects(encryptMessage(a.device, b.identity, { ...targets, recipient: [
      { ...t, [field]: changed(t[field]) }
    ] }, 24, text));
  }
  await assert.rejects(encryptMessage(a.device, b.identity, { sender: [], recipient: [t] }, 1, text));
  await assert.rejects(encryptMessage(a.device, b.identity, { ...targets, recipient: [t, t] }, 1, text));
  for (const value of ["", "\ud800", "中".repeat(2001)]) {
    await assert.rejects(encryptMessage(a.device, b.identity, targets, 1, value));
  }
  const changedAccount = await createDevice("bob");
  assert.equal(await pinPeer(a.device, changedAccount.identity), b.identity.keyId);
  assert.equal(await pinPeer(a.device, changedAccount.identity, a.identity.keyId), b.identity.keyId);
  const toNew = { sender: [target(a, 1)], recipient: [target(changedAccount)] };
  await assert.rejects(encryptMessage(a.device, changedAccount.identity, toNew, 1, text));
  assert.equal(await pinPeer(a.device, changedAccount.identity, b.identity.keyId), null);
  const sent = await encryptMessage(a.device, changedAccount.identity, toNew, 1, text);
  assert.equal(await decryptMessage(changedAccount.device, a.identity, delivery(sent, a, changedAccount)), text);
});

test("sync prunes withdrawn or expired unread keys and preserves concurrent replenishment", async () => {
  const { a, b, letter } = await setup();
  const now = Date.now();
  const ids = b.registration.prekeys.map(k => k.prekeyId);
  const batch = await replenish(b.device, 8);
  assert.equal(batch.length, 8);
  await assert.rejects(replenish(b.device, 65));
  await syncLocal(b.device, [letter], ids.slice(1), date(now));
  assert.equal(await hasPrekey(b.device, batch[0].prekeyId), true);
  await syncLocal(b.device, [], [], date(now - 1));
  assert.equal(await hasPrekey(b.device, letter.parcel.prekeyId), true);
  await syncLocal(b.device, [], ids.slice(2), date(now + 1));
  assert.equal(await hasPrekey(b.device, ids[0]), false);
  assert.equal(await hasPrekey(b.device, ids[1]), false);
  assert.equal(await hasPrekey(b.device, ids[2]), true);
  await assert.rejects(decryptMessage(b.device, a.identity, letter));
  const fresh = { ...target(b), ...batch[0] };
  const packet = await encryptMessage(a.device, b.identity, { sender: [target(a, 1)], recipient: [fresh] }, 1, text);
  const unread = delivery(packet, a, b, now + 4_000);
  await syncLocal(b.device, [unread], ids.slice(2), date(now + 2));
  await syncLocal(b.device, [unread], ids.slice(2), date(now + 4_001));
  assert.equal(await hasPrekey(b.device, batch[0].prekeyId), false);
});

test("use server time, honor shortened lifetimes, and erase local history after expiry", async () => {
  const { a, b, letter } = await setup();
  const now = Date.UTC(2032, 1, 1);
  const live = { ...letter, expiresAt: date(now + 60_000) };
  const short = { ...live, expiresAt: date(now + 10_000) };
  await syncLocal(b.device, [live], [], date(now));
  assert.equal(await decryptMessage(b.device, a.identity, live, now), text);
  await syncLocal(b.device, [short], [], date(now + 1));
  await syncLocal(b.device, [live], [], date(now + 2));
  await assert.rejects(decryptMessage(b.device, a.identity, live, now + 11_000));
  await assert.rejects(decryptMessage(b.device, a.identity, live, now));
});

test("retire a prekey even if its first delivery arrives after the signed lifetime", async () => {
  const { a, b, letter } = await setup();
  const now = Date.now();
  const expired = { ...letter, createdAt: date(now - 25 * 3_600_000), expiresAt: date(now + 60_000) };
  await assert.rejects(decryptMessage(b.device, a.identity, expired, now));
  assert.equal(await hasPrekey(b.device, letter.parcel.prekeyId), false);
  await assert.rejects(decryptMessage(b.device, a.identity, letter));
});
