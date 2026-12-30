import { setTimeout as pause } from "node:timers/promises";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createDevice, decryptMessage, encryptMessage, hasPrekey, restoreDevice, type MailDevice } from "../../apps/web/src/mail-crypto.ts";
import type { Identity, Header } from "../../apps/web/src/mail-v2.ts";
import type { OfflineMailbox, OfflineLetter } from "../../apps/web/src/inbox.ts";
import { demoTimers, type DeliveryEvent, type DeviceEvent } from "../../apps/web/src/feed-delivery.ts";
import { check, timeoutMs } from "./metrics.ts";

export type DeliveryNotice = ({ kind: "delivery" } & DeliveryEvent) | ({ kind: "device" } & DeviceEvent);

// Each browser has its own disposable signed session, signing key and one-time
// key pool. Only fixed stage names and observed times reach spectators.
export async function runDelivery(origin: string, signal: AbortSignal, notify: (event: DeliveryNotice) => Promise<void>) {
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "local-origin");
  const report = (stage: DeliveryEvent["stage"], ts = Date.now()) => notify({ kind: "delivery", stage, ts });
  const wait = (ms: number) => pause(ms, undefined, { signal });
  async function step(stage: DeviceEvent["stage"]) {
    await notify({ kind: "device", stage, ts: Date.now() });
    await wait(3500);
  }

  async function call(path: string, body?: object, token?: string, expected = 200) {
    const response = await fetch(origin + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), redirect: "error",
      headers: { ...(token && { authorization: "Bearer " + token }), ...(body && { "content-type": "application/json" }) },
      ...(body && { method: "POST", body: JSON.stringify(body) })
    });
    check(expected === 200 ? response.ok : response.status === expected, "delivery-request");
    return response.json();
  }

  async function join(username: string, displayName: string) {
    const wallet = privateKeyToAccount(generatePrivateKey());
    async function signIn(first = false) {
      const { challengeId, message } = await call("/auth/wallet/challenge", {
        address: wallet.address, ...(first && { username, displayName, bio: "Fictional garden club member." })
      });
      const { session, user } = await call("/auth/wallet/verify", {
        address: wallet.address, challengeId, signature: await wallet.signMessage({ message })
      });
      check(session?.token && user?.id, "delivery-session");
      const post = (path: string, data: object) => call("/inbox/offline/" + path, { actor: user.id, ...data }, session.token);
      const read = (deviceId?: string, peerId?: string, expected = 200): Promise<OfflineMailbox> => {
        const params = new URLSearchParams({ ...(deviceId && { deviceId }), ...(peerId && { peerId }) });
        return call("/inbox/offline?" + params, undefined, session.token, expected);
      };
      return { userId: String(user.id), post, read };
    }
    const session = await signIn(true);
    const { device, registration, identity, code, backup } = await createDevice(session.userId);
    await session.post("enable", { keyId: identity.keyId, publicKey: identity.publicKey, retentionHours: 168, backup, registration });
    return { device, identity, code, session, signIn };
  }
  type Session = Awaited<ReturnType<typeof join>>["session"];
  function endpoint(session: Session, device: MailDevice) {
    const read = (peer?: Identity) => session.read(device.deviceId, peer?.userId);
    async function send(peer: Identity, ttl: Header["ttlHours"], text: string) {
      const box = await read(peer);
      check(box.targets && box.peer?.offline?.keyId === peer.keyId, "delivery-targets");
      const packet = await encryptMessage(device, peer, box.targets, ttl, text);
      check(!JSON.stringify(packet).includes(text), "encrypted-only");
      const { message } = await session.post("messages", packet);
      check(message.clientId === packet.clientId, "delivery-id");
      return { packet, start: Date.parse(message.createdAt), end: Date.parse(message.expiresAt) };
    }
    async function open(peer: Identity, message: OfflineLetter, text: string) {
      check("parcel" in message && message.parcel.deviceId === device.deviceId, "delivery-destination");
      const key = message.parcel.prekeyId;
      check(await hasPrekey(device, key), "missing-one-time-key");
      check(await decryptMessage(device, peer, message) === text, "delivery-open");
      check(!await hasPrekey(device, key), "key-not-retired");
    }
    return { read, send, open };
  }
  const [pia, tom] = await Promise.all([join("pia_moss", "Pia Moss"), join("tom_birch", "Tom Birch")]);
  const sender = endpoint(pia.session, pia.device), laptop = endpoint(tom.session, tom.device);
  const initial = await laptop.read(pia.identity);
  check(initial.device?.keyId === tom.identity.keyId && initial.devices.length === 1 &&
    initial.backup && !JSON.stringify(initial).includes(tom.code), "recovery-backup");
  await step("registered");
  const phoneSession = await tom.signIn();
  const phoneKeys = await restoreDevice(tom.identity, initial.backup, tom.code);
  const keyId = tom.identity.keyId;
  await phoneSession.post("link", { keyId, registration: phoneKeys.registration, replace: false });
  const phone = endpoint(phoneSession, phoneKeys.device);
  const linked = await phone.read();
  check(linked.devices.length === 2 && linked.device?.keyId === keyId && !linked.messages.length, "link-device");
  await step("linked");

  const note = "The new planting map is ready.";
  const original = await sender.send(tom.identity, 168, note);
  const [a, b, sent] = await Promise.all([laptop.read(), phone.read(), sender.read()]);
  const copies = [a, b, sent].map(box => box.messages[0]);
  check(copies.every(m => m?.clientId === original.packet.clientId && "parcel" in m) &&
    new Set(original.packet.parcels.map(p => p.ciphertext)).size === 3 &&
    new Set(original.packet.parcels.map(p => p.ephemeral)).size === 3 &&
    new Set(original.packet.parcels.map(p => p.prekeyId)).size === 3, "device-fanout");
  await step("distributed");
  await Promise.all([laptop.open(pia.identity, copies[0], note), phone.open(pia.identity, copies[1], note),
    sender.open(tom.identity, copies[2], note)]);
  await step("retired");

  await phoneSession.post("revoke", { keyId, deviceId: tom.device.deviceId });
  await tom.session.read(tom.device.deviceId, undefined, 409);
  const survivor = await phone.read();
  check(survivor.devices.length === 1 && survivor.messages[0]?.clientId === original.packet.clientId, "revoke-laptop");
  await step("revoked");
  const replacement = await tom.signIn();
  const recovery = await replacement.read();
  check(recovery.backup && recovery.device?.keyId === keyId, "backup-unavailable");
  const wrong = await restoreDevice(tom.identity, recovery.backup, pia.code).then(() => false, () => true);
  check(wrong && (await phone.read()).devices.length === 1, "wrong-recovery-code");
  await step("refused");

  const fresh = await restoreDevice(tom.identity, recovery.backup, tom.code);
  await replacement.post("link", { keyId, registration: fresh.registration, replace: true,
    expectedDeviceIds: [phoneKeys.device.deviceId] });
  const restored = endpoint(replacement, fresh.device);
  const after = await restored.read();
  await phoneSession.read(phoneKeys.device.deviceId, undefined, 409);
  check(after.device?.keyId === keyId && after.devices.length === 1 && !after.messages.length &&
    "parcel" in copies[1] && !await hasPrekey(fresh.device, copies[1].parcel.prekeyId) &&
    await decryptMessage(fresh.device, pia.identity, copies[1]).then(() => false, () => true), "recovery-history");
  await step("recovered");

  const reply = "The garden office has a spare copy.";
  const resumed = await sender.send(tom.identity, 168, reply);
  const latest = await restored.read();
  check(latest.messages.length === 1 && latest.messages[0].clientId === resumed.packet.clientId &&
    resumed.packet.parcels.length === 2 && resumed.packet.parcels.every(p =>
      p.deviceId === fresh.device.deviceId || p.deviceId === pia.device.deviceId), "fresh-only");
  await restored.open(pia.identity, latest.messages[0], reply);
  await sender.open(tom.identity, (await sender.read()).messages.at(-1)!, reply);
  await step("resumed");

  // Reuse the surviving devices for the disappearing message trial. No reads on
  // Tom's behalf from the point he goes away until he returns.
  await pia.session.post("delete", { keyId: pia.identity.keyId });
  const prior = await sender.read(tom.identity);
  check(!prior.messages.length && prior.device?.retentionHours === 168 && prior.peer?.offline.retentionHours === 168, "delivery-reset");
  await report("paired");
  await wait(3000);
  await replacement.post("retention", { keyId, retentionHours: 24 });
  const box = await restored.read();
  check(box.device?.retentionHours === 24 && !box.messages.length &&
    box.timersMs[1] === demoTimers.short && box.timersMs[24] === demoTimers.capped, "delivery-timers");
  await report("away");
  await wait(3000);
  const first = await sender.send(tom.identity, 1, "I’m by the nursery until lunch.");
  check(first.end - first.start === demoTimers.short, "short-timer");
  await report("short", first.start);
  await wait(4000);
  const second = "I left the seed list in the garden office.";
  const last = await sender.send(tom.identity, prior.peer.offline.retentionHours, second);
  check(last.end - last.start === demoTimers.capped && (await sender.read()).messages.length === 2, "capped-timer");
  await report("capped", last.start);
  await wait(first.end - Date.now() + 150);
  const left = await sender.read();
  check(left.messages.length === 1 && Date.parse(left.messages[0].expiresAt) === last.end, "delivery-missed");
  await report("missed");
  await wait(3500);
  const returned = await restored.read();
  check(returned.messages.length === 1 && returned.messages[0].clientId === left.messages[0].clientId, "delivery-return");
  await restored.open(pia.identity, returned.messages[0], second);
  await report("opened");
  await wait(last.end - Date.now() + 150);
  check(!(await sender.read()).messages.length && !(await restored.read()).messages.length, "delivery-expired");
  await report("cleared");
}
