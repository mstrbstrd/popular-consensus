import { inbox, InboxError, type OfflineKey, type OfflineMailbox } from "../../src/inbox";
import * as legacy from "../../src/offline-crypto";
import * as mail from "../../src/mail-crypto";
import type { Delivery, Header, Identity, RosterEntry, Targets } from "../../src/mail-v2";

export type LocalDevice = legacy.Device | mail.MailDevice;
export type Snapshot = { box: OfflineMailbox; device: LocalDevice | null; now: () => number };
export const matches = (device: mail.MailDevice, entries: RosterEntry[]) =>
  entries.some(entry => entry.deviceId === device.deviceId && entry.deviceKey === device.deviceKey
    && entry.certificate === device.certificate);

const changed = () => new InboxError(409, "Your devices changed. Refresh your inbox before continuing.");
function session(actor: string) {
  if (window.localStorage.getItem("pc.activeUserId") !== actor) throw changed();
}

// Enrollment, top-up and cleanup must agree about which local keys the server
// accepted. Re-check the authenticated roster inside the cross-tab lock.
export function withDeviceLock<T>(actor: string, work: () => Promise<T>) {
  const start = () => { session(actor); return work(); };
  return navigator.locks ? navigator.locks.request("pc-offline:" + actor, start) : start();
}

export async function readMail(actor: string, deviceId?: string, peerId?: string, signal?: AbortSignal) {
  session(actor);
  const query = new URLSearchParams({ userId: actor });
  if (deviceId) query.set("deviceId", deviceId);
  if (peerId) query.set("peerId", peerId);
  const wall = Date.now(), start = performance.now();
  const box = await inbox<OfflineMailbox>("/offline?" + query, undefined, signal);
  session(actor);
  const server = Date.parse(box.serverTime);
  if (box.userId !== actor || (box.peer && box.peer.id !== peerId) || !Number.isFinite(server)) throw changed();
  // Count time asleep and ignore wall clock rollback.
  return { box, now: () => server + Math.max(Date.now() - wall, performance.now() - start) };
}

export function visibleUntil(box: OfflineMailbox, message: OfflineMailbox["messages"][number]) {
  return Math.min(Date.parse(message.expiresAt), Date.parse(message.createdAt) + box.timersMs[message.ttlHours]);
}

// A pending timer outlives the conversation. It holds only public identifiers,
// never text. On reload syncLocal also drops keys for messages no longer present.
const timers = new Map<string, number>();
export async function discardLocal(device: mail.MailDevice, clientId: string) {
  const key = device.deviceId + clientId;
  window.clearTimeout(timers.get(key));
  timers.delete(key);
  await mail.discardMessage(device, clientId);
}

async function synchronize(device: mail.MailDevice, { box, now }: Awaited<ReturnType<typeof readMail>>) {
  const deliveries = box.messages.filter((m): m is typeof m & Delivery =>
    "parcel" in m && m.parcel.deviceId === device.deviceId && visibleUntil(box, m) > now());
  await mail.syncLocal(device, deliveries, box.availablePrekeyIds, box.serverTime);
  for (const message of deliveries) {
    const clientId = message.clientId, deadline = visibleUntil(box, message);
    const id = device.deviceId + clientId;
    const expire = () => {
      window.clearTimeout(timers.get(id));
      const remaining = deadline - now();
      if (remaining <= 0) void discardLocal(device, clientId).catch(() => undefined);
      else timers.set(id, window.setTimeout(expire, Math.min(remaining, 2147483647)));
    };
    expire();
  }
}

export async function snapshot(actor: string, registration: Pick<OfflineKey, "keyId" | "publicKey" | "version"> | null, peerId?: string,
  signal?: AbortSignal, background = false): Promise<Snapshot | null> {
  if (registration?.version === 1) {
    if (background) return null;
    const local = await legacy.loadDevice(actor).catch(() => null);
    const data = await readMail(actor, undefined, peerId, signal);
    if (data.box.device?.keyId !== registration.keyId || data.box.device.version !== 1) throw changed();
    return { ...data, device: local?.keyId === registration.keyId && local.publicKey === registration.publicKey ? local : null };
  }
  return withDeviceLock(actor, async () => {
    signal?.throwIfAborted();
    const local = await mail.loadDevice(actor);
    if (background && !local) return null;
    let data;
    try { data = await readMail(actor, local?.deviceId, peerId, signal); }
    catch (e) {
      if (!local || !(e instanceof InboxError) || e.status !== 409) throw e;
      data = await readMail(actor, undefined, peerId, signal);
      if (matches(local, data.box.devices)) throw e;
    }
    signal?.throwIfAborted();
    const { box } = data;
    const linked = local && matches(local, box.devices) && local.keyId === box.device?.keyId &&
      local.publicKey === box.device.publicKey;
    if (local && !linked) await mail.forgetDevice(actor, local.deviceId);
    if (box.device?.keyId !== registration?.keyId || box.device?.version !== registration?.version) throw changed();
    if (!local || !linked) return { ...data, device: null };
    await synchronize(local, data);
    if (box.availablePrekeyIds.length < 12) {
      const prekeys = await mail.replenish(local, 32);
      signal?.throwIfAborted();
      await inbox("/offline/prekeys", { actor, keyId: local.keyId, deviceId: local.deviceId, prekeys });
      data = await readMail(actor, local.deviceId, peerId, signal);
      if (data.box.device?.keyId !== local.keyId || !matches(local, data.box.devices)) throw changed();
      await synchronize(local, data);
    }
    return { ...data, device: local };
  });
}

export async function sendMail(device: mail.MailDevice, peer: Identity, targets: Targets,
  ttl: Header["ttlHours"], text: string) {
  const actor = device.userId;
  const post = async (batch: Targets) => {
    session(actor);
    const packet = await mail.encryptMessage(device, peer, batch, ttl, text);
    session(actor);
    await inbox("/offline/messages", { actor, ...packet });
  };
  try { await post(targets); }
  catch (e) {
    // Only an explicit rejection authorizes a new packet. A network timeout
    // could mean an accepted message with a lost response.
    if (!(e instanceof InboxError) || e.status !== 409 ||
      e.message !== "Device list or prekeys changed. Refresh before sending.") throw e;
    const { box } = await readMail(actor, device.deviceId, peer.userId);
    if (!box.targets || box.device?.keyId !== device.keyId || !matches(device, box.devices) ||
      box.peer?.offline.keyId !== peer.keyId || box.peer.offline.publicKey !== peer.publicKey ||
      await mail.pinPeer(device, peer)) throw e;
    await post(box.targets);
  }
}
