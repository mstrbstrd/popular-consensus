import { expect, test } from "@playwright/test";

// Suppress autoplay so all comparisons start at a known position.
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("opens the viewer from home and keeps choices hidden when replaying an unfinished poll", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Watch simulations" }).click();
  await expect(page).toHaveURL(/\/simulations$/);
  await expect(page.getByRole("button", { name: "Run live" })).toBeDisabled();
  const player = page.getByRole("region", { name: "Simulation player" });
  const timeline = player.getByRole("slider", { name: "Replay position" });
  const result = page.getByRole("region", { name: "Final results" });
  await expect(player.getByRole("heading", { name: "Everyday traffic" })).toBeVisible();
  await expect(result).toContainText("225 votes");
  await player.getByRole("button", { name: "Replay from start" }).click();
  await expect(timeline).not.toHaveValue("0");
  await player.getByRole("button", { name: "Pause replay" }).click();
  await timeline.press("Home");
  await expect(timeline).toHaveValue("0");
  await expect(player.getByRole("img")).toHaveAccessibleName(/^0 arrived, 0 active, 0 accepted/);
  await timeline.click();
  await expect(player.getByRole("img")).toHaveAccessibleName(/^300 arrived, [1-9]\d* active/);
  await expect(result).toHaveCount(0);
  await expect(page.getByText(/Answers stay hidden until voting closes/)).toBeVisible();
  await player.getByRole("button", { name: "Results" }).click();
  await expect(result).toContainText("225 votes");
});

test("each recorded scenario shows the expected support, oppose and abstention totals", async ({ page }) => {
  await page.goto("/simulations");
  const result = page.getByRole("region", { name: "Final results" });
  await expect(result).toBeVisible();
  for (const [name, counts] of [
    ["Everyday traffic", ["103", "95", "27"]],
    ["Voting rush", ["257", "193", "50"]],
    ["Sustained traffic", ["4,098", "2,994", "783"]],
    ["Lost connections", ["1", "1", "1"]],
    ["Service outages", ["2", "1", "1"]],
    ["Reconnecting", ["67", "67", "66"]],
    ["Browser speed", ["3", "3", "0"]]
  ] as const) {
    await page.getByRole("button", { name: new RegExp("^" + name) }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(result.locator(".sim-bar b")).toHaveText([...counts]);
    await expect(result).toContainText("matched the planned totals and acceptance history");
  }
});

test("the phone selector exposes recovery, including interrupted and late deliveries", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/simulations");
  const result = page.getByRole("region", { name: "Final results" });
  await expect(result).toBeVisible();
  await page.getByRole("combobox", { name: "Choose a scenario" }).selectOption("recovery");
  await expect(page.getByRole("heading", { name: "Reconnecting" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Observed activity, newest first" })).toContainText("Restarting the practice API");
  for (const text of ["200 votes", "240 interrupted", "140 new votes", "60 preserved", "100 refused"]) {
    await expect(result).toContainText(text);
  }
  await page.getByRole("slider", { name: "Replay position" }).press("Home");
  await expect(result).toHaveCount(0);
});
