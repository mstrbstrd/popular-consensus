import { setTimeout as pause } from "node:timers/promises";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decryptMessage, encryptMessage, generateDevice, type PublicDevice } from "../../apps/web/src/offline-crypto.ts";
import type { OfflineMailbox, OfflineLetter } from "../../apps/web/src/inbox.ts";
import { demoTimers, type DeliveryEvent } from "../../apps/web/src/feed-delivery.ts";
import { check, timeoutMs } from "./metrics.ts";

export type DeliveryNotice = { kind: "delivery" } & DeliveryEvent;

// Two isolated sessions use the same wire format and Web Crypto implementation
// as the inbox. No reads on Tom's behalf between going away and reconnecting.
export async function runDelivery(origin: string, signal: AbortSignal, notify: (event: DeliveryNotice) => Promise<void>) {
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "local-origin");
  const report = (stage: DeliveryEvent["stage"], ts = Date.now()) => notify({ kind: "delivery", stage, ts });
  const wait = (ms: number) => pause(ms, undefined, { signal });
  async function call(path: string, body?: object, token?: string) {
    const response = await fetch(origin + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), redirect: "error",
      headers: { ...(token && { authorization: "Bearer " + token }), ...(body && { "content-type": "application/json" }) },
      ...(body && { method: "POST", body: JSON.stringify(body) })
    });
    check(response.ok, "delivery-request");
    return response.json();
  }
  async function join(username: string, displayName: string) {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const { challengeId, message } = await call("/auth/wallet/challenge", {
      address: wallet.address, username, displayName, bio: "Fictional garden club member."
    });
    const { session, user } = await call("/auth/wallet/verify", {
      address: wallet.address, challengeId, signature: await wallet.signMessage({ message })
    });
    check(session?.token && user?.id, "delivery-session");
    const device = await generateDevice(user.id);
    const post = (path: string, data: object) => call("/inbox/offline/" + path, { actor: user.id, ...data }, session.token);
    const read = (): Promise<OfflineMailbox> => call("/inbox/offline", undefined, session.token);
    const lookup = async (name: string): Promise<PublicDevice> => {
      const { users } = await call("/inbox/people?q=" + name, undefined, session.token);
      const contact = users.find((item: { username: string }) => item.username === name);
      check(contact?.offline?.retentionHours === 168, "delivery-contact");
      return { userId: contact.id, keyId: contact.offline.keyId, publicKey: contact.offline.publicKey };
    };
    await post("enable", { keyId: device.keyId, publicKey: device.publicKey, retentionHours: 168 });
    return { device, post, read, lookup };
  }
  const [pia, tom] = await Promise.all([join("pia_moss", "Pia Moss"), join("tom_birch", "Tom Birch")]);
  const [recipient, sender] = await Promise.all([pia.lookup("tom_birch"), tom.lookup("pia_moss")]);
  check(recipient.keyId === tom.device.keyId && sender.keyId === pia.device.keyId, "delivery-directory");
  await report("paired");
  await wait(3000);
  await tom.post("retention", { keyId: tom.device.keyId, retentionHours: 24 });
  const box = await tom.read();
  check(box.device?.retentionHours === 24 && !box.messages.length &&
    box.timersMs[1] === demoTimers.short && box.timersMs[24] === demoTimers.capped, "delivery-timers");
  await report("away");

  async function leave(ttl: 1 | 168, text: string) {
    const envelope = await encryptMessage(pia.device, recipient, ttl, text);
    const { message }: { message: OfflineLetter } = await pia.post("messages", envelope);
    const start = Date.parse(message.createdAt), end = Date.parse(message.expiresAt);
    const stage = ttl === 1 ? "short" : "capped";
    check(message.clientId === envelope.clientId && message.ciphertext === envelope.ciphertext &&
      !JSON.stringify(message).includes(text) && end - start === demoTimers[stage], "delivery-duration");
    await report(stage, start);
    return end;
  }
  await wait(3000);
  const firstExpiry = await leave(1, "I’m by the nursery until lunch.");
  await wait(4000);
  // Pia still has the old seven-day preference. The server must enforce the
  // shorter limit even for a sender that hasn't refreshed its contact list.
  const second = "I left the seed list in the garden office.";
  const lastExpiry = await leave(168, second);
  check((await pia.read()).messages.length === 2, "delivery-queued");
  await wait(firstExpiry - Date.now() + 150);
  const left = await pia.read();
  check(left.messages.length === 1 && Date.parse(left.messages[0].expiresAt) === lastExpiry, "delivery-missed");
  await report("missed");
  await wait(3500);
  const returned = await tom.read();
  check(returned.messages.length === 1 && returned.messages[0].clientId === left.messages[0].clientId &&
    await decryptMessage(tom.device, sender, returned.messages[0]) === second, "delivery-open");
  await report("opened");
  await wait(lastExpiry - Date.now() + 150);
  const [sent, received] = await Promise.all([pia.read(), tom.read()]);
  check(!sent.messages.length && !received.messages.length, "delivery-expired");
  await report("cleared");
}
