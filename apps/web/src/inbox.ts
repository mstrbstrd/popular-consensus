import type { Envelope, TtlHours } from "./offline-crypto";
import type { Backup, Delivery, RosterEntry, Targets } from "./mail-v2";

export type Person = { id: string; username: string; displayName: string };
export type Preferences = { comments: boolean; reviews: boolean; messages: boolean; allowMessages: boolean };
export type AlertItem = {
  id: string; kind: "comment" | "review" | "message"; text: string; createdAt: string; read: boolean; questionId?: string; peerId?: string;
};
export type Invitation = {
  id: string; peer: Person; incoming: boolean; status: "Pending" | "Connected"; createdAt: string;
  expiresAt: string; offer?: string; answer?: string;
};
export type Mailbox = {
  me: Person; settings: Preferences; notifications: AlertItem[]; blocked: Person[]; unread: number; chats: Invitation[];
  offline: OfflineKey | null; devices: RosterEntry[]; timersMs: Record<TtlHours, number>;
};
export type OfflineKey = { version: 1 | 2; publicKey: string; keyId: string; retentionHours: TtlHours };
export type OfflineContact = Person & { offline: OfflineKey };
export type OfflineLetter = (Envelope | Delivery) & {
  senderPublicKey: string; recipientPublicKey: string; createdAt: string; expiresAt: string; peer: OfflineContact;
};
export type OfflineMailbox = {
  userId: string; serverTime: string; timersMs: Mailbox["timersMs"];
  device: OfflineKey | null; peer: OfflineContact | null; messages: OfflineLetter[];
  devices: RosterEntry[]; backup: Backup | null; targets: Targets | null; availablePrekeyIds: string[];
};

const origin = process.env.NEXT_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4000";

export class InboxError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function inbox<T>(path = "", body?: object, signal?: AbortSignal): Promise<T> {
  const token = window.localStorage.getItem("pc.authToken");
  const response = await fetch(origin + "/inbox" + path, {
    method: body ? "POST" : "GET", credentials: "include", cache: "no-store",
    keepalive: path.endsWith("/close") || path === "/read",
    signal: signal ?? AbortSignal.timeout(12000),
    headers: {
      ...(body && { "content-type": "application/json" }),
      ...(token && { authorization: "Bearer " + token })
    },
    ...(body && { body: JSON.stringify(body) })
  });
  const data = await response.json();
  if (!response.ok) throw new InboxError(response.status, data.error || "Please try again.");
  return data as T;
}
