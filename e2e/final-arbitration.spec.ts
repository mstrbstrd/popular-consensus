import { expect, test, type Page } from "@playwright/test";

const api = "http://127.0.0.1:4001";
const path = "/questions/question-geese-demo";
const appeal = "/challenge-appeals/fixture-appeal";
const detail = "/q/question-geese-demo";
const headers = {
  "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

async function viewer(page: Page, id: string) {
  const user = { id, displayName: "Test reviewer", username: "test_reviewer" };
  await page.route(api + "/auth/session", r => r.fulfill({ headers, json: { user } }));
}

// Replay snapshots around the two deadlines. The API and contract suites
// independently test real transactions, funds and role enforcement.
test("the affected account confirms its bond and a separate arbitrator must disclose before ruling", async ({ request, page }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const { question } = await (await request.get(api + path)).json();
  const actor = "demo-resident";
  const start = Date.now();
  const iso = (seconds: number) => new Date(start + seconds * 1000).toISOString();
  const challenge = {
    id: "fixture", reasonCode: "MisleadingWording", ruling: "Rejected", challenger: "demo-challenger",
    settlementTerms: { appealBondPc: 5 }, appealClosesAt: iso(3600), appealPending: false, settledAt: null
  };
  const q = { ...question, status: "Accepted", challenges: [challenge] };
  let assigned = false, cleared = false, decided = false;
  const writes: string[] = [];
  await page.route(new RegExp(path + "(?:\\?.*)?$"), r => r.fulfill({ headers, json: { question: q } }));
  await page.route(api + path + "/challenges/fixture/appeals", r => {
    if (r.request().method() === "POST") {
      expect(r.request().postDataJSON()).toEqual({ appellantId: challenge.challenger, appeal: "The title omits who will pay." });
      writes.push("file");
      Object.assign(challenge, { appealPending: true, appealId: "fixture-appeal", appealStatus: "Pending",
        arbitrationAt: iso(72 * 3600), refundAt: iso(96 * 3600) });
    }
    return r.fulfill({ headers, json: {} });
  });
  await page.route(api + appeal + "/arbitration?**", r => r.fulfill({ headers, json: {
    status: decided ? "Overturned" : "Pending", eligible: true, active: !decided, canSettle: decided,
    evidence: "There is no cost disclosure.", resolution: "The cost appears in the text.", appeal: "The title omits who will pay.",
    assignment: assigned ? { id: "seat", jurorId: actor, status: "Selected", conflictStatus: cleared ? "Clear" : "PendingDisclosure" } : null
  }}));
  const resolution = "Funding information is absent from both the title and the text.";
  for (const route of [appeal + "/juror-selection", "/juror-assignments/seat/conflict-disclosure", appeal + "/ruling",
    path + "/challenges/fixture/settle"]) {
    await page.route(api + route, r => {
      if (r.request().method() === "POST") {
        const body = r.request().postDataJSON();
        writes.push(route.split("/").at(-1)!);
        if (route.endsWith("selection")) {
          expect(body).toMatchObject({ jurorId: actor, selectedBy: actor });
          assigned = true;
        } else if (route.endsWith("disclosure")) {
          expect(body).toEqual({ jurorId: actor, hasConflict: false, disclosure: "I have no connection to either party." });
          cleared = true;
        } else if (route.endsWith("ruling")) {
          expect(body).toEqual({ juror: actor, ruling: "Overturned", resolution });
          decided = true;
          Object.assign(challenge, { appealPending: false, appealStatus: "Overturned", appealResolvedAt: iso(73 * 3600) });
        } else {
          expect(body).toEqual({ curator: actor });
          Object.assign(challenge, { finalRuling: "Sustained", settledAt: iso(73 * 3600) });
        }
      }
      return r.fulfill({ headers, json: {} });
    });
  }
  await viewer(page, challenge.challenger);
  await page.goto(detail);
  const panel = page.getByRole("region", { name: "Question appeal" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  await panel.getByText("Appeal this ruling · 5 PC bond").click();
  await panel.getByLabel("Why should the ruling change?").fill("The title omits who will pay.");
  await expect(button("File bonded appeal")).toBeDisabled();
  await panel.getByRole("checkbox").check();
  await button("File bonded appeal").click();
  await expect(panel).toContainText("Under review");
  await expect(panel.locator(".appeal-dates time").last()).toHaveAttribute("datetime", iso(96 * 3600));
  await expect(button("Accept final arbitration")).toHaveCount(0);
  await viewer(page, actor);
  await page.clock.setFixedTime(new Date(iso(73 * 3600)));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.reload();
  await expect(panel).toContainText("The title omits who will pay.");
  await button("Accept final arbitration").click();
  await expect(button("Record final decision")).toHaveCount(0);
  await panel.getByLabel("Conflict check").selectOption("clear");
  await expect(button("Submit disclosure")).toBeDisabled();
  await panel.getByLabel("Explain your disclosure").fill("I have no connection to either party.");
  await button("Submit disclosure").click();
  await panel.getByLabel("Final decision").selectOption("Overturned");
  await expect(button("Record final decision")).toBeDisabled();
  await panel.getByLabel("Explain the decision").fill(resolution);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button("Record final decision").click();
  await expect(panel).toContainText("Ruling overturned");
  await button("Settle question bonds").click();
  await expect(panel).toContainText("Bonds settled");
  await expect(panel.getByRole("button")).toHaveCount(0);
  expect(writes).toEqual(["file", "juror-selection", "conflict-disclosure", "ruling", "settle"]);
});

for (const result of [false, true]) {
  const label = result ? "Result" : "Question";
  test(label + " remand lets the other party file once and tracks both deadlines", async ({ request, page }) => {
    expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
    const { question } = await (await request.get(api + path)).json();
    const author = question.proposer;
    const challenger = "demo-challenger";
    const firstActor = result ? challenger : author;
    const secondActor = result ? author : challenger;
    const now = Date.now();
    const iso = (hours: number) => new Date(now + hours * 3600000).toISOString();
    const flag = {
      id: "remand", ruling: "Remanded", challenger, reasonCode: result ? "TallyProofFailure" : "MisleadingWording",
      settlementTerms: { appealBondPc: 5 }, appealClosesAt: iso(4), appealPending: true, appealId: "first",
      appealStatus: "Pending", arbitrationAt: iso(71), refundAt: iso(95)
    };
    const first = {
      id: "first", questionId: question.id, appellantId: firstActor, status: "Pending",
      challengeId: result ? null : flag.id, resultChallengeId: result ? flag.id : null,
      arbitrationAt: iso(71), refundAt: iso(95)
    };
    const second = { ...first, id: "second", appellantId: secondActor, arbitrationAt: iso(72), refundAt: iso(96) };
    const filings = [first];
    const q = result ? { ...question, status: "Corrected",
      poll: { ...question.poll, status: "ResultPublished", resultChallenges: [flag] } }
      : { ...question, status: "Amendment", challenges: [flag] };
    const base = result ? "/polls/" + question.poll.id + "/results" : path;
    const firstPanel = page.getByRole("region", { name: label + " appeal · " + (result ? "Challenger" : "Author") });
    const secondPanel = page.getByRole("region", { name: label + " appeal · " + (result ? "Author" : "Challenger") });
    const summary = page.getByText("Appeal this ruling · 5 PC bond");
    await page.route(new RegExp(path + "(?:\\?.*)?$"), r => r.fulfill({ headers, json: { question: q } }));
    await page.route(api + path + "/challenge-appeals?**", r => r.fulfill({ headers, json: {
      appeals: [...filings, { ...second, id: "different-target", challengeId: first.resultChallengeId, resultChallengeId: first.challengeId }]
    }}));
    await page.route(api + base + "/challenges/remand/appeals", r => {
      if (r.request().method() === "POST") {
        expect(r.request().postDataJSON()).toEqual({ appellantId: secondActor, appeal: "My objection is separate." });
        filings.push(second);
      }
      return r.fulfill({ headers, json: {} });
    });
    await viewer(page, firstActor);
    await page.goto(detail);
    await expect(firstPanel).toContainText("Under review");
    await expect(summary).toHaveCount(0);
    await viewer(page, secondActor);
    await page.reload();
    await summary.click();
    await page.getByLabel("Why should the ruling change?").fill("My objection is separate.");
    const submit = page.getByRole("button", { name: "File bonded appeal" });
    await expect(submit).toBeDisabled();
    await page.getByRole("checkbox", { name: /place 5 demo PC/ }).check();
    await submit.click();
    await expect(secondPanel).toContainText("Under review");
    await page.reload();
    await expect(firstPanel.locator(".appeal-dates time").last()).toHaveAttribute("datetime", iso(95));
    await expect(secondPanel.locator(".appeal-dates time").last()).toHaveAttribute("datetime", iso(96));
    await expect(summary).toHaveCount(0);
    expect(filings).toHaveLength(2);

    Object.assign(first, { status: "Expired", resolvedAt: iso(95) });
    Object.assign(flag, { appealId: second.id, arbitrationAt: second.arbitrationAt, refundAt: second.refundAt });
    await page.clock.setFixedTime(new Date(iso(95.5)));
    await page.route(api + "/challenge-appeals/second/arbitration?**", r => r.fulfill({ headers, json: {
      status: "Pending", active: true, eligible: false, canSettle: false, assignment: null
    }}));
    await page.reload();
    await expect(firstPanel).toContainText("Appeal bond refunded · No verdict");
    await expect(secondPanel).toContainText("Final arbitration");
    await expect(page.getByText("All bonds refunded · No verdict")).toHaveCount(0);
    await expect(page.getByText("Ready for settlement")).toHaveCount(0);
  });
}

test("expiry waits for a server refund confirmation and blocks the disputed result", async ({ page, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const { question } = await (await request.get(api + path)).json();
  const now = Date.now();
  const flag = {
    id: "fixture", reasonCode: "TallyProofFailure", ruling: "Sustained", challenger: "demo-challenger",
    appealClosesAt: new Date(now - 86400000).toISOString(), appealPending: true, appealId: "fixture-appeal",
    arbitrationAt: new Date(now - 60000).toISOString(), refundAt: new Date(now + 60000).toISOString(), appealStatus: "Pending"
  };
  const poll = { ...question.poll, status: "ResultPublished", resultChallenges: [flag],
    result: { finalStatus: "Corrected", turnout: 5 } };
  await viewer(page, "demo-curator");
  await page.route(new RegExp(path + "(?:\\?.*)?$"), r => r.fulfill({ headers, json: {
    question: { ...question, poll, status: flag.appealPending ? "Corrected" : "Expired" }
  }}));
  await page.route(api + appeal + "/arbitration?**", r => r.fulfill({ headers,
    json: { status: "Pending", eligible: false, active: true, assignment: null, canSettle: false } }));
  await page.clock.install({ time: new Date(now) });
  await page.goto(detail);
  const panel = page.getByRole("region", { name: "Result appeal" });
  await expect(panel).toContainText("Final arbitration");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await page.clock.fastForward(61000);
  await expect(panel).toContainText("Checking automatic refund");
  await expect(panel).not.toContainText("All bonds refunded");
  Object.assign(flag, { appealPending: false, appealStatus: "Expired", finalRuling: "Expired", appealExpired: true, settledAt: flag.refundAt });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(panel).toContainText("All bonds refunded · No verdict");
  await expect(panel).toContainText("No fee or reward was paid");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await page.getByText("Actions", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Save final result" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Flag result", exact: true })).toBeDisabled();
});
