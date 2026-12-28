import { readFile } from "node:fs/promises";
import { expect, test, type Request as BrowserRequest } from "@playwright/test";

const apiBase = "http://127.0.0.1:4001";
type FiledReceipt = { caseId: string; filedAt: string; status: string; reviewerAssigned: boolean };

async function assertPrivateHelpRequest(request: BrowserRequest) {
  const headers = await request.allHeaders();
  expect(headers.authorization).toBeUndefined();
  expect(headers.cookie).toBeUndefined();
  expect(headers.referer).toBeUndefined();
  expect(new URL(request.url()).search).toBe("");
}

test("an anonymous visitor prepares a reference before filing and checks a lost reply without refiling", async ({ page, context, request }) => {
  const questionId = "question-geese-demo";
  const questionResponse = await request.get(`${apiBase}/questions/${questionId}`);
  expect(questionResponse.ok()).toBe(true);
  const expectedContext = (await questionResponse.json()).question;

  // An ambient browser cookie must not accompany this separate, anonymous flow.
  await context.addCookies([{ name: "pc_help_probe", value: "synthetic-only", url: apiBase, sameSite: "Lax" }]);
  expect((await context.cookies(apiBase)).some((cookie) => cookie.name === "pc_help_probe")).toBe(true);

  const filings: Array<Record<string, unknown>> = [];
  const checks: Array<Record<string, unknown>> = [];
  const postPaths: string[] = [];
  let originalReceipt: FiledReceipt | undefined;
  page.on("request", (sent) => {
    if (sent.url().startsWith(apiBase) && sent.method() === "POST") postPaths.push(new URL(sent.url()).pathname);
  });
  await page.route(`${apiBase}/demo/help-requests`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await assertPrivateHelpRequest(route.request());
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["requestId", "capability", "reasonCode", "questionRef", "questionVersion", "questionBodyHash"].sort());
    filings.push(body);
    const accepted = await route.fetch();
    expect(accepted.status()).toBe(filings.length === 1 ? 201 : 200);
    if (!originalReceipt) originalReceipt = (await accepted.json()).receipt;
    if (filings.length === 1) await route.abort("failed");
    else await route.fulfill({ response: accepted });
  });
  await page.route(`${apiBase}/demo/help-requests/status`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await assertPrivateHelpRequest(route.request());
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["caseId", "capability"].sort());
    checks.push(body);
    const checked = await route.fetch();
    expect(checked.status()).toBe(200);
    expect((await checked.json()).receipt).toMatchObject({
      caseId: originalReceipt!.caseId, filedAt: originalReceipt!.filedAt, status: "Recorded", reviewerAssigned: false
    });
    await route.fulfill({ response: checked });
  });

  await page.goto(`/q/${questionId}`);
  await expect(page.locator(".site-nav").getByRole("link", { name: "Log in", exact: true })).toBeVisible();
  const help = page.locator(".help-request");
  await expect(help).toHaveCount(1);
  await help.locator("summary").click();
  await expect(help.getByText("No independent reviewer is assigned. Filing does not change votes, results or deadlines, and does not establish an authoritative appeal.")).toBeVisible();
  await help.getByLabel("What kind of help do you need?").selectOption("QuestionConcern");
  await help.getByLabel(/Attach this question version/).check();
  await help.getByRole("button", { name: "Prepare private checking reference" }).click();
  const privateReference = help.getByRole("textbox", { name: "Private checking reference", exact: true });
  const reference = await privateReference.inputValue();
  const parts = /^(help_([a-f0-9]{32}))\.(pc_help_[A-Za-z0-9_-]{43})$/.exec(reference);
  expect(parts).not.toBeNull();
  await expect(help.getByText("Nothing has been filed yet. Save this reference privately before filing.")).toBeVisible();
  expect(filings).toHaveLength(0);
  expect(checks).toHaveLength(0);

  const saved = page.waitForEvent("download");
  await help.getByRole("button", { name: "Save private receipt" }).click();
  const download = await saved;
  const savedPath = await download.path();
  expect(savedPath).not.toBeNull();
  const savedReference = await readFile(savedPath!, "utf8");
  expect(savedReference).toContain(reference);
  expect(savedReference).toContain("Prepared reference only. This does not confirm that a request was filed.");
  expect(filings).toHaveLength(0);

  await help.getByRole("button", { name: "Record local help request" }).click();
  await expect(help.getByRole("button", { name: "Retry this same request" })).toBeVisible();
  await expect(help.getByText("A filing was attempted. Its outcome may still be uncertain; checking cannot file another request.")).toBeVisible();
  await expect(privateReference).toHaveValue(reference);
  expect(filings).toHaveLength(1);
  expect(filings[0]).toEqual({
    requestId: `hrq_${parts![2]}`, capability: parts![3], reasonCode: "QuestionConcern",
    questionRef: questionId, questionVersion: expectedContext.version, questionBodyHash: expectedContext.bodyHash
  });
  await expect(help.getByText(`Unverified context: ${questionId}, version ${expectedContext.version}.`)).toBeVisible();

  await help.getByRole("button", { name: "Check local request" }).click();
  await expect(help.getByRole("heading", { name: "Recorded locally", exact: true })).toBeVisible();
  await expect(help.locator("time")).toHaveAttribute("datetime", originalReceipt!.filedAt);
  await expect(privateReference).toHaveValue(reference);
  await expect(help.getByRole("button", { name: "Retry this same request" })).toHaveCount(0);
  expect(checks).toEqual([{ caseId: parts![1], capability: parts![3] }]);
  expect(filings).toHaveLength(1);

  const checkedAgain = page.waitForResponse((response) => response.url() === `${apiBase}/demo/help-requests/status` && response.request().method() === "POST");
  await help.getByRole("button", { name: "Check local request" }).click();
  await checkedAgain;
  await expect(help.getByRole("status")).toContainText(`Recorded locally at ${originalReceipt!.filedAt}`);
  expect(checks).toHaveLength(2);
  expect(checks[1]).toEqual(checks[0]);
  expect(filings).toHaveLength(1);
  expect(postPaths).toEqual(["/demo/help-requests", "/demo/help-requests/status", "/demo/help-requests/status"]);
});
