import { createHash, ECDH } from "node:crypto";
import { prisma, type OfflineMessage, type Prisma } from "@pc/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { config } from "./config";
import { actor, contactable, person, personId, withInboxLock } from "./inbox-contacts";
import { requireState } from "./question-review";

type Tx = Prisma.TransactionClient;
const hours = z.literal([1, 24, 168, 720]);
export const keyId = z.string().regex(/^[a-f0-9]{64}$/);
const clientId = z.uuidv4().lowercase();
const base64url = (min: number, max: number) => z.string().min(min).max(max)
  .refine(value => Buffer.from(value, "base64url").toString("base64url") === value);
const deviceRequest = actor.extend({ keyId });
export const enableInput = deviceRequest.extend({ publicKey: base64url(87, 87), retentionHours: hours.default(24) });
export const retentionInput = deviceRequest.extend({ retentionHours: hours });
export const disableInput = deviceRequest;
export const deleteInput = deviceRequest.extend({ clientId: clientId.optional() });
export const messageInput = actor.extend({
  clientId, senderId: personId, recipientId: personId, senderKeyId: keyId, recipientKeyId: keyId,
  ttlHours: hours, iv: base64url(16, 16), ciphertext: base64url(23, 10_688)
});

export const deviceFields = { publicKey: true, keyId: true, retentionHours: true } as const;
export const contactFields = { ...person, offline: { select: deviceFields } };
type Contact = Prisma.UserAccountGetPayload<{ select: typeof contactFields }>;
const changed = "The offline key changed. Refresh your inbox before continuing.";
const unavailable = "This account is unavailable for offline messages.";
const conflict = "This delivery has already been used or expired.";
const capacity = 200;

function accelerated() {
  return config.devMode && config.demoMode && process.env.PC_CROWD_SANDBOX === "true" &&
    process.env.PC_OFFLINE_FAST_TIMERS === "true";
}
export function timersMs(): Record<number, number> {
  return accelerated() ? { 1: 8000, 24: 20000, 168: 40000, 720: 60000 }
    : { 1: 3600_000, 24: 86400_000, 168: 7 * 86400_000, 720: 30 * 86400_000 };
}

function validDevice(data: { publicKey: string; keyId: string }) {
  const bytes = Buffer.from(data.publicKey, "base64url");
  if (bytes[0] !== 4 || createHash("sha256").update(bytes).digest("hex") !== data.keyId) return false;
  try {
    const canonical = ECDH.convertKey(bytes, "prime256v1");
    return Buffer.isBuffer(canonical) && bytes.equals(canonical);
  } catch {
    return false;
  }
}

export function enable({ actor: userId, ...data }: z.infer<typeof enableInput>) {
  requireState(validDevice(data), 400, "Check the offline public key.");
  return withInboxLock([userId], async tx => {
    const user = await tx.userAccount.findFirst({
      where: { id: userId, authControllers: { some: {} } },
      select: { inboxSettings: { select: { allowMessages: true } } }
    });
    requireState(user && user.inboxSettings?.allowMessages !== false, 403, "Allow messages before enabling offline delivery.");
    // A repeated enable may acknowledge the same key, never replace or change it.
    const created = await tx.offlineDevice.createMany({ data: [{ userId, ...data }], skipDuplicates: true });
    if (!created.count) {
      const device = await tx.offlineDevice.findUnique({ where: { userId } });
      requireState(device?.keyId === data.keyId && device.retentionHours === data.retentionHours, 409, changed);
    }
    return { ok: true };
  });
}

const involving = (id: string) => ({ OR: [{ senderId: id }, { recipientId: id }] });

// Opposite endpoints may revoke or shorten at the same time. Cascading
// deletes otherwise visit sent / received rows in opposite orders.
async function lockMail(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT "clientId" FROM "OfflineMessage"
    WHERE "senderId" = ${userId} OR "recipientId" = ${userId}
    ORDER BY "clientId" FOR UPDATE`;
}
export async function clearPair(tx: Tx, a: string, b: string) {
  await lockMail(tx, a);
  return tx.offlineMessage.deleteMany({ where: {
    OR: [{ senderId: a, recipientId: b }, { senderId: b, recipientId: a }]
  } });
}

export async function revoke(tx: Tx, userId: string, expectedKeyId?: string | null) {
  const device = await tx.offlineDevice.findUnique({ where: { userId } });
  if (!device) return;
  requireState(device.keyId === expectedKeyId, 409, changed);
  await lockMail(tx, userId);
  // Both sender and recipient foreign keys cascade to the shared envelope.
  await tx.offlineDevice.delete({ where: { userId } });
}

export function disable({ actor: userId, keyId }: z.infer<typeof disableInput>) {
  return withInboxLock([userId], async tx => {
    await revoke(tx, userId, keyId);
    return { ok: true };
  });
}

export function remove({ actor: userId, keyId, clientId }: z.infer<typeof deleteInput>) {
  return withInboxLock([userId], async tx => {
    const device = await tx.offlineDevice.findUnique({ where: { userId } });
    requireState(device?.keyId === keyId, 409, changed);
    // Repeating deletion is safe and reveals no other conversation's IDs.
    if (!clientId) await lockMail(tx, userId);
    await tx.offlineMessage.deleteMany({ where: { ...involving(userId), clientId } });
    return { ok: true };
  });
}

export function setRetention({ actor: userId, keyId, retentionHours }: z.infer<typeof retentionInput>) {
  return withInboxLock([userId], async tx => {
    const device = await tx.offlineDevice.findUnique({ where: { userId } });
    requireState(device?.keyId === keyId, 409, changed);
    await tx.offlineDevice.update({ where: { userId }, data: { retentionHours } });
    if (retentionHours < device.retentionHours) {
      // Preserve the authenticated ttlHours. Clamp from original acceptance,
      // without extending an earlier deadline chosen by either participant.
      const ms = timersMs()[retentionHours];
      await lockMail(tx, userId);
      await tx.$executeRaw`UPDATE "OfflineMessage"
        SET "expiresAt" = LEAST("expiresAt", "createdAt" + ${ms} * INTERVAL '1 millisecond')
        WHERE "senderId" = ${userId} OR "recipientId" = ${userId}`;
      await tx.offlineMessage.deleteMany({ where: { ...involving(userId), expiresAt: { lte: new Date() } } });
    }
    return { ok: true };
  });
}

function presented(row: OfflineMessage, me: Contact, peer: Contact) {
  const [sender, recipient] = me.id === row.senderId ? [me.offline!, peer.offline!] : [peer.offline!, me.offline!];
  return {
    ...row, senderKeyId: sender.keyId, recipientKeyId: recipient.keyId, senderPublicKey: sender.publicKey,
    recipientPublicKey: recipient.publicKey, peer
  };
}

// Read all contacts and mail from one snapshot. A concurrent revoke / re-enable
// cannot attach a replacement key to ciphertext from a previous registration.
export function mailbox(userId: string, peerId?: string) {
  return prisma.$transaction(async tx => {
    const user = await tx.userAccount.findUniqueOrThrow({
      where: { id: userId }, select: { ...contactFields, inboxSettings: { select: { allowMessages: true, blocked: true } } }
    });
    const allowed = user.inboxSettings?.allowMessages !== false;
    const rows = allowed && user.offline ? await tx.offlineMessage.findMany({
      where: { ...involving(userId), expiresAt: { gt: new Date() } },
      orderBy: [{ createdAt: "asc" }, { clientId: "asc" }], take: capacity
    }) : [];
    const other = (m: OfflineMessage) => m.senderId === userId ? m.recipientId : m.senderId;
    const ids = new Set(rows.map(other));
    if (peerId) ids.add(peerId);
    const contacts = allowed && ids.size ? await tx.userAccount.findMany({
      where: {
        AND: [contactable(userId, user.inboxSettings?.blocked ?? []), { id: { in: [...ids] }, offline: { isNot: null } }]
      },
      select: contactFields
    }) : [];
    const peers = new Map(contacts.map(c => [c.id, c]));
    const serverTime = new Date();
    const messages = rows.flatMap(row => {
      const peer = peers.get(other(row));
      return peer && row.expiresAt > serverTime ? [presented(row, user, peer)] : [];
    });
    return { userId, device: user.offline, peer: peerId ? peers.get(peerId) ?? null : null, messages, serverTime, timersMs: timersMs() };
  }, { isolationLevel: "RepeatableRead" });
}

export function send({ actor, senderKeyId, recipientKeyId, ...envelope }: z.infer<typeof messageInput>) {
  const { senderId, recipientId, clientId, ttlHours } = envelope;
  requireState(actor === senderId && senderId !== recipientId, 403, unavailable);
  return withInboxLock([senderId, recipientId], async tx => {
    const sender = await tx.userAccount.findFirst({
      where: { id: senderId, authControllers: { some: {} } }, select: { ...contactFields, inboxSettings: true }
    });
    const prefs = sender?.inboxSettings;
    requireState(sender && prefs?.allowMessages !== false, 403, unavailable);
    const recipient = await tx.userAccount.findFirst({
      where: { AND: [contactable(senderId, prefs?.blocked ?? []), { id: recipientId }] }, select: contactFields
    });
    requireState(recipient, 403, unavailable);
    requireState(sender.offline?.keyId === senderKeyId && recipient.offline?.keyId === recipientKeyId, 409, changed);

    const previous = await tx.offlineMessage.findUnique({ where: { clientId } });
    if (previous) {
      requireState(previous.expiresAt > new Date() &&
        Object.entries(envelope).every(([k, v]) => previous[k as keyof OfflineMessage] === v), 409, conflict);
      return { message: presented(previous, sender, recipient) };
    }
    const createdAt = new Date();
    const window = prefs?.offlineWindow && +prefs.offlineWindow > +createdAt - 60_000
      ? { offlineWindow: prefs.offlineWindow, offlineCount: prefs.offlineCount + 1 }
      : { offlineWindow: createdAt, offlineCount: 1 };
    requireState(window.offlineCount <= 30, 429, "Please wait a minute before sending more messages.");
    for (const id of [senderId, recipientId]) {
      const count = await tx.offlineMessage.count({ where: { ...involving(id), expiresAt: { gt: createdAt } } });
      requireState(count < capacity, 429, "The offline inbox is full. Try again later.");
    }
    const clocks = timersMs();
    const limit = Math.min(ttlHours, sender.offline.retentionHours, recipient.offline.retentionHours);
    const expiresAt = new Date(+createdAt + clocks[limit]);
    const digest = createHash("sha256").update(clientId).digest("hex");
    const receipt = await tx.offlineReceipt.createMany({
      data: [{ digest, expiresAt: new Date(+createdAt + clocks[720]) }], skipDuplicates: true
    });
    requireState(receipt.count === 1, 409, conflict);
    await tx.inboxSettings.upsert({ where: { userId: senderId }, update: window, create: { userId: senderId, ...window } });
    const row = await tx.offlineMessage.create({ data: { ...envelope, createdAt, expiresAt } });
    return { message: presented(row, sender, recipient) };
  });
}

export async function purgeExpired() {
  const now = new Date();
  await Promise.all([
    prisma.$executeRaw`DELETE FROM "OfflineMessage" WHERE "clientId" IN
      (SELECT "clientId" FROM "OfflineMessage" WHERE "expiresAt" <= ${now} FOR UPDATE SKIP LOCKED)`,
    prisma.inboxSettings.updateMany({
      where: { offlineWindow: { lte: new Date(+now - 60_000) } },
      data: { offlineWindow: null, offlineCount: 0 }
    }),
    prisma.offlineReceipt.deleteMany({ where: { expiresAt: { lte: now } } })
  ]);
}

export function installExpiry(app: FastifyInstance) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let sweep: Promise<void> | undefined;
  const run = () => sweep ??= purgeExpired()
    .catch(() => app.log.error("Could not remove expired offline mail. Will retry."))
    .finally(() => { sweep = undefined; });
  app.addHook("onListen", async () => {
    timer = setInterval(run, accelerated() ? 1000 : 15_000);
    timer.unref();
    await run();
  });
  app.addHook("onClose", async () => { clearInterval(timer); await sweep; });
}
