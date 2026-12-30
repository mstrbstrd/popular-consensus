import { createHash, createPublicKey, ECDH, verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import { actor, personId } from "./inbox-contacts";
import { requireState } from "./question-review";

// Mirror the signed wire format in apps/web/src/mail-v2.ts. Canonical lengths
// are measured on decoded bytes. Every request, including nested data, is strict.
const hours = z.literal([1, 24, 168, 720]);
export const keyId = z.string().regex(/^[a-f0-9]{64}$/);
const clientId = z.uuidv4().lowercase();
const binary = (min: number, max = min) => z.string().min(Math.ceil(min * 4 / 3)).max(Math.ceil(max * 4 / 3))
  .refine(value => Buffer.from(value, "base64url").toString("base64url") === value);
const point = binary(65), signature = binary(64), iv = binary(12), ciphertext = binary(17, 8016);
const prekey = z.object({ prekeyId: keyId, prekey: point, proof: signature }).strict();
const prekeys = z.array(prekey).min(1).max(64);
const registration = z.object({ deviceId: keyId, deviceKey: point, certificate: signature, prekeys }).strict();
const backup = z.object({ iv, ciphertext: binary(100, 512) }).strict();
const account = actor.extend({ keyId });
const enable = account.extend({ publicKey: point, retentionHours: hours.default(24) });
export const expectedDeviceIds = z.array(keyId).max(5).optional();
export const enableInput = z.union([enable, enable.extend({ backup, registration })]);
export const linkInput = account.extend({ registration, replace: z.boolean(), expectedDeviceIds });
export const revokeInput = account.extend({ deviceId: keyId });
export const prekeysInput = revokeInput.extend({ prekeys });
export const retentionInput = account.extend({ retentionHours: hours });
export const disableInput = account.extend({ expectedDeviceIds });
export const deleteInput = account.extend({ clientId: clientId.optional() });
const common = actor.extend({
  clientId, senderId: personId, recipientId: personId, senderKeyId: keyId, recipientKeyId: keyId, ttlHours: hours
});
const parcel = z.object({ deviceId: keyId, prekeyId: keyId, ephemeral: point, iv, ciphertext, signature }).strict();
const packet = common.extend({ senderDeviceId: keyId, parcels: z.array(parcel).min(2).max(10) });
export const messageInput = z.union([common.extend({ iv, ciphertext }), packet]);

type Owner = { userId: string; keyId: string; publicKey: string };
export type Certificate = Omit<z.infer<typeof registration>, "prekeys">;
export type Prekey = z.infer<typeof prekey>;
export type Packet = Omit<z.infer<typeof packet>, "actor">;
export const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

function publicKey(text: string, expectedId?: string) {
  const bytes = Buffer.from(text, "base64url");
  requireState(bytes[0] === 4 && (!expectedId || digest(bytes) === expectedId), 400, "Check the offline public key.");
  try {
    const canonical = ECDH.convertKey(bytes, "prime256v1");
    if (Buffer.isBuffer(canonical) && bytes.equals(canonical)) {
      return createPublicKey({ format: "jwk", key: {
        kty: "EC", crv: "P-256", x: bytes.subarray(1, 33).toString("base64url"), y: bytes.subarray(33).toString("base64url")
      } });
    }
  } catch { /* Invalid point. Do not forward the provider error. */ }
  requireState(false, 400, "Check the offline public key.");
}

function checkProof(key: KeyObject, fields: (string | number)[], proof: string) {
  const ok = verify("sha256", Buffer.from(JSON.stringify(fields)), {
    key, dsaEncoding: "ieee-p1363"
  }, Buffer.from(proof, "base64url"));
  requireState(ok, 400, "Check the offline signature.");
}

export function checkIdentity(owner: Owner, device?: Certificate) {
  const identity = publicKey(owner.publicKey, owner.keyId);
  if (!device) return;
  requireState(device.deviceId !== owner.keyId, 400, "Use distinct device and account keys.");
  checkProof(identity, ["pc-cert-2", owner.userId, owner.keyId, device.deviceId, device.deviceKey], device.certificate);
}

export function checkPrekeys(owner: Owner, device: Certificate, keys: Prekey[]) {
  const signer = publicKey(device.deviceKey, device.deviceId);
  for (const k of keys) {
    requireState(k.prekeyId !== owner.keyId && k.prekeyId !== device.deviceId, 400, "Use distinct prekeys.");
    publicKey(k.prekey, k.prekeyId);
    checkProof(signer, ["pc-prekey-2", owner.userId, owner.keyId, device.deviceId, k.prekeyId, k.prekey], k.proof);
  }
}

export function checkPacket(h: Packet, device: Certificate) {
  const signer = publicKey(device.deviceKey, device.deviceId);
  requireState(new Set(h.parcels.map(p => p.ephemeral)).size === h.parcels.length, 400, "Use fresh parcel keys.");
  for (const p of h.parcels) {
    publicKey(p.ephemeral);
    checkProof(signer, ["pc-parcel-2", h.clientId, h.senderId, h.recipientId, h.senderKeyId, h.recipientKeyId,
      h.senderDeviceId, h.ttlHours, p.deviceId, p.prekeyId, p.ephemeral, p.iv, p.ciphertext], p.signature);
  }
}
