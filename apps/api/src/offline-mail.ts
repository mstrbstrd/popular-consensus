import { prisma, type OfflineMessage, type Prisma } from "@pc/db";
import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import { config } from "./config";
import { contactable, person, withInboxLock } from "./inbox-contacts";
import { checkRoster, consume, lockMail, roster, targets, unlinked } from "./offline-devices";
import { digest, type retentionInput, type disableInput, type deleteInput, type messageInput } from "./offline-wire";
import { requireState } from "./question-review";

type Tx = Prisma.TransactionClient;
export const deviceFields = { version: true, publicKey: true, keyId: true, retentionHours: true } as const;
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

const involving = (id: string) => ({ OR: [{ senderId: id }, { recipientId: id }] });

export async function clearPair(tx: Tx, a: string, b: string) {
  await lockMail(tx, a);
  return tx.offlineMessage.deleteMany({ where: {
    OR: [{ senderId: a, recipientId: b }, { senderId: b, recipientId: a }]
  } });
}

export async function revoke(tx: Tx, userId: string, expectedKeyId?: string | null, expectedDeviceIds?: string[]) {
  const device = await tx.offlineDevice.findUnique({ where: { userId } });
  if (!device) return;
  requireState(device.keyId === expectedKeyId, 409, changed);
  await checkRoster(tx, userId, expectedDeviceIds);
  await lockMail(tx, userId);
  // Both sender and recipient foreign keys cascade to the shared envelope.
  await tx.offlineDevice.delete({ where: { userId } });
}

export function disable({ actor: userId, keyId, expectedDeviceIds }: z.infer<typeof disableInput>) {
  return withInboxLock([userId], async tx => {
    await revoke(tx, userId, keyId, expectedDeviceIds);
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

function header(row: OfflineMessage, me: Contact, peer: Contact) {
  const [sender, recipient] = me.id === row.senderId ? [me.offline!, peer.offline!] : [peer.offline!, me.offline!];
  return {
    clientId: row.clientId, senderId: row.senderId, recipientId: row.recipientId, ttlHours: row.ttlHours,
    senderKeyId: sender.keyId, recipientKeyId: recipient.keyId, createdAt: row.createdAt, expiresAt: row.expiresAt,
    ...(row.senderDeviceId && { senderDeviceId: row.senderDeviceId })
  };
}

const parcelFields = { deviceId: true, prekeyId: true, iv: true, ephemeral: true, ciphertext: true, signature: true } as const;
type Delivery = OfflineMessage & { parcels?: Prisma.OfflineParcelGetPayload<{ select: typeof parcelFields }>[] };
function presented(row: Delivery, me: Contact, peer: Contact) {
  const [sender, recipient] = me.id === row.senderId ? [me.offline!, peer.offline!] : [peer.offline!, me.offline!];
  const base = { ...header(row, me, peer), senderPublicKey: sender.publicKey, recipientPublicKey: recipient.publicKey, peer };
  if (!row.senderDeviceId) return { ...base, iv: row.iv, ciphertext: row.ciphertext };
  return {
    ...base, parcel: row.parcels![0],
    signer: { deviceId: row.senderDeviceId, deviceKey: row.senderDeviceKey, certificate: row.senderCertificate }
  };
}

// A single snapshot keeps the device roster, remaining secret identifiers,
// active parcels and current sender / recipient key material in agreement.
export function mailbox(userId: string, peerId?: string, deviceId?: string) {
  return prisma.$transaction(async tx => {
    const user = await tx.userAccount.findUniqueOrThrow({
      where: { id: userId }, select: { ...contactFields, inboxSettings: { select: { allowMessages: true, blocked: true } } }
    });
    const allowed = user.inboxSettings?.allowMessages !== false;
    const v2 = user.offline?.version === 2;
    const devices = v2 ? await roster(tx, userId) : [];
    if (deviceId) requireState(devices.some(d => d.deviceId === deviceId), 409, unlinked);
    const backup = v2 ? await tx.offlineDevice.findUniqueOrThrow({
      where: { userId }, select: { backupIv: true, backupCipher: true }
    }) : null;
    const available = deviceId ? await tx.offlinePrekey.findMany({ where: { deviceId }, select: { prekeyId: true } }) : [];
    const rows = allowed && user.offline && (!v2 || deviceId) ? await tx.offlineMessage.findMany({
      where: {
        ...involving(userId), expiresAt: { gt: new Date() },
        ...(deviceId ? { parcels: { some: { deviceId } } } : { senderDeviceId: null })
      },
      include: { parcels: { where: { deviceId }, select: parcelFields } },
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
    const peer = peerId ? peers.get(peerId) ?? null : null;
    const destinations = deviceId && peer?.offline?.version === 2 ? await targets(tx, userId, peer.id) : null;
    const serverTime = new Date();
    const messages = rows.flatMap(row => {
      const contact = peers.get(other(row));
      return contact && row.expiresAt > serverTime ? [presented(row, user, contact)] : [];
    });
    return {
      userId, device: user.offline, devices, peer, messages, serverTime, timersMs: timersMs(),
      backup: backup && { iv: backup.backupIv, ciphertext: backup.backupCipher },
      availablePrekeyIds: available.map(k => k.prekeyId), targets: destinations
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function send({ actor, ...packet }: z.infer<typeof messageInput>) {
  const { senderId, senderKeyId, recipientId, recipientKeyId, clientId, ttlHours } = packet;
  const v2 = "parcels" in packet;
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
    requireState(sender.offline?.keyId === senderKeyId && recipient.offline?.keyId === recipientKeyId &&
      sender.offline.version === (v2 ? 2 : 1) && recipient.offline.version === sender.offline.version, 409, changed);

    const packetDigest = v2 ? digest(JSON.stringify(packet)) : null;
    const previous = await tx.offlineMessage.findUnique({ where: { clientId } });
    if (previous) {
      requireState(previous.expiresAt > new Date() && previous.senderId === senderId && previous.recipientId === recipientId &&
        previous.ttlHours === ttlHours && previous.packetDigest === packetDigest &&
        (v2 || (previous.iv === packet.iv && previous.ciphertext === packet.ciphertext)), 409, conflict);
      if (v2) requireState(await tx.offlineEndpoint.findFirst({
        where: { userId: actor, deviceId: packet.senderDeviceId }
      }), 409, unlinked);
      return { message: v2 ? header(previous, sender, recipient) : presented(previous, sender, recipient) };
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
    const receipt = await tx.offlineReceipt.createMany({
      data: [{ digest: digest(clientId), expiresAt: new Date(+createdAt + clocks[720]) }], skipDuplicates: true
    });
    requireState(receipt.count === 1, 409, conflict);
    await tx.inboxSettings.upsert({ where: { userId: senderId }, update: window, create: { userId: senderId, ...window } });
    const common = { clientId, senderId, recipientId, ttlHours, createdAt, expiresAt };
    if (v2) {
      const signer = await consume(tx, packet);
      const row = await tx.offlineMessage.create({ data: {
        ...common, iv: "", ciphertext: "", senderDeviceId: signer.deviceId, senderDeviceKey: signer.deviceKey,
        senderCertificate: signer.certificate, packetDigest, parcels: { createMany: { data: packet.parcels } }
      } });
      return { message: header(row, sender, recipient) };
    }
    const row = await tx.offlineMessage.create({ data: { ...common, iv: packet.iv, ciphertext: packet.ciphertext } });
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
