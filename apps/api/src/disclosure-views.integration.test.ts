import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@pc/db";
import { buildServer } from "./server";
import { resetDemoData } from "./seed";
import { config } from "./config";
import { hashSessionToken } from "./auth";

const runDatabaseTests = process.env.RUN_DB_TESTS === "true";

describe.skipIf(!runDatabaseTests)("consent and ledger disclosure views", () => {
  const app = buildServer();
  const originalRequireAuth = config.requireAuth;
  let consentIds: string[];
  let consentHashes: string[];

  beforeEach(async () => {
    config.requireAuth = false;
    await resetDemoData();
    const proposed = await app.inject({ method: "POST", url: "/communities/community-vancouver/data-union/policies", payload: {
      steward: "demo-curator", title: "Fictional permission-view terms", purpose: "Exercise who can read consent records.", minimumCohortSize: 1
    } });
    expect(proposed.statusCode).toBe(200);
    const policyId = proposed.json().policy.id;
    expect((await app.inject({ method: "POST", url: `/communities/community-vancouver/data-union/policies/${policyId}/activate`,
      payload: { steward: "demo-curator", activationRecord: "Local permission-view rehearsal." } })).statusCode).toBe(200);
    consentIds = [];
    consentHashes = [];
    for (const userId of ["demo-resident", "demo-challenger"]) {
      const response = await app.inject({ method: "POST", url: "/communities/community-vancouver/data-union/consents", payload: {
        userId, policyId, scope: "AggregateAnalytics", consentStatement: "Fictional optional permission for this local test."
      } });
      expect(response.statusCode).toBe(200);
      consentIds.push(response.json().consent.id);
      consentHashes.push(response.json().consent.consentHash);
    }
  });

  afterEach(() => { config.requireAuth = originalRequireAuth; });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  async function summary(query = "", headers?: Record<string, string>) {
    const response = await app.inject({ method: "GET", url: `/communities/community-vancouver/data-union${query}`, headers });
    expect(response.statusCode).toBe(200);
    expect(response.json().viewScope).toBe("AccountingAndConsentWithoutReportBodies");
    return response.json();
  }

  it("shows no anonymous consent inventory, only an owner's rows, and current community-curator rows", async () => {
    const anonymous = await summary();
    expect(anonymous).toMatchObject({ consentViewScope: "None", consents: [], protocol: {
      ids: { consentIds: [], memberIdsWithActiveConsent: [] },
      hashes: { consentHashes: [], revokedHashes: [] },
      statuses: { activeConsentCount: 0, revokedConsentCount: 0 }
    } });
    for (const hash of consentHashes) expect(JSON.stringify(anonymous)).not.toContain(hash);

    const owner = await summary("?userId=demo-resident");
    expect(owner).toMatchObject({ consentViewScope: "OwnRecords", protocol: {
      ids: { consentIds: [consentIds[0]], memberIdsWithActiveConsent: ["demo-resident"] },
      hashes: { consentHashes: [consentHashes[0]] }, statuses: { activeConsentCount: 1 }
    } });
    expect(owner.consents).toHaveLength(1);
    expect(owner.consents[0].userId).toBe("demo-resident");
    expect(JSON.stringify(owner)).not.toContain(consentIds[1]);
    expect(JSON.stringify(owner)).not.toContain(consentHashes[1]);

    const curator = await summary("?userId=demo-curator");
    expect(curator.consentViewScope).toBe("CommunityCurator");
    expect(curator.consents.map((consent: { id: string }) => consent.id).sort()).toEqual([...consentIds].sort());
    expect(curator.protocol.statuses.activeConsentCount).toBe(2);

    // A real role change affects the next read. Old curator visibility must not
    // survive merely because the account or earlier response still exists.
    await prisma.communityMember.update({ where: { communityId_userId: { communityId: "community-vancouver", userId: "demo-curator" } }, data: { status: "Left" } });
    const formerCurator = await summary("?userId=demo-curator");
    expect(formerCurator).toMatchObject({ consentViewScope: "OwnRecords", consents: [], protocol: {
      ids: { consentIds: [], memberIdsWithActiveConsent: [] }, hashes: { consentHashes: [] }, statuses: { activeConsentCount: 0 }
    } });
  });

  it("ignores a query actor spoof when authentication is required and keeps the authenticated owner's scope", async () => {
    config.requireAuth = true;
    expect(await summary("?userId=demo-curator")).toMatchObject({ consentViewScope: "None", consents: [] });
    const token = "pc_session_synthetic_disclosure_scope";
    await prisma.authSession.create({ data: {
      id: "disclosure-scope-session", userId: "demo-resident", tokenHash: hashSessionToken(token),
      aaAccountAddress: "0x0000000000000000000000000000000000000001", expiresAt: new Date(Date.now() + 60_000)
    } });
    const owner = await summary("?userId=demo-curator", { authorization: `Bearer ${token}` });
    expect(owner.consentViewScope).toBe("OwnRecords");
    expect(owner.consents.map((consent: { userId: string }) => consent.userId)).toEqual(["demo-resident"]);
    expect(owner.protocol.ids.memberIdsWithActiveConsent).toEqual(["demo-resident"]);
  });

  it("keeps unreadable-question bonds out of global and account-filtered ledgers while retaining legitimate rows", async () => {
    const hiddenOwner = "ledger-hidden-owner";
    await prisma.userAccount.create({ data: { id: hiddenOwner, username: "ledger_hidden_owner", displayName: "Fictional private proposer" } });
    await prisma.communityMember.create({ data: { id: "ledger-hidden-membership", communityId: "community-vancouver", userId: hiddenOwner, role: "Member" } });
    await prisma.communityMembershipSource.create({ data: {
      id: "ledger-hidden-direct-source", communityId: "community-vancouver", userId: hiddenOwner, sourceType: "Seed", sourceKey: "test:private-ledger"
    } });
    const created = await app.inject({ method: "POST", url: "/questions", payload: {
      title: "Fictional members-only maintenance plan", body: "Members review this local test proposal.",
      sponsorDisclosure: "Fictional member sponsor", proposer: hiddenOwner, communityId: "community-vancouver", audience: "Members"
    } });
    expect(created.statusCode).toBe(200);
    const questionId = created.json().question.id as string;
    const bondId = created.json().question.proposalBondId as string;
    const ledger = async (query: string) => app.inject({ method: "GET", url: `/communities/community-vancouver/treasury/ledger${query}` });
    for (const query of ["", `?accountId=${hiddenOwner}`, "?userId=ledger-outsider", `?userId=ledger-outsider&accountId=${hiddenOwner}`]) {
      const response = await ledger(query);
      expect(response.statusCode).toBe(200);
      const view = response.json();
      expect(view.entries.some((entry: { accountId: string; questionId: string; bondId: string }) =>
        entry.accountId === hiddenOwner || entry.questionId === questionId || entry.bondId === bondId)).toBe(false);
      expect(view.totals.participantNetPc).not.toHaveProperty(hiddenOwner);
      expect(view.protocol.ids.questionIds).not.toContain(questionId);
      expect(view.protocol.ids.accountIds).not.toContain(hiddenOwner);
    }
    for (const query of [`?questionId=${questionId}`, `?questionId=${questionId}&accountId=${hiddenOwner}`]) {
      const response = await ledger(query);
      expect(response.statusCode).toBe(403);
      expect(response.json()).toHaveProperty("error");
      expect(response.body).not.toContain(bondId);
    }
    const publicLedger = await ledger("");
    expect(publicLedger.json().entries.length).toBeGreaterThan(0);
    for (const userId of [hiddenOwner, "demo-resident", "demo-curator"]) {
      const response = await ledger(`?userId=${userId}&questionId=${questionId}`);
      expect(response.statusCode).toBe(200);
      expect(response.json().entries).toEqual(expect.arrayContaining([expect.objectContaining({ bondId, questionId, accountId: hiddenOwner })]));
    }
    config.requireAuth = true;
    const spoofed = await ledger(`?userId=demo-curator&questionId=${questionId}`);
    expect(spoofed.statusCode).toBe(403);
    expect(spoofed.body).not.toContain(bondId);
  });
});
