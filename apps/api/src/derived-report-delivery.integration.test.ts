import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createFileArtifactStorage, hashJson, withArtifactSchema } from "@pc/artifacts";
import { prisma } from "@pc/db";
import { buildServer } from "./server";
import { resetDemoData } from "./seed";
import { config } from "./config";

const runDatabaseTests = process.env.RUN_DB_TESTS === "true";
const marker = "SYNTHETIC_LEGACY_REPORT_CONTENT";

describe.skipIf(!runDatabaseTests)("historical derived-report delivery boundaries", () => {
  const app = buildServer();
  const store = createFileArtifactStorage(config.artifactDir);
  let fixture: Awaited<ReturnType<typeof restoreHistoricalReport>>;

  beforeEach(async () => {
    await resetDemoData();
    fixture = await restoreHistoricalReport();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function restoreHistoricalReport() {
    const questionId = "question-geese-demo";
    const pollId = "poll-geese-demo";
    const resultId = "historical-delivery-result";
    const policyId = "historical-delivery-policy";
    const productId = "historical-delivery-product";
    const grantId = "historical-delivery-grant";
    const settlementId = "historical-delivery-settlement";
    const resultArtifact = await store.write(withArtifactSchema("result-artifact", {
      resultId, pollId, questionId, turnout: 1, counts: { support: 1 },
      explanation: "A synthetic retained ordinary public poll receipt."
    }));
    await prisma.artifact.create({ data: {
      hash: resultArtifact.hash, path: resultArtifact.path, kind: "result-artifact", privacyLevel: "CommunityGated"
    } });
    await prisma.result.create({ data: {
      id: resultId, pollId, resultArtifactHash: resultArtifact.hash,
      aggregateCountsHash: hashJson({ support: 1 }), tallyProofHash: hashJson({ historical: "tally" }),
      turnout: 1, invalidBallots: 0, privacyReportHash: hashJson({ historical: "public-result" }), finalStatus: "Published"
    } });
    await prisma.registryEvent.create({ data: {
      id: "historical-result-delivery-event", eventType: "ResultPublished", subjectId: questionId,
      actor: "demo-curator", newHash: resultArtifact.hash
    } });
    await prisma.dataUnionPolicy.create({ data: {
      id: policyId, communityId: "community-vancouver", title: "Retained fictional research terms",
      purposeHash: hashJson({ historical: "purpose" }), allowedProductTypes: ["AggregateResultDataset"],
      minimumCohortSize: 1, consentRevocationRuleHash: hashJson({ historical: "revocation" }),
      revenueSplitJson: JSON.stringify({ communityTreasuryPercent: 50, participantPoolPercent: 25, pollAuthorRoyaltyPercent: 15, operatorPoolPercent: 10 }),
      status: "Active", policyHash: hashJson({ historical: "policy" }), proposedBy: "demo-curator"
    } });
    const productArtifact = await store.write(withArtifactSchema("data-union-product", {
      productId, communityId: "community-vancouver", policyId, resultId, pollId, questionId,
      productType: "AggregateResultDataset", title: marker, description: marker,
      aggregateResultReferences: { resultArtifactHash: resultArtifact.hash }, cohortSize: 1,
      legacyFixture: true
    }));
    await prisma.artifact.create({ data: {
      hash: productArtifact.hash, path: productArtifact.path, kind: "data-union-product", privacyLevel: "CommunityGated"
    } });
    await prisma.dataUnionProduct.create({ data: {
      id: productId, communityId: "community-vancouver", policyId, resultId, title: marker,
      descriptionHash: hashJson({ description: marker }), dataProductHash: productArtifact.hash,
      privacyReportHash: hashJson({ legacy: "unverified" }), methodologyHash: hashJson({ legacy: "methodology" }),
      minimumCohortSize: 1, cohortSize: 1, pricePc: 100, createdBy: "demo-curator"
    } });
    const grantArtifact = await store.write(withArtifactSchema("data-union-access-grant", {
      grantId, productId, productHash: productArtifact.hash, accessPurpose: marker, legacyFixture: true
    }));
    await prisma.artifact.create({ data: {
      hash: grantArtifact.hash, path: grantArtifact.path, kind: "data-union-access-grant", privacyLevel: "CommunityGated"
    } });
    await prisma.dataUnionAccessGrant.create({ data: {
      id: grantId, communityId: "community-vancouver", productId, buyerId: "fictional-historical-buyer",
      purposeHash: hashJson({ purpose: marker }), licenseHash: hashJson({ historical: "license" }),
      paymentPc: 100, treasuryPc: 50, participantPoolPc: 25, pollAuthorRoyaltyPc: 15, operatorPoolPc: 10,
      accessHash: grantArtifact.hash, grantedBy: "demo-curator"
    } });
    await prisma.dataUnionSettlement.create({ data: {
      id: settlementId, communityId: "community-vancouver", accessGrantId: grantId,
      amountPc: 100, settledPc: 100, externalReferenceHash: hashJson({ historical: "invoice" }),
      settlementProofHash: hashJson({ historical: "paid" }), settlementHash: hashJson({ historical: "settlement" }),
      status: "Settled", recordedBy: "demo-curator", settledAt: new Date()
    } });
    await prisma.dataUnionClaim.create({ data: {
      id: "historical-earned-claim", communityId: "community-vancouver", accessGrantId: grantId,
      settlementId, productId, policyId, role: "Participant", claimantId: "demo-resident",
      amountPc: 25, claimHash: hashJson({ historical: "earned-claim" })
    } });
    const archiveArtifact = await store.write(withArtifactSchema("question-archive", {
      question: { id: questionId, title: "A retained public question" }, resultArtifact: resultArtifact.value,
      artifactManifest: {
        protocol: "popular-consensus", schemaVersion: "artifact-manifest-v1",
        references: [{ kind: "result-artifact", hash: resultArtifact.hash, role: "result" }]
      }
    }));
    await prisma.artifact.create({ data: {
      hash: archiveArtifact.hash, path: archiveArtifact.path, kind: "question-archive", privacyLevel: "CommunityGated"
    } });
    await prisma.archiveRecord.create({ data: {
      id: "historical-clean-archive", questionId, archiveHash: archiveArtifact.hash, archivedBy: "demo-curator"
    } });

    // This synthetic retained envelope deliberately contains report content.
    // Hash correctness alone must not authorize its delivery to a new reader.
    const emittedAt = new Date();
    const eventType = "DataUnionProductPublished";
    const sourceType = "local-devnet";
    const sourceModule = "DataUnionRegistry";
    const transactionType = "dataUnionProductPublished";
    const actor = "demo-curator";
    const newHash = productArtifact.hash;
    const eventHash = hashJson({ eventType, subjectId: productId, actor, previousHash: null, newHash, emittedAt: emittedAt.toISOString(), nonce: "legacy-delivery-fixture" });
    const payload = { sourceType, sourceModule, transactionType, eventType, subjectId: productId, actor,
      previousHash: null, newHash, emittedAt: emittedAt.toISOString(), nonce: "legacy-delivery-fixture", eventHash,
      legacyReportBody: productArtifact.value };
    const payloadHash = hashJson(payload);
    const resultHash = hashJson({ sourceType, sourceModule, transactionType, eventHash, payloadHash });
    const transactionId = hashJson({ sourceType, sourceModule, transactionType, subjectId: productId, eventHash });
    await prisma.protocolTransactionResult.create({ data: {
      id: transactionId, sourceType, sourceModule, transactionType, subjectId: productId, actor,
      eventType, eventHash, resultHash, payloadHash, payloadJson: JSON.stringify(payload), status: "Applied", createdAt: emittedAt
    } });
    await prisma.registryEvent.create({ data: {
      id: eventHash, sourceType, sourceModule, transactionType, subjectId: productId, actor,
      eventType, newHash, sourceTransactionId: transactionId, sourceTransactionHash: resultHash, emittedAt
    } });
    return { questionId, pollId, productId, grantId, productArtifact, grantArtifact, resultArtifact, archiveArtifact };
  }

  it("holds known legacy report bodies and composite exports while preserving public receipts and earned claims", async () => {
    expect(await prisma.dataUnionConsent.count()).toBe(0);
    for (const hash of [fixture.productArtifact.hash, fixture.grantArtifact.hash]) {
      const response = await app.inject({ method: "GET", url: `/artifacts/${encodeURIComponent(hash)}` });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ decision: "Deferred", code: "contribution_coverage_unverified" });
      expect(response.body).not.toContain(marker);
    }
    const summary = await app.inject({ method: "GET", url: "/communities/community-vancouver/data-union" });
    expect(summary.statusCode).toBe(200);
    expect(summary.json()).toMatchObject({
      deliveryStatus: { decision: "Deferred", code: "contribution_coverage_unverified" },
      viewScope: "AccountingAndConsentWithoutReportBodies",
      accounting: { recordedAccessPaymentPc: 100 },
      products: [], accessGrants: [],
      protocol: { hashes: { dataProductHashes: [], accessHashes: [] }, statuses: { totalAccessPaymentPc: 100 } }
    });
    expect(summary.body).not.toContain(marker);
    expect(summary.json().claims).toEqual(expect.arrayContaining([expect.objectContaining({ accessGrantId: fixture.grantId, amountPc: 25, status: "Claimable" })]));

    const composite = await app.inject({ method: "GET", url: "/communities/community-vancouver/export" });
    expect(composite.statusCode).toBe(409);
    expect(composite.json()).toMatchObject({ decision: "Deferred", code: "contribution_coverage_unverified" });
    expect(composite.body).not.toContain(marker);
    const oldExport = await store.write(withArtifactSchema("community-export", { dataUnionProducts: [fixture.productArtifact.value] }));
    await prisma.artifact.create({ data: { hash: oldExport.hash, path: oldExport.path, kind: "community-export", privacyLevel: "CommunityGated" } });
    const oldExportRead = await app.inject({ method: "GET", url: `/artifacts/${encodeURIComponent(oldExport.hash)}` });
    expect([403, 409]).toContain(oldExportRead.statusCode);
    expect(oldExportRead.body).not.toContain(marker);
    for (const url of [
      `/artifacts/${encodeURIComponent(fixture.resultArtifact.hash)}`,
      `/polls/${fixture.pollId}/results`, `/questions/${fixture.questionId}/archive`, `/questions/${fixture.questionId}/archive/export`
    ]) expect((await app.inject({ method: "GET", url })).statusCode).toBe(200);
    const ledger = await app.inject({ method: "GET", url: "/communities/community-vancouver/treasury/ledger" });
    expect(ledger.statusCode).toBe(200);
    expect(ledger.json().totals).toMatchObject({ dataUnionRevenuePc: 100, participantPoolPc: 25 });
    const redeem = () => app.inject({ method: "POST", url: `/communities/community-vancouver/data-union/access-grants/${fixture.grantId}/claims`,
      payload: { demoClaimantId: "demo-resident", destinationAccount: "demo-resident" } });
    expect((await redeem()).statusCode).toBe(200);
    expect((await redeem()).statusCode).toBe(409);
    expect(await prisma.dataUnionProduct.findUnique({ where: { id: fixture.productId } })).not.toBeNull();
  });

  it("withholds retained report payloads from registry views and rejects a mislabeled archive bundle", async () => {
    for (const url of [
      `/registry/events?subjectId=${fixture.productId}`,
      `/registry/protocol-transactions?subjectId=${fixture.productId}`,
      "/registry/protocol-transactions/replay", "/registry/commitments"
    ]) {
      const response = await app.inject({ method: "GET", url });
      expect([200, 409]).toContain(response.statusCode);
      if (response.statusCode === 409) expect(response.json()).toMatchObject({ decision: "Deferred", code: "contribution_coverage_unverified" });
      expect(response.body).not.toContain(marker);
    }
    expect((await app.inject({ method: "GET", url: `/registry/events?subjectId=${fixture.questionId}` })).statusCode).toBe(200);
    await prisma.result.update({ where: { pollId: fixture.pollId }, data: { resultArtifactHash: fixture.productArtifact.hash } });
    const mislabeledResult = await app.inject({ method: "GET", url: `/polls/${fixture.pollId}/results` });
    expect(mislabeledResult.statusCode).toBe(409);
    expect(mislabeledResult.body).not.toContain(marker);
    // A manifest's declared kind is not proof of the stored body's kind.
    const mislabeled = await store.write(withArtifactSchema("question-archive", {
      question: { id: fixture.questionId },
      artifactManifest: { protocol: "popular-consensus", schemaVersion: "artifact-manifest-v1", references: [
        { kind: "result-artifact", hash: fixture.productArtifact.hash, role: "result" }
      ] }
    }));
    await prisma.artifact.create({ data: { hash: mislabeled.hash, path: mislabeled.path, kind: "question-archive", privacyLevel: "CommunityGated" } });
    await prisma.archiveRecord.update({ where: { questionId: fixture.questionId }, data: { archiveHash: mislabeled.hash } });
    const exportResponse = await app.inject({ method: "GET", url: `/questions/${fixture.questionId}/archive/export` });
    expect(exportResponse.statusCode).toBe(409);
    expect(exportResponse.json()).toMatchObject({ decision: "Deferred", code: "contribution_coverage_unverified" });
    expect(exportResponse.body).not.toContain(marker);
  });
});
