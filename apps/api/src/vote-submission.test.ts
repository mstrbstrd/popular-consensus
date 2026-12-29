import { describe, expect, it } from "vitest";
import { createBallotEncryptionContext, createCoordinatorKeypair, encryptBallot } from "@pc/privacy";
import { getAnswerSchema } from "@pc/shared";
import { compareDemoVoteRetry, demoVoteRequestIdHash, isVoteOrReceiptConflict, localDemoSubmissionStatus } from "./vote-submission";

it("distinguishes the two anonymous submission constraints from an unavailable transaction", () => {
  const conflict = (modelName: string, ...target: string[]) => ({ code: "P2002", meta: { modelName, target } });
  expect(isVoteOrReceiptConflict(conflict("Ballot", "pollId", "nullifier"))).toBe(true);
  expect(isVoteOrReceiptConflict(conflict("ParticipationReceipt", "receiptHash"))).toBe(true);
  for (const other of [undefined, new Error("write failed"), { code: "P2002" }, { code: "P1001" },
    conflict("Ballot", "id"), conflict("AnotherModel", "receiptHash"), conflict("ParticipationReceipt", "redemptionNullifier"),
    conflict("Ballot", "pollId", "clientRequestIdHash")]) {
    expect(isVoteOrReceiptConflict(other)).toBe(false);
  }
});

describe("local demo submission references", () => {
  it("limits a randomized reference to its poll without storing its raw form", () => {
    const reference = "10000000-0000-4000-8000-000000000001";
    expect(demoVoteRequestIdHash("one", reference)).not.toBe(demoVoteRequestIdHash("two", reference));
    expect(demoVoteRequestIdHash("one", reference)).not.toContain(reference);
    expect(demoVoteRequestIdHash("one", undefined)).toBeNull();
  });

  it("recognizes normalized choices privately while rejecting changed affiliation and answer", () => {
    const keys = createCoordinatorKeypair();
    const context = createBallotEncryptionContext({ pollId: "fictional", questionId: "question", credentialSchemaId: "members", tallyPublicKeyId: keys.publicKeyId });
    const response = { type: "multiple_choice" as const, choices: ["safety", "service"] };
    const input = {
      answerSchema: getAnswerSchema("answer-approval-civic-priorities"),
      response, representedCommunityId: "choir",
      existing: { encryptedPayloadJson: JSON.stringify(encryptBallot(response, keys, context)), representedCommunityId: "choir" },
      privateKeyPem: keys.privateKeyPem, context
    };
    expect(compareDemoVoteRetry({ ...input, response: { ...response, choices: ["service", "safety", "service"] } })).toBe("Exact");
    expect(compareDemoVoteRetry({ ...input, response: { ...response, choices: ["safety"] } })).toBe("Changed");
    expect(compareDemoVoteRetry({ ...input, representedCommunityId: "another-choir" })).toBe("Changed");
    expect(compareDemoVoteRetry({ ...input, existing: { ...input.existing, encryptedPayloadJson: "broken" } })).toBe("Unconfirmed");
  });

  it("never turns a local record or an empty search into independent count evidence", () => {
    expect(localDemoSubmissionStatus(true)).toMatchObject({ status: "AcceptedHere", countInclusion: "Unconfirmed" });
    expect(localDemoSubmissionStatus(false)).toMatchObject({ status: "Unconfirmed", countInclusion: "Unconfirmed" });
    expect(localDemoSubmissionStatus(false).message).toContain("does not establish that it failed");
  });
});
