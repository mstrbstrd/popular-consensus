import { createHash } from "node:crypto";
import { prisma, type InboxSettings, type Prisma } from "@pc/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { createInvites, dataSignal, participantView } from "./chat-signals";
import { config } from "./config";
import { actor, contactable, person, personId, withInboxLock } from "./inbox-contacts";
import * as mail from "./offline-mail";
import * as wire from "./offline-wire";
import * as devices from "./offline-devices";
import { resubmissionWindow } from "./question-resubmission";
import { requireState, withReviewErrors } from "./question-review";

type User = { id: string; username: string; displayName: string };
type Session = { id: string; userId: string; expiresAt: Date; user: User };
type Hooks = {
  session(request: FastifyRequest): Promise<Session | null>;
  readable(userId: string): Prisma.QuestionWhereInput;
};
const compact = ({ id, username, displayName }: User) => ({ id, username, displayName });
const defaults = { comments: true, reviews: true, messages: true, allowMessages: true };
const read = z.object({ userId: personId.optional() }).strict();
const offlineRead = read.extend({ peerId: personId.optional(), deviceId: wire.keyId.optional() });
const search = read.extend({ q: z.string().trim().min(1).max(80) });
const preferences = actor.extend({
  comments: z.boolean().optional(), reviews: z.boolean().optional(), messages: z.boolean().optional(),
  allowMessages: z.boolean().optional(), keyId: wire.keyId.nullable().optional(), expectedDeviceIds: wire.expectedDeviceIds
}).refine(data => Object.keys(data).length > 1 &&
  (data.allowMessages === false || (data.keyId === undefined && data.expectedDeviceIds === undefined)));
const markRead = actor.extend({ ids: z.array(z.string().regex(/^[0-9a-f]{32}$/)).min(1).max(30) });
const block = actor.extend({ userId: personId, blocked: z.boolean() });
const offer = actor.extend({ recipientId: personId, offer: z.string().max(16_384) });
const answer = actor.extend({ answer: z.string().max(16_384) });
type Chat = NonNullable<ReturnType<typeof participantView>>;

function input<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  requireState(parsed.success, 400, "Check the inbox request.");
  return parsed.data;
}
function settings(row: InboxSettings | null) {
  if (!row) return defaults;
  const { comments, reviews, messages, allowMessages } = row;
  return { comments, reviews, messages, allowMessages };
}

// Rebuild from current visibility rather than copying private events into a
// durable feed. Removed comments and revoked group membership take effect on
// the next read. No message preview, author identity or moderation reason.
async function activity(userId: string, prefs: InboxSettings | null, readable: Prisma.QuestionWhereInput, chats: Chat[]) {
  const enabled = settings(prefs);
  const seen = new Set(prefs?.readIds);
  const notices: {
    id: string; kind: "comment" | "review" | "message"; createdAt: Date; text: string; questionId?: string; read: boolean; peerId?: string
  }[] = [];
  function add(kind: "comment" | "review" | "message", source: string, createdAt: Date, text: string, questionId?: string, peerId?: string) {
    const id = createHash("sha256").update(JSON.stringify([kind, userId, source, createdAt])).digest("hex").slice(0, 32);
    notices.push({ id, kind, createdAt, text, questionId, peerId, read: seen.has(id) });
  }
  if (enabled.messages) for (const chat of chats) {
    if (chat.incoming && chat.status === "Pending") add("message", chat.id, chat.createdAt, chat.peer.displayName + " invited you to chat.");
  }
  const expired = { where: { finalRuling: "Expired" }, select: { finalRuling: true, settledAt: true } };
  const [letters, comments, decisions, appeals, questions] = await Promise.all([
    enabled.messages && enabled.allowMessages ? prisma.offlineMessage.findMany({
      where: {
        recipientId: userId, expiresAt: { gt: new Date() },
        OR: [{ senderDeviceId: null }, { parcels: { some: { device: { userId } } } }],
        sender: { user: contactable(userId, prefs?.blocked ?? []) }
      },
      select: { clientId: true, senderId: true, createdAt: true, expiresAt: true },
      orderBy: [{ createdAt: "desc" }, { clientId: "desc" }], take: 30
    }) : [],
    enabled.comments ? prisma.discussionPost.findMany({
      where: {
        question: { AND: [readable, { proposer: userId }] }, status: "Published",
        authorId: { notIn: [userId, ...(prefs?.blocked ?? [])] }
      },
      select: { id: true, createdAt: true, question: { select: { id: true, title: true } } },
      take: 30, orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    }) : [],
    enabled.reviews ? prisma.questionSubmission.findMany({
      where: { authorId: userId, status: { in: ["Published", "Declined", "Suggested"] }, decidedAt: { not: null } },
      select: { id: true, status: true, decidedAt: true },
      orderBy: { decidedAt: "desc" }, take: 30
    }) : [],
    enabled.reviews ? prisma.questionSubmission.findMany({
      where: { authorId: userId, status: { in: ["Pending", "Upheld"] }, ruledAt: { not: null } },
      select: { id: true, status: true, ruledAt: true },
      orderBy: { ruledAt: "desc" }, take: 30
    }) : [],
    enabled.reviews ? prisma.question.findMany({
      where: { AND: [readable, { proposer: userId, status: "Expired", resubmission: null }] },
      select: { id: true, status: true, title: true, challenges: expired, poll: { select: { resultChallenges: expired } } },
      orderBy: { updatedAt: "desc" }, take: 30
    }) : []
  ]);
  for (const letter of letters) if (+letter.expiresAt > Date.now()) {
    add("message", letter.clientId, letter.createdAt, "You have an encrypted offline message.", undefined, letter.senderId);
  }
  for (const post of comments) {
    add("comment", post.id, post.createdAt, "New comment on “" + post.question.title + "”", post.question.id);
  }
  const labels: Record<string, string> = {
    Published: "Your question was published.", Declined: "A moderator declined your question.",
    Suggested: "A moderator suggested another group for your question.",
    Upheld: "A reviewer upheld the decision on your question.", Pending: "Your appeal reopened your question for review."
  };
  for (const row of decisions) if (row.decidedAt) add("review", row.id, row.decidedAt, labels[row.status]);
  for (const row of appeals) if (row.ruledAt) add("review", row.id, row.ruledAt, labels[row.status]);
  for (const question of questions) {
    const window = resubmissionWindow(question);
    if (window && window.eligibleAt.getTime() <= Date.now()) {
      add("review", question.id, window.eligibleAt, "You can now resubmit “" + question.title + "”", question.id);
    }
  }
  const notifications = notices.sort((a, b) => +b.createdAt - +a.createdAt || a.id.localeCompare(b.id)).slice(0, 30);
  return { notifications, unread: notifications.filter(n => !n.read).length };
}

export function registerInbox(app: FastifyInstance, hooks: Hooks) {
  mail.installExpiry(app);
  const invites = createInvites();
  const keyUploads = new Map<string, { count: number; until: number }>();
  const timer = setInterval(() => {
    invites.prune();
    const now = Date.now();
    for (const [id, limit] of keyUploads) if (limit.until <= now) keyUploads.delete(id);
  }, 15_000);
  timer.unref();
  app.addHook("onClose", async () => { clearInterval(timer); invites.clear(); });

  async function authenticated(request: FastifyRequest, claimed?: string) {
    const origin = request.headers.origin;
    requireState(origin === undefined || origin !== "null" && config.authOrigins.includes(origin), 403, "This website cannot access the inbox.");
    const session = await hooks.session(request);
    requireState(session, 401, "Sign in to open your inbox.");
    if (!origin && request.method === "POST") {
      requireState(request.headers.authorization?.startsWith("Bearer ") || request.headers["x-pc-session-token"],
        403, "A trusted website or session header is required.");
    }
    requireState(!claimed || session.userId === claimed, 403, "This inbox belongs to another account.");
    return session;
  }

  // Sessions, permissions and blocks are checked even on subsequent polls.
  // Logout and revocation remove the signaling path on the next refresh.
  async function visibleChats(session: Session, prefs: InboxSettings | null) {
    const pending = invites.forUser(session.userId).filter(chat => participantView(chat, session));
    if (!pending.length) return [];
    const ids = pending.map(chat => chat.sender.id === session.userId ? chat.recipient.id : chat.sender.id);
    const [peers, sessions] = await Promise.all([
      prisma.userAccount.findMany({
        where: { AND: [contactable(session.userId, prefs?.blocked ?? []), { id: { in: ids } }] }, select: { id: true }
      }),
      prisma.authSession.findMany({
        where: {
          id: { in: pending.flatMap(chat => [chat.senderSession, ...(chat.recipientSession ? [chat.recipientSession] : [])]) },
          expiresAt: { gt: new Date() }
        }, select: { id: true, userId: true }
      })
    ]);
    const accounts = new Map(sessions.map(s => [s.id, s.userId]));
    return pending.flatMap(chat => {
      const view = participantView(chat, session);
      if (!view || !invites.active(chat)) return [];
      if (prefs?.allowMessages === false || !peers.some(p => p.id === view.peer.id) ||
        accounts.get(chat.senderSession) !== chat.sender.id ||
        (chat.recipientSession && accounts.get(chat.recipientSession) !== chat.recipient.id)) {
        invites.close(chat.id);
        return [];
      }
      return [view];
    });
  }

  for (const route of ["/inbox", "/inbox/count"]) app.get(route, (request, reply) => withReviewErrors(reply, async () => {
    const session = await authenticated(request, input(read, request.query).userId);
    const userId = session.userId;
    const prefs = await prisma.inboxSettings.findUnique({ where: { userId } });
    const chats = await visibleChats(session, prefs);
    const { notifications, unread } = await activity(userId, prefs, hooks.readable(userId), chats);
    if (route === "/inbox/count") return { unread };
    const blocked = prefs?.blocked.length ? await prisma.userAccount.findMany({
      where: { id: { in: prefs.blocked } }, select: person, orderBy: { username: "asc" }
    }) : [];
    const offline = await prisma.offlineDevice.findUnique({ where: { userId }, select: mail.deviceFields });
    const roster = offline?.version === 2 ? await devices.roster(prisma, userId) : [];
    return { me: compact(session.user), settings: settings(prefs), blocked, chats, notifications,
      unread, offline, devices: roster, timersMs: mail.timersMs() };
  }));

  app.get("/inbox/people", (request, reply) => withReviewErrors(reply, async () => {
    const { userId, q } = input(search, request.query);
    const session = await authenticated(request, userId);
    const term = q.replace(/^@/, "").replace(/[\\%_]/g, "\\$&");
    requireState(term.length > 0, 400, "Enter a username or name.");
    const prefs = await prisma.inboxSettings.findUnique({ where: { userId: session.userId } });
    if (prefs?.allowMessages === false) return { users: [] };
    const contains = { contains: term, mode: "insensitive" as const };
    const users = await prisma.userAccount.findMany({
      where: { AND: [contactable(session.userId, prefs?.blocked ?? []), { OR: [{ username: contains }, { displayName: contains }] }] },
      select: mail.contactFields, orderBy: { username: "asc" }, take: 12
    });
    return { users };
  }));

  function post<T extends { actor: string }>(path: string, schema: z.ZodType<T>,
    action: (user: Session, data: T, id: string) => Promise<unknown>) {
    const bodyLimit = path === "offline/messages" ? 128 * 1024 : path.startsWith("offline/") ? 32 * 1024 : 24_576;
    const uploadsKeys = ["offline/enable", "offline/link", "offline/prekeys"].includes(path);
    app.post("/inbox/" + path, { bodyLimit }, (request, reply) => withReviewErrors(reply, async () => {
      const data = input(schema, request.body);
      const session = await authenticated(request, data.actor);
      if (uploadsKeys) {
        const now = Date.now();
        const bucket = keyUploads.get(session.userId);
        const limit = bucket && bucket.until > now ? bucket : { count: 0, until: now + 60_000 };
        requireState(limit.count < 20, 429, "Please wait a minute before uploading more keys.");
        limit.count++;
        keyUploads.set(session.userId, limit);
      }
      return action(session, data, (request.params as { id: string }).id);
    }));
  }

  app.get("/inbox/offline", (request, reply) => withReviewErrors(reply, async () => {
    const { userId, peerId, deviceId } = input(offlineRead, request.query);
    const session = await authenticated(request, userId);
    return mail.mailbox(session.userId, peerId, deviceId);
  }));
  post("offline/enable", wire.enableInput, (_, data) => devices.enable(data));
  post("offline/link", wire.linkInput, (_, data) => devices.link(data));
  post("offline/revoke", wire.revokeInput, (_, data) => devices.unlink(data));
  post("offline/prekeys", wire.prekeysInput, (_, data) => devices.replenish(data));
  post("offline/retention", wire.retentionInput, (_, data) => mail.setRetention(data));
  post("offline/disable", wire.disableInput, (_, data) => mail.disable(data));
  post("offline/delete", wire.deleteInput, (_, data) => mail.remove(data));
  post("offline/messages", wire.messageInput, (_, data) => mail.send(data));

  async function update(userId: string, change: (row: InboxSettings | null) => Partial<Omit<InboxSettings, "userId">>,
    cleanup?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    await withInboxLock([userId], async tx => {
      const data = change(await tx.inboxSettings.findUnique({ where: { userId } }));
      await tx.inboxSettings.upsert({ where: { userId }, update: data, create: { userId, ...data } });
      await cleanup?.(tx);
    });
    return { ok: true };
  }
  post("settings", preferences, async (_, { actor, keyId, expectedDeviceIds, ...data }) => {
    const result = await update(actor, () => data,
      data.allowMessages === false ? tx => mail.revoke(tx, actor, keyId, expectedDeviceIds) : undefined);
    if (data.allowMessages === false) invites.disconnect(actor);
    return result;
  });
  post("read", markRead, async (session, { actor, ids }) => {
    const prefs = await prisma.inboxSettings.findUnique({ where: { userId: actor } });
    const { notifications } = await activity(actor, prefs, hooks.readable(actor), await visibleChats(session, prefs));
    // Ignore stale, made-up and other users' markers. A disappearing invitation
    // should not make "Mark all read" fail for the remaining notifications.
    const visible = notifications.filter(row => ids.includes(row.id)).map(row => row.id);
    if (!visible.length) return { ok: true };
    return update(actor, previous => ({
      readIds: [...new Set([...visible, ...(previous?.readIds ?? [])])].slice(0, 256)
    }));
  });
  post("block", block, async (_, { actor, userId, blocked }) => {
    requireState(actor !== userId && await prisma.userAccount.findUnique({ where: { id: userId }, select: { id: true } }),
      400, "Choose another account.");
    const result = await update(actor, previous => {
      const ids = new Set(previous?.blocked);
      if (blocked) ids.add(userId); else ids.delete(userId);
      return { blocked: [...ids] };
    }, blocked ? tx => mail.clearPair(tx, actor, userId) : undefined);
    if (blocked) invites.disconnect(actor, userId);
    return result;
  });

  async function authorizePeer(userId: string, peerId: string) {
    const mine = await prisma.inboxSettings.findUnique({ where: { userId } });
    const peer = await prisma.userAccount.findFirst({
      where: { AND: [contactable(userId, mine?.blocked ?? []), { id: peerId }] }, select: person
    });
    requireState(mine?.allowMessages !== false && peer, 403, "This account is unavailable for chat.");
    return peer;
  }
  post("chats", offer, async (session, data) => {
    requireState(dataSignal(data.offer, "offer"), 400, "Unable to start a direct text connection.");
    const peer = await authorizePeer(data.actor, data.recipientId);
    const chat = invites.send(session, compact(session.user), peer, data.offer);
    return { chat: participantView(chat, session) };
  });
  post("chats/:id/answer", answer, async (session, data, id) => {
    requireState(dataSignal(data.answer, "answer"), 400, "Unable to answer this direct text connection.");
    const chat = invites.find(id, session);
    requireState(chat.recipient.id === session.userId, 403, "Only the invited account can answer.");
    await authorizePeer(session.userId, chat.sender.id);
    const sender = await prisma.authSession.findFirst({
      where: { id: chat.senderSession, userId: chat.sender.id, expiresAt: { gt: new Date() } }, select: { expiresAt: true }
    });
    requireState(sender, 404, "Invitation unavailable.");
    invites.accept(chat, session, data.answer, sender.expiresAt);
    return { chat: participantView(chat, session) };
  });
  post("chats/:id/close", actor, async (session, _, id) => {
    invites.find(id, session);
    invites.close(id);
    return { ok: true };
  });
  return { logout: invites.logout, clear: invites.clear };
}
