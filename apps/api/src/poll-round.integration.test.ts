import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@pc/db";
import { buildServer } from "./server";
import { resetDemoData } from "./seed";

describe.skipIf(process.env.RUN_DB_TESTS !== "true")("fixed terms and subgroup arrangement", () => {
  const app = buildServer();
  const questionId = "question-geese-demo";
  const pollId = "poll-geese-demo";
  const post = (url: string, payload: Record<string, unknown>) => app.inject({ method: "POST", url, payload });
  const open = () => post(`/questions/${questionId}/accept`, { curator: "demo-curator" });
  const close = () => post(`/polls/${pollId}/close`, { curator: "demo-curator", simulateDeadline: true });
  const tally = () => post(`/polls/${pollId}/tally`, { curator: "demo-curator" });

  let credential: { credentialId: string; secret: string } | null = null;
  beforeEach(async () => {
    await resetDemoData();
    credential = null;
    await prisma.question.update({ where: { id: questionId }, data: { resultMode: "ShowBoth" } });
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function child(slug: string) {
    const created = await post("/communities", {
      name: slug, slug, description: "A fictional rehearsal subgroup.",
      parentId: "community-vancouver", creatorId: "demo-curator"
    });
    expect(created.statusCode).toBe(200);
    const id = created.json().community.id as string;
    expect((await post(`/communities/${id}/join`, { userId: "demo-resident" })).statusCode).toBe(200);
    return id;
  }

  async function ballot(representedCommunityId?: string) {
    if (!credential) {
      const issued = await post("/credentials/demo-resident", { holderAlias: "demo-resident" });
      expect(issued.statusCode).toBe(200);
      credential = issued.json().credential;
    }
    return post(`/polls/${pollId}/vote`, {
      credentialId: credential!.credentialId, credentialSecret: credential!.secret, choice: "support",
      ...(representedCommunityId ? { representedCommunityId } : {})
    });
  }

  it("keeps an earlier subgroup signal when the directory changes after the ballot", async () => {
    const group = await child("original-choir");
    const opened = await open();
    expect(opened.statusCode).toBe(200);
    expect(opened.body).not.toContain("roundSnapshotJson");
    const hash = opened.json().poll.roundSnapshotHash;
    expect(hash).toMatch(/^sha256:/);
    expect((await ballot(group)).statusCode).toBe(200);
    await prisma.community.update({ where: { id: group }, data: { parentId: "community-canada", name: "Changed choir" } });
    expect((await close()).statusCode).toBe(200);
    const published = await tally();
    expect(published.statusCode).toBe(200);
    const artifact = published.json().artifact;
    expect(artifact.roundSnapshotHash).toBe(hash);
    expect(artifact.communityBlockResult.signals).toEqual([
      expect.objectContaining({ communityId: group, name: "original-choir", primaryChoice: "support", turnout: 1 })
    ]);
  });

  it("rejects a newly split subgroup while preserving an ordinary individual vote", async () => {
    expect((await open()).statusCode).toBe(200);
    const added = await child("later-choir");
    const rejected = await ballot(added);
    expect(rejected.statusCode).toBe(409);
    expect(await prisma.ballot.count({ where: { pollId } })).toBe(0);
    expect((await ballot()).statusCode).toBe(200);
  });

  it("holds changed terms and refuses to reopen a round containing earlier answers", async () => {
    expect((await open()).statusCode).toBe(200);
    expect((await ballot()).statusCode).toBe(200);
    const original = await prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
    expect((await post(`/questions/${questionId}/amendments`, {
      proposer: "demo-proposer", body: "A changed question must start a new reviewed round."
    })).statusCode).toBe(409);
    await prisma.question.update({ where: { id: questionId }, data: { sponsorDisclosureHash: "sha256:changed" } });
    expect((await ballot()).statusCode).toBe(409);
    expect((await close()).statusCode).toBe(200);
    expect((await tally()).statusCode).toBe(409);
    expect(await prisma.result.count({ where: { pollId } })).toBe(0);
    await prisma.question.update({ where: { id: questionId }, data: { status: "Submitted", version: 2 } });
    expect((await open()).statusCode).toBe(409);
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: pollId } })).roundSnapshotHash).toBe(original.roundSnapshotHash);
    expect(await prisma.ballot.count({ where: { pollId } })).toBe(1);
  });

  it("holds a legacy open round without inventing an opening snapshot", async () => {
    expect((await open()).statusCode).toBe(200);
    await prisma.poll.update({ where: { id: pollId }, data: { roundSnapshotJson: null, roundSnapshotHash: null } });
    expect((await ballot()).statusCode).toBe(409);
    expect(await prisma.ballot.count({ where: { pollId } })).toBe(0);
  });
});
