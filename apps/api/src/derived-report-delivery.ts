import { assessContributionUse } from "./contribution-use";

const heldKinds = new Set(["data-union-product", "data-union-access-grant"]);
const compositeKinds = new Set(["community-export", "question-archive", "artifact-export-bundle"]);
const heldEvents = new Set(["DataUnionProductPublished", "DataUnionAccessGranted"]);
const reportCollections = ["dataUnionProducts", "dataUnionAccessGrants"] as const;

type DeliveryRequest = {
  kind: string;
  artifact?: unknown;
  operation: "ReadDerivedReport" | "ExportDerivedReport";
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Classify material only; null is NOT authorization to deliver an artifact.
 * The caller must still apply current audience/role/retention rules.
 *
 * Inspect artifact/reference tags and known structured report DTOs, never
 * arbitrary prose. In particular, a public poll receipt is not a data-union
 * report merely because it contains aggregate counts or the word "report".
 * Do not remove fields from an immutable artifact and serve it under its old
 * hash. Hold the whole composite when its permitted contents are uncertain.
 */
export function derivedReportDeliveryHold(input: DeliveryRequest) {
  const hold = () => assessContributionUse({ operation: input.operation });
  if (heldKinds.has(input.kind)) return hold();
  if (compositeKinds.has(input.kind) && !record(input.artifact)) return hold();

  const pending: unknown[] = [input.artifact];
  const visited = new Set<object>();
  let inspected = 0;
  while (pending.length) {
    const value = pending.pop();
    if (typeof value !== "object" || value === null) continue;
    if (visited.has(value)) continue;
    visited.add(value);
    // JSON artifacts are finite. A body too large to classify safely remains
    // unavailable through this route rather than receiving a partial review.
    if (++inspected > 50_000) return hold();
    if (Array.isArray(value)) {
      for (const child of value) pending.push(child);
      continue;
    }
    const node = value as Record<string, unknown>;
    if ((typeof node.artifactKind === "string" && heldKinds.has(node.artifactKind))
      || (typeof node.kind === "string" && heldKinds.has(node.kind))
      || (typeof node.eventType === "string" && heldEvents.has(node.eventType))) return hold();

    // Historical exports can contain database DTOs without artifactKind tags.
    if ((typeof node.dataProductHash === "string" && typeof node.productType === "string")
      || (typeof node.accessHash === "string" && typeof node.productId === "string")) return hold();
    for (const field of reportCollections) {
      if (Object.hasOwn(node, field)) {
        const collection = node[field];
        if (!Array.isArray(collection) || collection.length !== 0) return hold();
      }
    }
    for (const child of Object.values(node)) pending.push(child);
  }
  return null;
}
