import { z } from "zod";
import { hashJson } from "@pc/artifacts";

const termsSchema = z.object({
  questionId: z.string(),
  version: z.number().int().positive(),
  bodyHash: z.string(),
  sponsorDisclosureHash: z.string().nullable(),
  answerSchemaId: z.string(),
  credentialSchemaId: z.string(),
  communityId: z.string().nullable(),
  audience: z.string(),
  resultMode: z.string(),
  authorityLevel: z.string(),
  adoptionPolicyId: z.string().nullable(),
  closesAt: z.string().datetime(),
  privacyThreshold: z.number().int().positive()
}).strict();

const snapshotSchema = z.object({
  schemaVersion: z.literal("pc-demo-round-v1"),
  terms: termsSchema,
  children: z.array(z.object({ id: z.string(), slug: z.string(), name: z.string(), path: z.string() }).strict())
}).strict();

export type PollRoundSnapshot = z.infer<typeof snapshotSchema>;
export type RoundQuestion = {
  id: string; version: number; bodyHash: string; sponsorDisclosureHash: string | null; answerSchemaId: string;
  credentialSchemaId: string; communityId: string | null; audience: string;
  resultMode: string; authorityLevel: string; adoptionPolicyId: string | null; closesAt: Date;
};

function roundTerms(question: RoundQuestion, privacyThreshold: number) {
  return termsSchema.parse({
    questionId: question.id, version: question.version, bodyHash: question.bodyHash,
    sponsorDisclosureHash: question.sponsorDisclosureHash,
    answerSchemaId: question.answerSchemaId, credentialSchemaId: question.credentialSchemaId,
    communityId: question.communityId, audience: question.audience, resultMode: question.resultMode,
    authorityLevel: question.authorityLevel, adoptionPolicyId: question.adoptionPolicyId,
    closesAt: question.closesAt.toISOString(), privacyThreshold
  });
}

// Freeze the announced terms and group arrangement, never a membership/turnout roster.
export function createPollRoundSnapshot(
  question: RoundQuestion, privacyThreshold: number, children: PollRoundSnapshot["children"]
) {
  const snapshot = snapshotSchema.parse({
    schemaVersion: "pc-demo-round-v1", terms: roundTerms(question, privacyThreshold),
    children: [...children].sort((left, right) => left.id.localeCompare(right.id))
  });
  return { snapshot, json: JSON.stringify(snapshot), hash: hashJson(snapshot) };
}

export function readPollRoundSnapshot(poll: {
  question: RoundQuestion; privacyThreshold: number; credentialSchemaId?: string;
  roundSnapshotJson: string | null; roundSnapshotHash: string | null;
}): PollRoundSnapshot | null {
  try {
    if (!poll.roundSnapshotJson || !poll.roundSnapshotHash) return null;
    if (poll.credentialSchemaId && poll.credentialSchemaId !== poll.question.credentialSchemaId) return null;
    const snapshot = snapshotSchema.parse(JSON.parse(poll.roundSnapshotJson));
    if (new Set(snapshot.children.map((child) => child.id)).size !== snapshot.children.length) return null;
    if (hashJson(snapshot) !== poll.roundSnapshotHash) return null;
    if (hashJson(snapshot.terms) !== hashJson(roundTerms(poll.question, poll.privacyThreshold))) return null;
    return snapshot;
  } catch {
    return null;
  }
}
