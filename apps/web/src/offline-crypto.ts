// Browser clients and the live simulation use the same wire format. Only the
// public key and its fingerprint are registered. The local key never leaves Web Crypto.
export type TtlHours = 1 | 24 | 168 | 720;
export type PublicDevice = { userId: string; keyId: string; publicKey: string };
export type Device = PublicDevice & { privateKey: CryptoKey };
type Header = {
  clientId: string;
  senderId: string;
  recipientId: string;
  senderKeyId: string;
  recipientKeyId: string;
  ttlHours: TtlHours;
};
export type Envelope = Header & { iv: string; ciphertext: string };

const curve = { name: "ECDH", namedCurve: "P-256" };
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const invalid = () => new Error("Invalid encrypted message or device.");
const keyPattern = /^[0-9a-f]{64}$/;

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decode(value: string, minBytes: number, maxBytes = minBytes) {
  if (typeof value !== "string" || value.length > Math.ceil(maxBytes * 4 / 3) ||
      !/^[A-Za-z0-9_-]+$/.test(value)) throw invalid();
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
  if (bytes.length < minBytes || bytes.length > maxBytes || encode(bytes) !== value) throw invalid();
  return bytes;
}

async function keyIdFor(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function fingerprint(keyId: string) {
  if (!keyPattern.test(keyId)) throw invalid();
  return keyId.toUpperCase().match(/.{8}/g)!.join(" ");
}

function checkUser(id: string) {
  if (typeof id !== "string" || !id.trim() || id.length > 128) throw invalid();
}

export async function generateDevice(userId: string): Promise<Device> {
  checkUser(userId);
  const pair = await crypto.subtle.generateKey(curve, false, ["deriveKey"]);
  const bytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { userId, keyId: await keyIdFor(bytes), publicKey: encode(bytes), privateKey: pair.privateKey };
}

async function importPeer(device: Device, peer: PublicDevice) {
  checkUser(device.userId);
  checkUser(peer.userId);
  if (device.userId === peer.userId || device.keyId === peer.keyId ||
      !keyPattern.test(device.keyId) || !keyPattern.test(peer.keyId)) throw invalid();
  const bytes = decode(peer.publicKey, 65);
  if (bytes[0] !== 4 || await keyIdFor(bytes) !== peer.keyId) throw invalid();
  return crypto.subtle.importKey("raw", bytes, curve, false, []);
}

async function messageCipher(device: Device, peer: PublicDevice, header: Header, iv: Uint8Array<ArrayBuffer>, usage: "encrypt" | "decrypt") {
  const { clientId, senderId, recipientId, senderKeyId, recipientKeyId, ttlHours } = header;
  const [sender, recipient] = senderId === device.userId ? [device, peer] : [peer, device];
  if (senderId !== sender.userId || senderKeyId !== sender.keyId ||
      recipientId !== recipient.userId || recipientKeyId !== recipient.keyId ||
      typeof clientId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(clientId) ||
      ![1, 24, 168, 720].includes(ttlHours)) throw invalid();

  // Keep the ECDH result inside Web Crypto. Derive a separate key for every
  // message and authenticate its direction, both identities and requested TTL.
  // The server can shorten delivery time without modifying this header.
  const publicKey = await importPeer(device, peer);
  const secret = await crypto.subtle.deriveKey({ name: "ECDH", public: publicKey }, device.privateKey,
    "HKDF", false, ["deriveKey"]);
  const info = encoder.encode(JSON.stringify([
    "pc-offline-v1", clientId, senderId, senderKeyId, recipientId, recipientKeyId, ttlHours
  ]));
  const key = await crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256", salt: encoder.encode(clientId), info
  }, secret, { name: "AES-GCM", length: 256 }, false, [usage]);
  return { key, params: { name: "AES-GCM", iv, additionalData: info, tagLength: 128 } };
}

function checkText(text: string) {
  if (typeof text !== "string" || !text.trim() || text.length > 2000) {
    throw new Error("Enter a message of up to 2,000 characters.");
  }
}

export async function encryptMessage(device: Device, peer: PublicDevice, ttlHours: TtlHours, text: string): Promise<Envelope> {
  checkText(text);
  const bytes = encoder.encode(text);
  if (decoder.decode(bytes) !== text) throw invalid();
  const header = {
    clientId: crypto.randomUUID(), ttlHours, senderId: device.userId, senderKeyId: device.keyId,
    recipientId: peer.userId, recipientKeyId: peer.keyId
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const { key, params } = await messageCipher(device, peer, header, iv, "encrypt");
  const encrypted = await crypto.subtle.encrypt(params, key, bytes);
  return { ...header, iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)) };
}

export async function decryptMessage(device: Device, peer: PublicDevice, message: Envelope): Promise<string> {
  const iv = decode(message.iv, 12);
  const ciphertext = decode(message.ciphertext, 17, 8016);
  const { key, params } = await messageCipher(device, peer, message, iv, "decrypt");
  const text = decoder.decode(await crypto.subtle.decrypt(params, key, ciphertext));
  checkText(text);
  return text;
}

type DeviceState = { device: Device; pins: Map<string, string> };
const storeName = "identities";

// Keep the non-extractable CryptoKey by structured clone. Each read/compare/write
// runs inside one transaction so competing tabs cannot replace each other's key.
async function transact<T>(userId: string, mode: IDBTransactionMode,
  action: (state: DeviceState | undefined, store: IDBObjectStore) => T): Promise<T> {
  checkUser(userId);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("pc-offline-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(storeName);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = store.get(userId);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? invalid());
      request.onsuccess = () => {
        try {
          const state: DeviceState | undefined = request.result;
          if (state !== undefined && (state?.device?.userId !== userId ||
              state.device.privateKey?.extractable !== false || !(state.pins instanceof Map))) throw invalid();
          result = action(state, store);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  } finally {
    db.close();
  }
}

export function loadDevice(userId: string): Promise<Device | null> {
  return transact(userId, "readonly", state => state?.device ?? null);
}

export async function ensureDevice(userId: string): Promise<Device> {
  const existing = await loadDevice(userId);
  if (existing) return existing;
  const candidate = await generateDevice(userId);
  return transact(userId, "readwrite", (state, store) => {
    if (state) return state.device;
    store.add({ device: candidate, pins: new Map() }, userId);
    return candidate;
  });
}

export function forgetDevice(userId: string, keyId: string): Promise<void> {
  return transact(userId, "readwrite", (state, store) => {
    if (!state) return;
    if (state.device.keyId !== keyId) throw invalid();
    store.delete(userId);
  });
}

// Trust on first use. A mismatch returns the old fingerprint so the UI can
// block the conversation until the user compares and accepts the change.
export async function pinPeer(device: Device, peer: PublicDevice, previousKeyId?: string): Promise<string | null> {
  await importPeer(device, peer);
  return transact(device.userId, "readwrite", (state, store) => {
    if (!state || state.device.keyId !== device.keyId) throw invalid();
    const pinned = state.pins.get(peer.userId);
    if (pinned === peer.keyId) return null;
    if (pinned && pinned !== previousKeyId) return pinned;
    state.pins.set(peer.userId, peer.keyId);
    store.put(state, device.userId);
    return null;
  });
}
