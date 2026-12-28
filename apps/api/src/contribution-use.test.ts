import { describe, expect, it } from "vitest";
import { assessContributionUse, type ContributionUseRequest } from "./contribution-use";

describe("contribution reuse while result-scoped permission evidence is unavailable", () => {
  for (const operation of ["CreateDerivedReport", "GrantDerivedReportAccess", "ReadDerivedReport", "ExportDerivedReport"] as const) {
    it(`holds ${operation} even when a caller claims matching counts or verified coverage`, () => {
      const ordinary = assessContributionUse({ operation });
      const assertedCoverage = assessContributionUse({
        operation,
        resultTurnout: 10,
        activeConsentCount: 10,
        coveredContributionCount: 10,
        coverageVerified: true,
        // Equal sizes can hide completely different people. The gate must not
        // inspect or publish either synthetic roster to try to resolve that gap.
        respondents: ["respondent-a", "respondent-b"],
        consentingMembers: ["different-c", "different-d"]
      } as ContributionUseRequest);

      expect(ordinary).toEqual({
        decision: "Deferred",
        code: "contribution_coverage_unverified",
        error: "Report sharing is on hold. Permission for every included contribution has not been verified."
      });
      expect(assertedCoverage).toEqual(ordinary);
      expect(JSON.stringify(assertedCoverage)).not.toMatch(/respondent-|different-|Turnout|ConsentCount/);
    });
  }

  it("uses the same limited reply before an unknown or withdrawn coverage claim", () => {
    const unknown = assessContributionUse({ operation: "CreateDerivedReport" });
    const withdrawn = assessContributionUse({
      operation: "GrantDerivedReportAccess",
      coverageVerified: false,
      withdrawnMember: "synthetic-member"
    } as ContributionUseRequest);
    expect(withdrawn).toEqual(unknown);
    expect(JSON.stringify(withdrawn)).not.toContain("synthetic-member");
  });
});
