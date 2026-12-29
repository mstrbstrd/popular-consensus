import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma, type Prisma } from "@pc/db";
import { hashJson, type ArtifactStorageAdapter } from "@pc/artifacts";
import { z } from "zod";
import { config } from "./config";
import { readPollRoundSnapshot } from "./poll-round";
import { requireState, withReviewErrors } from "./question-review";

type Tx = Prisma.TransactionClient;
type Hooks = {
  actor(request: FastifyRequest, reply: FastifyReply, claimed?: string): Promise<string | null>;
  session(request: FastifyRequest): Promise<{ userId: string } | null>;
};
const openingBalance = 150;
const releaseDelaySeconds = 7 * 24 * 60 * 60;
const minimumReviewSeconds = 48 * 60 * 60;
const amount = z.number().int().min(1).max(1_000_000);
const actor = z.string().min(1).max(256);
const requirePassingVote = z.boolean().default(false);
const start = z.object({ actor, goalPc: amount, purpose: z.string().trim().min(5).max(240), requirePassingVote }).strict();
const pledge = z.object({ actor, amountPc: amount, authorize: z.literal(true), requestId: z.string().uuid().optional(), requirePassingVote }).strict();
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
  status: true, roundSnapshotHash: true,
  question: { select: {
    id: true, proposer: true, status: true, audience: true, opensAt: true, closesAt: true,
    answerSchemaId: true, resultMode: true,
    community: { select: { id: true, visibility: true, registryStatus: true } }
  } }
} satisfies Prisma.PollSelect;

const reviewView = {
  resultChallengeEndsAt: true,
  result: { select: { resultArtifactHash: true } },
  resultChallenges: { select: {
    ruling: true, appealClosesAt: true, settledAt: true,
    appeals: { select: { status: true, resolvedAt: true } }
  } }
} satisfies Prisma.PollSelect;

async function publicPoll(tx: Tx, pollId: string) {
  const poll = await tx.poll.findUnique({
    where: { id: pollId }, select: {
      ...pollView, ...reviewView, funding: { include: {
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

function voteEligible(poll: PollView) {
  return !!poll.roundSnapshotHash && poll.question.answerSchemaId === "answer-binary-support-oppose" &&
    ["PeopleVote", "ShowBoth"].includes(poll.question.resultMode);
}

const fundingState = {
  fundedAt: true, cancelledAt: true, closesAt: true, goalReachedAt: true, requirePassingVote: true, decidedAt: true
} as const;
// Reuse the server's durable close record, including for pre-upgrade polls.
// A missing or late curator can never extend the announced voting deadline.
async function recordedClosures(tx: Tx, polls: PollView[]) {
  const ids = polls.filter(p => p.status !== "Open").map(p => p.question.id);
  const closed = new Map<string, Date>();
  if (!ids.length) return closed;
  const events = await tx.registryEvent.groupBy({
    by: ["subjectId"], where: { eventType: "PollClosed", subjectId: { in: ids } }, _min: { emittedAt: true }
  });
  for (const event of events) if (event._min.emittedAt) closed.set(event.subjectId, event._min.emittedAt);
  return closed;
}

function timing(closesAt: Date, recorded?: Date) {
  const end = recorded && recorded < closesAt ? recorded : closesAt;
  return { end, releaseAt: new Date(end.getTime() + releaseDelaySeconds * 1000) };
}

// Match the active governance set used by the review routes. Batch previews
// across communities so a feed page needs only one policy lookup.
async function reviewPeriods(tx: Tx, communities: string[], at: Date) {
  const periods = new Map<string, number>();
  if (!communities.length) return periods;
  const rules = await tx.governanceParameterSet.findMany({
    where: { communityId: { in: communities }, status: "Active", effectiveAt: { lte: at } },
    distinct: ["communityId"], orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }],
    select: { communityId: true, resultChallengeWindowHours: true }
  });
  for (const rule of rules) periods.set(rule.communityId, Math.max(minimumReviewSeconds, rule.resultChallengeWindowHours * 3600));
  return periods;
}

// Invoked under the question lock on publication, correction or restoration.
// Keep a longer announced deadline, even if governance changes later.
export async function startFundingReview(tx: Tx, pollId: string, publishedAt: Date) {
  const funding = await tx.pollFunding.findFirst({
    where: { pollId, requirePassingVote: true, goalReachedAt: { not: null }, cancelledAt: null, decidedAt: null },
    select: { poll: { select: { question: { select: { communityId: true } } } } }
  });
  const communityId = funding?.poll.question.communityId;
  if (!communityId) return;
  const periods = await reviewPeriods(tx, [communityId], publishedAt);
  const seconds = periods.get(communityId) ?? minimumReviewSeconds;
  const deadline = new Date(publishedAt.getTime() + seconds * 1000);
  await tx.poll.updateMany({
    where: { id: pollId, resultChallengeEndsAt: { lt: deadline } }, data: { resultChallengeEndsAt: deadline }
  });
}

type ReviewPoll = PollView & Prisma.PollGetPayload<{ select: typeof reviewView }>;

// A correction must be linked to the current artifact. A successful appeal
// can instead restore an earlier artifact, republishing it at resolvedAt.
async function reviewClocks(tx: Tx, polls: ReviewPoll[], now: Date) {
  const previews = polls.flatMap(p => !p.result && p.question.community ? [p.question.community.id] : []);
  const periods = await reviewPeriods(tx, previews, now);
  const published = polls.filter(p => p.result);
  const records = published.length ? await tx.registryEvent.findMany({
    where: {
      eventType: { in: ["ResultPublished", "ResultCorrected"] },
      subjectId: { in: published.map(p => p.question.id) }, newHash: { in: published.map(p => p.result!.resultArtifactHash) }
    },
    select: { eventType: true, subjectId: true, newHash: true, emittedAt: true }, orderBy: { emittedAt: "asc" }
  }) : [];
  const latest = new Map(records.map(e => [e.subjectId, e]));
  return (poll: ReviewPoll, awaiting: boolean) => {
    const event = latest.get(poll.question.id);
    let publishedAt = event && event.newHash === poll.result?.resultArtifactHash ? event.emittedAt : null;
    let revised = event?.eventType === "ResultCorrected";
    const disputes = poll.resultChallenges;
    for (const challenge of disputes) {
      if (challenge.ruling === "Rejected") continue;
      for (const appeal of challenge.appeals) {
        if (publishedAt && appeal.status === "Overturned" && appeal.resolvedAt && appeal.resolvedAt >= publishedAt) {
          publishedAt = appeal.resolvedAt;
          revised = true;
        }
      }
    }
    const challengeBlockedBy = disputes.some(c => c.appeals.some(a => a.status === "Expired")) ? "Expired"
      : disputes.some(c => c.ruling === "Pending") ? "Challenge"
      : disputes.some(c => c.appeals.some(a => a.status === "Pending")) ? "Appeal"
      : disputes.some(c => c.appealClosesAt && !c.settledAt) ? "Settlement" : null;
    // Apply the minimum even to a still-live publication from before the upgrade.
    const challengeEndsAt = publishedAt && new Date(Math.max(poll.resultChallengeEndsAt.getTime(),
      publishedAt.getTime() + minimumReviewSeconds * 1000));
    const challengeWindowSeconds = publishedAt && challengeEndsAt
      ? (challengeEndsAt.getTime() - publishedAt.getTime()) / 1000
      : periods.get(poll.question.community?.id ?? "") ?? minimumReviewSeconds;
    const challengeOpen = awaiting && !!challengeEndsAt && now < challengeEndsAt;
    return { publishedAt, challengeEndsAt, challengeOpen, challengeWindowSeconds, challengeBlockedBy, revised };
  };
}

function state(funding: Pick<Funding, keyof typeof fundingState>, poll: PollView, now: Date, recorded?: Date) {
  const { end, releaseAt } = timing(funding.closesAt, recorded);
  let status: string;
  if (funding.fundedAt) status = "Funded";
  else if (funding.cancelledAt) status = "Cancelled";
  else if (funding.requirePassingVote && funding.goalReachedAt) {
    status = funding.decidedAt ? "VoteFailed" : now >= releaseAt ? "Released" : "AwaitingVote";
  } else status = open(poll, now) && end > now ? "Open" : "Expired";
  return {
    status, closedAt: now >= end ? end : null,
    releaseAt: funding.requirePassingVote ? releaseAt : null,
    releasedAt: status === "Released" ? releaseAt : null,
    releaseDelaySeconds
  };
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
      select: { ...fundingState, poll: { select: pollView } }
    } }
  });
  let balancePc = openingBalance + (income._sum.goalPc ?? 0);
  let reservedPc = 0, pledgePc = 0, paidPc = 0;
  let pledgeId: string | null = null;
  const closed = await recordedClosures(tx, entries.filter(e => e.funding.requirePassingVote &&
    !e.funding.decidedAt && e.funding.goalReachedAt).map(e => e.funding.poll));
  for (const entry of entries) {
    const { poll } = entry.funding;
    const { status } = state(entry.funding, poll, now, closed.get(poll.question.id));
    if (status === "Funded") {
      balancePc -= entry.amountPc;
      if (entry.pollId === pollId) paidPc = entry.amountPc;
    } else if (status === "Open" || status === "AwaitingVote") {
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
  const closed = await recordedClosures(tx, funding ? [poll] : []);
  const progress = funding && state(funding, poll, now, closed.get(poll.question.id));
  const review = (await reviewClocks(tx, [poll], now))(poll, progress?.status === "AwaitingVote");
  const wallet = userId ? await walletFor(tx, userId, pollId, now) : null;
  return {
    campaign: funding && {
      pollId, goalPc: funding.goalPc, purpose: funding.purpose, ...progress,
      ...(funding.requirePassingVote && review),
      requirePassingVote: funding.requirePassingVote, goalReachedAt: funding.goalReachedAt ?? funding.fundedAt,
      decidedAt: funding.decidedAt, resultArtifactHash: funding.resultArtifactHash,
      finalSupport: funding.finalSupport, finalOppose: funding.finalOppose,
      beneficiaryId: funding.beneficiaryId, beneficiary: funding.beneficiary,
      committedPc: total(funding.pledges), collectedPc: funding.fundedAt ? funding.goalPc : 0,
      backers: funding.pledges.length, closesAt: funding.closesAt, fundedAt: funding.fundedAt
    },
    wallet, releaseDelaySeconds, challengeWindowSeconds: review.challengeWindowSeconds,
    canRequirePassingVote: voteEligible(poll),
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
    requireState(!action.requirePassingVote || voteEligible(poll), 409, "Choose a Support / Oppose poll that counts individual votes.");
    await tx.pollFunding.create({ data: {
      pollId, beneficiaryId: userId, purpose: action.purpose, goalPc: action.goalPc,
      closesAt: question.closesAt, requirePassingVote: action.requirePassingVote
    } });
    return;
  }
  requireState(funding && state(funding, poll, now).status === "Open", 409, "This campaign is no longer accepting changes.");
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
  requireState(action.requirePassingVote === funding.requirePassingVote, 409, "Review the collection rule and authorize it again.");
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
  requireState(state(funding, poll, acceptedAt).status === "Open", 409, "The funding deadline has passed.");
  await tx.pollPledge.create({ data: {
    id: action.requestId, pollId, userId, amountPc: action.amountPc,
    requirePassingVote: action.requirePassingVote, createdAt: acceptedAt
  } });
  if (next === funding.goalPc) {
    // Freeze the full set of authorizations. A conditional campaign remains
    // reserved across poll closure, result publication and any challenges.
    await tx.pollFunding.update({ where: { pollId }, data: {
      goalReachedAt: acceptedAt, fundedAt: funding.requirePassingVote ? null : acceptedAt
    } });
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
      pollId: true, goalPc: true, ...fundingState,
      poll: { select: { ...pollView, ...reviewView } }, pledges: { where: { cancelledAt: null }, select: { amountPc: true } }
    }
  });
  const now = new Date();
  const conditional = campaigns.filter(c => c.requirePassingVote).map(c => c.poll);
  const closed = await recordedClosures(prisma, conditional);
  const review = await reviewClocks(prisma, conditional, now);
  return new Map(campaigns.map(c => {
    const progress = state(c, c.poll, now, closed.get(c.poll.question.id));
    return [c.pollId, {
      goalPc: c.goalPc, committedPc: total(c.pledges),
      ...(c.requirePassingVote ? { requirePassingVote: true, ...progress, ...review(c.poll, progress.status === "AwaitingVote") }
        : { status: progress.status })
    }] as const;
  }));
}

const tallyCount = z.number().int().nonnegative().safe();
const countsSchema = z.object({ support: tallyCount, oppose: tallyCount, abstain: tallyCount }).strict();
const tallySchema = z.object({
  artifactKind: z.literal("result-artifact"), schemaVersion: z.literal("pc-result-artifact-v1"),
  pollId: z.string(), questionId: z.string(), roundSnapshotHash: z.string(), resultMode: z.string(),
  answerSchema: z.object({ answerSchemaId: z.literal("answer-binary-support-oppose") }),
  counts: countsSchema, turnout: tallyCount, invalidBallots: z.literal(0),
  proofReference: z.string(), privacyReport: z.object({ passes: z.literal(true), privacyThreshold: tallyCount }).passthrough(),
  tallyPublicationProof: z.object({ hash: z.string(), validationStatus: z.literal("Verified") })
});
const publicationSchema = z.object({
  artifactKind: z.literal("tally-publication-proof"), schemaVersion: z.literal("pc-tally-publication-proof-v1"),
  pollId: z.string(), questionId: z.string(), aggregateCountsHash: z.string(), validationStatus: z.literal("Verified"),
  validationChecks: z.array(z.object({ id: z.string(), ok: z.literal(true) })).nonempty()
});
const correctionSchema = z.object({
  artifactKind: z.literal("result-artifact-correction"), schemaVersion: z.literal("pc-result-artifact-correction-v1"),
  previousArtifactHash: z.string(), artifact: z.record(z.string(), z.unknown())
});

// Called inside result finalization, after the question lock and the challenge,
// appeal and bond checks. No caller can submit a pass/fail claim or a count.
export async function settleVoteFunding(tx: Tx, pollId: string, store: ArtifactStorageAdapter) {
  const funding = await tx.pollFunding.findFirst({
    where: { pollId, requirePassingVote: true, goalReachedAt: { not: null }, cancelledAt: null, decidedAt: null },
    include: { pledges: { where: { cancelledAt: null } } }
  });
  if (!funding) return;
  const hold = "Could not verify this campaign’s final result. Pledges remain reserved.";
  const poll = await tx.poll.findUniqueOrThrow({
    where: { id: pollId }, include: {
      result: true, question: { include: { community: true } }, resultChallenges: reviewView.resultChallenges
    }
  });
  const { question, result } = poll;
  const closed = await recordedClosures(tx, [poll]);
  const { releaseAt } = timing(funding.closesAt, closed.get(question.id));
  // Voting can still be finalized after the financial authorization has
  // expired. Never revive an expired pledge, even for a passing result.
  if (new Date() >= releaseAt) return;
  const now = new Date();
  const review = (await reviewClocks(tx, [poll], now))(poll, true);
  requireState(review.challengeEndsAt, 409, "The result needs a verified publication timestamp before finalization.");
  requireState(!review.challengeOpen, 409,
    `The result challenge window is still open. Finalize after ${review.challengeEndsAt.toISOString()}.`);
  requireState(result?.finalStatus === "Finalized" && poll.status === "ResultPublished" &&
    question.status === "Finalized" && question.audience === "Public" && question.community?.visibility === "Public" &&
    voteEligible(poll) && readPollRoundSnapshot(poll) && result.tallyPublicationProofHash &&
    funding.beneficiaryId === question.proposer && funding.closesAt.getTime() === question.closesAt.getTime() &&
    funding.goalReachedAt && funding.goalReachedAt < funding.closesAt && !funding.fundedAt &&
    funding.pledges.every(p => p.requirePassingVote && p.amountPc > 0 && p.createdAt <= funding.goalReachedAt!) &&
    total(funding.pledges) === funding.goalPc, 409, hold);

  const sealed = await store.verify(result.resultArtifactHash);
  requireState(sealed.valid, 409, hold);
  let document = sealed.value, reference = result.resultArtifactHash;
  // A correction wraps the original tally. Check the chain before using any
  // embedded counts, including after an appeal restores an earlier artifact.
  for (;;) {
    const correction = correctionSchema.safeParse(document);
    if (!correction.success) break;
    const { previousArtifactHash, artifact } = correction.data;
    requireState(hashJson(artifact) === previousArtifactHash && await tx.registryEvent.findFirst({
      where: { eventType: "ResultCorrected", subjectId: question.id, newHash: reference, previousHash: previousArtifactHash }
    }), 409, hold);
    document = artifact;
    reference = previousArtifactHash;
  }
  const resultData = tallySchema.safeParse(document);
  const proof = await store.verify(result.tallyPublicationProofHash);
  const proofData = publicationSchema.safeParse(proof.value);
  requireState(resultData.success && proof.valid && proofData.success && await tx.registryEvent.findFirst({
    where: { eventType: "ResultPublished", subjectId: question.id, newHash: reference }
  }), 409, hold);
  const tally = resultData.data, publication = proofData.data;
  const { support, oppose, abstain } = tally.counts;
  requireState(tally.pollId === pollId && tally.questionId === question.id && tally.resultMode === question.resultMode &&
    tally.roundSnapshotHash === poll.roundSnapshotHash && tally.turnout === result.turnout && result.invalidBallots === 0 &&
    support + oppose + abstain === tally.turnout && tally.turnout >= poll.privacyThreshold &&
    hashJson(tally.counts) === result.aggregateCountsHash && tally.privacyReport.privacyThreshold === poll.privacyThreshold &&
    hashJson(tally.privacyReport) === result.privacyReportHash && tally.proofReference === result.tallyPublicationProofHash &&
    tally.tallyPublicationProof.hash === result.tallyPublicationProofHash && publication.pollId === pollId &&
    publication.questionId === question.id && publication.aggregateCountsHash === result.aggregateCountsHash &&
    publication.validationChecks.some(check => check.id === "aggregate-counts-hash"), 409, hold);

  // A backer may be committing released credits on a different poll at the
  // deadline. Serialize that spend with this decision, then recheck the clock
  // after both artifact verification and any time waiting for wallet locks.
  await tx.$queryRaw`SELECT "id" FROM "UserAccount" WHERE "id" IN (
    SELECT "userId" FROM "PollPledge" WHERE "pollId" = ${pollId} AND "cancelledAt" IS NULL
  ) ORDER BY "id" FOR UPDATE`;
  const decidedAt = new Date();
  if (decidedAt >= releaseAt) return;
  await tx.pollFunding.update({
    where: { pollId, decidedAt: null, fundedAt: null, cancelledAt: null },
    data: { decidedAt, fundedAt: support > oppose ? decidedAt : null, finalSupport: support,
      finalOppose: oppose, resultArtifactHash: result.resultArtifactHash }
  });
}
