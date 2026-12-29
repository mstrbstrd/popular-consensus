import { expect, test, type Page } from "@playwright/test";
import type { ReviewBoard, Submission } from "../apps/web/src/moderation-types";

const ducks = "Should the ducks get their own library cards?";
const question = (page: Page) => page.getByRole("article", { name: ducks });
const role = (page: Page, name: "Author" | "Moderator" | "Owner") => page.getByLabel("Practice role").selectOption(name);

test("a suggestion needs the author and a second group's approval before publication", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", req => {
    if (/\/(auth\/session|question-reviews|question-moderators|question-review)(\/|$)/.test(new URL(req.url()).pathname)) {
      requests.push(req.method());
    }
  });
  await page.goto("/moderation?practice=1");
  const draft = question(page);
  await draft.getByRole("button", { name: "Suggest another group" }).click();
  await expect(draft.getByLabel("Reason")).toHaveValue("OffTopic");
  await expect(draft.getByLabel("Destination group").locator("option[value=library]")).toHaveCount(0);
  await draft.getByLabel("Destination group").selectOption("picnic");
  await draft.getByLabel("Message to the author").fill("Try the Picnic Club for playful questions.");
  await draft.getByRole("button", { name: "Send suggestion" }).click();
  const picnic = page.getByRole("button", { name: /Picnic Club/ });
  await picnic.click();
  await expect(draft).toHaveCount(0);
  await role(page, "Author");
  await expect(draft.getByText(/Try the Picnic Club/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish to feed" })).toHaveCount(0);
  await draft.getByRole("button", { name: "Send for review" }).click();
  await role(page, "Moderator");
  await picnic.click();
  await expect(draft.getByText("In review")).toBeVisible();
  await draft.getByRole("button", { name: "Publish to feed" }).click();
  await expect(draft.getByText(/Posted in the Picnic Club practice feed/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("phone review needs a reason and the author can read it after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/moderation?practice=1");
  const draft = question(page);
  await draft.getByRole("button", { name: "Decline" }).click();
  await expect(draft.getByLabel("Reason")).toHaveValue("Unserious");
  const decline = draft.getByRole("button", { name: "Decline question" });
  await draft.getByLabel("Message to the author").fill("Hi");
  await expect(decline).toBeDisabled();
  await draft.getByLabel("Message to the author").fill("Please ask about library services.");
  await decline.click();
  await expect(page.getByRole("status")).toContainText("Declined");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Library Friends" })).toBeVisible();
  await role(page, "Author");
  await expect(page.getByText(/^Decisions \(/)).toBeVisible();
  await expect(draft.getByText("Please ask about library services.")).toBeVisible();
  await expect(draft.getByText("Unserious")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(draft.getByRole("button", { name: "Decline" })).toBeVisible();
});

for (const reopen of [true, false]) {
  test(`an independent practice reviewer can ${reopen ? "reopen a question" : "uphold a decline"} on appeal`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/moderation?practice=1");
    const draft = question(page);
    const original = "This group focuses on library services.";
    const appeal = "The cards would be part of a reading challenge.";
    const outcome = reopen ? "A reading challenge is within the rule." : "Please ask about the reading program directly.";
    await draft.getByRole("button", { name: "Decline" }).click();
    await draft.getByLabel("Message to the author").fill(original);
    await draft.getByRole("button", { name: "Decline question" }).click();
    await role(page, "Author");
    await draft.getByRole("button", { name: "Appeal this decision" }).click();
    await draft.getByLabel("Why should the group reconsider?").fill("  x  ");
    await expect(draft.getByRole("button", { name: "Send appeal" })).toBeDisabled();
    await draft.getByLabel("Why should the group reconsider?").fill(appeal);
    await draft.getByRole("button", { name: "Send appeal" }).click();
    await expect(draft.getByText("Appeal in review")).toBeVisible();
    await role(page, "Moderator");
    await expect(draft).toHaveCount(0);
    await role(page, "Owner");
    await expect(draft.getByText(appeal)).toBeVisible();
    await expect(draft.getByRole("button", { name: "Publish to feed" })).toHaveCount(0);
    await draft.getByRole("button", { name: reopen ? "Reopen for review" : "Uphold decline" }).click();
    await draft.getByLabel("Explanation for the author").fill(outcome);
    await draft.getByRole("button", { name: reopen ? "Confirm reopening" : "Confirm decline" }).click();
    if (reopen) {
      await expect(draft.getByText("In review")).toBeVisible();
      await role(page, "Moderator");
      await expect(draft).toHaveCount(0);
      await role(page, "Owner");
      await draft.getByRole("button", { name: "Publish to feed" }).click();
    }
    await page.reload();
    await role(page, "Author");
    await expect(draft.getByText(reopen ? "Published" : "Decline upheld", { exact: true })).toBeVisible();
    for (const message of [original, appeal, outcome]) await expect(draft.getByText(message)).toBeVisible();
    await expect(draft.getByRole("button", { name: "Appeal this decision" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("owners can set a rule and manage question moderators in one group", async ({ page }) => {
  await page.goto("/moderation?practice=1");
  await expect(question(page)).toBeVisible();
  await expect(page.getByText("Group settings", { exact: true })).toHaveCount(0);
  await role(page, "Owner");
  const settings = page.getByText("Group settings", { exact: true });
  await settings.click();
  await expect(page.getByRole("region", { name: "Standing appeal jurors" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Cross-community appeals council" })).toHaveCount(0);
  await page.getByLabel("Public group rule").fill("");
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
  await page.getByLabel("Public group rule").fill("Questions about books and reading.");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Questions about books and reading.", { exact: true }).first()).toBeVisible();
  await settings.click();
  await page.getByRole("button", { name: "Appoint Alex Vega" }).click();
  await expect(page.getByRole("button", { name: "Remove Alex Vega" })).toBeVisible();
  await page.getByRole("button", { name: "Remove Jo Linden" }).click();
  await role(page, "Moderator");
  await expect(page.getByRole("button", { name: /Library Friends/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Picnic Club/ })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test("a group owner can appoint and revoke primary and reserve jurors separately from question moderators", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const member: ReviewBoard["groups"][number]["members"][number] = {
    id: "mira", displayName: "Mira Chen", moderator: false, appealJuror: false, appealJurorRole: null
  };
  const reserve = { ...member, id: "nia", displayName: "Nia Ford" };
  const board: ReviewBoard = {
    groups: [{ id: "club", name: "Reading Club", role: "Owner", enabled: true, rule: "Books", members: [member, reserve] }],
    submissions: [], destinations: []
  };
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "content-type"
  };
  const writes: unknown[] = [];
  await page.route("**/auth/session", route => route.fulfill({ headers, json: { user: { id: "owner" } } }));
  await page.route("**/question-reviews?*", route => route.fulfill({ headers, json: board }));
  await page.route(/\/communities\/club\/(appeal-jurors|question-moderators)$/, route => {
    const request = route.request();
    if (request.method() !== "POST") return route.fulfill({ headers });
    const resource = new URL(request.url()).pathname.split("/").at(-1);
    const payload = request.postDataJSON();
    writes.push([resource, payload]);
    const field = resource === "appeal-jurors" ? "appealJuror" : "moderator";
    const target = board.groups[0].members.find(row => row.id === payload.userId)!;
    target[field] = payload.grant;
    if (field === "appealJuror") target.appealJurorRole = payload.grant ? payload.role ?? "Primary" : null;
    return route.fulfill({ headers, json: { userId: target.id, [field]: payload.grant } });
  });
  await page.goto("/moderation?group=club");
  await page.getByText("Group settings", { exact: true }).click();
  const jurors = page.getByRole("region", { name: "Standing appeal jurors" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(jurors).toContainText("earliest eligible appointee");
  await expect(jurors).toContainText("no conflict");
  await expect(jurors).toContainText("after the escalation deadline");
  await expect(jurors.getByRole("button", { name: /Nominate delegate/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Cross-community appeals council" })).toHaveCount(0);
  await button("Appoint primary Mira Chen").click();
  await expect(page.getByRole("status")).toContainText("appointed for future challenges");
  await expect(button("Remove primary Mira Chen")).toBeVisible();
  await expect(button("Appoint reserve Mira Chen")).toHaveCount(0);
  await button("Appoint reserve Nia Ford").click();
  await expect(page.getByRole("status")).toContainText("Reserve juror appointed for future challenges");
  await expect(button("Remove reserve Nia Ford")).toBeVisible();
  await expect(button("Appoint primary Nia Ford")).toHaveCount(0);
  await expect(jurors).toContainText("1 primary");
  await expect(jurors).toContainText("1 reserve");
  expect(await jurors.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button("Appoint Mira Chen").click();
  await expect(button("Remove Mira Chen")).toBeVisible();
  await button("Remove primary Mira Chen").click();
  await expect(button("Appoint primary Mira Chen")).toBeVisible();
  await expect(button("Remove reserve Nia Ford")).toBeVisible();
  await button("Remove reserve Nia Ford").click();
  await expect(button("Appoint reserve Nia Ford")).toBeVisible();
  await expect(jurors).toContainText("0 reserve");
  await expect(button("Remove Mira Chen")).toBeVisible();
  expect(writes).toEqual([
    ["appeal-jurors", { actor: "owner", userId: "mira", grant: true }],
    ["appeal-jurors", { actor: "owner", userId: "nia", grant: true, role: "Reserve" }],
    ["question-moderators", { actor: "owner", userId: "mira", grant: true }],
    ["appeal-jurors", { actor: "owner", userId: "mira", grant: false }],
    ["appeal-jurors", { actor: "owner", userId: "nia", grant: false, role: "Reserve" }]
  ]);
  expect(await jurors.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(member.displayName);
});

test("owners nominate a delegate for other groups and approve an outside partner for their own appeals", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 820 });
  const board: ReviewBoard = {
    groups: [{ id: "park", name: "Park Council", role: "Owner", enabled: true, rule: "Access to the park",
      members: [{ id: "theo", displayName: "Theo Brooks", moderator: false, appealJuror: false, appealJurorRole: null }],
      councilPartners: [{ id: "library", name: "Library Circle", enabled: false, delegates: 3, arbitrators: 1 }] }],
    submissions: [], destinations: []
  };
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "content-type"
  };
  const writes: unknown[] = [];
  await page.route("**/auth/session", route => route.fulfill({ headers, json: { user: { id: "owner" } } }));
  await page.route("**/question-reviews?*", route => route.fulfill({ headers, json: board }));
  await page.route(/\/communities\/park\/(appeal-jurors|appeal-council)$/, route => {
    const request = route.request();
    if (request.method() !== "POST") return route.fulfill({ headers });
    const resource = new URL(request.url()).pathname.split("/").at(-1);
    const payload = request.postDataJSON();
    writes.push([resource, payload]);
    if (resource === "appeal-council") board.groups[0].councilPartners![0].enabled = payload.grant;
    else {
      const member = board.groups[0].members[0];
      member.appealJuror = payload.grant;
      member.appealJurorRole = payload.grant ? payload.role : null;
    }
    return route.fulfill({ headers, json: payload });
  });
  await page.goto("/moderation?group=park");
  const settings = page.getByText("Group settings", { exact: true });
  const jurors = page.getByRole("region", { name: "Standing appeal jurors" });
  const council = page.getByRole("region", { name: "Cross-community appeals council" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await settings.click();
  await expect(council).toContainText("different owner");
  await expect(council).toContainText("miss the council deadline");
  await expect(council).toContainText("three outside delegates");
  await expect(council).toContainText("Two matching votes decide the appeal");
  await expect(council).toContainText("After 72 hours from filing");
  await expect(council).toContainText("24 hours to decide");
  await expect(jurors).toContainText("independent of both");
  await button("Nominate delegate Theo Brooks").click();
  await expect(button("Remove delegate Theo Brooks")).toBeVisible();
  await expect(button("Appoint primary Theo Brooks")).toHaveCount(0);
  await expect(jurors).toContainText("0 primary");
  await expect(jurors).toContainText("1 delegate");
  await expect(button("Add partner")).toBeDisabled();
  await council.getByLabel("Outside group").selectOption("library");
  await button("Add partner").click();
  await expect(button("Remove partner Library Circle")).toBeVisible();
  await expect(council).toContainText("3 delegates · 1 arbitrator");
  await page.reload();
  await settings.click();
  await expect(button("Remove partner Library Circle")).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await button("Remove delegate Theo Brooks").click();
  await expect(button("Nominate delegate Theo Brooks")).toBeVisible();
  await button("Nominate arbitrator Theo Brooks").click();
  await expect(button("Remove arbitrator Theo Brooks")).toBeVisible();
  await expect(button("Nominate delegate Theo Brooks")).toHaveCount(0);
  await expect(jurors).toContainText("1 arbitrator");
  await page.reload();
  await settings.click();
  await expect(jurors).toContainText("1 arbitrator");
  await button("Remove arbitrator Theo Brooks").click();
  await expect(button("Nominate arbitrator Theo Brooks")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await button("Remove partner Library Circle").click();
  await expect(button("Add partner")).toBeDisabled();
  expect(writes).toEqual([
    ["appeal-jurors", { actor: "owner", userId: "theo", grant: true, role: "Council" }],
    ["appeal-council", { actor: "owner", homeCommunityId: "library", grant: true }],
    ["appeal-jurors", { actor: "owner", userId: "theo", grant: false, role: "Council" }],
    ["appeal-jurors", { actor: "owner", userId: "theo", grant: true, role: "Arbitrator" }],
    ["appeal-jurors", { actor: "owner", userId: "theo", grant: false, role: "Arbitrator" }],
    ["appeal-council", { actor: "owner", homeCommunityId: "library", grant: false }]
  ]);
});

test("a live reviewer never decides their own case and logout removes all queue content", async ({ page, baseURL }) => {
  const draft: Submission = {
    id: "draft", communityId: "club", communityName: "Reading Club", title: "A question for the club",
    body: "Only visible during review", audience: "Members", status: "Pending", mine: true, canRedirect: false,
    rule: "Books", createdAt: new Date().toISOString(), reason: null, code: null, destinationId: null,
    destinationName: null, questionId: null
  };
  const board: ReviewBoard = {
    groups: [{ id: "club", name: "Reading Club", role: "Moderator", rule: "Books", enabled: true, members: [] }],
    submissions: [draft, { ...draft, id: "other", title: "A second question", mine: false }], destinations: []
  };
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": "content-type"
  };
  await page.route("**/auth/session", route => route.fulfill({ headers, json: { user: { id: "reviewer" } } }));
  await page.route("**/question-reviews?*", route => route.fulfill({ headers, json: board }));
  await page.goto("/moderation?group=club");
  await expect(page.getByText("A second question")).toBeVisible();
  await expect(page.getByText("Group settings", { exact: true })).toHaveCount(0);
  await expect(page.getByText(draft.title)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Suggest another group" })).toHaveCount(0);
  await page.getByRole("button", { name: "My questions" }).click();
  await expect(page.getByText(draft.title)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish to feed" })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(draft.body);
  await page.evaluate(() => window.dispatchEvent(new Event("pc-auth-changed")));
  await expect(page.getByText(draft.title)).toHaveCount(0);
  await expect(page.getByText("See your questions and groups")).toBeVisible();
});
