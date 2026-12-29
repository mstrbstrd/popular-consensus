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
  await expect(panel).not.toContainText("seven days");
  await expect(panel).not.toContainText("48 hours");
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

for (const choice of ["support", "oppose"]) {
  test("a published " + choice + " vote cannot settle pledges during the 48-hour review", async ({ page, request }) => {
    const poll = api + "/polls/poll-geese-demo";
    const curator = "demo-curator";
    expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
    expect((await request.post(api + "/questions/question-geese-demo/accept", { data: { curator } })).ok()).toBe(true);
    let user = { id: "demo-proposer", username: "demo_proposer", displayName: "Demo Proposer" };
    await page.route(api + "/auth/session", route => route.request().method() !== "GET" ? route.continue() : route.fulfill({
      json: { user },
      headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" }
    }));
    const panel = page.getByRole("region", { name: "Poll crowdfunding" });
    await page.goto(question);
    await panel.getByText("Add a funding goal").click();
    await panel.getByLabel("What will you fund?").fill("Set up a shaded reading corner.");
    await panel.getByLabel("Funding goal (PC)").fill("100");
    const condition = panel.getByRole("checkbox", { name: "Require a passing vote before collection" });
    await expect(condition).not.toBeChecked();
    await condition.check();
    await expect(panel).toContainText("Support must exceed opposition");
    await expect(panel).toContainText("48 hours for challenges after publication");
    await expect(panel).toContainText("seven days after voting closes");
    await expect(panel).toContainText("A late result cannot trigger collection.");
    await panel.getByRole("button", { name: "Publish funding goal" }).click();
    await expect(panel).toContainText("Goal and passing vote required");
    user = { id: "demo-resident", username: "demo_resident", displayName: "Demo Resident" };
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/feed");
    await page.getByRole("link", { name: "Pledge with a vote condition · 0 of 100 PC" }).click();
    await panel.getByLabel("Pledge amount (PC)").fill("100");
    const permission = panel.getByRole("checkbox", { name: /only if the goal is met and the final vote passes/ });
    await expect(permission).toHaveAccessibleName(/seven days after voting closes/);
    await expect(permission).toHaveAccessibleName(/48 hours/);
    await permission.check();
    await panel.getByRole("button", { name: "Pledge 100 PC" }).click();
    await expect(panel).toContainText("Goal met · No payment yet");
    await expect(panel).toContainText("Scheduled release deadline");
    const release = panel.locator(".fund-deadline > time");
    const scheduled = await release.getAttribute("datetime");
    await expect(panel).toContainText("50 PC available · 100 PC reserved · 150 PC total");
    await expect(panel.getByRole("button", { name: "Cancel pledge" })).toHaveCount(0);

    const { credential } = await (await request.post(api + "/credentials/demo-resident", { data: { holderAlias: "test-conditional" } })).json();
    expect((await request.post(poll + "/vote", { data: {
      credentialId: credential.credentialId, credentialSecret: credential.secret, choice
    } })).ok()).toBe(true);
    expect((await request.post(poll + "/close", { data: { curator, simulateDeadline: true } })).ok()).toBe(true);
    const publication = await request.post(poll + "/tally", { data: { curator } });
    expect(publication.ok()).toBe(true);
    const { campaign } = await (await request.get(poll + "/funding")).json();
    expect(Date.parse(campaign.releaseAt) - Date.parse(campaign.closedAt)).toBe(7 * 86400000);
    expect(Date.parse(campaign.releaseAt)).toBeLessThan(Date.parse(scheduled!));
    expect(Date.parse(campaign.challengeEndsAt) - Date.parse(campaign.publishedAt)).toBe(48 * 3600000);
    expect(campaign.challengeOpen).toBe(true);
    const review = panel.locator(".fund-review");
    await expect(review.getByText("Earliest finalization")).toBeVisible();
    await expect(review.locator("time").first()).toHaveAttribute("datetime", campaign.publishedAt);
    await expect(review.locator("time").last()).toHaveAttribute("datetime", campaign.challengeEndsAt);
    await expect(release).toHaveAttribute("datetime", campaign.releaseAt);
    await expect(panel.getByText("Release deadline", { exact: true })).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(panel).toContainText("50 PC available · 100 PC reserved · 150 PC total");
    const early = await request.post(poll + "/finalize", { data: { curator } });
    expect(early.status()).toBe(409);
    expect((await early.json()).error).toContain(campaign.challengeEndsAt);
    await page.goto("/feed");
    const link = page.getByRole("link", { name: /Result under review · Earliest finalization/ });
    await expect(link).toBeVisible();
    await link.click();
    await expect(panel).toContainText("No collection during review.");
    // Replay post-window receipts without shortening the real API review.
    // The ledger tests advance an isolated API to the actual boundary.
    const before = await (await request.get(poll + "/funding?userId=" + user.id)).json();
    const passed = choice === "support";
    const hash = (await publication.json()).result.resultArtifactHash;
    const after = {
      ...before,
      campaign: {
        ...campaign, status: passed ? "Funded" : "VoteFailed", resultArtifactHash: hash,
        challengeOpen: false, collectedPc: passed ? 100 : 0, fundedAt: passed ? campaign.challengeEndsAt : null,
        decidedAt: campaign.challengeEndsAt, finalSupport: passed ? 1 : 0, finalOppose: passed ? 0 : 1
      },
      wallet: { ...before.wallet, paidPc: passed ? 100 : 0, availablePc: passed ? 50 : 150,
        balancePc: passed ? 50 : 150, reservedPc: 0, pledgePc: 0, pledgeId: null }
    };
    await page.route(poll + "/funding?**", route => route.request().method() === "GET" ? route.fulfill({
      json: after, headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" }
    }) : route.continue());
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(panel).toContainText(choice === "support" ? "Vote passed · 100 PC transferred" : "No credits were withdrawn.");
    await expect(panel).toContainText(choice === "support" ? "50 PC available · 0 PC reserved · 50 PC total" :
      "150 PC available · 0 PC reserved · 150 PC total");
    await panel.locator("summary").filter({ hasText: "Final result" }).click();
    await expect(panel.locator("code")).toHaveText(hash);
    await expect(panel.locator("details")).toContainText("Minimum review ended");
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}

test("a challenge and corrected result restart review without extending the pledge release deadline", async ({ page, request }) => {
  const poll = api + "/polls/poll-geese-demo";
  const curator = "demo-curator", actor = "demo-resident";
  const post = async (url: string, data: object) => expect((await request.post(url, { data })).ok()).toBe(true);
  await post(api + "/dev/reset", {});
  await post(api + "/questions/question-geese-demo/accept", { curator });
  await post(poll + "/funding", { actor: "demo-proposer", goalPc: 100, purpose: "Park shelter", requirePassingVote: true });
  await post(poll + "/funding/pledge", { actor, amountPc: 100, authorize: true, requirePassingVote: true });
  const { credential } = await (await request.post(api + "/credentials/demo-resident", { data: { holderAlias: "review-test" } })).json();
  await post(poll + "/vote", { credentialId: credential.credentialId, credentialSecret: credential.secret, choice: "support" });
  await post(poll + "/close", { curator, simulateDeadline: true });
  await post(poll + "/tally", { curator });
  const snapshot = async () => (await (await request.get(poll + "/funding")).json()).campaign;
  const original = await snapshot();
  const headers = { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" };
  let user = { id: actor, username: "demo_resident", displayName: "Demo Resident" };
  await page.route(api + "/auth/session", route => route.request().method() === "GET" ? route.fulfill({ json: { user }, headers }) : route.continue());
  const panel = page.getByRole("region", { name: "Poll crowdfunding" });
  await page.goto(question + "#funding");
  await panel.getByRole("link", { name: "Review or flag this result" }).click();
  await page.getByRole("button", { name: "Flag result" }).click();
  await expect(panel).toContainText("A result challenge needs a ruling.");
  await expect(panel).toContainText("100 PC reserved");
  user = { id: curator, username: "demo_curator", displayName: "Demo Curator" };
  await page.reload();
  await expect(page.getByText("Acting as Demo Curator")).toBeVisible();
  await panel.getByRole("link", { name: "View result actions" }).click();
  const save = page.getByRole("button", { name: "Save final result" });
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "Keep result flag" }).click();
  await expect(panel).toContainText("Review restarted for the revised result.");
  await expect(panel).toContainText("The challenge bonds must settle");
  const revised = await snapshot();
  expect(revised.revised).toBe(true);
  expect(Date.parse(revised.challengeEndsAt)).toBeGreaterThan(Date.parse(original.challengeEndsAt));
  expect(revised.releaseAt).toBe(original.releaseAt);
  await expect(panel.locator(".fund-review > time").last()).toHaveAttribute("datetime", revised.challengeEndsAt);
  await panel.getByRole("link", { name: "View result actions" }).click();
  await page.getByRole("button", { name: "Settle result bonds" }).click();
  await expect(panel).not.toContainText("The challenge bonds must settle");
  await panel.getByRole("link", { name: "Review or flag this result" }).click();
  await expect(save).toBeDisabled();
  await expect(page.locator("#result-actions")).toContainText("The result must stay open to challenges until");
  expect((await snapshot()).challengeOpen).toBe(true);
});

test("a full campaign displays the server-confirmed seven-day release and cannot invite another pledge", async ({ page, request }) => {
  const poll = api + "/polls/poll-geese-demo";
  const curator = "demo-curator", actor = "demo-resident";
  const publish = async (url: string, data: object) => expect((await request.post(url, { data })).ok()).toBe(true);
  await publish(api + "/dev/reset", {});
  await publish(api + "/questions/question-geese-demo/accept", { curator });
  await publish(poll + "/funding", { actor: "demo-proposer", goalPc: 100, purpose: "Park shelter", requirePassingVote: true });
  await publish(poll + "/funding/pledge", { actor, amountPc: 100, authorize: true, requirePassingVote: true });
  await publish(poll + "/close", { curator, simulateDeadline: true });
  const before = await (await request.get(poll + "/funding?userId=" + actor)).json();
  const releaseAt = before.campaign.releaseAt;
  expect(before.campaign.status).toBe("AwaitingVote");
  expect(Date.parse(releaseAt) - Date.parse(before.campaign.closedAt)).toBe(7 * 86400000);
  // Replay a revision on day six with an unresolved appeal. The ordinary
  // server clock still owns the release, even if review would run longer.
  const overlap = {
    ...before, campaign: { ...before.campaign, revised: true, challengeOpen: true, challengeBlockedBy: "Appeal",
      publishedAt: new Date(Date.parse(releaseAt) - 86400000).toISOString(),
      challengeEndsAt: new Date(Date.parse(releaseAt) + 86400000).toISOString() }
  };
  const after = {
    ...before, campaign: { ...overlap.campaign, status: "Released", challengeOpen: false, releasedAt: releaseAt },
    wallet: { ...before.wallet, availablePc: 150, reservedPc: 0, pledgePc: 0, pledgeId: null }
  };
  const headers = { "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true" };
  const user = { id: actor, username: "demo_resident", displayName: "Demo Resident" };
  await page.route(api + "/auth/session", route => route.request().method() === "GET" ? route.fulfill({ json: { user }, headers }) : route.continue());
  let released = false;
  await page.route(poll + "/funding?**", route => route.request().method() === "GET" ?
    route.fulfill({ json: released ? after : overlap, headers }) : route.continue());
  await page.clock.install({ time: new Date(Date.parse(releaseAt) - 30000) });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(question + "#funding");
  const panel = page.getByRole("region", { name: "Poll crowdfunding" });
  await expect(panel).toContainText("50 PC available · 100 PC reserved");
  await expect(panel).toContainText("An appeal is still open.");
  await expect(panel).toContainText("The release deadline comes first.");
  await expect(panel.locator(".fund-deadline > time")).toHaveAttribute("datetime", releaseAt);
  await page.clock.fastForward(31000);
  await expect(panel).toContainText("50 PC available · 100 PC reserved");
  released = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(panel).toContainText("No payment · All credits released");
  await expect(panel).toContainText("A later result cannot collect these pledges.");
  await expect(panel).toContainText("150 PC available · 0 PC reserved · 150 PC total");
  await expect(panel.locator("time")).toHaveAttribute("datetime", releaseAt);
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  await expect(panel.getByRole("button")).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.reload();
  await expect(panel).toContainText("Pledges released");
  await expect(panel).not.toContainText("Vote passed");
});
