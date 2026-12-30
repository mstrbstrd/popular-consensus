import { deliverySteps, deviceSteps } from "../apps/web/src/feed-delivery";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { civicFixture, fundingFixture } from "./fixtures/feed-fixture";
import { cases } from "../apps/web/src/feed-cast";

// Refer to the last displayed story beat even when another case runs
// between two beats. The feed cursor itself is always an event count.
const through = (tick: number) => cases.flatMap(c => c.steps).find(s => s.tick === tick)!.at + 1;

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
  advance(86);
  await expect(panel).toContainText("970 PC posted");
  await expect(panel).toContainText("660 returned · 310 slashed · 0 held");
  await expect(panel.getByLabel("Local PC totals")).toContainText("280 PC");
  await expect(panel.getByLabel("Local PC totals")).toContainText("30 PC");
  await expect(panel).toContainText("5 slashed · 5 fee");
  await fits();
  await button("Dion Scott").click();
  await expect(panel).toContainText("5 reputation points");
  await expect(panel).toContainText("+95 PC net change");
  await expect(panel).toContainText("50 PC posted · 50 returned · 0 slashed · 95 in rewards");
  await expect(panel).toContainText("Won a challenge · +5 points");
  await fits();
  await button("All people").click();
  await expect(panel.locator(".civic-cast button")).toHaveCount(29);
  await panel.getByRole("button", { name: /Jo Avery/ }).click();
  await expect(panel).toContainText("10 reputation points");
  await expect(panel).toContainText("0 PC net change");
  await expect(panel.getByRole("button", { name: /Voted to uphold/ })).toHaveCount(0);
  await button("All people").click();
  await panel.getByRole("button", { name: /Eli Tran/ }).click();
  await expect(panel).toContainText("4 reputation points");
  await panel.getByRole("button", { name: /Voted to uphold/ }).click();
  await expect(picker).toHaveValue("4");
  await expect(panel).toContainText("Filed a bonded appeal");
  await expect(panel).toContainText("Dion Scott +95 PC reward");
  await fits();
  await page.reload();
  await expect(page.locator(".feed-sim-status")).toContainText("86 review actions");
  await expect(panel).toContainText(cases[7].title);
});

test("appeal jurors disclose before deciding and the two wallets settle differently", async ({ page }) => {
  const { panel, button, advance, startedAt } = await observe(page, through(25));
  const clockAt = (step: number) => page.clock.setFixedTime(new Date(civicFixture(startedAt)[through(step) - 1].ts));
  await clockAt(25);
  await button("Appeals").click();
  const water = panel.getByRole("article").filter({ hasText: cases[4].title });
  const swap = panel.getByRole("article").filter({ hasText: cases[5].title });
  const quiet = panel.getByRole("article").filter({ hasText: cases[3].title });
  await expect(water).toContainText("Assignment pending");
  await expect(water).toContainText("Theo Brooks");
  await expect(water).toContainText("Leah Singh");
  await expect(water).toContainText("Nia Ford");
  await expect(water).toContainText("Mira Chen");
  advance(through(26));
  await expect(water).toContainText("Disclosure pending");
  advance(through(27));
  await expect(water).toContainText("1 of 2 primary jurors withdrew");
  await expect(water).not.toContainText("Escalation deadline");
  advance(through(29));
  await expect(water.getByRole("button", { name: /Leah Singh/ })).toContainText("Assigned");
  await clockAt(32);
  advance(through(32));
  await expect(water).toContainText("All primary jurors withdrew");
  await expect(water).toContainText("Reserve eligible in 8s");
  await expect(water).toContainText("Window closed · Awaiting verdict");
  await expect(water).toContainText("155 PC held in escrow");
  await expect(water.getByRole("button", { name: /Mira Chen/ })).toContainText("On reserve");
  await water.getByText("Why jurors withdrew (2)").click();
  await expect(water.getByText(/design studio worked on Bluecup/).first()).toBeVisible();
  await expect(water.getByText(/helped Dion check/).first()).toBeVisible();
  await expect(quiet).toContainText("Appeal window open");
  await expect(swap).toContainText("5 PC held for review");
  advance(through(33));
  await expect(swap).toContainText("Disclosure pending");
  await clockAt(35);
  advance(through(35));
  await expect(swap).toContainText("All primary jurors withdrew");
  await expect(swap).toContainText("155 PC held in escrow");
  await expect(panel.getByLabel("Local PC totals")).toContainText("715 PC");
  await expect(panel.getByLabel("Local PC totals")).toContainText("Rewards45 PC");
  await clockAt(36);
  await expect(water).toContainText("Reserve eligible · Awaiting assignment");
  await expect(water).not.toContainText("Reserve assigned ·");
  advance(through(36));
  await expect(water).toContainText("Mira Chen assigned from the reserve jury");
  await expect(water).toContainText("Reserve assigned ·");
  await expect(water).toContainText("Council eligible in 12s");
  await expect(water.getByRole("button", { name: /Nia Ford/ })).toContainText("On reserve");
  await clockAt(39);
  advance(through(39));
  await expect(water).toContainText("All reserves withdrew");
  await expect(water).toContainText("Council eligible in 6s");
  await expect(water).toContainText("Library Circle · Outside Park Council");
  await expect(water).toContainText("155 PC held in escrow");
  await clockAt(40);
  advance(through(40));
  await expect(swap).toContainText("Council eligible in 12s");
  await expect(swap.getByRole("button", { name: /Nia Ford/ })).toContainText("Awaiting reply");
  await clockAt(42);
  advance(through(42));
  await expect(water).toContainText("Three delegates assigned");
  await expect(water).toContainText("0 of 3 conflicts checked");
  await expect(swap).not.toContainText("Timed out");
  await clockAt(43);
  advance(through(43));
  await expect(water).toContainText("1 of 3 conflicts checked");
  await clockAt(45);
  advance(through(45));
  await expect(water).toContainText("All conflicts checked");
  await expect(water).toContainText("155 PC held in escrow");
  await clockAt(46);
  advance(through(46));
  await expect(swap.getByRole("button", { name: /Nia Ford/ })).toContainText("Timed out");
  await expect(swap).toContainText("Nia Ford did not respond");
  await expect(swap).toContainText("0 of 3 conflicts checked");
  await expect(swap).toContainText("155 PC held in escrow");
  await clockAt(47);
  advance(through(47));
  await expect(water).toContainText("1 uphold · 0 overturn");
  await expect(water.getByRole("button", { name: /Eli Tran/ })).toContainText("Uphold");
  await clockAt(48);
  advance(through(48));
  await expect(water).toContainText("Council split 1–1");
  await expect(water).toContainText("155 PC held in escrow");
  await expect(water.getByRole("button", { name: /Bea Ellis/ })).toContainText("Overturn");
  await expect(water.getByRole("button", { name: /Sol Kim/ })).toContainText("Ready to vote");
  await clockAt(49);
  advance(through(49));
  await expect(water).toContainText("Council upheld the ruling · 2–1");
  await expect(water).toContainText("155 PC held in escrow");
  await expect(water.getByRole("button", { name: /Sol Kim/ })).toContainText("Uphold");
  await clockAt(55);
  advance(through(55));
  await expect(swap).toContainText("Council split 1–1");
  await expect(swap).toContainText("155 PC held in escrow");
  await clockAt(58);
  advance(through(58));
  await expect(swap).toContainText("Council overturned the ruling · 2–1");
  await expect(water).toContainText("5 PC sent to treasury");
  await expect(water).toContainText("Dion Scott +95 PC reward");
  await expect(swap).toContainText("5 PC returned to Inez Cole");
  await expect(swap).toContainText("Inez Cole +45 PC reward");
  await expect(quiet).toContainText("No appeal filed");
  await expect(quiet).toContainText("Sana Malik +45 PC reward");
  await swap.getByText("Review history and receipts").click();
  const verdict = swap.locator(".trial-receipt .trial-receipt").filter({ hasText: civicFixture()[through(56) - 1].evidence! });
  await verdict.locator("summary").click();
  await expect(verdict).toContainText("No funds moved");
  const receipt = swap.locator(".trial-receipt .trial-receipt").filter({ hasText: "Inez Cole · 45 → 95 PC" });
  await receipt.locator("summary").click();
  await expect(receipt.getByText(/45 → 95 PC/)).toBeVisible();
  advance(86);
  await button("Wallets").click();
  await expect(panel).toContainText("4,320 PC in wallets");
  await expect(panel).toContainText("30 PC in treasury");
  await expect(panel).toContainText("4,350 PC accounted for");
  await expect(panel).toContainText("53 confirmed");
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

test("a reserve deadline remains visible in Moderation while other appeals move forward", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  const { panel, advance, startedAt } = await observe(page, through(27));
  const strip = panel.locator(".jury-strip").filter({ hasText: "Rex Hart" });
  await expect(strip).toContainText("1 of 2 primary jurors withdrew");
  await page.clock.setFixedTime(new Date(civicFixture(startedAt)[through(33) - 1].ts));
  advance(through(33));
  await expect(strip).toContainText("Reserve eligible in 6s");
  await expect(strip).toContainText("155 PC held");
  await expect(panel.locator(".civic-story")).toContainText(cases[5].title);
  await page.reload();
  await expect(strip).toContainText("All primary jurors withdrew");
  await strip.click();
  const jury = panel.getByRole("region", { name: "Jury assignments" }).first();
  await expect(jury).toContainText("Escalation deadline");
  await expect(jury.getByRole("button", { name: /Theo Brooks/ })).toContainText("Withdrew");
  await expect(jury.getByRole("button", { name: /Leah Singh/ })).toContainText("Withdrew");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.clock.setFixedTime(new Date(civicFixture(startedAt)[through(39) - 1].ts));
  advance(through(39));
  await expect(jury).toContainText("All reserves withdrew");
  await page.reload();
  await panel.getByRole("button", { name: /All reserves withdrew/ }).click();
  await expect(jury).toContainText("Council eligible in 6s");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.clock.setFixedTime(new Date(civicFixture(startedAt)[through(50) - 1].ts));
  advance(through(58));
  await expect(jury).toContainText("Council upheld the ruling");
  await expect(jury.getByRole("button", { name: /Mira Chen/ })).toContainText("Withdrew");
  await jury.getByRole("button", { name: /Eli Tran/ }).click();
  const badges = panel.getByRole("region", { name: "Community badges" });
  await expect(badges).toContainText("Appeals council");
  await expect(badges).toContainText("Trusted reviewer");
});

test("funding goals progress separately from voting and TCR rewards, even after reload", async ({ page }) => {
  const all = fundingFixture();
  let count = all.findIndex(e => e.topic === 1 && e.committedPc === 95) + 1;
  await page.route("**/api/simulations/feed*", route => route.fulfill({ json: { enabled: true,
    run: { id: "goals", startedAt: 123, status: "running", opened: [0, 1, 2, 3], offset: 0, events: [],
      civic: civicFixture().slice(0, 3), funding: all.slice(0, count),
      ...(count === all.length && { status: "passed", counts: [[52,38,10],[54,36,10],[31,61,8],[58,36,6]] }) } } }));
  await page.goto("/feed?live=1");
  const panel = page.locator("#live-reviews");
  await panel.getByRole("button", { name: "Funding", exact: true }).click();
  const oven = panel.locator('.trial-goal[data-topic="1"]');
  const tools = panel.locator('.trial-goal[data-topic="2"]');
  await expect(panel.locator(".trial-goal").first()).toContainText("Orchard Garden");
  await expect(panel.locator(".trial-goal").last()).toContainText("60 PC automatically collected");
  await expect(oven).toContainText("95 of 120 PC pledged");
  await expect(oven).toContainText("Nothing charged yet");
  await expect(panel.getByLabel("Local PC totals")).toHaveCount(0);
  count = all.findIndex(e => e.topic === 2 && e.status === "AwaitingVote") + 1;
  await expect(oven).toContainText("120 PC reserved");
  await expect(tools).toContainText("100 PC reserved");
  await panel.getByRole("button", { name: "Moderation", exact: true }).click();
  await panel.getByRole("button", { name: /300 PC waiting/ }).click();
  count = all.findIndex(e => e.topic === 1 && e.status === "Funded") + 1;
  await expect(oven).toContainText("120 PC automatically collected");
  await expect(tools).not.toContainText("automatically collected");
  count = all.length;
  await expect(tools).toContainText("100 PC released to backers");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();
  await panel.getByRole("button", { name: "Funding", exact: true }).click();
  await expect(oven).toContainText("54 support");
  await expect(tools).toContainText("61 oppose");
  await tools.locator("summary").click();
  await expect(tools).toContainText("Vote failed");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(page.locator("#live-poll-1")).toContainText("4 backers");
  await expect(page.locator("#live-poll-2")).toContainText("100 PC released");
});

async function observeFundingClock(page: Page, initial: (event: ReturnType<typeof fundingFixture>[number]) => boolean) {
  const startedAt = Date.now() - 161000;
  const all = fundingFixture(startedAt);
  const civic = civicFixture(startedAt);
  const counts = [[52,38,10],[54,36,10],[31,61,8],[58,36,6]];
  const events = [
    ...Array.from({ length: 400 }, (_, person) => ({ kind: "vote", topic: person % 4, person, ts: startedAt + person * 250 })),
    ...Array.from({ length: 72 }, (_, person) => ({
      kind: "comment", topic: person % 4, person, line: Math.floor(person / 4), ts: startedAt + 100000 + person * 300
    }))
  ];
  let count = all.findIndex(initial) + 1;
  await page.route("**/api/simulations/feed*", route => route.fulfill({ json: { enabled: true,
    run: { id: "release", startedAt, status: "running", opened: [0, 1, 2, 3], offset: 0, events,
      civic, funding: all.slice(0, count), ...(count === all.length && { status: "passed", counts }) } } }));
  await page.goto("/feed?live=1");
  const hero = page.locator(".feed-sim-hero");
  const panel = page.locator("#live-reviews");
  return { all, hero, panel, advance: (n: number) => { count = n; } };
}

test("a rejected tally challenge still holds the oven pledges for the full 48 hours", async ({ page }) => {
  const { all, hero, panel, advance } = await observeFundingClock(page, e => e.topic === 2 && e.hour === 0);
  const throughHour = (hour: number) => advance(all.findIndex(e => e.topic === 2 && e.hour === hour) + 1);
  const published = all.find(e => e.topic === 1 && e.hour === 0)!;
  const deadline = new Date(published.challengeEndsAt!).toISOString();
  await hero.getByRole("link", { name: /Pizza oven.*hour 0 of 48/ }).click();
  const oven = panel.locator(".trial-goal").first();
  const cafe = panel.locator('.trial-goal[data-topic="2"]');
  const progress = oven.getByRole("progressbar", { name: "Hours since result publication" });
  const timestamps = oven.locator(".trial-challenge-clock time");
  await expect(oven).toContainText("Orchard Garden");
  await expect(oven).toContainText("Early finalization blocked");
  await expect(oven).toContainText("120 PC reserved. 0 PC collected.");
  await expect(oven).toContainText("48 hours left");
  await expect(progress).toHaveJSProperty("value", 0);
  await expect(timestamps.first()).toHaveAttribute("datetime", new Date(published.publishedAt!).toISOString());
  await expect(timestamps.last()).toHaveAttribute("datetime", deadline);
  await expect(cafe).toContainText("100 PC reserved. 0 PC collected.");
  throughHour(12);
  await expect(oven).toContainText("36 hours left");
  await expect(oven).not.toContainText("A voter challenged");
  throughHour(24);
  await expect(progress).toHaveJSProperty("value", 24);
  await expect(oven).toContainText("A voter challenged the published count");
  await expect(cafe).not.toContainText("A voter challenged");
  await expect(page.locator("#live-poll-1")).toContainText("Tally challenged");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();
  await panel.getByRole("button", { name: /Pizza oven.*hour 24 of 48/ }).click();
  await expect(timestamps.last()).toHaveAttribute("datetime", deadline);
  await oven.locator("summary").click();
  await expect(oven.locator("details")).toContainText(all.find(e => e.challengeEvidenceHash)!.challengeEvidenceHash!);
  throughHour(36);
  await expect(oven).toContainText("The curator checked the count and rejected the challenge");
  await expect(oven).toContainText("120 PC reserved. 0 PC collected.");
  await expect(oven.locator("details")).toContainText(all.find(e => e.challengeResolutionHash)!.challengeResolutionHash!);
  throughHour(47);
  await expect(progress).toHaveJSProperty("value", 47);
  await expect(oven).toContainText("1 hour left");
  await expect(oven.locator(".trial-goal-result")).toContainText("blocked early finalization");
  await expect(oven).not.toContainText("automatically collected");
  await expect(cafe).toContainText("100 PC reserved. 0 PC collected.");
  for (const block of [hero, panel, page.locator("#live-poll-1")]) {
    expect(await block.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  throughHour(48);
  await expect(progress).toHaveJSProperty("value", 48);
  await expect(oven).toContainText("120 PC automatically collected");
  await expect(oven).toContainText("Challenge window closed");
  await expect(oven.locator("details")).toHaveAttribute("open", "");
  await expect(cafe).toContainText("100 PC released to backers");
  await expect(hero).toContainText("River Friends · Simulated day 2 of 7");
  await panel.getByRole("button", { name: "Wallets", exact: true }).click();
  await panel.getByRole("button", { name: "Funding", exact: true }).click();
  await expect(panel.locator(".trial-goal").first()).toContainText("River Friends");
});

test("the footbridge releases on simulated day seven and a late passing vote cannot charge backers", async ({ page }) => {
  const { all, hero, panel, advance } = await observeFundingClock(page, e => e.day === 0);
  const throughDay = (day: number) => advance(all.findIndex(e => e.day === day) + 1);
  await expect(hero).toContainText("400 votes");
  await expect(hero).toContainText("72 comments");
  await panel.getByRole("button", { name: "Funding", exact: true }).click();
  const bridge = panel.locator('.trial-goal[data-topic="3"]');
  const progress = bridge.getByRole("progressbar", { name: "Days since voting closed" });
  const deadline = new Date(all.at(-1)!.releaseAt!).toISOString();
  const poll = page.locator("#live-poll-3");
  await expect(bridge).toContainText("80 of 80 PC pledged");
  await expect(bridge).toContainText("3 backers");
  await expect(bridge).toContainText("80 PC reserved");
  await expect(bridge).toContainText("1.65 seconds per day");
  await expect(progress).toHaveAttribute("aria-valuenow", "0");
  await expect(poll).toContainText("100 votes");
  await expect(poll).toContainText("18 comments");
  throughDay(6);
  await expect(progress).toHaveAttribute("aria-valuenow", "6");
  await expect(bridge.locator(".trial-release-dates time").last()).toHaveAttribute("datetime", deadline);
  await expect(bridge).not.toContainText("80 PC released");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();
  await hero.getByRole("link", { name: /River Friends.*day 6 of 7/ }).click();
  await expect(bridge).toContainText("80 PC reserved");
  await expect(bridge.locator(".trial-release-dates time").last()).toHaveAttribute("datetime", deadline);
  throughDay(7);
  await expect(progress).toHaveAttribute("aria-valuenow", "7");
  await expect(bridge).toContainText("80 PC released to backers. 0 PC collected.");
  await expect(bridge).not.toContainText("Vote passed");
  advance(all.length);
  await expect(hero).toContainText("Counts checked");
  await expect(bridge).toContainText("58 support");
  await expect(bridge).toContainText("Vote passed after release.");
  await expect(bridge).not.toContainText("automatically collected");
  await expect(poll).toContainText("80 PC released to backers. 0 PC collected.");
  await bridge.locator("summary").click();
  await expect(bridge.locator("details")).toContainText("Day 0 · Voting closed");
  await expect(bridge.locator("details")).toContainText("Day 7 · 80 PC released");
  await expect(bridge.locator("details code")).toHaveText(all.at(-1)!.lateResultArtifactHash!);
  for (const block of [hero, panel, poll]) {
    expect(await block.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await panel.getByRole("button", { name: "Wallets", exact: true }).click();
  const record = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Save record" }).click();
  const { crowdfunding } = JSON.parse(await readFile(await (await record).path(), "utf8"));
  const oven = crowdfunding.goals[1];
  const reviews = oven.history.slice(-6);
  const published = new Date(all.find(e => e.hour === 0)!.publishedAt!);
  const end = new Date(published.getTime() + 48 * 3600000).toISOString();
  expect(oven.challengeWindowHours).toBe(48);
  for (const [index, hour] of [0, 12, 24, 36, 47, 48].entries()) {
    expect(reviews[index]).toMatchObject({ hour, publishedAt: published.toISOString(), challengeEndsAt: end,
      collectedPc: hour === 48 ? 120 : 0 });
    if (hour < 48) expect(reviews[index]).not.toHaveProperty("decidedAt");
    if (hour === 0 || hour === 47) expect(reviews[index].earlyBlocked).toBe(true);
  }
  expect(reviews[2].challengeEvidenceHash).toBe(all.find(e => e.challengeEvidenceHash)!.challengeEvidenceHash);
  expect(reviews[3].challengeResolutionHash).toBe(all.find(e => e.challengeResolutionHash)!.challengeResolutionHash);
  expect(reviews[5].decidedAt).toBe(end);
  expect(crowdfunding.goals[2].history.at(-1)).toMatchObject({ decidedAt: end, status: "VoteFailed", collectedPc: 0 });
  const saved = crowdfunding.goals[3];
  expect(saved).toMatchObject({ simulatedTime: true, releaseAfterDays: 7, finalTally: { support: 58, oppose: 36, abstain: 6 } });
  expect(saved.history.at(-2)).toMatchObject({ status: "Released", day: 7, releasedAt: deadline, releaseAt: deadline, releasedPc: 80, collectedPc: 0 });
  expect(saved.history.at(-2)).not.toHaveProperty("lateResultArtifactHash");
  expect(saved.history.at(-1)).toMatchObject({ collectedPc: 0, lateResultArtifactHash: all.at(-1)!.lateResultArtifactHash });
  expect(saved.history.at(-1)).not.toHaveProperty("resultArtifactHash");
});

test("a split council goes to an independent ruling and silence returns all deposits", async ({ page }) => {
  const { panel, button, advance, startedAt } = await observe(page, through(60));
  const history = civicFixture(startedAt);
  const reach = async (tick: number) => {
    await page.clock.setFixedTime(new Date(history[through(tick) - 1].ts));
    advance(through(tick));
  };
  await reach(60);
  await page.getByRole("link", { name: /Final arbitration.*View Appeals/ }).click();
  const box = panel.getByRole("region", { name: "Final arbitration" });
  const amp = box.getByRole("region", { name: "Stage amplifiers" });
  const flowers = box.getByRole("region", { name: "Wildflower strip" });
  await expect(amp).toContainText("Council split 1–1");
  await expect(amp).toContainText("155 PC held in escrow");
  await reach(64);
  await expect(amp).toContainText("Noor Shah accepted the case");
  await reach(65);
  await expect(amp).toContainText("Noor Shah cleared");
  await reach(68);
  await expect(amp).toContainText("Ruling upheld");
  await expect(amp).toContainText("155 PC held in escrow");
  await reach(69);
  await expect(amp).toContainText("June Lin145 PC");
  await expect(amp).toContainText("Treasury10 PC");
  await reach(72);
  await expect(flowers).toContainText("Primary did not respond");
  await expect(flowers).toContainText("Noor Shah cleared");
  await expect(flowers).toContainText("155 PC held in escrow");
  const deadline = history.find(e => e.caseId === 7 && e.refundAt)!.refundAt!;
  await page.clock.setFixedTime(new Date(deadline + 500));
  await expect(flowers).toContainText("Confirming refund");
  await expect(flowers).not.toContainText("155 PC refunded");
  advance(through(79));
  await expect(flowers).toContainText("155 PC refunded");
  await expect(flowers).toContainText("Pia Moss105 PC");
  await expect(flowers).toContainText("Tom Birch50 PC");
  await expect(flowers).toContainText("Treasury0 PC");
  await flowers.locator("summary").click();
  await expect(flowers).toContainText("Pia Moss · 45 → 150 PC");
  await expect(flowers).toContainText("Tom Birch · 100 → 150 PC");
  await page.setViewportSize({ width: 340, height: 800 });
  expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.goto("/feed?live=1&review=arbitration#live-reviews");
  await expect(flowers).toContainText("Automatic refund");
  await expect(amp).toContainText("Ruling upheld");
  await button("Wallets").click();
  const downloaded = page.waitForEvent("download");
  await button("Save record").click();
  const saved = JSON.parse(await readFile(await (await downloaded).path(), "utf8"));
  expect(saved.arbitrationDelaySeconds).toBe(72);
  expect(saved.arbitrationWindowSeconds).toBe(18);
  expect(saved.events.at(-1)).toMatchObject({ action: "Refund", held: 0, treasury: 30, settledAt: new Date(deadline).toISOString() });
  await button("People").click();
  await panel.getByRole("button", { name: /Pia Moss/ }).click();
  await expect(panel).toContainText("0 reputation points");
  await expect(panel).not.toContainText("Won an appeal");
});

test("a seven-day wait blocks the first attempt, then a moderator reads the linked history without moving funds", async ({ page }) => {
  const { button, panel, advance, startedAt } = await observe(page, through(72));
  const [refund, early, draft, queued] = civicFixture(startedAt).slice(-4);
  const renewal = panel.getByRole("region", { name: "Question resubmission" });
  await expect(renewal).toHaveCount(0);
  await page.clock.setFixedTime(new Date(refund.ts));
  advance(through(79));
  await page.getByRole("link", { name: /Wildflower strip.*View Appeals/ }).click();
  await expect(renewal).toContainText("Waiting period");
  await expect(renewal).toContainText(cases[7].title);
  await expect(renewal).toContainText("All 155 PC returned");
  await page.clock.setFixedTime(new Date(early.ts));
  advance(through(80.5));
  await expect(renewal).toContainText("The server blocked Pia Moss’s first attempt");
  await expect(renewal).toContainText("Too early");
  // The clock alone can never create a draft.
  await page.clock.setFixedTime(new Date(refund.resubmission!.eligibleAt));
  await expect(renewal).toContainText("Day 7 of 7");
  await expect(renewal).not.toContainText(cases[7].revisedTitle!);
  await page.clock.setFixedTime(new Date(draft.ts));
  advance(through(85.5));
  await expect(renewal).toContainText("Submitted for review");
  await expect(renewal).toContainText(cases[7].revisedTitle!);
  await expect(renewal).not.toContainText("Robin West");
  await page.clock.setFixedTime(new Date(queued.ts));
  advance(through(87.5));
  await expect(renewal).toContainText("Pending moderator review");
  await expect(renewal).toContainText("Robin West");
  await expect(renewal).toContainText("No new bond or votes");
  await expect(page.getByRole("link", { name: /Pia Moss resubmitted the planting plan/ })).toContainText(cases[7].revisedTitle!);
  await page.setViewportSize({ width: 320, height: 790 });
  await page.goto("/feed?live=1&review=resubmission#live-reviews");
  await expect(renewal).toContainText("Pending moderator review");
  await renewal.getByText(/Original dispute · 155 PC refunded/).click();
  await expect(renewal.getByText(cases[7].title, { exact: true })).toBeVisible();
  await expect(renewal.getByText(/Tom Birch · Flagged a possible duplicate/)).toBeVisible();
  await expect(renewal.getByText(/Pia Moss · Filed a bonded appeal/)).toBeVisible();
  await expect(renewal.getByText(/Refund service · Returned all three deposits/)).toBeVisible();
  await expect(renewal.getByText(queued.resubmission!.submissionHash!, { exact: true })).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await button("Wallets").click();
  await expect(panel).toContainText("4,320 PC in wallets");
  await expect(panel).toContainText("0 PC in escrow");
  const download = page.waitForEvent("download");
  await button("Save record").click();
  const record = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(record.resubmissionDays).toBe(7);
  expect(record.resubmissionDelaySeconds).toBe(14);
  const [paid, blocked, pending, reviewed] = record.events.slice(-4);
  expect(blocked.resubmission.earlyBlocked).toBe(true);
  expect(blocked.resubmission).not.toHaveProperty("submissionHash");
  expect(pending.resubmission).toMatchObject({ revisedTitle: cases[7].revisedTitle, status: "Pending",
    expiryHash: paid.artifact, submissionHash: draft.resubmission!.submissionHash });
  expect(reviewed.resubmission.queueCheckedAt).toBe(new Date(queued.ts).toISOString());
  expect(reviewed.balances).toEqual(paid.balances);
  expect(reviewed.questionBonds).toEqual(paid.questionBonds);
  expect(reviewed.reputation).toEqual(paid.reputation);
});


test("message checks advance, replay on a phone, and export only the recorded stages and times", async ({ page }) => {
  const startedAt = Date.now() - 35000;
  const delivery = deliverySteps.map((stage, i) => ({ stage, ts: startedAt + [0, 3, 6, 10, 14, 18, 30][i] * 1000 }));
  let count = 4;
  await page.route("**/api/simulations/feed*", route => route.fulfill({ json: { enabled: true, run: {
    id: "messages", status: "running", startedAt, opened: [0], offset: 0, events: [], civic: civicFixture(startedAt),
    delivery: delivery.slice(0, count)
  } } }));
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto("/feed?live=1&review=messages#live-reviews");
  const panel = page.getByRole("region", { name: "Encrypted offline delivery" });
  await expect(panel).toContainText("Tom’s shorter limit wins");
  await expect(panel.getByRole("button", { name: "Replay" })).toHaveCount(0);
  count = 5;
  await expect(panel).toContainText("Expired unread");
  count = 6;
  await expect(panel).toContainText("Decrypted by Tom");
  count = 7;
  await expect(panel).toContainText("Both inboxes are empty");
  await expect(panel.getByText("Gone")).toHaveCount(2);
  await panel.getByRole("button", { name: "Replay" }).click();
  await expect(panel).toContainText("Both members opt in");
  await panel.getByRole("button", { name: "End replay" }).click();
  await expect(panel).toContainText("Both inboxes are empty");
  expect(await page.locator("#live-reviews").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  const review = page.locator("#live-reviews");
  await review.getByRole("button", { name: "Wallets" }).click();
  const download = page.waitForEvent("download");
  await review.getByRole("button", { name: "Save record" }).click();
  const record = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(record.delivery).toEqual(delivery.map(({ stage, ts }) => ({ stage, time: new Date(ts).toISOString() })));
});


test("linked device simulation follows live changes and replays recovery and expiry independently", async ({ page }) => {
  const startedAt = Date.now() - 70000;
  const devices = deviceSteps.map((stage, i) => ({ stage, ts: startedAt + i * 3500 }));
  const delivery = deliverySteps.map((stage, i) => ({ stage, ts: startedAt + 28000 + [0, 3, 6, 10, 14, 18, 30][i] * 1000 }));
  let count = 2;
  await page.route("**/api/simulations/feed*", route => route.fulfill({ json: { enabled: true, run: {
    id: "devices", status: "running", startedAt, opened: [0], offset: 0, events: [], civic: civicFixture(startedAt),
    devices: devices.slice(0, count), delivery: count === 8 ? delivery : []
  } } }));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/feed?live=1&review=devices#live-reviews");
  const panel = page.getByRole("region", { name: "Device recovery simulation" });
  await expect(panel).toContainText("Tom links a phone");
  count = 4;
  await expect(panel).toContainText("3 of 3 one-time keys discarded");
  count = 6;
  await expect(panel).toContainText("A wrong recovery code fails");
  count = 7;
  await expect(panel).toContainText("Unreadable on the new phone");
  count = 8;
  await expect(panel).toContainText("Tom receives a new message");
  await expect(panel.getByText("Revoked", { exact: true })).toHaveCount(2);
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await panel.getByRole("button", { name: "Replay" }).click();
  await expect(panel).toContainText("Tom saves his recovery code");
  await panel.getByRole("button", { name: "End replay" }).click();
  const review = page.locator("#live-reviews");
  await review.getByRole("button", { name: "Disappearing messages" }).click();
  await expect(review).toContainText("Both inboxes are empty");
  await review.getByRole("button", { name: "Devices & recovery" }).click();
  await expect(panel).toContainText("Tom receives a new message");
  await review.getByRole("button", { name: "Wallets" }).click();
  const download = page.waitForEvent("download");
  await review.getByRole("button", { name: "Save record" }).click();
  const record = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(record.devices).toEqual(devices.map(({ stage, ts }) => ({ stage, time: new Date(ts).toISOString() })));
});
