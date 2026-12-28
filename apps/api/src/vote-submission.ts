import { hashJson } from "@pc/artifacts";
import { decryptBallot, type BallotEncryptionContext, type EncryptedBallotPayload } from "@pc/privacy";
import { validateBallotResponse, type AnswerSchema, type BallotResponse, type CredentialMembershipProof } from "@pc/shared";

export function demoVoteRequestIdHash(pollId: string, requestId: string | undefined) {
  return requestId ? hashJson({ protocol: "pc-local-demo-vote-request-v1", pollId, requestId }) : null;
}

export function normalizedDemoVoteResponse(schema: AnswerSchema, response: BallotResponse): BallotResponse {
  const valid = validateBallotResponse(schema, response);
  return valid.type === "multiple_choice" ? { ...valid, choices: [...valid.choices].sort() } : valid;
}

// This comparison is private to the existing demo coordinator. Its result and
// request reference do not provide an anonymous or independently verifiable receipt.
export function compareDemoVoteRetry(input: {
  answerSchema: AnswerSchema;
  response: BallotResponse;
  representedCommunityId?: string;
  existing: { encryptedPayloadJson: string; representedCommunityId: string | null };
  privateKeyPem: string;
  context: BallotEncryptionContext;
}): "Exact" | "Changed" | "Unconfirmed" {
  if ((input.representedCommunityId ?? null) !== input.existing.representedCommunityId) return "Changed";
  try {
    const oldResponse = normalizedDemoVoteResponse(input.answerSchema, decryptBallot(
      JSON.parse(input.existing.encryptedPayloadJson) as EncryptedBallotPayload,
      input.privateKeyPem,
      input.context
    ));
    const newResponse = normalizedDemoVoteResponse(input.answerSchema, input.response);
    return hashJson(oldResponse) === hashJson(newResponse) ? "Exact" : "Changed";
  } catch {
    return "Unconfirmed";
  }
}

export function localDemoSubmissionStatus(accepted: boolean) {
  return {
    status: accepted ? "AcceptedHere" as const : "Unconfirmed" as const,
    countInclusion: "Unconfirmed" as const,
    message: accepted
      ? "This demo server accepted this submission. We have not independently confirmed that it counted."
      : "This demo server has not confirmed this submission. A missing local record does not establish that it failed. Checking casts no vote."
  };
}

export function localDemoVoteAcceptance(ballot: {
  pollId: string; questionId: string; nullifier: string; ballotCommitment: string;
  encryptedPayloadHash: string; tallyPublicKeyId: string; proofHash: string;
  representedCommunityId: string | null; representedCommunityPath: string | null; submittedAt: Date;
}, membershipProof: CredentialMembershipProof, replayed: boolean) {
  return {
    ballot: {
      pollId: ballot.pollId, questionId: ballot.questionId, nullifier: ballot.nullifier,
      ballotCommitment: ballot.ballotCommitment, encryptedPayloadHash: ballot.encryptedPayloadHash,
      tallyPublicKeyId: ballot.tallyPublicKeyId, proofHash: ballot.proofHash,
      representedCommunityId: ballot.representedCommunityId, representedCommunityPath: ballot.representedCommunityPath,
      submittedAt: ballot.submittedAt
    },
    membershipProof,
    replayed,
    submission: localDemoSubmissionStatus(true)
  };
}
