import { expect, test, type Page } from "@playwright/test";
import { civicFixture } from "./fixtures/feed-fixture";
import { cases } from "../apps/web/src/feed-cast";

async function observe(page: Page, count: number) {
  const startedAt = Date.now() - 105000;
  const all = civicFixture(startedAt);
  const run = { id: "moderation", startedAt, status: "running", opened: [0], offset: 0, events: [] };
  const offsets: number[] = [];
  await page.route("**/api/simulations/feed*", async route => {
    const query = new URL(route.request().url()).searchParams;
    const civicOffset = query.get("id") === run.id ? Number(query.get("civicFrom")) : 0;
    offsets.push(civicOffset);
    const civic = all.slice(civicOffset, count);
    await route.fulfill({ json: { enabled: true, run: { ...run, civic, civicOffset } } });
  });
  await page.goto("/feed?live=1");
  const panel = page.getByRole("region", { name: "Live question review" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const picker = panel.getByLabel("Follow a question");
  const advance = (n: number) => { count = n; };
  return { button, panel, picker, advance, offsets, startedAt };
}

test("new decisions advance live, inspection stays pinned and a redirect needs both groups", async ({ page }) => {
  const { button, panel, picker, advance, offsets } = await observe(page, 3);
  await expect(panel).toContainText("Approved the question");
  await expect(panel).toContainText("Ada Bell · 100 PC posted");
  advance(8);
  await expect(panel).toContainText("Appealed the decline");
  await expect(panel).toContainText("Editorial appeal · No bond");
  await panel.getByRole("button", { name: /Follow this question/ }).click();
  await expect(panel).toContainText("Declined the question");
  advance(12);
  await expect(panel).toContainText("Upheld the decline");
  await expect(panel).toContainText("Ana Cruz");
  expect(offsets).toContain(8);
  await button("Follow live").click();
  await expect(panel).toContainText("Approved the redirect");
  await picker.selectOption("1");
  await expect(panel).toContainText("Festival Crew");
  await expect(panel).toContainText("Accepted the redirect");
  await expect(panel).toContainText("Suggested a redirect");
  advance(18);
  await expect(page.locator(".feed-sim-status")).toContainText("18 review actions");
  await expect(panel).toContainText(cases[1].title);
  await button("Follow live").click();
  await expect(panel).toContainText("Overturned the decline");
  await page.getByRole("button", { name: "Reviews", exact: true }).click();
  await page.getByRole("link", { name: /Sam Ortega opened the poll/ }).click();
  await expect(picker).toHaveValue("1");
  await expect(panel).toContainText("Accepted the redirect");
});

test("phone ledger and profiles use the latest API positions once per question", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const { button, panel, advance, picker } = await observe(page, 23);
  await expect(panel).toContainText("Sustained the challenge");
  await expect(panel).toContainText("150 PC held in escrow");
  await expect(panel).not.toContainText("Dion Scott +5 reputation");
  const fits = async () => expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await fits();
  await button("PC ledger").click();
  await expect(panel).toContainText("550 PC posted");
  advance(40);
  await expect(panel).toContainText("660 PC posted");
  await expect(panel).toContainText("455 returned · 205 slashed · 0 held");
  await expect(panel.getByLabel("Local PC totals")).toContainText("185 PC");
  await expect(panel.getByLabel("Local PC totals")).toContainText("20 PC");
  await expect(panel).toContainText("5 slashed · 5 fee");
  await fits();
  await button("Dion Scott").click();
  await expect(panel).toContainText("5 reputation points");
  await expect(panel).toContainText("+95 PC net change");
  await expect(panel).toContainText("50 PC posted · 50 returned · 0 slashed · 95 in rewards");
  await expect(panel).toContainText("Won a challenge · +5 points");
  await fits();
  await button("All people").click();
  await expect(panel.locator(".civic-cast button")).toHaveCount(14);
  await panel.getByRole("button", { name: /Jo Avery/ }).click();
  await expect(panel).toContainText("8 reputation points");
  await expect(panel).toContainText("0 PC net change");
  await expect(panel.getByRole("button", { name: /Upheld the ruling/ })).toHaveCount(0);
  await button("All people").click();
  await panel.getByRole("button", { name: /Mira Chen/ }).click();
  await expect(panel).toContainText("4 reputation points");
  await panel.getByRole("button", { name: /Upheld the ruling/ }).click();
  await expect(picker).toHaveValue("4");
  await expect(panel).toContainText("Filed a bonded appeal");
  await expect(panel).toContainText("Dion Scott +95 PC reward");
  await fits();
  await page.reload();
  await expect(page.locator(".feed-sim-status")).toContainText("40 review actions");
  await expect(panel).toContainText(cases[5].title);
});

test("appeal jurors disclose before deciding and the two wallets settle differently", async ({ page }) => {
  const { panel, button, advance, startedAt } = await observe(page, 28);
  const clockAt = (step: number) => page.clock.setFixedTime(new Date(civicFixture(startedAt)[step].ts));
  await clockAt(27);
  await button("Appeals").click();
  const water = panel.getByRole("article").filter({ hasText: cases[4].title });
  const swap = panel.getByRole("article").filter({ hasText: cases[5].title });
  const quiet = panel.getByRole("article").filter({ hasText: cases[3].title });
  await expect(water).toContainText("Assignment pending");
  await expect(swap).toContainText("5 PC held for review");
  await expect(swap).toContainText("155 PC held in escrow");
  advance(29);
  await expect(swap).toContainText("Disclosure pending");
  await clockAt(30);
  advance(31);
  await expect(water).toContainText("Window closed · Awaiting verdict");
  await expect(swap).toContainText("No conflict declared");
  await expect(swap).toContainText("Mira Chen overturned");
  await expect(swap).toContainText("Verdict recorded · 5s left");
  await expect(swap).toContainText("155 PC held in escrow");
  await expect(panel.getByLabel("Local PC totals")).toContainText("460 PC");
  await expect(panel.getByLabel("Local PC totals")).toContainText("Rewards0 PC");
  await clockAt(33);
  advance(34);
  await expect(water).toContainText("No conflict declared");
  await expect(quiet).toContainText("Appeal window open");
  await expect(swap).toContainText("Awaiting settlement");
  advance(35);
  await expect(water).toContainText("Mira Chen upheld");
  await expect(water).toContainText("155 PC held in escrow");
  await clockAt(39);
  advance(40);
  await expect(water).toContainText("5 PC sent to treasury");
  await expect(water).toContainText("Dion Scott +95 PC reward");
  await expect(swap).toContainText("5 PC returned to Inez Cole");
  await expect(swap).toContainText("Inez Cole +45 PC reward");
  await expect(quiet).toContainText("No appeal filed");
  await expect(quiet).toContainText("Sana Malik +45 PC reward");
  await swap.getByText("Review history and receipts").click();
  const verdict = swap.locator(".trial-receipt .trial-receipt").filter({ hasText: civicFixture()[30].evidence! });
  await verdict.locator("summary").click();
  await expect(verdict).toContainText("No funds moved");
  const receipt = swap.locator(".trial-receipt .trial-receipt").filter({ hasText: "Inez Cole · 45 → 95 PC" });
  await receipt.locator("summary").click();
  await expect(receipt.getByText(/45 → 95 PC/)).toBeVisible();
  await button("Wallets").click();
  await expect(panel).toContainText("2,080 PC in wallets");
  await expect(panel).toContainText("20 PC in treasury");
  await expect(panel).toContainText("2,100 PC accounted for");
  await expect(panel).toContainText("22 confirmed");
  const record = page.waitForEvent("download");
  await button("Save record").click();
  expect((await record).suggestedFilename()).toBe("local-pc-17000000.json");
  await panel.getByRole("button", { name: /Inez Cole/ }).click();
  await expect(panel).toContainText("195 PC available");
  await expect(panel).toContainText("Won an appeal · +2 points");
});

test("the saved feed can recover alongside reviews without repeating a write", async ({ page }) => {
  const methods: string[] = [];
  let connected = false;
  await page.route("**/api/simulations/feed*", async route => {
    methods.push(route.request().method());
    const run = { id: "connected", startedAt: 123, status: "running", opened: [], offset: 0, events: [],
      civic: civicFixture().slice(0, connected ? 8 : 3) };
    await route.fulfill({ json: { enabled: true, run } });
  });
  await page.route("http://127.0.0.1:4001/feed?**", route => connected ?
    route.fulfill({ json: { items: [] }, headers: {
      "access-control-allow-origin": "http://127.0.0.1:3001", "access-control-allow-credentials": "true"
    } }) : route.abort("internetdisconnected"));
  await page.goto("/feed?live=1");
  const retry = page.getByRole("button", { name: "Retry saved feed" });
  await expect(retry).toBeVisible();
  await expect(page.locator(".civic-story")).toContainText("Approved the question");
  connected = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".civic-story")).toContainText("Appealed the decline");
  await expect(page.getByText("No questions here yet")).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect([...new Set(methods)]).toEqual(["GET"]);
});
