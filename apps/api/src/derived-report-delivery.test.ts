import { describe, expect, it } from "vitest";
import { derivedReportDeliveryHold } from "./derived-report-delivery";

const legacyReport = {
  artifactKind: "data-union-product",
  schemaVersion: "pc-data-union-product-v1",
  productId: "historical-product",
  title: "A fictional retained report title",
  cohortSize: 3,
  aggregateResultReferences: { resultArtifactHash: "sha256:known-public-result" }
};
const receipt = {
  artifactKind: "result-artifact",
  schemaVersion: "pc-result-artifact-v1",
  counts: { support: 2, oppose: 1 },
  explanation: "This public report mentions data-union-product in ordinary prose."
};

describe("delivery of historical reports without current contribution authorization", () => {
  for (const operation of ["ReadDerivedReport", "ExportDerivedReport"] as const) {
    it(`holds ${operation} for a known legacy hash even with no current consents`, () => {
      const result = derivedReportDeliveryHold({ kind: "data-union-product", artifact: {
        ...legacyReport,
        hash: "sha256:known-legacy-report",
        consents: [],
        coverageVerified: true
      }, operation });
      expect(result).toMatchObject({ decision: "Deferred", code: "contribution_coverage_unverified" });
      expect(JSON.stringify(result)).not.toMatch(/historical-product|known-legacy|cohortSize|consents/);
    });
  }

  it("holds direct access-grant bodies without turning accounting records into report access", () => {
    expect(derivedReportDeliveryHold({ kind: "data-union-access-grant", operation: "ReadDerivedReport" }))
      .toMatchObject({ decision: "Deferred" });
    expect(derivedReportDeliveryHold({ kind: "data-union-settlement", artifact: {
      artifactKind: "data-union-settlement", accessGrantId: "earned-grant", productId: "historical-product",
      amountPc: 100, settledPc: 100, status: "Settled", settlementHash: "sha256:accounting"
    }, operation: "ReadDerivedReport" })).toBeNull();
    expect(derivedReportDeliveryHold({ kind: "data-union-claim-redemption", artifact: {
      artifactKind: "data-union-claim-redemption", accessGrantId: "earned-grant", amountPc: 25, status: "Claimed"
    }, operation: "ReadDerivedReport" })).toBeNull();
  });

  it("holds nested report references and old untagged export rows without rewriting them", () => {
    const manifest = { artifactManifest: { references: [{ kind: "data-union-product", hash: "sha256:known-legacy-report" }] } };
    const oldExport = { artifactKind: "community-export", dataUnionProducts: [{
      id: "historical-product", resultId: "result", dataProductHash: "sha256:known-legacy-report", productType: "AggregateResultDataset"
    }] };
    for (const artifact of [manifest, oldExport, { nested: { kind: "data-union-access-grant", hash: "sha256:known-legacy-grant" } }]) {
      const before = JSON.stringify(artifact);
      expect(derivedReportDeliveryHold({ kind: "community-export", artifact, operation: "ExportDerivedReport" }))
        .toMatchObject({ decision: "Deferred" });
      expect(JSON.stringify(artifact)).toBe(before);
    }
  });

  it("holds structured registry/commitment payloads and nested grant DTOs", () => {
    for (const artifact of [
      { sourceEvent: { eventType: "DataUnionProductPublished", newHash: "sha256:report" } },
      { payload: { eventType: "DataUnionAccessGranted", newHash: "sha256:grant" } },
      { nested: { accessHash: "sha256:grant", productId: "historical-product", buyerId: "fictional-buyer" } }
    ]) expect(derivedReportDeliveryHold({ kind: "community-export", artifact, operation: "ExportDerivedReport" }))
      .toMatchObject({ decision: "Deferred" });
  });

  it("leaves ordinary public poll receipts and standalone archives to existing access checks", () => {
    expect(derivedReportDeliveryHold({ kind: "result-artifact", artifact: receipt, operation: "ReadDerivedReport" })).toBeNull();
    const archive = {
      artifactKind: "question-archive", resultArtifact: receipt,
      dataUnionProducts: [], dataUnionAccessGrants: [],
      artifactManifest: { references: [{ kind: "result-artifact", hash: "sha256:known-public-result" }] }
    };
    expect(derivedReportDeliveryHold({ kind: "question-archive", artifact: archive, operation: "ExportDerivedReport" })).toBeNull();
  });

  it("holds composites that cannot be classified rather than treating missing bodies as cleared", () => {
    for (const artifact of [undefined, null, "unavailable", { dataUnionProducts: null }]) {
      expect(derivedReportDeliveryHold({ kind: "community-export", artifact, operation: "ExportDerivedReport" }))
        .toMatchObject({ decision: "Deferred" });
    }
  });
});
