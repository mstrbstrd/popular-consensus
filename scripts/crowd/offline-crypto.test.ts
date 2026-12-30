import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  decryptMessage, encryptMessage, fingerprint, generateDevice,
  type Device, type Envelope, type PublicDevice, type TtlHours
} from "../../apps/web/src/offline-crypto.ts";

function contact({ userId, keyId, publicKey }: Device): PublicDevice {
  return { userId, keyId, publicKey };
}

async function conversation() {
  const alice = await generateDevice("alice");
  const bob = await generateDevice("bob");
  const message = await encryptMessage(alice, contact(bob), 24, "Private vote follow-up");
  return { alice, bob, message };
}

test("device keys survive structured cloning without exposing private material", async () => {
  const { alice, bob, message } = await conversation();
  const raw = Buffer.from(alice.publicKey, "base64url");
  assert.equal(raw.length, 65);
  assert.equal(raw[0], 4);
  assert.equal(alice.keyId, createHash("sha256").update(raw).digest("hex"));
  assert.equal(fingerprint(alice.keyId).split(" ").length, 8);
  assert.equal(fingerprint(alice.keyId).replaceAll(" ", "").toLowerCase(), alice.keyId);
  const saved = structuredClone(bob);
  assert.equal(saved.privateKey.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("pkcs8", saved.privateKey));
  assert.equal(await decryptMessage(saved, contact(alice), message), "Private vote follow-up");
});

test("the JSON wire contains only routing, authenticated lifetime, IV and ciphertext", async () => {
  const { alice, bob, message } = await conversation();
  assert.deepEqual(Object.keys(message).sort(), [
    "ciphertext", "clientId", "iv", "recipientId", "recipientKeyId", "senderId", "senderKeyId", "ttlHours"
  ]);
  assert.equal(JSON.stringify(message).includes("Private vote follow-up"), false);
  assert.match(message.iv, /^[\w-]{16}$/);
  assert.match(message.ciphertext, /^[\w-]{23,10688}$/);
  const sent = JSON.parse(JSON.stringify(message));
  assert.equal(await decryptMessage(alice, contact(bob), sent), "Private vote follow-up");
  assert.equal(await decryptMessage(bob, contact(alice), sent), "Private vote follow-up");
  const repeat = await encryptMessage(alice, contact(bob), 24, "Private vote follow-up");
  assert.notEqual(repeat.clientId, message.clientId);
  assert.notEqual(repeat.iv, message.iv);
  assert.notEqual(repeat.ciphertext, message.ciphertext);
});

test("the recipient can reply and all supported lifetimes preserve Unicode exactly", async () => {
  const { alice, bob } = await conversation();
  const text = "\ufeff  Résultats publics? 🗳️ \n 同意します  ";
  for (const ttl of [1, 24, 168, 720] as const) {
    const reply = await encryptMessage(bob, contact(alice), ttl, text);
    assert.equal(reply.ttlHours, ttl);
    assert.equal(await decryptMessage(alice, contact(bob), reply), text);
    assert.equal(await decryptMessage(bob, contact(alice), reply), text);
  }
});

test("changes to authenticated context or encrypted bytes prevent delivery", async () => {
  const { alice, bob, message } = await conversation();
  const changed = (value: string) => (value.startsWith("A") ? "B" : "A") + value.slice(1);
  const changes: Partial<Envelope>[] = [
    { ttlHours: 1 }, { clientId: crypto.randomUUID() },
    { senderKeyId: bob.keyId }, { recipientKeyId: alice.keyId },
    { iv: changed(message.iv) }, { ciphertext: changed(message.ciphertext) },
    { senderId: bob.userId, senderKeyId: bob.keyId, recipientId: alice.userId, recipientKeyId: alice.keyId }
  ];
  for (const change of changes) {
    await assert.rejects(decryptMessage(bob, contact(alice), { ...message, ...change }));
  }
  const renamed = { ...contact(alice), userId: "carol" };
  await assert.rejects(decryptMessage(bob, renamed, { ...message, senderId: renamed.userId }));
});

test("foreign accounts, a changed device or mismatched public material cannot open an envelope", async () => {
  const { alice, bob, message } = await conversation();
  const replacement = await generateDevice("bob");
  const carol = await generateDevice("carol");
  await assert.rejects(decryptMessage(replacement, contact(alice), message));
  await assert.rejects(decryptMessage(carol, contact(alice), message));
  await assert.rejects(decryptMessage(bob, { ...contact(alice), publicKey: carol.publicKey }, message));
  await assert.rejects(encryptMessage(alice, { ...contact(bob), keyId: carol.keyId }, 1, "stop"));
  await assert.rejects(encryptMessage(alice, contact(alice), 1, "stop"));
});

test("reject unsupported timers, malformed text and non-canonical or oversized payloads", async () => {
  const { alice, bob, message } = await conversation();
  const max = "中".repeat(2000);
  const full = await encryptMessage(alice, contact(bob), 24, max);
  assert.equal(await decryptMessage(bob, contact(alice), full), max);
  for (const text of ["", " \t", max + "x", "\ud800"]) {
    await assert.rejects(encryptMessage(alice, contact(bob), 24, text));
  }
  await assert.rejects(encryptMessage(alice, contact(bob), 72 as TtlHours, "stop"));
  await assert.rejects(decryptMessage(bob, contact(alice), { ...message, iv: message.iv + "=" }));
  for (const ciphertext of ["", message.ciphertext + "=", "A".repeat(10689)]) {
    await assert.rejects(decryptMessage(bob, contact(alice), { ...message, ciphertext }));
  }
});
