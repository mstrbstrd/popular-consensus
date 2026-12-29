import { expect, test } from "@playwright/test";

const api = "http://127.0.0.1:4001";
const queue = "/moderation?group=community-vancouver";

test("a group screens real feed submissions, publishes one and privately returns another", async ({ page, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);

  // Only the browser's account picker is stubbed. The isolated test API
  // authorizes the seeded demo actors and stores the real drafts and decisions.
  const accounts = {
    owner: { id: "demo-proposer", username: "demo_proposer", displayName: "Demo Proposer" },
    author: { id: "demo-resident", username: "demo_resident", displayName: "Demo Resident" },
    guide: { id: "demo-curator", username: "demo_curator", displayName: "Demo Curator" },
    member: { id: "demo-challenger", username: "demo_challenger", displayName: "Demo Challenger" }
  };
  let user = accounts.owner;
  await page.route(api + "/auth/session", route => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({
      json: { user },
      headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" }
    });
  });

  const rule = "Ask about a practical decision our neighbourhood can make.";
  const publish = "Should we set up a book swap at the community hall?";
  const decline = "Should we teach the moon to juggle?";
  const message = "Please suggest something the neighbourhood can actually organize.";
  const card = (name: string) => page.getByRole("article", { name, exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const feed = async () => {
    const response = await request.get(api + "/feed?mode=global");
    expect(response.ok()).toBe(true);
    return response.text();
  };

  await page.goto(queue);
  const settings = page.locator("summary").filter({ hasText: "Group settings" });
  await settings.click();
  await page.getByRole("checkbox", { name: "Review new questions before posting" }).check();
  await page.getByLabel("Public group rule").fill(rule);
  await button("Save settings").click();
  await expect(page.getByText("Group settings saved.", { exact: true })).toBeVisible();
  // The new rule remounts settings, closing the disclosure.
  if (!await button("Appoint Demo Challenger").isVisible()) await settings.click();
  await button("Appoint Demo Challenger").click();
  await expect(button("Remove Demo Challenger")).toBeVisible();

  user = accounts.author;
  for (const title of [publish, decline]) {
    await page.goto("/feed");
    await expect(page.getByRole("heading", { name: "Demo Resident" })).toBeVisible();
    await button("Ask a question").click();
    const composer = page.getByRole("dialog");
    await composer.getByLabel("Post destination").selectOption("community-vancouver");
    await expect(composer.getByText(rule, { exact: true })).toBeVisible();
    await composer.getByLabel("Question audience").selectOption("Public");
    await composer.getByLabel("Question title").fill(title);
    await composer.getByLabel("Question body").fill("The neighbourhood committee will discuss this next week.");
    await composer.getByRole("button", { name: "Send for review" }).click();
    await expect(page).toHaveURL(/\/moderation\?mine=1$/);
    await expect(card(title)).toContainText("In review");
  }
  const pending = await feed();
  expect(pending).not.toContain(publish);
  expect(pending).not.toContain(decline);

  user = accounts.member;
  await page.goto(queue);
  await expect(card(decline)).toBeVisible();
  await expect(settings).toHaveCount(0);
  await card(decline).getByRole("button", { name: "Decline", exact: true }).click();
  await card(decline).getByRole("combobox").selectOption("Unserious");
  await card(decline).getByLabel("Message to the author").fill(message);
  await card(decline).getByRole("button", { name: "Decline question" }).click();
  await expect(page.getByRole("status")).toContainText("Declined");

  user = accounts.guide;
  await page.goto(queue);
  await card(publish).getByRole("button", { name: "Publish to feed" }).click();
  await expect(page.getByRole("status")).toContainText("Published to the group feed");

  user = accounts.author;
  await page.goto("/moderation?mine=1");
  await expect(card(decline)).toContainText(message);
  await expect(card(publish).getByRole("link", { name: "View question" })).toBeVisible();
  await page.goto("/feed");
  await expect(page.getByRole("link").filter({ hasText: publish })).toBeVisible();
  const publicFeed = await feed();
  expect(publicFeed).toContain(publish);
  expect(publicFeed).not.toContain(decline);
  expect(publicFeed).not.toContain(message);
});
