import { expect, test } from "@playwright/test";

const api = "http://127.0.0.1:4001";
const question = "/q/question-geese-demo";

test("poll authors set a goal and backers authorize collection, cancellation and the final transfer", async ({ page, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  expect((await request.post(api + "/questions/question-geese-demo/accept", { data: { curator: "demo-curator" } })).ok()).toBe(true);

  // The isolated API grants local test actors. Only stub account selection.
  const author = { id: "demo-proposer", username: "demo_proposer", displayName: "Demo Proposer" };
  const first = { id: "demo-resident", username: "demo_resident", displayName: "Demo Resident" };
  const last = { id: "demo-challenger", username: "demo_challenger", displayName: "Demo Challenger" };
  let user = author;
  await page.route(api + "/auth/session", route => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({
      json: { user },
      headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" }
    });
  });
  const panel = page.getByRole("region", { name: "Poll crowdfunding" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const amount = panel.getByLabel("Pledge amount (PC)");
  const consent = panel.getByRole("checkbox");
  await page.goto(question);
  await panel.getByText("Add a funding goal").click();
  await panel.getByLabel("What will you fund?").fill("Folding chairs for the community picnic.");
  await panel.getByLabel("Funding goal (PC)").fill("100");
  await button("Publish funding goal").click();
  await expect(button("Cancel campaign")).toBeVisible();
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "0");
  await expect(amount).toHaveCount(0);

  user = first;
  await page.goto("/feed");
  await page.getByRole("link", { name: "Pledge · 0 of 100 PC" }).click();
  await expect(page).toHaveURL(/question-geese-demo#funding$/);
  await amount.fill("40");
  await expect(button("Pledge 40 PC")).toBeDisabled();
  await consent.check();
  await amount.fill("41");
  await expect(consent).not.toBeChecked();
  await amount.fill("40");
  await consent.check();
  await button("Pledge 40 PC").click();
  await expect(panel).toContainText("40 PC reserved for this poll");
  await expect(panel).toContainText("110 PC available · 40 PC reserved · 150 PC total");
  await button("Cancel pledge").click();
  await button("Confirm cancellation").click();
  await expect(panel).toContainText("150 PC available · 0 PC reserved");
  await amount.fill("40");
  await consent.check();
  await button("Pledge 40 PC").click();
  await expect(button("Cancel pledge")).toBeVisible();

  user = last;
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(question);
  await amount.fill("61");
  await expect(consent).toBeDisabled();
  await amount.fill("60");
  await expect(panel).toContainText("This pledge completes the goal.");
  await consent.check();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button("Pledge 60 PC").click();
  await expect(panel).toContainText("Goal met · 100 PC transferred");
  await expect(panel).toContainText("Your contribution of 60 PC was collected automatically.");
  await expect(panel).toContainText("90 PC available · 0 PC reserved · 90 PC total");
  await expect(button("Cancel pledge")).toHaveCount(0);

  user = first;
  await page.reload();
  await expect(panel).toContainText("Your contribution of 40 PC was collected automatically.");
  await expect(panel).toContainText("110 PC available · 0 PC reserved · 110 PC total");
  user = author;
  await page.reload();
  await expect(panel).toContainText("250 PC available · 0 PC reserved · 250 PC total");
});
