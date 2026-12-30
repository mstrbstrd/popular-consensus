import type { OfflineDevice, Prisma } from "@pc/db";
import type { z } from "zod";
import { withInboxLock } from "./inbox-contacts";
import {
  checkIdentity, checkPacket, checkPrekeys, digest, type Certificate, type Packet, type Prekey,
  type enableInput, type linkInput, type prekeysInput, type revokeInput
} from "./offline-wire";
import { requireState } from "./question-review";

type Tx = Prisma.TransactionClient;
type Registration = Certificate & { prekeys: Prekey[] };
const certificate = { deviceId: true, deviceKey: true, certificate: true } as const;
const changed = "The offline key changed. Refresh your inbox before continuing.";
const stale = "Device list or prekeys changed. Refresh before sending.";
export const unlinked = "This device is no longer linked. Refresh your inbox.";

export async function roster(tx: Tx, userId: string) {
  const devices = await tx.offlineEndpoint.findMany({
    where: { userId }, orderBy: [{ createdAt: "asc" }, { deviceId: "asc" }],
    select: { ...certificate, createdAt: true, _count: { select: { prekeys: true } } }
  });
  return devices.map(({ _count, ...device }) => ({ ...device, remaining: _count.prekeys }));
}

export async function checkRoster(tx: Tx, userId: string, expected?: string[]) {
  if (!expected) return;
  const current = await roster(tx, userId);
  requireState(expected.length === current.length && current.every(d => expected.includes(d.deviceId)),
    409, "The linked devices changed. Refresh before continuing.");
}

// Claim once, globally. Keep a detached digest even after pruning an endpoint
// or spending a key so a previously signed upload cannot put it back in use.
const claimId = (id: string) => digest("pc-offline-key-2:" + id);
async function claim(tx: Tx, ids: string[]) {
  const data = ids.map(id => ({ digest: claimId(id) })).sort((a, b) => a.digest.localeCompare(b.digest));
  const inserted = await tx.offlineKeyClaim.createMany({ data, skipDuplicates: true });
  requireState(inserted.count === ids.length, 409, "This key was already registered. Create fresh keys.");
}

async function enroll(tx: Tx, owner: OfflineDevice, registration: Registration, initial = false) {
  const { prekeys, ...device } = registration;
  checkIdentity(owner, device);
  checkPrekeys(owner, device, prekeys);
  await claim(tx, [...(initial ? [owner.keyId] : []), device.deviceId, ...prekeys.map(k => k.prekeyId)]);
  await tx.offlineEndpoint.create({ data: { ...device, userId: owner.userId,
    prekeys: { createMany: { data: prekeys } }
  } });
}

export function enable(input: z.infer<typeof enableInput>) {
  const { actor: userId, keyId, publicKey, retentionHours } = input;
  const identity = { userId, keyId, publicKey };
  const v2 = "registration" in input;
  checkIdentity(identity);
  return withInboxLock([userId], async tx => {
    const user = await tx.userAccount.findFirst({
      where: { id: userId, authControllers: { some: {} } },
      select: { inboxSettings: { select: { allowMessages: true } } }
    });
    requireState(user && user.inboxSettings?.allowMessages !== false, 403, "Allow messages before enabling offline delivery.");
    const data = { ...identity, retentionHours, ...(v2 ? {
      version: 2, backupIv: input.backup.iv, backupCipher: input.backup.ciphertext
    } : {}) };
    const created = await tx.offlineDevice.createMany({ data: [data], skipDuplicates: true });
    const owner = await tx.offlineDevice.findUnique({ where: { userId } });
    requireState(owner?.keyId === keyId && owner.retentionHours === retentionHours && owner.version === (v2 ? 2 : 1), 409, changed);
    if (v2) {
      if (created.count) await enroll(tx, owner, input.registration, true);
      else {
        checkIdentity(owner, input.registration);
        checkPrekeys(owner, input.registration, input.registration.prekeys);
        const registered = await tx.offlineEndpoint.findFirst({ where: { userId, deviceId: input.registration.deviceId } });
        requireState(registered && owner.backupIv === input.backup.iv && owner.backupCipher === input.backup.ciphertext, 409, changed);
      }
    } else {
      // A disabled V2 recovery identity cannot return as a legacy mailbox.
      requireState(!await tx.offlineKeyClaim.findUnique({ where: { digest: claimId(keyId) } }), 409, changed);
    }
    return { ok: true };
  });
}

async function current(tx: Tx, userId: string, expected: string) {
  const owner = await tx.offlineDevice.findUnique({ where: { userId } });
  requireState(owner?.version === 2 && owner.keyId === expected, 409, changed);
  return owner;
}

// Opposite endpoints may revoke or shorten at the same time. Cascading
// deletes otherwise visit sent / received rows in opposite orders.
export async function lockMail(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT "clientId" FROM "OfflineMessage"
    WHERE "senderId" = ${userId} OR "recipientId" = ${userId}
    ORDER BY "clientId" FOR UPDATE`;
}

async function retire(tx: Tx, userId: string, deviceIds: string[]) {
  await lockMail(tx, userId);
  await tx.offlineEndpoint.deleteMany({ where: { userId, deviceId: { in: deviceIds } } });
  // A surviving peer may still read its own parcel with the original signed
  // certificate. Drop an orphaned message as soon as the last copy is gone.
  await tx.offlineMessage.deleteMany({ where: {
    OR: [{ senderId: userId }, { recipientId: userId }], senderDeviceId: { not: null }, parcels: { none: {} }
  } });
}

export function link(input: z.infer<typeof linkInput>) {
  const { actor, keyId, registration, replace, expectedDeviceIds } = input;
  return withInboxLock([actor], async tx => {
    const owner = await current(tx, actor, keyId);
    const devices = await roster(tx, actor);
    await checkRoster(tx, actor, expectedDeviceIds);
    requireState(replace || devices.length < 5, 409, "Remove a device before linking more than five.");
    // Enroll first. Replaying an earlier link can never replace current keys.
    await enroll(tx, owner, registration);
    if (replace) await retire(tx, actor, devices.map(d => d.deviceId));
    return { ok: true };
  });
}

export function unlink({ actor, keyId, deviceId }: z.infer<typeof revokeInput>) {
  return withInboxLock([actor], async tx => {
    await current(tx, actor, keyId);
    const devices = await roster(tx, actor);
    requireState(devices.some(d => d.deviceId === deviceId), 409, unlinked);
    requireState(devices.length > 1, 409, "Link another device or turn off offline messages.");
    await retire(tx, actor, [deviceId]);
    return { ok: true };
  });
}

export function replenish({ actor, keyId, deviceId, prekeys }: z.infer<typeof prekeysInput>) {
  return withInboxLock([actor], async tx => {
    const owner = await current(tx, actor, keyId);
    const device = (await roster(tx, actor)).find(d => d.deviceId === deviceId);
    requireState(device, 409, unlinked);
    requireState(device.remaining + prekeys.length <= 64, 409, "Refresh the number of available prekeys.");
    checkPrekeys(owner, device, prekeys);
    await claim(tx, prekeys.map(k => k.prekeyId));
    await tx.offlinePrekey.createMany({ data: prekeys.map(k => ({ deviceId, ...k })) });
    return { ok: true };
  });
}

// Selecting a destination alone never burns a key. The send transaction
// checks this exact snapshot again under locks on both accounts.
export async function targets(tx: Tx, senderId: string, recipientId: string) {
  const endpoints = await tx.offlineEndpoint.findMany({
    where: { userId: { in: [senderId, recipientId] } }, orderBy: { deviceId: "asc" },
    select: { ...certificate, userId: true, prekeys: {
      select: { prekeyId: true, prekey: true, proof: true },
      orderBy: [{ createdAt: "asc" }, { prekeyId: "asc" }], take: 1
    } }
  });
  if (endpoints.some(d => !d.prekeys.length)) return null;
  const forUser = (id: string) => endpoints.filter(d => d.userId === id)
    .map(({ userId, prekeys, ...device }) => ({ ...device, ...prekeys[0] }));
  const sender = forUser(senderId), recipient = forUser(recipientId);
  return sender.length && recipient.length ? { sender, recipient } : null;
}

export async function consume(tx: Tx, packet: Packet) {
  const available = await targets(tx, packet.senderId, packet.recipientId);
  requireState(available, 409, stale);
  const signer = available.sender.find(d => d.deviceId === packet.senderDeviceId);
  requireState(signer, 409, unlinked);
  const all = [...available.sender, ...available.recipient];
  requireState(all.length === packet.parcels.length && all.every(d =>
    packet.parcels.some(p => p.deviceId === d.deviceId && p.prekeyId === d.prekeyId)), 409, stale);
  checkPacket(packet, signer);
  const spent = await tx.offlinePrekey.deleteMany({ where: { prekeyId: { in: all.map(d => d.prekeyId) } } });
  requireState(spent.count === all.length, 409, stale);
  return signer;
}
