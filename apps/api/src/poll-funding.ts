import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma, type Prisma } from "@pc/db";
import { z } from "zod";
import { config } from "./config";
import { requireState, withReviewErrors } from "./question-review";

type Tx = Prisma.TransactionClient;
type Hooks = {
  actor(request: FastifyRequest, reply: FastifyReply, claimed?: string): Promise<string | null>;
  session(request: FastifyRequest): Promise<{ userId: string } | null>;
};
const openingBalance = 150;
const amount = z.number().int().min(1).max(1_000_000);
const actor = z.string().min(1).max(256);
const start = z.object({ actor, goalPc: amount, purpose: z.string().trim().min(5).max(240) }).strict();
const pledge = z.object({ actor, amountPc: amount, authorize: z.literal(true), requestId: z.string().uuid().optional() }).strict();
const cancel = z.object({ actor, pledgeId: z.string().min(1).max(100).optional() }).strict();
const endpoint = "/polls/:pollId/funding";
const rehearsal = () => process.env.PC_CROWD_SANDBOX === "true" && !config.requireAuth;
const localOnly = () => requireState(config.devMode && config.demoMode, 404, "Poll funding is only available in the local demo.");

export function registerPollFunding(app: FastifyInstance, hooks: Hooks) {
  async function authenticated(request: FastifyRequest, reply: FastifyReply, claimed: string) {
    // Only the disposable rehearsal may use the names of fictional actors.
    if (rehearsal()) return hooks.actor(request, reply, claimed);
    const session = await hooks.session(request);
    requireState(session, 401, "Sign in to manage your pledges.");
    requireState(session.userId === claimed, 403, "Sign in with the correct funding account.");
    return session.userId;
  }
  app.get(endpoint, (request, reply) => withReviewErrors(reply, async () => {
    localOnly();
    const { pollId } = request.params as { pollId: string };
    const query = z.object({ userId: actor.optional() }).strict().safeParse(request.query);
    requireState(query.success, 400, "Invalid funding account.");
    const { userId } = query.data;
    const viewer = userId ? await authenticated(request, reply, userId) : null;
    if (userId && !viewer) return;
    return prisma.$transaction(tx => snapshot(tx, pollId, viewer), { isolationLevel: "RepeatableRead" });
  }));

  function write(path: string, input: typeof start | typeof pledge | typeof cancel) {
    app.post(endpoint + path, (request, reply) => withReviewErrors(reply, async () => {
      localOnly();
      const parsed = input.safeParse(request.body);
      requireState(parsed.success, 400, "Check your amount, purpose and authorization.");
      const action = parsed.data;
      const viewer = await authenticated(request, reply, action.actor);
      if (!viewer) return;
      return prisma.$transaction(async tx => {
        const { pollId } = request.params as { pollId: string };
        // Serialize changes to this goal with other pledges and poll closure.
        // Serialize a backer's reservations even when the polls differ.
        await tx.$queryRaw`SELECT "id" FROM "Poll" WHERE "id" = ${pollId} FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "UserAccount" WHERE "id" = ${viewer} FOR UPDATE`;
        await change(tx, pollId, action);
        return snapshot(tx, pollId, viewer);
      });
    }));
  }
  write("", start);
  write("/pledge", pledge);
  write("/cancel", cancel);
}

const pollView = {
  status: true,
  question: { select: {
    proposer: true, status: true, audience: true, opensAt: true, closesAt: true,
    community: { select: { id: true, visibility: true, registryStatus: true } }
  } }
} satisfies Prisma.PollSelect;

async function publicPoll(tx: Tx, pollId: string) {
  const poll = await tx.poll.findUnique({
    where: { id: pollId }, select: {
      ...pollView, funding: { include: {
        beneficiary: { select: { displayName: true, username: true } },
        pledges: { where: { cancelledAt: null }, select: { id: true, userId: true, amountPc: true } }
      } }
    }
  });
  requireState(poll?.question.audience === "Public" && poll.question.community?.visibility === "Public",
    404, "Public poll not found.");
  return poll;
}

type Funding = NonNullable<Awaited<ReturnType<typeof publicPoll>>["funding"]>;
type PollView = Prisma.PollGetPayload<{ select: typeof pollView }>;
function open(poll: PollView, now: Date) {
  const q = poll.question;
  return poll.status === "Open" && q.status === "Open" && q.opensAt <= now && q.closesAt > now;
}

function status(funding: Pick<Funding, "fundedAt" | "cancelledAt" | "closesAt">, poll: PollView, now: Date) {
  if (funding.fundedAt) return "Funded";
  if (funding.cancelledAt) return "Cancelled";
  return open(poll, now) && funding.closesAt > now ? "Open" : "Expired";
}

function total(pledges: { amountPc: number }[]) {
  return pledges.reduce((sum, p) => sum + p.amountPc, 0);
}

// The ledger is the source of truth. Funded goals credit their beneficiaries,
// funded pledges debit backers, and only live commitments reduce availability.
// Expiry therefore releases a reservation without a background timer or sweep.
async function walletFor(tx: Tx, userId: string, pollId: string, now: Date) {
  const income = await tx.pollFunding.aggregate({
    where: { beneficiaryId: userId, fundedAt: { not: null } }, _sum: { goalPc: true }
  });
  const entries = await tx.pollPledge.findMany({
    where: { userId, cancelledAt: null },
    select: { id: true, pollId: true, amountPc: true, funding: {
      select: { fundedAt: true, cancelledAt: true, closesAt: true, poll: { select: pollView } }
    } }
  });
  let balancePc = openingBalance + (income._sum.goalPc ?? 0);
  let reservedPc = 0, pledgePc = 0, paidPc = 0;
  let pledgeId: string | null = null;
  for (const entry of entries) {
    const state = status(entry.funding, entry.funding.poll, now);
    if (state === "Funded") {
      balancePc -= entry.amountPc;
      if (entry.pollId === pollId) paidPc = entry.amountPc;
    } else if (state === "Open") {
      reservedPc += entry.amountPc;
      if (entry.pollId === pollId) {
        pledgePc = entry.amountPc;
        pledgeId = entry.id;
      }
    }
  }
  return { balancePc, reservedPc, availablePc: balancePc - reservedPc, pledgePc, paidPc, pledgeId };
}

async function snapshot(tx: Tx, pollId: string, userId: string | null, now = new Date()) {
  const poll = await publicPoll(tx, pollId);
  const funding = poll.funding;
  const wallet = userId ? await walletFor(tx, userId, pollId, now) : null;
  return {
    campaign: funding && {
      pollId, goalPc: funding.goalPc, purpose: funding.purpose, status: status(funding, poll, now),
      beneficiaryId: funding.beneficiaryId, beneficiary: funding.beneficiary,
      committedPc: total(funding.pledges), collectedPc: funding.fundedAt ? funding.goalPc : 0,
      backers: funding.pledges.length, closesAt: funding.closesAt, fundedAt: funding.fundedAt
    },
    wallet,
    canStart: !funding && open(poll, now) && poll.question.proposer === userId
  };
}

type Action = z.infer<typeof start> | z.infer<typeof pledge> | z.infer<typeof cancel>;
async function change(tx: Tx, pollId: string, action: Action) {
  const poll = await publicPoll(tx, pollId);
  const { funding, question } = poll;
  const now = new Date(), userId = action.actor;
  requireState(open(poll, now), 409, "This poll is not open for funding.");
  if ("goalPc" in action || "amountPc" in action) {
    requireState(question.community?.registryStatus === "Active" && !await tx.communityEmergencySuspension.findFirst({
      where: { communityId: question.community.id, status: "Active" }, select: { id: true }
    }), 423, "This community has paused funding.");
  }
  if ("goalPc" in action) {
    requireState(userId === question.proposer, 403, "Only the poll author can add a goal.");
    requireState(!funding, 409, "This poll already has a funding goal.");
    await tx.pollFunding.create({ data: {
      pollId, beneficiaryId: userId, purpose: action.purpose, goalPc: action.goalPc, closesAt: question.closesAt
    } });
    return;
  }
  requireState(funding && status(funding, poll, now) === "Open", 409, "This campaign is no longer accepting changes.");
  const existing = funding.pledges.find(entry => entry.userId === userId);
  if (!("amountPc" in action)) {
    if (userId === funding.beneficiaryId) {
      requireState(!action.pledgeId, 409, "The author has no pledge to cancel.");
      await tx.pollFunding.update({ where: { pollId }, data: { cancelledAt: now } });
    } else {
      requireState(existing && (existing.id === action.pledgeId || (!action.pledgeId && rehearsal())),
        409, "No matching pledge remains. Refresh to check your wallet.");
      await tx.pollPledge.update({ where: { id: existing.id }, data: { cancelledAt: now } });
    }
    return;
  }
  requireState(userId !== funding.beneficiaryId, 403, "You cannot pledge to your own campaign.");
  requireState(!existing, 409, "Cancel your current pledge before making a new one.");
  const next = total(funding.pledges) + action.amountPc;
  requireState(next <= funding.goalPc, 409, "Choose an amount within the remaining goal.");
  const wallet = await walletFor(tx, userId, pollId, now);
  requireState(action.amountPc <= wallet.availablePc, 409, "Your available demo balance is too low.");
  // Request IDs survive cancellation. A delayed retry cannot revive a
  // cancelled authorization, even after the same user makes a new pledge.
  requireState(action.requestId || rehearsal(), 400, "A pledge request ID is required.");
  if (action.requestId) requireState(!await tx.pollPledge.findUnique({ where: { id: action.requestId } }),
    409, "This authorization has already been used.");
  const acceptedAt = new Date();
  requireState(status(funding, poll, acceptedAt) === "Open", 409, "The funding deadline has passed.");
  await tx.pollPledge.create({ data: { id: action.requestId, pollId, userId, amountPc: action.amountPc, createdAt: acceptedAt } });
  if (next === funding.goalPc) {
    // This single transition posts all debits and the matching credit together.
    await tx.pollFunding.update({ where: { pollId }, data: { fundedAt: acceptedAt } });
  }
}

// One batch for the visible feed page. Never attach pledge rows or wallets to
// a question, activity record, voter list or public profile.
export async function feedFunding(pollIds: string[]) {
  if (!config.devMode || !config.demoMode || !pollIds.length) return new Map<string, never>();
  const campaigns = await prisma.pollFunding.findMany({
    where: {
      pollId: { in: pollIds }, cancelledAt: null,
      poll: { question: { audience: "Public", community: { visibility: "Public" } } }
    },
    select: {
      pollId: true, goalPc: true, fundedAt: true, closesAt: true, cancelledAt: true,
      poll: { select: pollView }, pledges: { where: { cancelledAt: null }, select: { amountPc: true } }
    }
  });
  const now = new Date();
  return new Map(campaigns.map(c => [c.pollId, {
    goalPc: c.goalPc, committedPc: total(c.pledges), status: status(c, c.poll, now)
  }]));
}
