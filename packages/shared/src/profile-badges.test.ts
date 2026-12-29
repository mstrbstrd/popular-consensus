import { describe, expect, it } from "vitest";
import { profileBadges, type ProfileEvidence } from "./profile-badges";

describe("community badge milestones", () => {
  const group = { id: "1", name: "Park Council" };
  const day = 86400000;

  it("keeps reserve and primary appointments scoped to each group without awarding service", () => {
    const other = { id: "2", name: "Festival Crew" };
    expect(profileBadges([
      { kind: "ReserveJuror", group }, { kind: "AppealJuror", group: other }
    ], day)).toMatchObject([
      { category: "Role", label: "Appeal juror", group: other },
      { category: "Role", label: "Reserve juror", group }
    ]);
  });

  it("counts recent findings in their own group and ages each out at 90 days", () => {
    const finding = { kind: "Finding", group, reason: "UndisclosedSponsor", at: day } as const;
    const events = [finding, { ...finding, at: 2 * day }, { ...finding, group: { ...group, id: "2" } }];
    expect(profileBadges(events, 0)).toEqual([]);
    expect(profileBadges(events, 90 * day)).toMatchObject([
      { label: "Repeated findings", count: 2, group },
      { label: "Disclosure challenge upheld", count: 1, group: { id: "2" } }
    ]);
    expect(profileBadges(events, 91 * day)).toMatchObject([
      { label: "Disclosure challenge upheld", count: 1, group, expiresAt: 92 * day }
    ]);
    expect(profileBadges(events, 92 * day)).toEqual([]);
  });

  it("promotes a single achievement instead of duplicating awards", () => {
    const events: ProfileEvidence[] = [
      { kind: "AppealReview", at: day }, { kind: "AppealReview", at: 2 * day },
      ...[day, 2 * day, 3 * day].map(at => ({ kind: "PollAuthor", at } as const))
    ];
    expect(profileBadges(events, day).map(b => b.label)).toEqual(["Jury service", "Poll author"]);
    expect(profileBadges(events, 3 * day)).toMatchObject([
      { label: "Regular author", latestAt: 3 * day, count: 3 },
      { label: "Trusted reviewer", latestAt: 2 * day, count: 2 }
    ]);
  });
});
