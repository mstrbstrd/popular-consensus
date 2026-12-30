// Shared browser + simulator wire format. EC keys = uncompressed P-256 raw,
// key IDs = lowercase SHA-256 hex of those bytes, signatures = ECDSA-SHA256
// P1363, all binary fields canonical unpadded base64url.
export type Identity = { userId: string; keyId: string; publicKey: string };
export type Backup = { iv: string; ciphertext: string };
export type Certificate = { deviceId: string; deviceKey: string; certificate: string };
export type Prekey = { prekeyId: string; prekey: string; proof: string };
export type Destination = Certificate & Prekey;
export type Registration = Certificate & { prekeys: Prekey[] };
export type Header = {
  clientId: string; senderId: string; recipientId: string;
  senderKeyId: string; recipientKeyId: string; senderDeviceId: string;
  ttlHours: 1 | 24 | 168 | 720;
};
export type Parcel = {
  deviceId: string; prekeyId: string; ephemeral: string;
  iv: string; ciphertext: string; signature: string;
};
export type Packet = Header & { parcels: Parcel[] };
export type Delivery = Header & { parcel: Parcel; signer: Certificate };
export type RosterEntry = Certificate & { remaining: number; createdAt: string };
export type Targets = { sender: Destination[]; recipient: Destination[] };

export const certificateData = (owner: Identity, device: Omit<Certificate, "certificate">) =>
  JSON.stringify(["pc-cert-2", owner.userId, owner.keyId, device.deviceId, device.deviceKey]);
export const prekeyData = (owner: Identity, deviceId: string, key: Omit<Prekey, "proof">) =>
  JSON.stringify(["pc-prekey-2", owner.userId, owner.keyId, deviceId, key.prekeyId, key.prekey]);
export const parcelData = (h: Header, p: Omit<Parcel, "signature">) =>
  JSON.stringify(["pc-parcel-2", h.clientId, h.senderId, h.recipientId, h.senderKeyId, h.recipientKeyId,
    h.senderDeviceId, h.ttlHours, p.deviceId, p.prekeyId, p.ephemeral, p.iv, p.ciphertext]);
