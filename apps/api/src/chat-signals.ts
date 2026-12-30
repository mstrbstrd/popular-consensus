import { isIP } from "node:net";
import { nanoid } from "nanoid";
import { requireState } from "./question-review";

// This signaling service accepts one WebRTC data channel, gathered locally
// before sending. Never relay arbitrary application payloads or media tracks.
function hostCandidate(line: string) {
  const match = /^a=candidate:[a-z0-9+/]{1,32} 1 (udp|tcp) \d{1,10} ([\da-f:.A-Z-]{2,80}) (\d{1,5}) typ host((?: (?:tcptype (?:passive|active|so)|(?:generation|network-id|network-cost) \d{1,10}|ufrag [a-z0-9+/]{4,256}))*)$/i.exec(line);
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535) return false;
  return Boolean(isIP(match[2]) || /^[a-z0-9-]{1,63}\.local$/i.test(match[2]));
}

export function dataSignal(sdp: string, direction: "offer" | "answer") {
  if (sdp.length > 16_384 || /[^\x20-\x7e\r\n]/.test(sdp) || sdp.includes("://")) return false;
  const lines = sdp.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  if (lines[0] !== "v=0" || lines.length > 64) return false;
  const allowed = [
    /^v=0$/, /^o=[\w.-]{1,64} \d{1,20} \d{1,20} IN IP[46] [a-fA-F0-9.:]{2,45}$/, /^s=-$/, /^t=0 0$/,
    /^a=group:BUNDLE [\w-]{1,24}$/, /^a=extmap-allow-mixed$/, /^a=msid-semantic: ?WMS(?: \*)?$/,
    /^m=application \d{1,5} UDP\/DTLS\/SCTP webrtc-datachannel$/, /^c=IN IP[46] [a-fA-F0-9.:]{2,45}$/,
    /^a=ice-ufrag:[a-zA-Z0-9+/]{4,256}$/, /^a=ice-pwd:[a-zA-Z0-9+/]{22,256}$/,
    /^a=ice-options:trickle(?: renomination)?$/, /^a=end-of-candidates$/,
    /^a=fingerprint:sha-256 (?:[\da-f]{2}:){31}[\da-f]{2}$/i,
    direction === "offer" ? /^a=setup:actpass$/ : /^a=setup:(active|passive)$/,
    /^a=mid:[\w-]{1,24}$/, /^a=sctp-port:\d{1,5}$/, /^a=max-message-size:\d{1,10}$/, /^a=sendrecv$/
  ];
  const once = new Set<string>();
  let candidates = 0;
  for (const line of lines) {
    if (line.length > 512) return false;
    if (line.startsWith("a=candidate:")) {
      if (!hostCandidate(line)) return false;
      candidates++;
    } else {
      const field = line.startsWith("a=") ? line.split(":", 1)[0] : line.slice(0, 2);
      if (once.has(field) || !allowed.some(pattern => pattern.test(line))) return false;
      once.add(field);
    }
  }
  return candidates > 0 && ["o=", "s=", "t=", "m=", "c=", "a=ice-ufrag", "a=ice-pwd", "a=fingerprint",
    "a=setup", "a=mid", "a=sctp-port"].every(field => once.has(field));
}

type Member = { id: string; username: string; displayName: string };
type Session = { id: string; userId: string; expiresAt: Date };
export type Invite = {
  id: string;
  sender: Member;
  recipient: Member;
  senderSession: string;
  recipientSession?: string;
  createdAt: Date;
  expiresAt: Date;
  answerUntil?: number;
  offer?: string;
  answer?: string;
};

export function participantView(chat: Invite, session: Session) {
  const incoming = chat.recipient.id === session.userId;
  const involved = incoming ? !chat.recipientSession || chat.recipientSession === session.id :
    chat.sender.id === session.userId && chat.senderSession === session.id;
  if (!involved || chat.expiresAt.getTime() <= Date.now()) return null;
  return {
    id: chat.id, incoming, peer: incoming ? chat.sender : chat.recipient,
    createdAt: chat.createdAt, expiresAt: chat.expiresAt, status: chat.recipientSession ? "Connected" : "Pending",
    ...(incoming ? { offer: chat.offer } : chat.answerUntil && chat.answerUntil > Date.now() ? { answer: chat.answer } : {})
  };
}

// One API process owns these short-lived invitations. No payload, address,
// SDP or contact graph enters the protocol log, artifacts or database.
export function createInvites() {
  const invites = new Map<string, Invite>();
  const attempts = new Map<string, number[]>();
  function prune() {
    const now = Date.now();
    for (const [id, chat] of invites) {
      if (chat.expiresAt.getTime() <= now) invites.delete(id);
      else if (chat.answerUntil && chat.answerUntil <= now) delete chat.answer;
    }
    for (const [id, times] of attempts) if (times.at(-1)! <= now - 60_000) attempts.delete(id);
  }
  function forUser(id: string) {
    prune();
    return [...invites.values()].filter(chat => chat.sender.id === id || chat.recipient.id === id);
  }
  function disconnect(userId: string, peerId?: string) {
    for (const chat of forUser(userId)) {
      if (!peerId || peerId === chat.sender.id || peerId === chat.recipient.id) invites.delete(chat.id);
    }
  }
  function logout(sessionId: string) {
    for (const [id, chat] of invites) {
      if (chat.senderSession === sessionId || chat.recipientSession === sessionId) invites.delete(id);
    }
  }
  function send(session: Session, sender: Member, recipient: Member, offer: string) {
    const mine = forUser(sender.id);
    const recent = (attempts.get(sender.id) ?? []).filter(time => time > Date.now() - 60_000);
    requireState(recent.length < 6 && invites.size < 1000 && attempts.size < 5000, 429, "Please try again in a minute.");
    attempts.set(sender.id, [...recent, Date.now()]);
    requireState(!mine.some(c => c.sender.id === recipient.id || c.recipient.id === recipient.id),
      409, "A chat with this person is already open.");
    requireState(mine.filter(c => c.sender.id === sender.id).length < 4 && forUser(recipient.id).length < 12,
      429, "Too many open invites. Try again later.");
    const chat: Invite = {
      id: nanoid(24), sender, recipient, senderSession: session.id, offer, createdAt: new Date(),
      expiresAt: new Date(Math.min(session.expiresAt.getTime(), Date.now() + 120_000))
    };
    invites.set(chat.id, chat);
    return chat;
  }
  function accept(chat: Invite, session: Session, answer: string, senderExpiry: Date) {
    requireState(invites.get(chat.id) === chat && participantView(chat, session)?.incoming, 404, "Invitation unavailable.");
    requireState(!chat.recipientSession, 409, "This invitation has already been answered.");
    chat.answer = answer;
    chat.answerUntil = Date.now() + 120_000;
    delete chat.offer;
    chat.recipientSession = session.id;
    chat.expiresAt = new Date(Math.min(session.expiresAt.getTime(), senderExpiry.getTime(), Date.now() + 30 * 60_000));
  }
  function find(id: string, session: Session) {
    const chat = invites.get(id);
    requireState(chat && participantView(chat, session), 404, "Invitation unavailable.");
    return chat;
  }
  return {
    forUser, send, accept, find, disconnect, prune, logout,
    active: (chat: Invite) => invites.get(chat.id) === chat,
    close: (id: string) => invites.delete(id),
    clear: () => { invites.clear(); attempts.clear(); }
  };
}
