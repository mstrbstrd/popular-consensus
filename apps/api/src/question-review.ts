import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ArtifactStorageAdapter } from "@pc/artifacts";
import { resubmissionWindow, resubmitRequest, submissionHash } from "./question-resubmission";
import { prisma, type Prisma, type QuestionSubmission } from "@pc/db";
import { CreateQuestionRequestSchema } from "@pc/shared";
import { nanoid } from "nanoid";
import { z } from "zod";

type Tx = Prisma.TransactionClient;
type Draft = z.infer<typeof CreateQuestionRequestSchema>;
export type Publication = {
  id: string; actor: string; appealedAt: Date | null; originalQuestionId: string | null;
  originalSponsor?: { hash: string; path: string };
};
type Hooks = {
  artifacts: ArtifactStorageAdapter;
  actor(request: FastifyRequest, reply: FastifyReply, claimed?: string): Promise<string | null>;
  direct(userId: string): Prisma.CommunityMemberWhereInput;
  source: Prisma.CommunityMembershipSourceWhereInput;
  publish(draft: Draft, reply: FastifyReply, publication: Publication): Promise<unknown>;
};

const actorId = z.string().min(1);
const setting = z.object({ actor: actorId, enabled: z.boolean(), rule: z.string().trim().max(280) })
  .strict().refine(s => !s.enabled || s.rule.length > 0);
const assignment = z.object({ actor: actorId, userId: actorId, grant: z.boolean() }).strict();
const councilAgreement = z.object({ actor: actorId, homeCommunityId: actorId, grant: z.boolean() }).strict();
const feedback = {
  actor: actorId, reason: z.string().trim().min(5).max(400), code: z.enum(["Unserious", "OffTopic", "Other"])
};
const decision = z.discriminatedUnion("action", [
  z.object({ actor: actorId, action: z.literal("Publish") }).strict(),
  z.object({ ...feedback, action: z.literal("Decline") }).strict(),
  z.object({ ...feedback, action: z.literal("Suggest"), destinationId: actorId }).strict()
]);
const response = z.object({ actor: actorId, action: z.enum(["Redirect", "Withdraw"]) }).strict();
const appeal = z.object({ actor: actorId, reason: feedback.reason }).strict();
const ruling = appeal.extend({ action: z.enum(["Uphold", "Reopen"]) });
const group = { kind: "Group", registryStatus: "Active" };
const publicGroup = { ...group, visibility: "Public" };
const policy = { select: { enabled: true, rule: true } };
const stale = "This request has already changed. Refresh the review list.";

class ReviewError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function withReviewErrors<T>(reply: FastifyReply, work: () => Promise<T>) {
  reply.header("Cache-Control", "private, no-store");
  try { return await work(); }
  catch (error) {
    if (error instanceof ReviewError) return reply.code(error.status).send({ error: error.message });
    throw error;
  }
}

export function requireState(value: unknown, status = 409, message = stale): asserts value {
  if (!value) throw new ReviewError(status, message);
}

// Locking the group serializes policy and assignment edits with decisions.
// This also covers the first opt-in when no policy row exists yet.
export async function lockGroup(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Community" WHERE "id" = ${id} FOR UPDATE`;
  const found = await tx.community.findFirst({ where: { id, ...group }, include: { reviewPolicy: policy } });
  requireState(found, 409, "Choose an active group.");
  requireState(!await tx.communityEmergencySuspension.findFirst({
    where: { communityId: id, status: "Active" }, select: { id: true }
  }), 423, "This group has paused actions.");
  return found;
}

function entry(draft: Draft, rule: string, sourceId?: string) {
  return { id: "submission-" + nanoid(16), communityId: draft.communityId, authorId: draft.proposer, draft, rule, sourceId };
}

function publicSubmission(row: QuestionSubmission, name: string, visibility: string, viewer: string, targets: Map<string, string>) {
  const { title, body, audience } = CreateQuestionRequestSchema.parse(row.draft);
  return {
    id: row.id, title, body, audience, mine: row.authorId === viewer,
    communityId: row.communityId, communityName: name, rule: row.rule,
    createdAt: row.createdAt, status: row.status, reason: row.reason, code: row.code,
    ...(row.appealedAt ? { appeal: {
      originalCode: row.declineCode, originalReason: row.declineReason,
      reason: row.appealReason, outcome: row.appealOutcome, ruling: row.appealRuling
    } } : {}),
    questionId: row.questionId, destinationId: row.destinationId,
    destinationName: row.destinationId ? targets.get(row.destinationId) ?? null : null,
    ...(row.originalQuestionId && { originalQuestionId: row.originalQuestionId, submissionHash: submissionHash(row) }),
    canRedirect: !row.originalQuestionId && visibility === "Public" && audience === "Public"
  };
}

export function registerQuestionReview(app: FastifyInstance, hooks: Hooks) {
  // Only public, independently owned groups can supply outside reviewers.
  // Check each person again when referring a specific appeal.
  function councilOptions(communityId: string, owner: string): Prisma.CommunityWhereInput {
    return {
      ...publicGroup, id: { not: communityId }, createdBy: { not: owner },
      emergencySuspensions: { none: { status: "Active" } },
      memberships: {
        none: { role: "Owner", status: "Active", userId: owner },
        some: { status: "Active", appealJuror: { is: { role: { in: ["Council", "Arbitrator"] } } } }
      }
    };
  }

  app.post("/communities/:id/appeal-council", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = councilAgreement.safeParse(request.body);
    requireState(parsed.success, 400, "Give a group owner, a council's home group and a grant or revocation.");
    const { actor, homeCommunityId, grant } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id: communityId } = request.params as { id: string };
    await prisma.$transaction(async tx => {
      const target = await lockGroup(tx, communityId);
      await authorize(tx, communityId, actor, true);
      const key = { communityId, homeCommunityId };
      if (grant) {
        requireState(target.visibility === "Public" && await tx.community.findFirst({
          where: { AND: [councilOptions(communityId, actor), { id: homeCommunityId }] }
        }), 409, "Choose a separate public group with a different owner and council delegates or arbitrators.");
        await tx.appealCouncilPartner.upsert({
          where: { communityId_homeCommunityId: key }, create: { ...key, approvedBy: actor, approvedAt: new Date() }, update: {}
        });
      } else {
        await tx.appealCouncilPartner.deleteMany({ where: key });
        await tx.jurorAssignment.updateMany({
          where: { councilHomeId: homeCommunityId, status: "Selected", question: { communityId }, challengeAppeal: { status: "Pending" } },
          data: { status: "Withdrawn" }
        });
      }
    });
    return { homeCommunityId, grant };
  }));

  // A directory listing alone does not mean anyone can handle a handoff.
  // An inherited membership does not supply a local reviewer either.
  async function destinationsFor(tx: Tx, id?: string, authorId?: string) {
    const candidates = await tx.community.findMany({
      where: { ...publicGroup, id, emergencySuspensions: { none: { status: "Active" } },
        memberships: { some: { status: "Active" } } },
      select: {
        id: true, name: true, slug: true, credentialSchemaId: true, reviewPolicy: policy,
        membershipSources: { where: hooks.source, select: { userId: true } },
        memberships: { where: { status: "Active" }, select: { userId: true, role: true } },
        questionModerators: { select: { userId: true } }
      },
      orderBy: { name: "asc" }
    });
    return candidates.filter(candidate => {
      const direct = new Set(candidate.membershipSources.map(m => m.userId));
      const assigned = new Set(candidate.questionModerators.map(m => m.userId));
      return candidate.memberships.some(m => m.userId !== authorId && direct.has(m.userId) &&
        (m.role === "Owner" || m.role === "Moderator" || assigned.has(m.userId)));
    });
  }

  async function authorize(tx: Tx, communityId: string, actor: string, ownerOnly = false) {
    const member = await tx.communityMember.findFirst({
      where: { communityId, ...hooks.direct(actor) }, select: { role: true }
    });
    if (member?.role === "Owner") return;
    if (!ownerOnly && member && (member.role === "Moderator" || await tx.questionModerator.findUnique({
      where: { communityId_userId: { communityId, userId: actor } }
    }))) return;
    throw new ReviewError(403, ownerOnly ? "Only this group’s owner can change its review settings." : "Only this group’s moderators can decide.");
  }

  app.get("/question-reviews", (request, reply) => withReviewErrors(reply, async () => {
    const viewer = await hooks.actor(request, reply, (request.query as { userId?: string }).userId);
    if (!viewer) return;
    const assignments = await prisma.communityMember.findMany({
      where: { AND: [hooks.direct(viewer), { community: { is: {
        ...group, OR: [{ questionModerators: { some: { userId: viewer } } },
          { memberships: { some: { userId: viewer, role: { in: ["Moderator", "Owner"] } } } }]
      } } }] },
      select: { role: true, community: { select: { id: true, name: true, visibility: true, reviewPolicy: policy } } }
    });
    const groups = await Promise.all(assignments.map(async ({ role, community }) => {
      const { id, name, reviewPolicy } = community;
      const owner = role === "Owner";
      const roster = owner ? await prisma.community.findUniqueOrThrow({
        where: { id }, select: {
          membershipSources: { where: hooks.source, select: { userId: true } },
          memberships: { where: { role: "Member", status: "Active" }, select: {
            user: { select: { id: true, displayName: true } }, appealJuror: { select: { role: true } }
          } },
          questionModerators: { select: { userId: true } }
        }
      }) : null;
      const direct = new Set(roster?.membershipSources.map(m => m.userId));
      const assigned = new Set(roster?.questionModerators.map(m => m.userId));
      const members = (roster?.memberships ?? []).filter(m => direct.has(m.user.id))
        .map(({ user, appealJuror }) => ({
          ...user, moderator: assigned.has(user.id), appealJuror: !!appealJuror, appealJurorRole: appealJuror?.role ?? null
        }));
      const councilPartners = owner && community.visibility === "Public" ? (await prisma.community.findMany({
        where: { ...publicGroup, OR: [
          councilOptions(id, viewer), { councilReferrals: { some: { communityId: id } } }
        ] },
        select: {
          id: true, name: true, councilReferrals: { where: { communityId: id }, select: { communityId: true } },
          memberships: { where: { status: "Active", appealJuror: { is: { role: { in: ["Council", "Arbitrator"] } } } },
            select: { appealJuror: { select: { role: true } } } }
        },
        orderBy: [{ name: "asc" }, { id: "asc" }]
      })).map(({ id, name, councilReferrals, memberships }) => {
        const arbitrators = memberships.filter(m => m.appealJuror?.role === "Arbitrator").length;
        const delegates = memberships.filter(m => m.appealJuror?.role === "Council").length;
        return { id, name, enabled: councilReferrals.length > 0, ...(arbitrators > 0 && { arbitrators, delegates }) };
      }) : undefined;
      return { id, name, role: owner ? "Owner" : "Moderator", members, councilPartners,
        enabled: reviewPolicy?.enabled ?? false, rule: reviewPolicy?.rule ?? "" };
    }));
    const destinations = (await destinationsFor(prisma)).map(({ id, name }) => ({ id, name }));
    const targets = new Map(destinations.map(target => [target.id, target.name]));
    const rows = await prisma.questionSubmission.findMany({
      where: { OR: [
        { authorId: viewer },
        { communityId: { in: groups.map(g => g.id) }, status: { not: "Withdrawn" },
          AND: [
            { OR: [{ declinedBy: null }, { declinedBy: { not: viewer } }] },
            { OR: [{ status: { in: ["Pending", "Appealed"] } }, { decidedBy: viewer }, { ruledBy: viewer }] }
          ] }
      ] },
      include: { community: { select: { name: true, visibility: true } } },
      orderBy: { createdAt: "desc" }
    });
    return { groups, destinations, submissions: rows.map(row =>
      publicSubmission(row, row.community.name, row.community.visibility, viewer, targets)) };
  }));

  app.post("/communities/:id/question-review", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = setting.safeParse(request.body);
    requireState(parsed.success, 400, "Provide a group rule of up to 280 characters when review is enabled.");
    const { actor, enabled, rule } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id } = request.params as { id: string };
    await prisma.$transaction(async tx => {
      await lockGroup(tx, id);
      await authorize(tx, id, actor, true);
      const changes = { enabled, rule, updatedBy: actor };
      await tx.questionReviewPolicy.upsert({ where: { communityId: id }, create: { communityId: id, ...changes }, update: changes });
    });
    return { enabled, rule };
  }));

  app.post("/communities/:id/question-moderators", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = assignment.safeParse(request.body);
    requireState(parsed.success, 400, "Choose a group member.");
    const { actor, userId, grant } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id: communityId } = request.params as { id: string };
    await prisma.$transaction(async tx => {
      await lockGroup(tx, communityId);
      await authorize(tx, communityId, actor, true);
      if (!grant) return tx.questionModerator.deleteMany({ where: { communityId, userId } });
      const target = await tx.communityMember.findFirst({
        where: { communityId, ...hooks.direct(userId), role: "Member" }
      });
      requireState(target, 403, "Choose an active direct member of this group.");
      await tx.questionModerator.upsert({
        where: { communityId_userId: { communityId, userId } },
        create: { communityId, userId, assignedBy: actor }, update: {}
      });
    });
    return { userId, moderator: grant };
  }));

  async function target(tx: Tx, destinationId: string, draft: Draft, visibility: string) {
    requireState(draft.audience === "Public" && visibility === "Public", 403, "Restricted questions cannot move to another feed.");
    const [destination] = await destinationsFor(tx, destinationId, draft.proposer);
    requireState(destination && destination.id !== draft.communityId, 400,
      "Choose another public group with an active moderator who is not the author.");
    return destination;
  }

  async function verifiedSponsor(hash: string | null) {
    const sponsor = hash && await hooks.artifacts.verify<{ disclosure?: string }>(hash).catch(() => null);
    requireState(sponsor && sponsor.valid && typeof sponsor.value?.disclosure === "string",
      409, "The original sponsor disclosure could not be verified.");
    return { hash: sponsor.hash, path: sponsor.path, disclosure: sponsor.value.disclosure };
  }

  app.post("/questions/:questionId/resubmit", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = resubmitRequest.safeParse(request.body);
    requireState(parsed.success, 400, "Give the author, a title of up to 240 characters and a body of up to 10,000 characters.");
    const { actor, title, body } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { questionId } = request.params as { questionId: string };
    const source = await prisma.question.findUnique({
      where: { id: questionId }, select: { communityId: true, proposer: true }
    });
    requireState(source, 404, "Question not found.");
    requireState(source.proposer === actor, 403, "Only the original author can resubmit this question.");
    const { communityId } = source;
    requireState(communityId, 409, "The original group is unavailable.");
    const result = await prisma.$transaction(async tx => {
      // Same lock order as challenge settlement. Even simultaneous submissions
      // can create only one review, with no change to the earlier question.
      const community = await lockGroup(tx, communityId);
      await tx.$queryRaw`SELECT "id" FROM "Question" WHERE "id" = ${questionId} FOR UPDATE`;
      const outcome = { select: { finalRuling: true, settledAt: true } };
      const original = await tx.question.findUniqueOrThrow({
        where: { id: questionId },
        include: { challenges: outcome, poll: { select: { resultChallenges: outcome } }, resubmission: { select: { id: true } } }
      });
      requireState(original.communityId === communityId && original.proposer === actor);
      if (community.visibility === "Private" || original.audience === "Members") {
        requireState(original.audience === "Members" && await tx.communityMember.findFirst({
          where: { communityId, ...hooks.direct(actor) }
        }), 403, "Resubmission requires access to the original audience.");
      }
      const window = resubmissionWindow(original);
      requireState(window, 409, "Only a question closed without a final decision can be resubmitted.");
      const now = new Date();
      if (now < window.eligibleAt) return { ...window, submission: null };
      requireState(!original.resubmission, 409, "This question has already been resubmitted.");
      const sponsor = await verifiedSponsor(original.sponsorDisclosureHash);
      const draft = CreateQuestionRequestSchema.parse({
        title, body, sponsorDisclosure: sponsor.disclosure,
        proposer: actor, communityId, audience: original.audience, resultMode: original.resultMode,
        topicIds: original.topicIds, geoScope: original.geoScope ?? "", methodologyLabel: original.methodologyLabel,
        answerSchemaId: original.answerSchemaId, credentialSchemaId: original.credentialSchemaId
      });
      const row = await tx.questionSubmission.create({
        data: { ...entry(draft, community.reviewPolicy?.enabled ? community.reviewPolicy.rule : ""),
          originalQuestionId: original.id, createdAt: now }
      });
      return { ...window, submission: publicSubmission(row, community.name, community.visibility, actor, new Map()) };
    });
    if (!result.submission) return reply.code(409).send({
      error: "Wait until the seven-day cooling period ends.", eligibleAt: result.eligibleAt
    });
    return reply.code(202).send(result);
  }));

  app.post("/question-reviews/:id/decision", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = decision.safeParse(request.body);
    requireState(parsed.success, 400, "Choose a valid action and include a reason of 5 to 400 characters for feedback.");
    const input = parsed.data;
    if (!await hooks.actor(request, reply, input.actor)) return;
    const { id } = request.params as { id: string };
    const row = await prisma.questionSubmission.findUnique({ where: { id } });
    requireState(row, 404, "Submission not found.");
    requireState(row.authorId !== input.actor, 403, "A different moderator must review your question.");
    requireState(row.declinedBy !== input.actor, 403, "A different moderator must review a reopened question.");
    const draft = CreateQuestionRequestSchema.parse(row.draft);
    if (input.action === "Publish") {
      await authorize(prisma, row.communityId, input.actor);
      requireState(row.status === "Pending");
      const { originalQuestionId } = row;
      const original = originalQuestionId && await prisma.question.findUniqueOrThrow({
        where: { id: originalQuestionId }, select: { sponsorDisclosureHash: true }
      });
      const originalSponsor = original ? await verifiedSponsor(original.sponsorDisclosureHash) : undefined;
      requireState(!originalSponsor || originalSponsor.disclosure === draft.sponsorDisclosure);
      return hooks.publish(draft, reply, { actor: input.actor, id, appealedAt: row.appealedAt, originalQuestionId, originalSponsor });
    }
    const destinationId = input.action === "Suggest" ? input.destinationId : null;
    requireState(!destinationId || !row.originalQuestionId, 409, "A resubmission must stay in the original group.");
    const status = destinationId ? "Suggested" : "Declined";
    requireState(row.status === "Pending");
    await prisma.$transaction(async tx => {
      const community = await lockGroup(tx, row.communityId);
      await authorize(tx, row.communityId, input.actor);
      if (destinationId) await target(tx, destinationId, draft, community.visibility);
      const changed = await tx.questionSubmission.updateMany({
        where: { id, status: "Pending", appealedAt: row.appealedAt },
        data: { status, destinationId, code: input.code, reason: input.reason, decidedBy: input.actor, decidedAt: new Date() }
      });
      requireState(changed.count === 1);
    });
    return { status };
  }));

  // A private editorial appeal precedes publication and never creates a bond or registry challenge.
  app.post("/question-reviews/:id/appeal", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = appeal.safeParse(request.body);
    requireState(parsed.success, 400, "Explain your appeal in 5 to 400 characters.");
    const { actor, reason } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id } = request.params as { id: string };
    await prisma.$transaction(async tx => {
      const row = await tx.questionSubmission.findUnique({ where: { id } });
      requireState(row, 404, "Submission not found.");
      requireState(row.authorId === actor, 403, "Only the author can appeal.");
      requireState(row.status === "Declined" && !row.appealedAt && row.decidedBy && row.decidedAt && row.reason && row.code);
      await lockGroup(tx, row.communityId);
      const changed = await tx.questionSubmission.updateMany({
        where: { id, authorId: actor, status: "Declined", appealedAt: null },
        data: {
          status: "Appealed", appealedAt: new Date(), appealReason: reason,
          declinedAt: row.decidedAt, declinedBy: row.decidedBy, declineCode: row.code, declineReason: row.reason
        }
      });
      requireState(changed.count === 1);
    });
    return { status: "Appealed" };
  }));

  app.post("/question-reviews/:id/appeal-decision", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = ruling.safeParse(request.body);
    requireState(parsed.success, 400, "Choose an appeal outcome and explain it in 5 to 400 characters.");
    const { actor, action, reason } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id } = request.params as { id: string };
    const status = action === "Reopen" ? "Pending" : "Upheld";
    await prisma.$transaction(async tx => {
      const row = await tx.questionSubmission.findUnique({ where: { id } });
      requireState(row, 404, "Submission not found.");
      requireState(actor !== row.authorId && actor !== row.declinedBy, 403, "A different moderator must decide this appeal.");
      requireState(row.status === "Appealed");
      await lockGroup(tx, row.communityId);
      await authorize(tx, row.communityId, actor);
      const changed = await tx.questionSubmission.updateMany({
        where: { id, status: "Appealed", appealedAt: { not: null }, declinedBy: { not: actor }, appealOutcome: null },
        data: {
          status, appealOutcome: action, appealRuling: reason, ruledBy: actor, ruledAt: new Date(),
          ...(action === "Reopen" ? { code: null, reason: null, decidedBy: null, decidedAt: null } : {})
        }
      });
      requireState(changed.count === 1);
    });
    return { status };
  }));

  app.post("/question-reviews/:id/response", (request, reply) => withReviewErrors(reply, async () => {
    const parsed = response.safeParse(request.body);
    requireState(parsed.success, 400, "Choose to send the question or withdraw it.");
    const { actor, action } = parsed.data;
    if (!await hooks.actor(request, reply, actor)) return;
    const { id } = request.params as { id: string };
    const row = await prisma.questionSubmission.findUnique({ where: { id } });
    requireState(row, 404, "Submission not found.");
    requireState(row.authorId === actor, 403, "Only the author can respond.");
    const status = action === "Withdraw" ? "Withdrawn" : "Redirected";
    return prisma.$transaction(async tx => {
      const changed = await tx.questionSubmission.updateMany({
        where: { id, status: action === "Withdraw" ? { in: ["Pending", "Suggested", "Appealed"] } : "Suggested" },
        data: { status, respondedAt: new Date() }
      });
      requireState(changed.count === 1);
      if (action === "Withdraw") return { status };
      requireState(row.destinationId && !row.originalQuestionId);
      const { visibility } = await tx.community.findUniqueOrThrow({ where: { id: row.communityId } });
      const draft = CreateQuestionRequestSchema.parse(row.draft);
      const to = await target(tx, row.destinationId, draft, visibility);
      const redirected = {
        ...draft, communityId: to.id, credentialSchemaId: to.credentialSchemaId,
        geoScope: to.name, topicIds: ["community", to.slug],
        methodologyLabel: "Answered by participants in " + to.name + " who chose to take part"
      };
      const next = await tx.questionSubmission.create({
        data: entry(redirected, to.reviewPolicy?.enabled ? to.reviewPolicy.rule : "", row.id)
      });
      return { status, submission: { id: next.id, status: next.status } };
    });
  }));

  return {
    async enqueue(input: Draft) {
      return prisma.$transaction(async tx => {
        const community = await lockGroup(tx, input.communityId);
        requireState(community.reviewPolicy?.enabled, 409, "The group’s rule changed. Check it and submit again.");
        const row = await tx.questionSubmission.create({ data: entry(input, community.reviewPolicy.rule) });
        return publicSubmission(row, community.name, community.visibility, input.proposer, new Map());
      });
    },

    // Run inside the ordinary question creation transaction. A competing
    // action cannot leave a second question, poll, bond or public activity.
    async claim(tx: Tx, draft: Draft, questionId: string, publication?: Publication) {
      if (!publication) {
        await tx.$queryRaw`SELECT "id" FROM "Community" WHERE "id" = ${draft.communityId} FOR SHARE`;
        const current = await tx.questionReviewPolicy.findUnique({ where: { communityId: draft.communityId } });
        requireState(!current?.enabled, 409, "Review is now enabled. Check the rule and resubmit.");
        return;
      }
      const group = await lockGroup(tx, draft.communityId);
      await authorize(tx, draft.communityId, publication.actor);
      if (publication.originalQuestionId) {
        requireState(await tx.question.findFirst({ where: {
          id: publication.originalQuestionId, status: "Expired", communityId: draft.communityId,
          proposer: draft.proposer, audience: draft.audience, sponsorDisclosureHash: publication.originalSponsor?.hash
        } }), 409, "The original question no longer matches this review.");
        if (group.visibility === "Private" || draft.audience === "Members") {
          requireState(draft.audience === "Members" && await tx.communityMember.findFirst({
            where: { communityId: draft.communityId, ...hooks.direct(draft.proposer) }
          }), 403, "Publication requires access to the original audience.");
        }
      }
      const changed = await tx.questionSubmission.updateMany({
        // Pin the review round so an in-flight approval cannot skip an intervening appeal.
        where: { id: publication.id, communityId: draft.communityId, authorId: draft.proposer,
          status: "Pending", appealedAt: publication.appealedAt, originalQuestionId: publication.originalQuestionId },
        data: { status: "Published", questionId, decidedBy: publication.actor, decidedAt: new Date() }
      });
      requireState(changed.count === 1);
    }
  };
}
