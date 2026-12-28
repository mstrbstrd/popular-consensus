import { describe, expect, it } from "vitest";
import { createPollRoundSnapshot, readPollRoundSnapshot, type RoundQuestion } from "./poll-round";

const question: RoundQuestion = {
  id: "fictional-round", version: 1, bodyHash: "sha256:body", sponsorDisclosureHash: "sha256:sponsor", answerSchemaId: "yes-no",
  credentialSchemaId: "fictional-members", communityId: "choir", audience: "Members",
  resultMode: "ShowBoth", authorityLevel: "Advisory", adoptionPolicyId: null,
  closesAt: new Date("2027-01-01T20:00:00Z")
};
const child = { id: "sopranos", name: "Sopranos", slug: "sopranos", path: "choir/sopranos" };

describe("announced poll round", () => {
  it("retains the announced group arrangement independently of later directory edits", () => {
    const children = [child];
    const frozen = createPollRoundSnapshot(question, 5, children);
    children.push({ ...child, id: "new-split" });
    const restored = readPollRoundSnapshot({ question, privacyThreshold: 5, roundSnapshotJson: frozen.json, roundSnapshotHash: frozen.hash });
    expect(restored?.children).toEqual([child]);
    expect(frozen.json).not.toContain("userId");
  });

  it("holds changed terms, a replaced snapshot, and old rounds with no announced snapshot", () => {
    const frozen = createPollRoundSnapshot(question, 5, [child]);
    const poll = { question, privacyThreshold: 5, roundSnapshotJson: frozen.json, roundSnapshotHash: frozen.hash };
    expect(readPollRoundSnapshot(poll)).not.toBeNull();
    for (const changed of [
      { ...question, version: 2 }, { ...question, resultMode: "PeopleVote" },
      { ...question, closesAt: new Date("2027-01-02T20:00:00Z") },
      { ...question, authorityLevel: "Binding" },
      { ...question, sponsorDisclosureHash: "sha256:new-sponsor" }
    ]) expect(readPollRoundSnapshot({ ...poll, question: changed })).toBeNull();
    expect(readPollRoundSnapshot({ ...poll, privacyThreshold: 1 })).toBeNull();
    expect(readPollRoundSnapshot({ ...poll, roundSnapshotJson: frozen.json.replace("Sopranos", "Changed") })).toBeNull();
    expect(readPollRoundSnapshot({ ...poll, roundSnapshotJson: null, roundSnapshotHash: null })).toBeNull();
  });
});
