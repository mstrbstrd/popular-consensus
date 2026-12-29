import { expect, test } from "@playwright/test";
import { civicFixture } from "./fixtures/feed-fixture";
import { cases } from "../apps/web/src/feed-cast";

test("profiles show the member’s reputation separately from the viewer’s, without loading event history", async ({ page, baseURL }) => {
  const viewer = { id: "viewer", username: "kai", displayName: "Kai Lee", reputation: 0 };
  const profile = { id: "author", username: "ren", displayName: "Ren Cruz", reputation: 1428 };
  const requests: string[] = [];
  const responses: Record<string, unknown> = {
    "/auth/session": { user: viewer },
    "/communities": { communities: [] },
    "/discovery": { communities: [], profiles: [], topics: [], communityFollows: [], topicFollows: [] },
    "/questions": { questions: [] },
    "/profiles/resolve": { profile, badges: [{ category: "Role", label: "Group admin", description: "Owns this group.",
      group: { id: "club", name: "Book club" } }] },
    "/feed": { items: [] }
  };
  await page.route("http://127.0.0.1:4001/**", route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    return route.fulfill({
      headers: {
        "access-control-allow-origin": new URL(baseURL!).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type"
      },
      json: path === "/profiles/resolve" && new URL(route.request().url()).searchParams.get("userId") === viewer.id
        ? { profile: viewer, badges: [] } : responses[path] ?? {}
    });
  });

  await page.goto("/u/ren");
  await expect(page.getByRole("heading", { name: profile.displayName, exact: true })).toBeVisible();
  const badges = page.getByRole("region", { name: "Community badges" });
  await expect(badges).toContainText("Group admin");
  await expect(badges).toContainText("Book club");
  const badge = page.locator(".profile-reputation");
  await expect(badge.locator("summary")).toContainText("1,428 points");
  await badge.locator("summary").click();
  await expect(badge.getByText(/winning challenges or registry appeals/)).toBeVisible();
  await expect(badge).toContainText("non-transferable and separate from PC bonds");
  await expect(badge).toContainText("never give a poll vote extra weight");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: viewer.displayName, exact: true })).toBeVisible();
  await expect(badge.locator("summary")).toContainText("0 points");
  await expect(badges).toContainText("No public badges yet");
  await expect(badges).not.toContainText("Book club");
  expect(requests.filter(path => path.startsWith("/reputation/"))).toEqual([]);
});

test("people earn live badges at settlement and retain public group roles", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const startedAt = Date.now() - 120000;
  const all = civicFixture(startedAt);
  let count = all.findIndex(e => e.caseId === 4 && cases[e.caseId].steps[e.step].op === "Settle");
  await page.route("**/api/simulations/feed*", async route => {
    const query = new URL(route.request().url()).searchParams;
    const civicOffset = query.get("id") === "badges" ? Number(query.get("civicFrom")) : 0;
    await route.fulfill({ json: { enabled: true, run: {
      id: "badges", status: "running", startedAt, opened: [0], events: [], offset: 0,
      civicOffset, civic: all.slice(civicOffset, count)
    } } });
  });
  await page.goto("/feed?live=1");
  const panel = page.getByRole("region", { name: "Live question review" });
  const badges = panel.getByRole("region", { name: "Community badges" });
  const person = (name: RegExp) => panel.getByRole("button", { name }).click();
  await person(/^People$/);
  await expect(panel).toContainText("Group admin");
  await expect(panel).toContainText("Moderator");
  await expect(panel).not.toContainText("Disclosure challenge upheld");
  await person(/Rex Hart/);
  await expect(badges).toContainText("No public badges yet");
  count++;
  await expect(badges).toContainText("Disclosure challenge upheld");
  await expect(badges).toContainText("Park Council");
  await expect(badges).toContainText("90 days");
  await person(/All people/);
  await person(/Mira Chen/);
  await expect(badges).not.toContainText("Jury service");
  await expect(badges.locator(".pc-badge-card").filter({ hasText: "Park Council" })).toContainText("Reserve juror");
  await expect(badges.locator(".pc-badge-card").filter({ hasText: "Festival Crew" })).toContainText("Appeal juror");
  await person(/All people/);
  await person(/Eli Tran/);
  await expect(badges).toContainText("Appeals council");
  await expect(badges).toContainText("Library Circle");
  await expect(badges).toContainText("Jury service");
  count = all.length;
  await expect(badges).toContainText("Trusted reviewer");
  await expect(badges).not.toContainText("Jury service");
  for (const [name, role] of [[/Theo Brooks/, "Appeal juror"], [/Leah Singh/, "Appeal juror"], [/Nia Ford/, "Reserve juror"]] as const) {
    await person(/All people/);
    await person(name);
    await expect(badges).toContainText(role);
    await expect(badges).toContainText("Park Council");
    await expect(badges.locator('[data-badge="Achievement"]')).toHaveCount(0);
    await expect(badges.locator('[data-badge="Conduct"]')).toHaveCount(0);
  }
  await person(/All people/);
  await person(/Inez Cole/);
  await expect(badges).toContainText("Appeal won");
  await expect(badges).toContainText("Poll author");
  await expect(badges.locator('[data-badge="Conduct"]')).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
