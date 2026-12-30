import {
  certificateData, parcelData, prekeyData, type Backup, type Certificate,
  type Delivery, type Destination, type Header, type Identity, type Packet,
  type Parcel, type Prekey, type Registration, type Targets
} from "./mail-v2";

// Handles contain only public metadata. No recovery secret, account signing
// key, or transport private key is attached to a React or API object.
export type MailDevice = Identity & Certificate;
type Letter = Delivery & { expiresAt: string; createdAt?: string };
type OneTime = {
  key: CryptoKey; generatedAt: number; published: boolean; clientId?: string; expiresAt?: number;
};
type Cached = { digest: string; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer; expiresAt: number };
type State = {
  device: MailDevice; signer: CryptoKey; storage: CryptoKey;
  keys: Map<string, OneTime>; history: Map<string, Cached>; pins: Map<string, string>; syncedAt: number;
};
type Bytes = Uint8Array<ArrayBuffer>;
const ecdsa = { name: "ECDSA", namedCurve: "P-256" };
const ecdh = { name: "ECDH", namedCurve: "P-256" };
const signature = { name: "ECDSA", hash: "SHA-256" };
const aes = { name: "AES-GCM", length: 256 };
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const utf8 = (value: string) => encoder.encode(value);
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const keyId = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unable to verify the offline message or device.");
}
function encode(bytes: Bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decode(value: string, min: number, max = min) {
  check(typeof value === "string" && value.length <= Math.ceil(4 * max / 3) && /^[A-Za-z0-9_-]+$/.test(value));
  const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  check(bytes.length >= min && bytes.length <= max && encode(bytes) === value);
  return bytes;
}
async function hash(bytes: Bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
function checkUser(id: string) {
  check(typeof id === "string" && id.trim() && id.length <= 128);
}
async function material(key: CryptoKey) {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return { id: await hash(raw), value: encode(raw) };
}
async function importPoint(encoded: string, algorithm: typeof ecdsa, id?: string) {
  const raw = decode(encoded, 65);
  check(raw[0] === 4 && (id === undefined || await hash(raw) === id));
  return crypto.subtle.importKey("raw", raw, algorithm, false, algorithm.name === "ECDSA" ? ["verify"] : []);
}
function importIdentity(owner: Identity) {
  checkUser(owner.userId);
  check(keyId.test(owner.keyId));
  return importPoint(owner.publicKey, ecdsa, owner.keyId);
}
async function sign(key: CryptoKey, data: string) {
  return encode(new Uint8Array(await crypto.subtle.sign(signature, key, utf8(data))));
}
async function verify(key: CryptoKey, proof: string, data: string) {
  check(await crypto.subtle.verify(signature, key, decode(proof, 64), utf8(data)));
}
async function certifiedKey(owner: Identity, device: Certificate) {
  check(keyId.test(device.deviceId) && device.deviceId !== owner.keyId);
  await verify(await importIdentity(owner), device.certificate, certificateData(owner, device));
  return importPoint(device.deviceKey, ecdsa, device.deviceId);
}

// Simulators keep a device in memory by handle. Browser enrollment moves its
// non-extractable keys to IndexedDB before publishing any public material.
const staged = new WeakMap<MailDevice, State>();
async function transaction<T>(userId: string, mode: IDBTransactionMode,
  action: (state: State | undefined, store: IDBObjectStore) => T): Promise<T> {
  checkUser(userId);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("pc-mail-v2", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("devices");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("devices", mode);
      const store = tx.objectStore("devices");
      const request = store.get(userId);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error("Unable to access offline storage."));
      request.onsuccess = () => {
        try {
          const state: State | undefined = request.result;
          if (state !== undefined) check(state.device.userId === userId && state.signer.extractable === false &&
            state.storage.extractable === false && state.keys instanceof Map && state.history instanceof Map);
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

async function access<T>(device: MailDevice, action: (state: State) => T, write = false): Promise<T> {
  const memory = staged.get(device);
  if (memory) return action(memory);
  return transaction(device.userId, write ? "readwrite" : "readonly", (state, store) => {
    check(state && state.device.deviceId === device.deviceId && state.device.keyId === device.keyId &&
      state.device.deviceKey === device.deviceKey && state.device.publicKey === device.publicKey);
    const result = action(state);
    if (write) store.put(state, device.userId);
    return result;
  });
}

export async function saveDevice(device: MailDevice) {
  const pending = staged.get(device);
  check(pending);
  await transaction(device.userId, "readwrite", (existing, store) => {
    check(!existing);
    store.add(pending, device.userId);
  });
  staged.delete(device);
}

export function loadDevice(userId: string): Promise<MailDevice | null> {
  return transaction(userId, "readonly", state => state ? Object.freeze(state.device) : null);
}

export function forgetDevice(userId: string, deviceId: string) {
  return transaction(userId, "readwrite", (state, store) => {
    if (!state) return;
    check(state.device.deviceId === deviceId);
    store.delete(userId);
  });
}

function recoveryParams(identity: Identity, iv: Bytes) {
  return { name: "AES-GCM", iv, additionalData: utf8(JSON.stringify([
    "pc-recovery-2", identity.userId, identity.keyId, identity.publicKey
  ])) };
}

// Only the account certification key is recoverable. wrapKey encrypts its
// PKCS#8 representation in Web Crypto. Recovery never reconstitutes a device.
export async function createDevice(userId: string) {
  checkUser(userId);
  const pair = await crypto.subtle.generateKey(ecdsa, true, ["sign", "verify"]);
  const { id: keyId, value: publicKey } = await material(pair.publicKey);
  const identity = { userId, keyId, publicKey };
  const iv = random(12);
  const code = encode(random(32));
  const key = await crypto.subtle.importKey("raw", decode(code, 32), aes, false, ["wrapKey"]);
  const wrapped = await crypto.subtle.wrapKey("pkcs8", pair.privateKey, key, recoveryParams(identity, iv));
  const backup = { iv: encode(iv), ciphertext: encode(new Uint8Array(wrapped)) };
  return { identity, backup, code, ...await authorize(identity, pair.privateKey) };
}

export async function restoreDevice(identity: Identity, backup: Backup, code: string) {
  await importIdentity(identity);
  const key = await crypto.subtle.importKey("raw", decode(code.replace(/\s/g, ""), 32), aes, false, ["unwrapKey"]);
  const account = await crypto.subtle.unwrapKey("pkcs8", decode(backup.ciphertext, 100, 512), key,
    recoveryParams(identity, decode(backup.iv, 12)), ecdsa, false, ["sign"]);
  return authorize(identity, account);
}

async function authorize(identity: Identity, account: CryptoKey) {
  const pair = await crypto.subtle.generateKey(ecdsa, false, ["sign", "verify"]);
  const { id: deviceId, value: deviceKey } = await material(pair.publicKey);
  const certificate = await sign(account, certificateData(identity, { deviceId, deviceKey }));
  const { userId, keyId, publicKey } = identity;
  const device = Object.freeze({ userId, keyId, publicKey, deviceId, deviceKey, certificate });
  await certifiedKey(identity, device);
  staged.set(device, {
    device, signer: pair.privateKey, storage: await crypto.subtle.generateKey(aes, false, ["encrypt", "decrypt"]),
    keys: new Map(), history: new Map(), pins: new Map(), syncedAt: 0
  });
  const registration: Registration = { deviceId, deviceKey, certificate, prekeys: await replenish(device) };
  return { device, registration };
}

export async function replenish(device: MailDevice, count = 32): Promise<Prekey[]> {
  check(Number.isInteger(count) && count > 0 && count <= 64);
  const signer = await access(device, state => state.signer);
  const batch = await Promise.all(Array.from({ length: count }, async () => {
    const pair = await crypto.subtle.generateKey(ecdh, false, ["deriveKey"]);
    const { id: prekeyId, value: prekey } = await material(pair.publicKey);
    const proof = await sign(signer, prekeyData(device, device.deviceId, { prekeyId, prekey }));
    return { published: { prekeyId, prekey, proof }, key: pair.privateKey };
  }));
  await access(device, state => {
    const generatedAt = Date.now();
    for (const { published, key } of batch) {
      state.keys.set(published.prekeyId, { key, generatedAt, published: false });
    }
  }, true);
  return batch.map(entry => entry.published);
}

export function hasPrekey(device: MailDevice, prekeyId: string) {
  return access(device, state => state.keys.has(prekeyId));
}

function checkPeer(device: MailDevice, peer: Identity) {
  checkUser(peer.userId);
  check(device.userId !== peer.userId && keyId.test(peer.keyId) && peer.keyId !== device.keyId);
}
export async function pinPeer(device: MailDevice, peer: Identity, previousKeyId?: string): Promise<string | null> {
  checkPeer(device, peer);
  await importIdentity(peer);
  return access(device, state => {
    const pinned = state.pins.get(peer.userId);
    if (pinned && pinned !== peer.keyId && pinned !== previousKeyId) return pinned;
    state.pins.set(peer.userId, peer.keyId);
    return null;
  }, true);
}


function checkHeader(header: Header) {
  check(uuid.test(header.clientId) && [1, 24, 168, 720].includes(header.ttlHours) && keyId.test(header.senderDeviceId));
}
function checkText(text: string) {
  check(typeof text === "string" && text.trim() && text.length <= 2000);
}

// Each parcel has its own ephemeral key pair and independent recipient
// prekey. Neither the account key nor the device signing key enters ECDH.
async function cipher(h: Header, p: Omit<Parcel, "ciphertext" | "signature">,
  privateKey: CryptoKey, publicKey: CryptoKey, usage: "encrypt" | "decrypt") {
  const info = utf8(parcelData(h, { ...p, ciphertext: "" }));
  const secret = await crypto.subtle.deriveKey({ name: "ECDH", public: publicKey }, privateKey,
    "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: utf8(h.clientId), info },
    secret, aes, false, [usage]);
  return { key, params: { name: "AES-GCM", iv: decode(p.iv, 12), additionalData: info } };
}

async function seal(header: Header, owner: Identity, target: Destination, signer: CryptoKey, text: Bytes) {
  const verifying = await certifiedKey(owner, target);
  check(keyId.test(target.prekeyId) && target.prekeyId !== owner.keyId && target.prekeyId !== target.deviceId);
  await verify(verifying, target.proof, prekeyData(owner, target.deviceId, target));
  const receiving = await importPoint(target.prekey, ecdh, target.prekeyId);
  const pair = await crypto.subtle.generateKey(ecdh, false, ["deriveKey"]);
  const ephemeral = encode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  const base = { deviceId: target.deviceId, prekeyId: target.prekeyId, ephemeral, iv: encode(random(12)) };
  const { key, params } = await cipher(header, base, pair.privateKey, receiving, "encrypt");
  const ciphertext = encode(new Uint8Array(await crypto.subtle.encrypt(params, key, text)));
  const parcel = { ...base, ciphertext };
  return { ...parcel, signature: await sign(signer, parcelData(header, parcel)) };
}

export async function encryptMessage(device: MailDevice, peer: Identity, targets: Targets,
  ttlHours: Header["ttlHours"], text: string): Promise<Packet> {
  checkPeer(device, peer);
  checkText(text);
  const bytes = utf8(text);
  check(decoder.decode(bytes) === text);
  check(targets.sender.some(t => t.deviceId === device.deviceId) && targets.recipient.length &&
    targets.sender.length <= 5 && targets.recipient.length <= 5);
  const all = [...targets.sender, ...targets.recipient];
  check(new Set(all.map(t => t.deviceId)).size === all.length &&
    new Set(all.map(t => t.prekeyId)).size === all.length);
  const header = {
    clientId: crypto.randomUUID(), ttlHours, senderId: device.userId, senderKeyId: device.keyId,
    recipientId: peer.userId, recipientKeyId: peer.keyId, senderDeviceId: device.deviceId
  };
  checkHeader(header);
  const signer = await access(device, state => state.signer);
  const parcels = await Promise.all(all.map((target, index) =>
    seal(header, index < targets.sender.length ? device : peer, target, signer, bytes)));
  check(await pinPeer(device, peer) === null);
  return { ...header, parcels };
}

function verifyPeerPin(state: State, peer: Identity) {
  const pinned = state.pins.get(peer.userId);
  check(!pinned || pinned === peer.keyId);
}

function deadline(letter: Letter) {
  const accepted = letter.createdAt === undefined ? Infinity : Date.parse(letter.createdAt);
  return Math.min(Date.parse(letter.expiresAt), accepted + letter.ttlHours * 3600000);
}

export async function decryptMessage(device: MailDevice, peer: Identity, letter: Letter, nowMs = Date.now()) {
  const start = performance.now();
  const now = () => nowMs + (performance.now() - start);
  checkPeer(device, peer);
  checkHeader(letter);
  const expiresAt = deadline(letter);
  const { signer, parcel, clientId } = letter;
  const [sender, recipient] = letter.senderId === device.userId ? [device, peer] : [peer, device];
  check(letter.senderId === sender.userId && letter.senderKeyId === sender.keyId &&
    letter.recipientId === recipient.userId && letter.recipientKeyId === recipient.keyId &&
    signer.deviceId === letter.senderDeviceId && parcel.deviceId === device.deviceId && keyId.test(parcel.prekeyId));
  const signed = parcelData(letter, parcel);
  await verify(await certifiedKey(sender, signer), parcel.signature, signed);
  if (sender === device) await importIdentity(peer);
  const digest = await hash(utf8(signed));
  const { cached, oneTime, storage } = await access(device, state => {
    verifyPeerPin(state, peer);
    return { cached: state.history.get(clientId), oneTime: state.keys.get(parcel.prekeyId), storage: state.storage };
  });
  const until = Math.min(expiresAt, cached?.expiresAt ?? Infinity, oneTime?.expiresAt ?? Infinity);
  if (until <= now()) {
    // A delivery may already have expired when first seen, before syncLocal
    // associates its prekey with the client ID.
    await access(device, state => {
      const key = state.keys.get(parcel.prekeyId);
      if (key && (!key.clientId || key.clientId === clientId)) state.keys.delete(parcel.prekeyId);
      if (state.history.get(clientId)?.digest === digest) state.history.delete(clientId);
    }, true);
  }
  check(until > now());

  // Store only an independently encrypted copy. Bind it to the entire verified
  // parcel so a changed message cannot be satisfied by a client ID cache hit.
  const additionalData = utf8(JSON.stringify(["pc-history-2", device.deviceId, digest]));
  let bytes: Bytes;
  let saved: Cached;
  if (cached) {
    check(cached.digest === digest);
    bytes = new Uint8Array(await crypto.subtle.decrypt({
      name: "AES-GCM", iv: cached.iv, additionalData
    }, storage, cached.ciphertext));
    saved = cached;
  } else {
    check(oneTime && (!oneTime.clientId || oneTime.clientId === clientId));
    const ephemeral = await importPoint(parcel.ephemeral, ecdh);
    const { key, params } = await cipher(letter, parcel, oneTime.key, ephemeral, "decrypt");
    bytes = new Uint8Array(await crypto.subtle.decrypt(params, key, decode(parcel.ciphertext, 17, 8016)));
    const iv = random(12);
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, storage, bytes);
    saved = { digest, iv, ciphertext, expiresAt };
  }
  const text = decoder.decode(bytes);
  checkText(text);

  // Commit consumption and local history in one transaction. Two tabs may
  // finish the same delivery, but a second parcel cannot spend its key.
  await access(device, state => {
    verifyPeerPin(state, peer);
    const previous = state.history.get(clientId);
    const pending = state.keys.get(parcel.prekeyId);
    if (previous) check(previous.digest === digest);
    else check(!cached && pending && (!pending.clientId || pending.clientId === clientId));
    const limit = Math.min(until, previous?.expiresAt ?? Infinity, pending?.expiresAt ?? Infinity);
    check(limit > now());
    state.keys.delete(parcel.prekeyId);
    state.history.set(clientId, { ...saved, expiresAt: limit });
    state.pins.set(peer.userId, peer.keyId);
  }, true);
  return text;
}

export function discardMessage(device: MailDevice, clientId: string) {
  return access(device, state => {
    state.history.delete(clientId);
    for (const [id, key] of state.keys) if (key.clientId === clientId) state.keys.delete(id);
  }, true);
}

// The API supplies an authenticated full mailbox and unused public IDs for
// this browser. Never pass a filtered conversation here. An old tab cannot
// restore an erased key or extend a previously shortened deadline.
export function syncLocal(device: MailDevice, messages: Letter[], availablePrekeyIds: string[] | undefined, serverTime: string) {
  const now = Date.parse(serverTime);
  check(Number.isFinite(now));
  const inbox = new Map<string, { clientId: string; expiresAt: number }>();
  const visible = new Map<string, number>();
  for (const message of messages) {
    const { clientId, parcel } = message;
    check(parcel.deviceId === device.deviceId && uuid.test(clientId) && keyId.test(parcel.prekeyId));
    const expiry = deadline(message);
    check(Number.isFinite(expiry));
    inbox.set(parcel.prekeyId, { clientId, expiresAt: expiry });
    if (expiry > now) visible.set(clientId, expiry);
  }
  const available = new Set(availablePrekeyIds);
  return access(device, state => {
    if (state.syncedAt > now) return;
    state.syncedAt = now;
    for (const [id, item] of state.history) {
      item.expiresAt = Math.min(item.expiresAt, visible.get(id) ?? 0);
      if (item.expiresAt <= now) state.history.delete(id);
    }
    for (const [id, key] of state.keys) {
      const delivery = inbox.get(id);
      if (delivery) {
        if (key.clientId && key.clientId !== delivery.clientId) continue;
        key.published = true;
        key.clientId = delivery.clientId;
        key.expiresAt = Math.min(key.expiresAt ?? Infinity, delivery.expiresAt);
        if (key.expiresAt <= now) state.keys.delete(id);
      } else if (key.clientId) {
        state.keys.delete(id);
      } else if (available.has(id)) {
        key.published = true;
      } else if (availablePrekeyIds && (key.published || Date.now() - key.generatedAt > 600_000)) {
        // Keep a fresh unpublished batch while a concurrent upload is in flight.
        state.keys.delete(id);
      }
    }
  }, true);
}
