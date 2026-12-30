import { createHash } from "node:crypto";
import { prisma, type InboxSettings, type Prisma } from "@pc/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { createInvites, dataSignal, participantView } from "./chat-signals";
import { config } from "./config";
import { resubmissionWindow } from "./question-resubmission";
import { requireState, withReviewErrors } from "./question-review";

type User = { id: string; username: string; displayName: string };
type Session = { id: string; userId: string; expiresAt: Date; user: User };
type Hooks = {
  session(request: FastifyRequest): Promise<Session | null>;
  readable(userId: string): Prisma.QuestionWhereInput;
};
const person = { id: true, username: true, displayName: true };
const compact = ({ id, username, displayName }: User) => ({ id, username, displayName });
const defaults = { comments: true, reviews: true, messages: true, allowMessages: true };
const personId = z.string().min(1).max(128);
const read = z.object({ userId: personId.optional() }).strict();
const search = read.extend({ q: z.string().trim().min(1).max(80) });
const actor = z.object({ actor: personId }).strict();
const preferences = actor.extend({
  comments: z.boolean().optional(), reviews: z.boolean().optional(), messages: z.boolean().optional(),
  allowMessages: z.boolean().optional()
}).refine(data => Object.keys(data).length > 1);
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
function contactable(id: string, blocked: string[]): Prisma.UserAccountWhereInput {
  return {
    id: { notIn: [id, ...blocked] }, authControllers: { some: {} },
    OR: [
      { inboxSettings: null },
      { inboxSettings: { is: { allowMessages: true, NOT: { blocked: { has: id } } } } }
    ]
  };
}

// Rebuild from current visibility rather than copying private events into a
// durable feed. Removed comments and revoked group membership take effect on
// the next read. No message preview, author identity or moderation reason.
async function activity(userId: string, prefs: InboxSettings | null, readable: Prisma.QuestionWhereInput, chats: Chat[]) {
  const enabled = settings(prefs);
  const seen = new Set(prefs?.readIds);
  const notices: {
    id: string; kind: "comment" | "review" | "message"; createdAt: Date; text: string; questionId?: string; read: boolean
  }[] = [];
  function add(kind: "comment" | "review" | "message", source: string, createdAt: Date, text: string, questionId?: string) {
    const id = createHash("sha256").update(JSON.stringify([kind, userId, source, createdAt])).digest("hex").slice(0, 32);
    notices.push({ id, kind, createdAt, text, questionId, read: seen.has(id) });
  }
  if (enabled.messages) for (const chat of chats) {
    if (chat.incoming && chat.status === "Pending") add("message", chat.id, chat.createdAt, chat.peer.displayName + " invited you to chat.");
  }
  const expired = { where: { finalRuling: "Expired" }, select: { finalRuling: true, settledAt: true } };
  const [comments, decisions, appeals, questions] = await Promise.all([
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
  const invites = createInvites();
  const timer = setInterval(invites.prune, 15_000);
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
    return { me: compact(session.user), settings: settings(prefs), blocked, chats, notifications, unread };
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
      select: person, orderBy: { username: "asc" }, take: 12
    });
    return { users };
  }));

  function post<T extends { actor: string }>(path: string, schema: z.ZodType<T>,
    action: (user: Session, data: T, id: string) => Promise<unknown>) {
    app.post("/inbox/" + path, { bodyLimit: 24_576 }, (request, reply) => withReviewErrors(reply, async () => {
      const data = input(schema, request.body);
      const session = await authenticated(request, data.actor);
      return action(session, data, (request.params as { id: string }).id);
    }));
  }

  // An account row exists even before its first settings edit. Locking it also
  // serializes two concurrent block / mark-read operations on different tabs.
  async function update(userId: string, change: (row: InboxSettings | null) => Partial<Omit<InboxSettings, "userId">>) {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "UserAccount" WHERE "id" = ${userId} FOR UPDATE`;
      const data = change(await tx.inboxSettings.findUnique({ where: { userId } }));
      await tx.inboxSettings.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    });
    return { ok: true };
  }
  post("settings", preferences, async (_, { actor, ...data }) => {
    const result = await update(actor, () => data);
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
    });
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
