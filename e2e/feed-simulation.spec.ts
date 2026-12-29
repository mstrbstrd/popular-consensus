import { expect, test, type Page } from "@playwright/test";
import { memberName, topics } from "../apps/web/src/fictional-feed";
import type { FeedRun, FeedState } from "../apps/web/src/feed-types";

async function mockFeed(page: Page) {
  const now = Date.now();
  const run: FeedRun = {
    id: "ce486f29-08c3-440f-a5c8-cb95f5c0fe26", status: "running", startedAt: now - 5000,
    opened: [0, 1, 2], offset: 0, events: [
      { kind: "vote", topic: 0, person: 0, ts: now - 3000 },
      { kind: "comment", topic: 0, person: 0, line: 0, ts: now - 2000 }
    ]
  };
  let started = false;
  const writes: unknown[] = [];
  await page.route("**/api/simulations/feed*", async route => {
    const request = route.request();
    const method = request.method();
    const query = new URL(request.url()).searchParams;
    if (method === "POST" || method === "DELETE") {
      writes.push([method, request.postDataJSON()]);
      if (method === "POST") started = true;
      else run.status = "cancelled";
    }
    const from = Number(query.get("from"));
    const offset = query.get("id") === run.id && Number.isInteger(from) && from >= 0 && from <= run.events.length ? from : 0;
    const json: FeedState = { enabled: true, run: started ? { ...run, offset, events: run.events.slice(offset) } : null };
    await route.fulfill({ status: method === "GET" ? 200 : 202, json });
  });
  return { run, writes };
}

test("live feed adds votes and named comments to the right poll and can be stopped and hidden", async ({ page }) => {
  const { run, writes } = await mockFeed(page);
  await page.goto("/feed");
  const start = page.getByRole("button", { name: "Start live feed", exact: true });
  await start.click();
  const stop = page.getByRole("button", { name: "Stop feed", exact: true });
  await expect(stop).toBeVisible();
  expect(writes).toEqual([["POST", { scenario: "feed" }]]);
  const topic = topics[0];
  const card = page.getByRole("article", { name: topic.title, exact: true });
  await expect(card.getByRole("heading", { name: topic.title, exact: true })).toBeVisible();
  await expect(card).toContainText(memberName(0));
  await expect(card.getByText(topic.comments[0], { exact: true })).toBeVisible();
  await expect(card).toContainText(/\b1 votes?\b/i, { useInnerText: true });

  // Release the next batch only once the initial view is visible.
  const ts = Date.now();
  run.events.push(
    { kind: "vote", topic: 1, person: 1, ts },
    { kind: "vote", topic: 0, person: 3, ts },
    { kind: "comment", topic: 0, person: 3, line: 1, ts },
    { kind: "comment", topic: 0, person: 6, line: 2, ts }
  );
  await expect(card).toContainText(/\b2 votes\b/i, { useInnerText: true });
  await expect(card.getByText(topic.comments[2], { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "3 comments", exact: true }).click();
  await expect(card.getByText(topic.comments[0], { exact: true })).toBeVisible();
  await expect(card.getByText(topic.comments[1], { exact: true })).toBeVisible();
  await stop.click();
  await expect(start).toBeEnabled();
  expect(writes).toEqual([["POST", { scenario: "feed" }], ["DELETE", { id: run.id }]]);
  await page.getByRole("button", { name: "Hide simulation", exact: true }).click();
  await expect(card).toBeHidden();
});

test("a phone refresh rejoins a running feed without starting another one", async ({ page }) => {
  const { writes } = await mockFeed(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/feed");
  await page.getByRole("button", { name: "Start live feed", exact: true }).click();
  const card = page.getByRole("article", { name: topics[0].title, exact: true });
  await expect(card).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Stop feed", exact: true })).toBeVisible();
  await expect(card.getByText(topics[0].comments[0], { exact: true })).toBeVisible();
  expect(writes).toEqual([["POST", { scenario: "feed" }]]);
});
