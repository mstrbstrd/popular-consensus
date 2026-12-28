import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

export const LocalHelpReasonCodes = ["AccessProblem", "MissingConfirmation", "QuestionConcern", "OtherProcessIssue"] as const;

const FileLocalHelpRequestSchema = z.object({
  requestId: z.string().regex(/^hrq_[a-f0-9]{32}$/),
  capability: z.string().regex(/^pc_help_[A-Za-z0-9_-]{43}$/),
  reasonCode: z.enum(LocalHelpReasonCodes),
  // An optional question identifier supplies context, never evidence of voting.
  // Do not look it up: absence and existence must produce the same filing path.
  questionRef: z.string().regex(/^question-[A-Za-z0-9_-]{1,120}$/).optional(),
  questionVersion: z.number().int().positive().optional(),
  questionBodyHash: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional()
}).strict().refine((data) => {
  const context = [data.questionRef, data.questionVersion, data.questionBodyHash];
  return context.every((value) => value === undefined) || context.every((value) => value !== undefined);
});
const CheckLocalHelpRequestSchema = z.object({
  caseId: z.string().regex(/^help_[a-f0-9]{32}$/),
  capability: z.string().regex(/^pc_help_[A-Za-z0-9_-]{43}$/)
}).strict();

type LocalHelpRequestRecord = {
  id: string;
  questionRef: string | null;
  questionVersion: number | null;
  questionBodyHash: string | null;
  reasonCode: string;
  capabilityHash: string;
  filedAt: Date;
  status: string;
};

export type LocalHelpRequestDependencies = {
  isLocalDemo: () => boolean;
  store: {
    create: (args: { data: LocalHelpRequestRecord }) => Promise<LocalHelpRequestRecord>;
    findUnique: (args: { where: { id: string } }) => Promise<LocalHelpRequestRecord | null>;
  };
  now?: () => Date;
};

const unavailable = { error: "Local help requests are unavailable here." };
const denied = { error: "That checking reference is not available. Check your saved receipt." };

function privateReply(reply: FastifyReply) {
  return reply.header("Cache-Control", "no-store").header("Pragma", "no-cache");
}

function capabilityDigest(caseId: string, capability: string) {
  return createHash("sha256").update(JSON.stringify(["popular-consensus-local-help-capability-v1", caseId, capability])).digest();
}

function ownsRecord(record: LocalHelpRequestRecord | null, caseId: string, capability: string) {
  const hashValid = typeof record?.capabilityHash === "string" && /^[a-f0-9]{64}$/.test(record.capabilityHash);
  const expected = hashValid ? Buffer.from(record!.capabilityHash, "hex") : Buffer.alloc(32);
  const matches = timingSafeEqual(capabilityDigest(caseId, capability), expected);
  return Boolean(record && record.id === caseId && hashValid && matches && record.status === "Recorded");
}

function receiptFor(record: LocalHelpRequestRecord) {
  return {
    caseId: record.id,
    filedAt: record.filedAt.toISOString(),
    status: "Recorded" as const,
    scope: "LocalRehearsal" as const,
    reviewerAssigned: false,
    contextStatus: record.questionRef ? "FilerSuppliedUnverified" as const : "NotProvided" as const,
    message: "Your help request is recorded locally. No independent reviewer is assigned.",
    limits: "This records a local request only. It does not change a vote, result or deadline, or establish an authoritative appeal."
  };
}

/** A free local filing exercise, separate from authenticated or public civic records. */
export function registerHelpRequestRoutes(app: FastifyInstance, dependencies: LocalHelpRequestDependencies) {
  const now = dependencies.now ?? (() => new Date());
  const routeOptions = { logLevel: "silent" as const, bodyLimit: 2048 };

  app.post("/demo/help-requests", routeOptions, async (request, reply) => {
    privateReply(reply);
    if (!dependencies.isLocalDemo()) return reply.code(404).send(unavailable);
    const parsed = FileLocalHelpRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Use a prepared checking reference, a listed reason and optional versioned question context. Do not send answers or personal details." });
    }
    const input = parsed.data;
    const caseId = `help_${input.requestId.slice(4)}`;
    const sameMeaning = (record: LocalHelpRequestRecord) => record.reasonCode === input.reasonCode
      && record.questionRef === (input.questionRef ?? null)
      && record.questionVersion === (input.questionVersion ?? null)
      && record.questionBodyHash === (input.questionBodyHash ?? null);
    const returnEarlier = (record: LocalHelpRequestRecord) => {
      if (!ownsRecord(record, caseId, input.capability)) return reply.code(404).send(denied);
      if (!sameMeaning(record)) return reply.code(409).send({ error: "This prepared request already has different details. Keep its original reference; checking will not change it." });
      return reply.code(200).send({ receipt: receiptFor(record) });
    };
    try {
      const earlier = await dependencies.store.findUnique({ where: { id: caseId } });
      if (earlier) return returnEarlier(earlier);
      const record = await dependencies.store.create({ data: {
        id: caseId,
        questionRef: input.questionRef ?? null,
        questionVersion: input.questionVersion ?? null,
        questionBodyHash: input.questionBodyHash ?? null,
        reasonCode: input.reasonCode,
        capabilityHash: capabilityDigest(caseId, input.capability).toString("hex"),
        filedAt: now(),
        status: "Recorded"
      } });
      return reply.code(201).send({ receipt: receiptFor(record) });
    } catch {
      // A concurrent exact retry can lose the unique insert race. Re-read only
      // this same prepared request; never create another case to work around it.
      try {
        const earlier = await dependencies.store.findUnique({ where: { id: caseId } });
        if (earlier) return returnEarlier(earlier);
      } catch { /* Keep the outcome uncertain when storage is unavailable. */ }
      return reply.code(503).send({ error: "We could not confirm this filing. Keep the prepared reference and check its status before retrying this same request." });
    }
  });

  app.post("/demo/help-requests/status", routeOptions, async (request, reply) => {
    privateReply(reply);
    if (!dependencies.isLocalDemo()) return reply.code(404).send(unavailable);
    const parsed = CheckLocalHelpRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Use the case ID and secret checking reference from your saved receipt." });
    try {
      const record = await dependencies.store.findUnique({ where: { id: parsed.data.caseId } });
      // Unknown and wrong references perform the same fixed-length comparison
      // and return the same denial. This does not promise network timing privacy.
      if (!ownsRecord(record, parsed.data.caseId, parsed.data.capability)) return reply.code(404).send(denied);
      // ownsRecord establishes record existence without returning private context.
      if (!record) return reply.code(404).send(denied);
      return { receipt: receiptFor(record) };
    } catch {
      return reply.code(503).send({ error: "Checking is unavailable. Your request may still be recorded locally." });
    }
  });
}
