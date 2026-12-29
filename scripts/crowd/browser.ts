import { chromium, expect, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { withSandbox } from "./sandbox.ts";
import { connectProgress, steps } from "./progress.ts";
import { closeAndCount, openPoll, type Poll } from "./poll.ts";
import { measure } from "./metrics.ts";
import { audit } from "./plan.ts";
import { browserCheck, BrowserCheckFailed, localOrigin, withBrowserFrontend, type BrowserFrontend } from "./browser-app.ts";

type Viewport = "desktop" | "phone";
type Confirmation = "normal" | "lost" | "malformed";
type Phase = "baseline" | "pressure";
type Visit = {
  viewport: Viewport; phase: Phase; confirmation: Confirmation;
  timingsMs: { homeUsable: number; feedUsable: number; ballotPageUsable: number; passReady: number; ballotSettled: number; statusChecked: number };
  navigationMs: { ttfb: number; domContentLoaded: number; firstContentfulPaint: number | null };
  longTasks: { count: number; totalMs: number; maxMs: number };
  network: { apiRequests: number; voteRequests: number; statusRequests: number; intentionalReplyFaults: number; blockedRequests: number; unexpectedApiResponses: number; pageErrors: number };
  checks: { homeFitsViewport: boolean; feedFitsViewport: boolean; ballotPageFitsViewport: boolean; readableFeed: true; realPassIssued: true;
    realVoteAccepted: true; ambiguousReplyStayedUnconfirmed: true; checkedBeforeRetry: true; checkAddedNoVote: true; duplicateControlsLocked: true };
};
type BrowserReport = { visits: Visit[]; allViewportsFit: boolean };
const title = "Should the fictional picnic include a shaded reading corner?";
const round = (value: number) => Math.round(value);

export function browserOptions(args: readonly string[]) {
  browserCheck(args.length === 0 || (args.length === 1 && args[0] === "--smoke"), "browser-options");
  return { smoke: args.includes("--smoke") };
}
export function requestRoute(url: string, frontend: BrowserFrontend): "frontend" | "api" | "blocked" {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return "blocked";
    if (parsed.origin === frontend.origin) return "frontend";
    if (parsed.origin === frontend.apiPlaceholderOrigin) return "api";
    return "blocked";
  } catch { return "blocked"; }
}
async function fits(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
}

/** Real browser UI with origin mapping only: no auth/session or API response
 * stubs, except a deliberately lost/malformed reply AFTER real vote acceptance.
 * /testing is the existing demo account selector, not production authentication.
 */
async function runBrowserChecks(input: {
  apiOrigin: string; frontend: BrowserFrontend; poll: Poll; signal: AbortSignal; phase: Phase; faultReplies: boolean; desktopOnly?: boolean;
}, commitments: string[], step: ReturnType<typeof steps>): Promise<BrowserReport> {
  const { apiOrigin, frontend, poll, signal, phase } = input;
  browserCheck(localOrigin(apiOrigin) && localOrigin(frontend.origin) && localOrigin(frontend.apiPlaceholderOrigin)
    && new Set([apiOrigin, frontend.origin, frontend.apiPlaceholderOrigin]).size === 3, "browser-origins");
  const call = measure(apiOrigin, signal).request;
  const browser = await chromium.launch({ headless: true });
  const visits: Visit[] = [];
  const interrupt = () => { void browser.close(); };
  signal.addEventListener("abort", interrupt, { once: true });
  try {
    for (const viewport of input.desktopOnly ? ["desktop" as const] : ["desktop" as const, "phone" as const]) {
      signal.throwIfAborted();
      const confirmation: Confirmation = input.faultReplies ? viewport === "desktop" ? "lost" : "malformed" : "normal";
      const label = phase === "baseline" ? viewport : viewport === "desktop" ? "desktopBusy" : "phoneBusy";
      step(confirmation === "normal" ? label : confirmation, 1 + commitments.length, commitments.length);
      const username = `browser_${randomBytes(6).toString("hex")}`;
      const created = await call("browser-account", "/users", { username, displayName: "Synthetic browser participant", bio: "Disposable browser measurement." });
      browserCheck(typeof created.user?.id === "string", "browser-account");
      const context = await browser.newContext({ viewport: viewport === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 },
        deviceScaleFactor: viewport === "desktop" ? 1 : 2, isMobile: viewport === "phone", hasTouch: viewport === "phone",
        serviceWorkers: "block", acceptDownloads: false });
      const network = { apiRequests: 0, voteRequests: 0, statusRequests: 0, intentionalReplyFaults: 0, blockedRequests: 0, unexpectedApiResponses: 0, pageErrors: 0 };
      let routeFailure = false, accepted = false, requestId = "", checkedSameRequest = false, statusConfirmed = false;
      await context.route("**/*", async route => {
        const request = route.request(), disposition = requestRoute(request.url(), frontend);
        if (disposition === "frontend") return route.continue();
        if (disposition === "blocked") { network.blockedRequests++; return route.abort("blockedbyclient"); }
        network.apiRequests++;
        try {
          const source = new URL(request.url()), target = new URL(source.pathname + source.search, apiOrigin);
          browserCheck(target.origin === apiOrigin, "browser-api-target");
          const voting = source.pathname === `/polls/${poll.pollId}/vote` && request.method() === "POST";
          const checking = source.pathname === `/polls/${poll.pollId}/submission-status` && request.method() === "POST";
          if (voting) {
            network.voteRequests++;
            const body = request.postDataJSON();
            browserCheck(typeof body.requestId === "string", "browser-request-reference");
            requestId = body.requestId;
          }
          if (checking) {
            network.statusRequests++;
            const body = request.postDataJSON();
            checkedSameRequest = body.requestId === requestId && !Object.hasOwn(body, "response") && !Object.hasOwn(body, "choice");
          }
          const response = await route.fetch({ url: target.href, timeout: 10_000, maxRedirects: 0 });
          if (!response.ok() && !(source.pathname === "/auth/session" && response.status() === 401)) network.unexpectedApiResponses++;
          if (voting) {
            const payload = await response.json();
            accepted = response.ok() && payload.submission?.status === "AcceptedHere" && payload.submission.countInclusion === "Unconfirmed"
              && payload.replayed === false && payload.ballot?.pollId === poll.pollId && payload.ballot.questionId === poll.questionId
              && typeof payload.ballot.ballotCommitment === "string" && /^sha256:[0-9a-f]{64}$/.test(payload.ballot.ballotCommitment);
            browserCheck(accepted, "browser-real-vote");
            commitments.push(payload.ballot.ballotCommitment);
            if (confirmation !== "normal" && network.intentionalReplyFaults === 0) {
              network.intentionalReplyFaults++;
              if (confirmation === "lost") return route.abort("failed");
              return route.fulfill({ response, body: "{}", contentType: "application/json" });
            }
          }
          if (checking) {
            const payload = await response.json();
            browserCheck(response.ok() && payload.submission?.status === "AcceptedHere"
              && payload.submission.countInclusion === "Unconfirmed", "browser-status-acceptance-only");
            statusConfirmed = true;
          }
          return route.fulfill({ response });
        } catch { routeFailure = true; await route.abort("failed").catch(() => undefined); }
      });
      await context.addInitScript(() => {
        (window as any).__crowdLongTasks = [];
        try { new PerformanceObserver(list => {
          const values = (window as any).__crowdLongTasks as number[];
          for (const entry of list.getEntries()) if (values.length < 1000) values.push(entry.duration);
        }).observe({ type: "longtask", buffered: true }); } catch { /* Unsupported metric remains empty. */ }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000); page.setDefaultNavigationTimeout(30_000);
      page.on("pageerror", () => { network.pageErrors++; });
      let stage = "browser-home";
      try {
        let start = performance.now();
        await page.goto(frontend.origin, { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("heading", { name: "What’s on your mind?" })).toBeVisible();
        await expect(page.getByRole("link", { name: "Open feed" })).toBeVisible();
        const homeUsable = round(performance.now() - start), homeFitsViewport = await fits(page);
        const navigationMs = await page.evaluate(() => {
          const navigation = window.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
          const paint = window.performance.getEntriesByName("first-contentful-paint")[0];
          return { ttfb: Math.round(navigation.responseStart - navigation.startTime), domContentLoaded: Math.round(navigation.domContentLoadedEventEnd - navigation.startTime),
            firstContentfulPaint: paint ? Math.round(paint.startTime) : null };
        });
        stage = "browser-feed"; start = performance.now();
        await page.getByRole("link", { name: "Open feed" }).click();
        await page.getByRole("tablist", { name: "Feed scopes" }).getByRole("button", { name: "Everyone", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Everyone", exact: true })).toBeVisible();
        await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
        const feedUsable = round(performance.now() - start), feedFitsViewport = await fits(page);
        stage = "browser-ballot-page"; start = performance.now();
        await page.goto(`${frontend.origin}/testing`, { waitUntil: "domcontentloaded" });
        await expect(page.getByLabel("Test as").locator(`option[value="${created.user.id}"]`)).toHaveCount(1);
        stage = "browser-account-selector"; await page.getByLabel("Test as").selectOption(created.user.id);
        await expect(page.getByLabel("Test as")).toBeEnabled();
        const community = page.locator(".community-select").filter({ hasText: `p/crowd-${poll.runId}` });
        stage = "browser-community-selector"; await expect(community).toBeVisible(); await community.click();
        await expect(page.locator(".detail").getByRole("heading", { name: title, exact: true })).toBeVisible();
        const pass = page.getByRole("button", { name: "Get voting pass", exact: true });
        await expect(pass).toBeEnabled();
        const ballotPageUsable = round(performance.now() - start), ballotPageFitsViewport = await fits(page);
        stage = "browser-pass"; start = performance.now();
        await pass.click(); await expect(page.getByText("Voting pass issued.", { exact: true })).toBeVisible();
        const index = viewport === "desktop" ? 0 : 1;
        const vote = page.getByRole("button", { name: index === 0 ? "Vote support" : "Vote oppose", exact: true });
        await expect(vote).toBeEnabled();
        const passReady = round(performance.now() - start);
        stage = "browser-vote"; start = performance.now(); await vote.click();
        const submission = page.getByRole("region", { name: "Your submission" });
        await expect(submission).toContainText(confirmation === "normal" ? "This demo server accepted this submission." : "We have not confirmed acceptance of this request.");
        const ballotSettled = round(performance.now() - start);
        browserCheck(accepted && network.voteRequests === 1 && !routeFailure, "browser-acceptance-boundary");
        stage = "browser-status"; start = performance.now();
        await Promise.all([
          page.waitForResponse(response => new URL(response.url()).pathname === `/polls/${poll.pollId}/submission-status`
            && response.request().method() === "POST" && response.ok()),
          submission.getByRole("button", { name: "Check my submission", exact: true }).click()
        ]);
        browserCheck(statusConfirmed, "browser-real-status");
        await expect(submission).toContainText("This demo server accepted this submission.");
        await expect(submission).toContainText("We have not independently confirmed that it counted.");
        await expect(submission.getByRole("button", { name: "Check my submission", exact: true })).toBeEnabled();
        await expect(submission.getByRole("button", { name: "Retry same submission", exact: true })).toHaveCount(0);
        await expect(vote).toBeDisabled();
        const statusChecked = round(performance.now() - start);
        browserCheck(checkedSameRequest && network.statusRequests === 1 && network.voteRequests === 1 && !routeFailure, "browser-status-effect-free");
        browserCheck(network.blockedRequests === 0 && network.unexpectedApiResponses === 0 && network.pageErrors === 0, "browser-network-or-runtime");
        const longTasks = await page.evaluate(() => {
          const samples: number[] = (window as any).__crowdLongTasks ?? [];
          return { count: samples.length, totalMs: Math.round(samples.reduce((sum, value) => sum + value, 0)), maxMs: Math.round(Math.max(0, ...samples)) };
        });
        visits.push({ viewport, phase, confirmation, timingsMs: { homeUsable, feedUsable, ballotPageUsable, passReady, ballotSettled, statusChecked },
          navigationMs, longTasks, network, checks: { homeFitsViewport, feedFitsViewport, ballotPageFitsViewport,
            readableFeed: true, realPassIssued: true, realVoteAccepted: true, ambiguousReplyStayedUnconfirmed: true,
            checkedBeforeRetry: true, checkAddedNoVote: true, duplicateControlsLocked: true } });
      } catch (error) {
        if (error instanceof BrowserCheckFailed) throw error;
        const failure = new BrowserCheckFailed(stage);
        failure.aggregate = { viewport, phase, confirmation, network };
        throw failure;
      } finally { await context.close(); }
    }
  } finally { signal.removeEventListener("abort", interrupt); await browser.close(); }
  return { visits, allViewportsFit: visits.every(visit =>
    visit.checks.homeFitsViewport && visit.checks.feedFitsViewport && visit.checks.ballotPageFitsViewport) };
}

export async function runBrowserRehearsal({ smoke = false } = {}) {
  const total = smoke ? 3 : 8;
  const step = steps(total);
  step("build", 0, 0);
  return withBrowserFrontend(frontend => withSandbox(async (apiOrigin, signal) => {
    step("poll", 0, 0);
    // Fixed before the first visit. Keep individual references in the local audit only.
    const expectedCounts = smoke ? [1, 0, 0] : [3, 3, 0];
    const commitments: string[] = [];
    const call = measure(apiOrigin, signal).request;
    const poll = await openPoll(call);
    await call("browser-ui-issuer", "/credential-issuers", { steward: poll.curatorId, issuerId: "issuer-demo-resident",
      publicKey: "synthetic-browser-issuer", schemaIds: [poll.credentialSchemaId], metadata: "Disposable UI demo issuer for the synthetic browser measurement." });
    console.error("Measuring real desktop and phone browser journeys…");
    const baseline = await runBrowserChecks({ apiOrigin, frontend, poll, signal, phase: "baseline", faultReplies: false, desktopOnly: smoke }, commitments, step);
    let loadedNormal: BrowserReport | null = null, loadedFaults: BrowserReport | null = null;
    let pressureReport: { readers: number; client: ReturnType<ReturnType<typeof measure>["report"]>; server: { peakRequests: number; peakVotes: number } } | null = null;
    if (!smoke) {
      await call("browser-pressure-reset", "/__crowd");
      const metrics = measure(apiOrigin, signal); let stopped = false, failures = 0;
      const workers = Array.from({ length: 8 }, async () => {
        while (!stopped && !signal.aborted) {
          try { const reply = await metrics.request("pressure-feed", "/feed?mode=global"); browserCheck(Array.isArray(reply.items), "pressure-feed-shape"); }
          catch { failures++; stopped = true; }
        }
      });
      try {
        loadedNormal = await runBrowserChecks({ apiOrigin, frontend, poll, signal, phase: "pressure", faultReplies: false }, commitments, step);
        loadedFaults = await runBrowserChecks({ apiOrigin, frontend, poll, signal, phase: "pressure", faultReplies: true }, commitments, step);
      }
      finally { stopped = true; await Promise.all(workers); }
      browserCheck(failures === 0, "browser-pressure");
      const client = metrics.report(), server = await call("browser-pressure-stats", "/__crowd");
      browserCheck(client.clientPeakRequests > 1 && Number.isSafeInteger(server.peakRequests) && server.peakRequests > 1
        && Number.isSafeInteger(server.peakVotes), "browser-pressure-overlap");
      pressureReport = { readers: 8, client, server: { peakRequests: server.peakRequests, peakVotes: server.peakVotes } };
    }
    const visits = [...baseline.visits, ...(loadedNormal?.visits ?? []), ...(loadedFaults?.visits ?? [])];
    browserCheck(visits.length === (smoke ? 1 : 6) &&
      visits.filter(visit => visit.confirmation === "normal").length === (smoke ? 1 : 4) &&
      visits.every(visit => visit.network.intentionalReplyFaults === Number(visit.confirmation !== "normal")), "browser-visit-plan");
    step("closing", 1 + visits.length, commitments.length);
    const actualCounts = await closeAndCount(call, poll);
    step("history", 1 + visits.length, commitments.length);
    browserCheck(actualCounts.every((value, index) => value === expectedCounts[index]), "browser-final-count");
    const { events } = await call("browser-history", `/questions/${poll.questionId}/history`);
    const { counts } = await call("browser-closure-audit", "/__crowd");
    const closureAudit = audit(commitments, events, expectedCounts, actualCounts);
    browserCheck(Object.values(closureAudit).every(Boolean) && counts?.ballots === visits.length
      && counts.ballotAcceptedEvents === visits.length && counts.participationReceipts === 0, "browser-closure-audit");
    const allViewportsFit = baseline.allViewportsFit && (loadedNormal?.allViewportsFit ?? true) && (loadedFaults?.allViewportsFit ?? true);
    step("cleanup", total, commitments.length);
    return { schemaVersion: "crowd-browser-report-v1", status: allViewportsFit ? "Passed" : "Failed", mode: smoke ? "smoke" : "baseline-and-pressure",
      frontend: "IsolatedProductionBuild", browser: "Chromium", visits, pressure: pressureReport,
      correctness: { expectedCounts, actualCounts, oneEffectPerBrowser: true, allViewportsFit, lostAndMalformedRecovered: smoke ? "NotMeasured" : true,
        ...closureAudit, storedOnce: true, acceptanceOnlyCaveatChecked: true },
      limits: ["Six browser journeys by default; concurrent pressure is eight HTTP feed readers, not hundreds of browsers.",
        "Fresh browser contexts and a warmed local production server; no CPU/network throttling or physical phone measurement.",
        "Only API origin is mapped to the disposable loopback sandbox. Authentication is not mocked: voting uses the existing /testing demo account selector.",
        "The UI default issuer is registered through real HTTP for this fixture. This measures the local coordinator demo, not production identity or privacy.",
        "Long-task observations cover the final ballot-page document. Timings are individual observations on one shared host, not production capacity or percentile browser latency."] };
  }, { frontendOrigin: frontend.origin }));
}

async function main() {
  connectProgress();
  let smoke = false;
  let report: unknown;
  try { smoke = browserOptions(process.argv.slice(2)).smoke; report = await runBrowserRehearsal({ smoke }); }
  catch (error) { report = { schemaVersion: "crowd-browser-report-v1", status: "Failed", failureCode: error instanceof BrowserCheckFailed ? error.message : "browser-unavailable",
    ...(error instanceof BrowserCheckFailed && error.aggregate ? { aggregate: error.aggregate } : {}) }; }
  const result = report as { status: string };
  const text = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(text); if (result.status !== "Passed") process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) void main();
