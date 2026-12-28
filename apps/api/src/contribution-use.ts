/**
 * A consent count cannot authorize reuse of a particular result's contributions.
 *
 * The MVP has community opt-ins, but no trusted producer of result-scoped
 * contribution-coverage evidence. Keep only the dependent reuse steps on hold.
 * Policy/consent records, ordinary polls and existing earned claims do not use
 * this gate and retain their own authorization rules.
 */
export type ContributionUseRequest = {
  operation: "CreateDerivedReport" | "GrantDerivedReportAccess" | "ReadDerivedReport" | "ExportDerivedReport";
};

export function assessContributionUse(_request: ContributionUseRequest) {
  return {
    decision: "Deferred" as const,
    code: "contribution_coverage_unverified" as const,
    error: "Report sharing is on hold. Permission for every included contribution has not been verified."
  };
}
