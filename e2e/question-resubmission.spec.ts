import { expect, test } from "@playwright/test";

const api = "http://127.0.0.1:4001";
const original = "question-geese-demo";
const next = "question-picnic-demo";
const route = "/questions/" + original;
const headers = {
  "Access-Control-Allow-Origin": "http://127.0.0.1:3001", "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

// The DB suite exercises exact boundaries and publication. Replay those server
// snapshots here to check what a reader can see as each decision arrives.
test("only the author sees a server-confirmed resubmission action and both questions retain the original dispute", async ({ page, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const { question } = await (await request.get(api + route)).json();
  let actor = "demo-challenger";
  const eligibleAt = new Date(Date.now() + 60_000).toISOString();
  const expiredAt = new Date(Date.parse(eligibleAt) - 7 * 86_400_000).toISOString();
  const view = { originalQuestionId: null, successorQuestionId: null, expiredAt, eligibleAt, ready: false };
  const appeal = "The wording leaves out the loss of public picnic seats.";
  const title = "Should we reserve one extra picnic seat for a goose?";
  const body = "Add a new seat so every existing seat is available to residents.";
  let submissions = 0;
  await page.route(api + "/auth/session", r => r.fulfill({
    headers, json: { user: { id: actor, username: "reader", displayName: "Local reader" } }
  }));
  await page.route(new RegExp(route + "(?:\\?.*)?$"), r => r.fulfill({ headers, json: {
    question: { ...question, status: "Expired", resubmission: view }
  }}));
  await page.route(new RegExp("/questions/" + next + "(?:\\?.*)?$"), r => r.fulfill({ headers, json: {
    question: { ...question, id: next, title, resubmission: { originalQuestionId: original, successorQuestionId: null } }
  }}));
  await page.route(api + route + "/history**", r => r.fulfill({ headers, json: {
    challenges: [{ id: "flag", reasonCode: "MisleadingWording", ruling: "Rejected", finalRuling: "Expired", settledAt: expiredAt }]
  }}));
  await page.route(api + route + "/challenge-appeals**", r => r.fulfill({ headers, json: {
    appeals: [{ id: "filing", challengeId: "flag", appeal, status: "Expired", resolvedAt: expiredAt }]
  }}));
  await page.route(api + route + "/resubmit", r => {
    if (r.request().method() === "POST") {
      submissions++;
      expect(r.request().postDataJSON()).toEqual({ actor: question.proposer, title, body });
      Object.assign(view, { ready: false, submissionId: "revised", submissionStatus: "Pending" });
    }
    return r.fulfill({ headers, status: 202, json: { submission: { id: "revised" } } });
  });
  const panel = page.getByRole("region", { name: "Question resubmission" });
  const revise = panel.getByRole("button", { name: "Resubmit question" });
  const send = panel.getByRole("button", { name: "Send for fresh review" });
  await page.goto("/q/" + original);
  await expect(panel).toContainText("waiting period ends");
  await expect(revise).toHaveCount(0);
  actor = question.proposer;
  await page.clock.setFixedTime(new Date(Date.parse(eligibleAt) + 1000));
  await page.reload();
  await expect(panel).toContainText("waiting period ends");
  await expect(revise).toHaveCount(0);
  view.ready = true;
  await page.reload();
  await revise.click();
  await expect(send).toBeDisabled();
  await panel.getByLabel("Revised question").fill(title);
  await panel.getByLabel("New description").fill(body);
  await send.click();
  await expect(panel).toContainText("Awaiting moderator review");
  await page.reload();
  await expect(panel).toContainText("Awaiting moderator review");
  await expect(revise).toHaveCount(0);
  Object.assign(view, { successorQuestionId: next, submissionStatus: "Published" });
  await page.reload();
  await panel.getByRole("link", { name: "View the new question" }).click();
  await expect(panel).toContainText("Resubmitted question");
  await page.setViewportSize({ width: 360, height: 840 });
  await panel.getByText("Original dispute history").click();
  await expect(panel).toContainText(appeal);
  await expect(panel).toContainText("No final decision");
  await expect(panel).toContainText("Bonds refunded");
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 2)).toBe(true);
  await panel.getByRole("link", { name: /View the earlier question/ }).click();
  await panel.getByText("Original dispute history").click();
  await expect(panel).toContainText(appeal);
  expect(submissions).toBe(1);
});
