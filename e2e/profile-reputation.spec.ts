import { expect, test } from "@playwright/test";

test("profiles show the member’s reputation separately from the viewer’s, without loading event history", async ({ page, baseURL }) => {
  const viewer = { id: "viewer", username: "kai", displayName: "Kai Lee", reputation: 0 };
  const profile = { id: "author", username: "ren", displayName: "Ren Cruz", reputation: 1428 };
  const requests: string[] = [];
  const responses: Record<string, unknown> = {
    "/auth/session": { user: viewer },
    "/communities": { communities: [] },
    "/discovery": { communities: [], profiles: [], topics: [], communityFollows: [], topicFollows: [] },
    "/questions": { questions: [] },
    "/profiles/resolve": { profile },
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
      json: responses[path] ?? {}
    });
  });

  await page.goto("/u/ren");
  await expect(page.getByRole("heading", { name: profile.displayName, exact: true })).toBeVisible();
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
  expect(requests.filter(path => path.startsWith("/reputation/"))).toEqual([]);
});
