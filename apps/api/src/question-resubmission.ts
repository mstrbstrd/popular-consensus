import { hashJson } from "@pc/artifacts";
import { prisma, type QuestionSubmission } from "@pc/db";
import { z } from "zod";

export const resubmitRequest = z.object({
  actor: z.string().min(1),
  title: z.string().trim().min(1).max(240),
  body: z.string().trim().min(1).max(10_000)
}).strict();

type Outcome = { finalRuling: string | null; settledAt: Date | null };
type ReviewedQuestion = {
  status: string;
  challenges: Outcome[];
  poll: { resultChallenges: Outcome[] } | null;
};

// Only the effective final settlement of a neutral dispute starts the clock.
// A poll closing, an unanswered filing or a partial remand refund does not.
export function resubmissionWindow(question: ReviewedQuestion) {
  if (question.status !== "Expired") return null;
  const outcomes = [...question.challenges, ...(question.poll?.resultChallenges ?? [])];
  const expiredAt = outcomes.reduce<Date | null>((latest, row) =>
    row.finalRuling === "Expired" && row.settledAt && (!latest || row.settledAt > latest)
      ? row.settledAt : latest, null);
  if (!expiredAt) return null;
  const delay = process.env.PC_CROWD_SANDBOX === "true" && process.env.PC_RESUBMISSION_DELAY_SECONDS
    ? Number(process.env.PC_RESUBMISSION_DELAY_SECONDS) : 7 * 24 * 3600;
  if (!Number.isSafeInteger(delay) || delay < 1 || delay > 7 * 24 * 3600) throw new Error("Invalid resubmission delay");
  return { expiredAt, eligibleAt: new Date(expiredAt.getTime() + delay * 1000) };
}

// Exclude mutable editorial decisions so the author's original receipt keeps
// the same digest through review, publication and any later disputes.
type Submission = Pick<QuestionSubmission, "id" | "originalQuestionId" | "draft" | "rule" | "createdAt">;
export function submissionHash({ id, originalQuestionId, draft, rule, createdAt }: Submission) {
  return hashJson({ id, originalQuestionId, draft, rule, createdAt: createdAt.toISOString() });
}

export async function resubmissionView(question: ReviewedQuestion & { id: string; proposer: string }, author: boolean) {
  const window = resubmissionWindow(question);
  // A submission's questionId is set only in the transaction that creates
  // the new question. Hide private submissions until that transaction commits.
  const [previous, next] = await Promise.all([
    prisma.questionSubmission.findUnique({
      where: { questionId: question.id }, select: { originalQuestionId: true }
    }),
    window && prisma.questionSubmission.findUnique({
      where: { originalQuestionId: question.id, ...(author ? {} : { status: "Published" }) }
    })
  ]);
  return {
    originalQuestionId: previous?.originalQuestionId ?? null,
    successorQuestionId: next?.questionId ?? null,
    expiredAt: window?.expiredAt ?? null,
    eligibleAt: window?.eligibleAt ?? null,
    ready: !!(author && window && new Date() >= window.eligibleAt && !next),
    ...(author && next && next.authorId === question.proposer && {
      submissionId: next.id, submissionStatus: next.status, submissionHash: submissionHash(next)
    })
  };
}
