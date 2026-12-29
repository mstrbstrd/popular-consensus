import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

const formatCases: Array<{
  schemaId: string;
  label: string;
  submit: (detail: Locator) => Promise<void>;
}> = [
  {
    schemaId: "answer-binary-support-oppose",
    label: "Support / Oppose",
    submit: async (detail) => detail.getByRole("button", { name: "Vote support" }).click()
  },
  {
    schemaId: "answer-yes-no",
    label: "Yes / No",
    submit: async (detail) => detail.getByRole("button", { name: "Vote yes" }).click()
  },
  {
    schemaId: "answer-true-false",
    label: "True / False",
    submit: async (detail) => detail.getByRole("button", { name: "Vote true" }).click()
  },
  {
    schemaId: "answer-single-choice-civic-priority",
    label: "Choose one option",
    submit: async (detail) => detail.getByRole("button", { name: "Vote service frequency" }).click()
  },
  {
    schemaId: "answer-approval-civic-priorities",
    label: "Choose all that fit",
    submit: async (detail) => {
      await detail.getByLabel("Safety upgrades").check();
      await detail.getByLabel("More service").check();
      await detail.getByRole("button", { name: "Submit response" }).click();
    }
  },
  {
    schemaId: "answer-ranked-policy-options",
    label: "Rank your choices",
    submit: async (detail) => {
      await detail.getByLabel("Rank Limited rollout").fill("1");
      await detail.getByLabel("Rank Full rollout").fill("1");
      await expect(detail.getByRole("button", { name: "Submit ranking" })).toBeDisabled();
      await detail.getByLabel("Rank Full rollout").fill("2");
      await detail.getByLabel("Rank No change").fill("3");
      await detail.getByRole("button", { name: "Submit ranking" }).click();
    }
  },
  {
    schemaId: "answer-likert-agreement-5",
    label: "Agreement scale",
    submit: async (detail) => detail.getByRole("button", { name: "4", exact: true }).click()
  },
  {
    schemaId: "answer-score-0-10",
    label: "0 to 10 score",
    submit: async (detail) => detail.getByRole("button", { name: "8", exact: true }).click()
  },
  {
    schemaId: "answer-budget-allocation-100",
    label: "Split 100 points",
    submit: async (detail) => {
      await detail.getByLabel("Allocate to Maintenance").fill("40");
      await detail.getByLabel("Allocate to Expansion").fill("30");
      await detail.getByLabel("Allocate to Safety").fill("20");
      await detail.getByLabel("Allocate to Reserves").fill("10");
      await detail.getByRole("button", { name: "Submit allocation" }).click();
    }
  },
  {
    schemaId: "answer-numeric-estimate",
    label: "Number estimate",
    submit: async (detail) => {
      await expect(detail.getByRole("button", { name: "Submit response" })).toBeDisabled();
      await detail.getByLabel("Numeric response").fill("42");
      await detail.getByRole("button", { name: "Submit response" }).click();
    }
  },
  {
    schemaId: "answer-short-text",
    label: "Short written answer",
    submit: async (detail) => {
      await detail.getByLabel("Text response").fill("Fill potholes");
      await detail.getByRole("button", { name: "Submit response" }).click();
    }
  },
  {
    schemaId: "answer-long-text",
    label: "Long written answer",
    submit: async (detail) => {
      await detail.getByLabel("Text response").fill("Add shelters and lighting at every high-use stop.");
      await detail.getByRole("button", { name: "Submit response" }).click();
    }
  }
];

async function switchAccount(page: Page, label: string) {
  await page.getByLabel("Test as").selectOption({ label });
}

test("shows fictional neighbourhood polls without the transit starter", async ({ page, request }) => {
  await resetPracticeData(request);
  await page.goto("/testing");
  const detail = page.locator(".detail");
  await expect(page.getByRole("heading", { name: "Try demo" })).toBeVisible();
  await expect(page.locator(".sidebar").getByRole("button", { name: /p\/neighbourhood-square/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Should the geese have their own seat/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /What should we bring to the neighbourhood picnic/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Should our fictional co-op get quotes/ })).toBeVisible();
  await expect(page.getByText(/car-free Sundays|Vancouver Transit/)).toHaveCount(0);
  await expect(page.locator(".community-hero .statusline").getByText("Community signal", { exact: true })).toBeVisible();
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
  await expect(detail.locator(".workflow-summary").getByRole("heading", { name: "Question check" })).toBeVisible();
  await expect(page.getByText("Voting opens after a community guide checks the question.")).toBeVisible();
  await expect(page.getByText("This is a community signal: it shows where the community is leaning, without forcing an outside decision.")).toBeVisible();
});

test("a cleared question flag holds voting until a guide settles after the appeal deadline", async ({ page, request }) => {
  await resetPracticeData(request);
  await page.goto("/testing");
  await switchAccount(page, "Demo Challenger");
  const flag = page.getByRole("button", { name: "Flag question" });
  const open = page.getByRole("button", { name: "Open voting" });
  const settle = page.getByRole("button", { name: "Settle question bonds" });
  await flag.click();
  await expect(page.getByText("Question flagged for review. Demo stake: 50 PC.")).toBeVisible();
  await switchAccount(page, "Demo Curator");
  await page.getByRole("button", { name: "Clear flag" }).click();
  await expect(page.getByText("Payouts held in escrow")).toBeVisible();
  await expect(settle).toBeDisabled();
  await expect(flag).toBeDisabled();
  await expect(open).toBeDisabled();
  await expect(settle).toBeEnabled();
  await expect(open).toBeDisabled();
  await settle.click();
  await expect(page.getByText("Question flag settled.")).toBeVisible();
  await expect(settle).toHaveCount(0);
  await open.click();
  await expect(page.getByText("Question checked. Voting is open.")).toBeVisible();
});

test("a timely appeal keeps bonds locked through the reserve and outside council deadlines", async ({ page, request }) => {
  await resetPracticeData(request);
  const origin = "http://127.0.0.1:4001";
  const group = origin + "/communities/community-vancouver";
  expect((await request.post(group + "/appeal-jurors", {
    data: { actor: "demo-proposer", userId: "demo-resident", grant: true }
  })).ok()).toBe(true);
  const reserve = await request.post(origin + "/users", { data: { username: "reserve_reviewer", displayName: "Nia Ford" } });
  expect(reserve.ok()).toBe(true);
  const userId = (await reserve.json()).user.id;
  expect((await request.post(group + "/join", { data: { userId } })).ok()).toBe(true);
  expect((await request.post(group + "/appeal-jurors", {
    data: { actor: "demo-proposer", userId, grant: true, role: "Reserve" }
  })).ok()).toBe(true);
  const addUser = async (username: string, displayName: string) => {
    const response = await request.post(origin + "/users", { data: { username, displayName } });
    expect(response.ok()).toBe(true);
    return (await response.json()).user.id as string;
  };
  const actor = await addUser("library_owner", "Alma Grant");
  const delegates = [
    await addUser("library_delegate_a", "Eli Tran"),
    await addUser("library_delegate_b", "Bea Ellis"),
    await addUser("library_delegate_c", "Sol Kim")
  ];
  const created = await request.post(origin + "/communities", { data: {
    creatorId: actor, slug: "library-circle", name: "Library Circle", description: "Independent public appeals."
  } });
  expect(created.ok()).toBe(true);
  const homeCommunityId = (await created.json()).community.id;
  const library = origin + "/communities/" + homeCommunityId;
  for (const delegate of delegates) {
    expect((await request.post(library + "/join", { data: { userId: delegate } })).ok()).toBe(true);
    expect((await request.post(library + "/appeal-jurors", {
      data: { actor, userId: delegate, grant: true, role: "Council" }
    })).ok()).toBe(true);
  }
  expect((await request.post(group + "/appeal-council", {
    data: { actor: "demo-proposer", homeCommunityId, grant: true }
  })).ok()).toBe(true);
  const base = origin + "/questions/question-geese-demo/challenges";
  const posted = await request.post(base, { data: { challenger: "demo-challenger" } });
  expect(posted.ok()).toBe(true);
  const challenge = base + "/" + (await posted.json()).challenge.id;
  expect((await request.post(challenge + "/ruling", { data: {
    juror: "demo-curator", ruling: "Rejected", resolution: "The wording is clear enough to vote."
  } })).ok()).toBe(true);
  const filed = await request.post(challenge + "/appeals", { data: {
    appellantId: "demo-challenger", appeal: "The text still omits when the seat becomes available."
  } });
  expect(filed.ok()).toBe(true);
  const appeal = origin + "/challenge-appeals/" + (await filed.json()).appeal.id;
  const nominate = (jurorId: string) => request.post(appeal + "/juror-selection", { data: {
    selectedBy: "demo-curator", jurorId, selectionReason: "Refer to the next eligible reviewer."
  } });
  const selected = await nominate("demo-resident");
  expect(selected.ok()).toBe(true);
  const assignment = (await selected.json()).assignment.id;
  expect((await request.post(origin + "/juror-assignments/" + assignment + "/conflict-disclosure", { data: {
    jurorId: "demo-resident", hasConflict: true, disclosure: "I work with the challenger."
  } })).ok()).toBe(true);
  await page.goto("/testing");
  await switchAccount(page, "Demo Challenger");
  await expect(page.getByText(/An appeal still needs a decision/)).toBeVisible();
  await expect(page.getByText(/No eligible primary jurors remain/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Settle question bonds" })).toHaveCount(0);
  await switchAccount(page, "Demo Curator");
  await expect(page.getByText(/Appeals closed at/)).toBeVisible();
  await expect(page.getByText(/The reserve escalation deadline passed at/)).toBeVisible();
  const firstReserve = await nominate(userId);
  expect(firstReserve.ok()).toBe(true);
  const { councilAt } = await firstReserve.json();
  expect(Date.parse(councilAt)).toBeGreaterThan(Date.now());
  await page.reload();
  const council = page.getByText(/The cross-community council deadline/);
  await expect(council.locator("time")).toHaveAttribute("datetime", councilAt);
  await expect(council).toContainText("is at");
  await expect(council).toContainText("Reserve authority has expired");
  const referral = await nominate(delegates[0]);
  expect(referral.ok()).toBe(true);
  const panel: { jurorId: string; id: string }[] = (await referral.json()).assignments;
  expect(panel.map(seat => seat.jurorId)).toEqual(delegates);
  for (const { id, jurorId } of panel) {
    expect((await request.post(origin + "/juror-assignments/" + id + "/conflict-disclosure", { data: {
      jurorId, hasConflict: false, disclosure: "I have no ties to this case or the parties."
    } })).ok()).toBe(true);
  }
  const vote = async (index: number, ruling: "Upheld" | "Overturned") => {
    const response = await request.post(appeal + "/ruling", { data: {
      juror: delegates[index], ruling, resolution: ruling === "Upheld" ? "The wording is clear." : "The start date is missing."
    } });
    expect(response.ok()).toBe(true);
    return (await response.json()).appeal.status;
  };
  expect(await vote(0, "Upheld")).toBe("Pending");
  expect(await vote(1, "Overturned")).toBe("Pending");
  await page.reload();
  await expect(council).toContainText("Two matching votes from three outside delegates");
  await expect(page.getByRole("button", { name: "Settle question bonds" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Open voting" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Flag question" })).toBeDisabled();
  expect(await vote(2, "Upheld")).toBe("Upheld");
  await page.reload();
  await expect(page.getByRole("button", { name: "Settle question bonds" })).toBeEnabled();
  await expect(council).toHaveCount(0);
});

test("runs the goose poll flow and handles duplicate voting in the UI", async ({ page, request }) => {
  await resetPracticeData(request);
  await page.goto("/testing");
  const detail = page.locator(".detail");
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load result" })).toBeDisabled();

  await switchAccount(page, "Demo Challenger");
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Flag question" }).click();
  await expect(page.getByText("Question flagged for review. Demo stake: 50 PC.")).toBeVisible();
  await expect(detail.locator(".workflow-summary").getByRole("heading", { name: "Flag under review" })).toBeVisible();
  await expect(page.getByText("Open flag must be resolved or clarified before voting starts.")).toBeVisible();

  await switchAccount(page, "Demo Proposer");
  await expect(detail.locator(".workflow-summary").getByRole("heading", { name: "Flag under review" })).toBeVisible();
  await page.getByRole("button", { name: "Clarify question" }).click();
  await expect(page.getByText("Question clarified and sent back for review.")).toBeVisible();

  await switchAccount(page, "Demo Curator");
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open voting" }).click();
  await expect(page.getByText("Question checked. Voting is open.")).toBeVisible();
  await expect(detail.locator(".statusline").getByText("Voting open", { exact: true })).toBeVisible();

  await switchAccount(page, "Demo Resident");
  await expect(detail.locator(".statusline").getByText("Voting open", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Get voting pass" }).click();
  await expect(page.getByText("Voting pass issued.")).toBeVisible();

  const notice = detail.locator(".demo-vote-notice");
  await expect(notice).toContainText("The operator can read it");
  await expect(notice).toContainText("stays off the social feed");
  await expect(notice).toContainText("simulate the deadline");
  await expect(notice).toContainText("Small totals can reveal your answer");
  await page.getByRole("button", { name: "Vote support" }).click();
  await expect(page.getByText("Demo vote accepted. The count comes later.")).toBeVisible();

  await expect(page.getByRole("button", { name: "Vote oppose" })).toBeDisabled();
  await page.getByRole("button", { name: "Check my submission" }).click();
  await expect(page.getByRole("region", { name: "Your submission" })).toContainText("We have not independently confirmed that it counted.");

  const close = detail.getByRole("button", { name: "Simulate deadline" });
  const count = detail.getByRole("button", { name: "Count and post demo result" });
  await expect(close).toBeDisabled();
  await expect(count).toBeDisabled();
  await switchAccount(page, "Demo Curator");
  await expect(close).toBeEnabled();
  await expect(count).toBeDisabled();
  await close.click();
  await expect(detail.locator(".statusline span").nth(1)).toHaveText("Voting closed");
  await expect(detail.getByText("Voting closed. No totals were posted.")).toBeVisible();
  await expect(detail.getByText(/Posting small totals can reveal/)).toBeVisible();
  await expect(detail.getByRole("button", { name: "Load result" })).toBeDisabled();
  await expect(detail.getByRole("button", { name: "Vote support" })).toBeDisabled();
  await expect(close).toBeDisabled();
  await count.click();
  await expect(page.getByText("Votes counted. The demo result is posted for review.")).toBeVisible();
  await expect(detail.locator(".statusline span").nth(1)).toHaveText("Results posted");
  await expect(page.getByRole("button", { name: "Vote support" })).toBeDisabled();
  await expect(page.getByText('"support": 1')).toBeVisible();
  await expect(page.getByText('"authorityLevel": "Advisory"')).toBeVisible();

  await page.getByLabel("Discussion note").fill("The published receipt is ready for review.");
  await page.getByRole("button", { name: "Post comment" }).click();
  await expect(page.getByText("The published receipt is ready for review.")).toBeVisible();

  await switchAccount(page, "Demo Challenger");
  await page.getByRole("button", { name: "Flag result" }).click();
  await expect(page.getByText("Result flagged with 50 PC stake.")).toBeVisible();

  await switchAccount(page, "Demo Curator");
  await page.getByRole("button", { name: "Keep result flag" }).click();
  await expect(page.getByText("Result flag kept and receipt corrected.")).toBeVisible();
  const settle = page.getByRole("button", { name: "Settle result bonds" });
  await expect(settle).toBeDisabled();
  await expect(page.getByRole("button", { name: "Flag result" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save final result" })).toBeDisabled();
  await expect(settle).toBeEnabled();
  await expect(page.getByRole("button", { name: "Save final result" })).toBeDisabled();
  await settle.click();
  await expect(page.getByText("Result flag settled.")).toBeVisible();
  await page.getByRole("button", { name: "Save final result" }).click();
  await expect(page.getByText("Final result saved to the public record.")).toBeVisible();
  await expect(page.getByText('"status": "Archived"')).toBeVisible();
});

test("an empty count stays closed and can be retried without exposing totals", async ({ page, request }) => {
  await resetPracticeData(request);
  await page.goto("/testing");
  const detail = page.locator(".detail");
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
  await switchAccount(page, "Demo Curator");
  await detail.getByRole("button", { name: "Open voting" }).click();
  await detail.getByRole("button", { name: "Simulate deadline" }).click();
  const count = detail.getByRole("button", { name: "Count and post demo result" });
  await count.click();
  await expect(detail.getByText(/Results are on hold. No totals were posted/)).toBeVisible();
  await expect(detail.locator(".statusline span").nth(1)).toHaveText("Voting closed");
  await expect(count).toBeEnabled();
  await expect(detail.getByRole("button", { name: "Load result" })).toBeDisabled();
  await expect(detail.getByText("No published result yet.")).toBeVisible();
});

test("creates a local account, private community, and proposed question", async ({ page, request }) => {
  await resetPracticeData(request);
  await page.goto("/testing");
  const detail = page.locator(".detail");

  await page.getByLabel("Username").fill("local_builder");
  await page.getByLabel("Display name").fill("Local Builder");
  await page.getByRole("button", { name: "Create test account" }).click();
  await expect(page.getByText("Test account created for Local Builder.")).toBeVisible();

  await page.getByLabel("Username").fill("local_builder");
  await page.getByLabel("Display name").fill("Duplicate Builder");
  await page.getByRole("button", { name: "Create test account" }).click();
  await expect(page.getByText("Username is already taken")).toBeVisible();

  await page.getByLabel("Community name").fill("Neighborhood Assembly");
  await page.getByLabel("Community description").fill("Private practice space for local governance.");
  await page.getByLabel("Community visibility").selectOption("Private");
  await page.getByRole("button", { name: "Start community" }).click();
  await expect(page.getByText("Neighborhood Assembly created.")).toBeVisible();
  await expect(page.locator(".community-hero .statusline").getByText("Private", { exact: true })).toBeVisible();

  await page.getByLabel("Community name").fill("Neighborhood Assembly");
  await page.getByLabel("Community description").fill("Duplicate community slug.");
  await page.getByLabel("Community visibility").selectOption("Public");
  await page.getByRole("button", { name: "Start community" }).click();
  await expect(page.getByText("Community slug is already taken")).toBeVisible();

  const audience = page.getByLabel("Question audience");
  await expect(audience).toHaveValue("Members");
  await expect(audience).toBeDisabled();
  await expect(audience.locator("option")).toHaveCount(1);
  await page.getByLabel("Question title").fill("Should the assembly adopt rotating facilitation?");
  await page.getByLabel("Question body").fill("A member advisory question about rotating meeting facilitation every month.");
  await page.getByLabel("Sponsor disclosure").fill("Sponsored by Local Builder.");
  await page.getByRole("button", { name: "Ask question" }).click();
  await expect(page.getByText("Question asked and sent for review. Demo stake: 100 PC.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Should the assembly adopt rotating facilitation/ })).toBeVisible();
  await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();

  await page.getByLabel("Test as").selectOption("demo-resident");
  await expect(page.locator(".message").getByText("Join this private community to view its questions")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask question" })).toBeDisabled();
  await expect(page.getByText("Join this private community before asking a question.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Should the assembly adopt rotating facilitation/ })).toHaveCount(0);
  await expect(page.getByText("No published result yet.")).toBeVisible();
  await page.getByRole("button", { name: "Join private community" }).click();
  await expect(page.getByText("Demo Resident joined Neighborhood Assembly.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Should the assembly adopt rotating facilitation/ })).toBeVisible();
});

test("routes the social client pages around the testing hub", async ({ page, request }) => {
  await resetPracticeData(request);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "What’s on your mind?" })).toBeVisible();
  await expect(page.locator(".site-nav").getByRole("link", { name: "My profile" })).toHaveCount(0);
  await expect(page.getByText(/This is a demo. Use made-up details/)).toBeVisible();
  await page.getByRole("link", { name: "Open feed" }).click();
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByRole("heading", { name: "Questions", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ask a question" }).click();
  await expect(page.getByRole("heading", { name: "Log in to ask a question" })).toBeVisible();
  await page.getByRole("button", { name: "Close compose" }).click();
  await page.getByRole("link", { name: /Should the geese have their own seat/ }).click();
  await expect(page).toHaveURL(/\/q\/question-/);
  await expect(page.getByRole("heading", { name: /Should the geese have their own seat/ })).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "Actions" }).locator("summary")).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "Review the demo record" }).locator("summary")).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "Rewards" }).locator("summary")).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "What happens next" }).locator("summary")).toBeVisible();
  await expect(page.locator(".vote-panel").getByRole("link", { name: "Log in to vote" })).toBeVisible();
  await expect(page.locator(".vote-panel")).toContainText("The operator can read it.");
  await page.locator("details").filter({ hasText: "Actions" }).locator("summary").click();
  await expect(page.locator(".civic-actions-panel").getByRole("link", { name: "Log in to act" })).toBeVisible();
  await page.locator("details").filter({ hasText: "Rewards" }).locator("summary").click();
  await expect(page.getByText("Log in for rewards")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suggest rewards" })).toHaveCount(0);
  await page.locator("details").filter({ hasText: "What happens next" }).locator("summary").click();
  await expect(page.getByText("Log in for next-step rules")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suggest next-step rule" })).toHaveCount(0);

  await page.goto("/u/demo-proposer");
  await expect(page).toHaveURL(/\/u\/demo-proposer$/);
  await expect(page.getByRole("heading", { name: "Demo Proposer", exact: true })).toBeVisible();
  await expect(page.getByText("@demo_proposer")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Demo Proposer's questions" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Should the geese have their own seat/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in to follow" })).toBeVisible();

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with passkey" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with wallet" })).toBeVisible();

  await page.goto("/signup");
  await page.getByLabel("Username").fill("route_builder");
  await page.getByLabel("Display name").fill("Route Builder");
  await page.getByLabel("Bio").fill("Testing the social client routes.");
  await expect(page.getByRole("button", { name: "Create with passkey" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create with wallet" })).toBeVisible();

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await expect(page.getByText("Log in to view your profile")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start a community" })).toHaveCount(0);

  await page.goto("/testing");
  await expect(page.locator(".detail").getByText("Waiting for review", { exact: true })).toBeVisible();
});

for (const [index, formatCase] of formatCases.entries()) {
  test(`renders and submits ${formatCase.label} in the UI`, async ({ page, request }) => {
    await resetPracticeData(request);
    await page.goto("/testing");
    const detail = page.locator(".detail");
    const title = `UI format coverage ${index + 1}: ${formatCase.label}`;

    await expect(detail.getByText("Waiting for review", { exact: true })).toBeVisible();
    await page.getByLabel("Question title").fill(title);
    await page.getByLabel("Question body").fill(`Coverage question for ${formatCase.label}.`);
    await page.getByLabel("Answer type").selectOption(formatCase.schemaId);
    await page.getByLabel("Sponsor disclosure").fill("Demo sponsor");
    await page.getByRole("button", { name: "Ask question" }).click();
    await expect(page.getByRole("button", { name: new RegExp(title) })).toBeVisible();
    await expect(detail.getByRole("heading", { name: title })).toBeVisible();
    await expect(detail.getByText(formatCase.label, { exact: true })).toBeVisible();

    await switchAccount(page, "Demo Curator");
    await expect(detail.getByRole("heading", { name: title })).toBeVisible();
    await detail.getByRole("button", { name: "Open voting" }).click();
    await expect(detail.locator(".statusline").getByText("Voting open", { exact: true })).toBeVisible();

    await switchAccount(page, "Demo Resident");
    await expect(detail.locator(".statusline").getByText("Voting open", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Get voting pass" }).click();
    await expect(page.getByText("Voting pass issued.")).toBeVisible();

    await formatCase.submit(detail);
    await expect(page.locator(".message").getByText(/vote accepted/i)).toBeVisible();

    await switchAccount(page, "Demo Curator");
    await expect(detail.getByRole("heading", { name: title })).toBeVisible();
    await detail.getByRole("button", { name: "Simulate deadline" }).click();
    await expect(detail.locator(".statusline span").nth(1)).toHaveText("Voting closed");
    await expect(detail.getByRole("button", { name: "Load result" })).toBeDisabled();
    await detail.getByRole("button", { name: "Count and post demo result" }).click();
    await expect(detail.locator(".statusline span").nth(1)).toHaveText("Results posted");
    await expect(page.getByText(`"answerSchemaId": "${formatCase.schemaId}"`)).toBeVisible();
  });
}

for (const resultMode of ["ShowBoth", "CommunitiesSignal"]) {
  test(`the social ballot requires a deliberate subgroup choice in ${resultMode}`, async ({ page }) => {
    const child = { id: "bike", name: "Bike club", slug: "bike", kind: "Group", parentId: "park", registryStatus: "Active", isMember: true };
    const question = {
      id: "practice", communityId: "park", title: "Should we have a picnic?", authorityLevel: "Advisory",
      status: "Accepted", version: 1, challenges: [], answerSchemaId: "answer-binary-support-oppose",
      poll: { id: "picnic", status: "Open" }, resultMode,
      roundGroups: { status: "Announced", communityIds: ["bike"] }
    };
    const mocks: Record<string, unknown> = {
      "/auth/session": { user: { id: "member", displayName: "Member", username: "member" } },
      "/communities": { communities: [child, { ...child, id: "other", isMember: false }, { ...child, id: "pending", registryStatus: "Pending" }, { ...child, id: "late", name: "Late joiners" }] },
      "/discovery": { communities: [], topics: [], profiles: [], communityFollows: [], topicFollows: [] },
      "/questions": { questions: [question] },
      "/questions/practice": { question },
      "/credentials/demo-resident": { credential: { credentialId: "demo", secret: "test-only" } }
    };
    await page.route("http://127.0.0.1:4001/**", async (route) => {
      const headers = {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type,authorization"
      };
      const path = new URL(route.request().url()).pathname;
      await route.fulfill({ json: mocks[path] ?? {}, headers });
    });
    await page.goto("/q/practice");
    const group = page.getByLabel("Represented community");
    const vote = page.getByRole("button", { name: "Vote support" });
    await expect(group).toHaveValue("");
    await expect(group.locator("option")).toHaveCount(2);
    await page.getByRole("button", { name: "Get voting pass" }).click();
    await expect(page.getByText("Voting pass issued.")).toBeVisible();
    if (resultMode === "CommunitiesSignal") {
      await expect(vote).toBeDisabled();
      await group.selectOption("bike");
    }
    const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/polls/picnic/vote"));
    await vote.click();
    const body = (await sent).postDataJSON();
    if (resultMode === "CommunitiesSignal") expect(body.representedCommunityId).toBe("bike");
    else expect(body).not.toHaveProperty("representedCommunityId");
  });
}

for (const resultMode of ["PeopleVote", "ShowBoth"]) {
  test(`holds the ${resultMode} ballot when announced round rules are unavailable`, async ({ page }) => {
    const question = {
      id: "held-practice", communityId: "park", title: "Should we plan a picnic?", authorityLevel: "Advisory",
      status: "Accepted", version: 1, challenges: [], answerSchemaId: "answer-binary-support-oppose",
      poll: { id: "held-picnic", status: "Open" }, resultMode,
      roundGroups: { status: "Unavailable", communityIds: [] }
    };
    const mocks: Record<string, unknown> = {
      "/auth/session": { user: { id: "member", displayName: "Member", username: "member" } },
      "/communities": { communities: [] },
      "/discovery": { communities: [], topics: [], profiles: [], communityFollows: [], topicFollows: [] },
      "/questions": { questions: [question] },
      "/questions/held-practice": { question }
    };
    await page.route("http://127.0.0.1:4001/**", async (route) => {
      await route.fulfill({ json: mocks[new URL(route.request().url()).pathname] ?? {}, headers: {
        "access-control-allow-origin": new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-allow-headers": "content-type,authorization"
      } });
    });
    await page.goto("/q/held-practice");
    await expect(page.getByText("Voting is on hold while the announced rules are checked. Please try again later.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Vote support" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Vote oppose" })).toBeDisabled();
    if (resultMode === "ShowBoth") await expect(page.getByLabel("Represented community")).toHaveCount(0);
  });
}

test("checks and retries the same demo submission after losing its acceptance reply", async ({ page, request }) => {
  await resetPracticeData(request);
  expect((await request.post("http://127.0.0.1:4001/questions/question-geese-demo/accept", { data: { curator: "demo-curator" } })).ok()).toBe(true);
  const attempts: Array<{ requestId: string; response: unknown }> = [];
  await page.route("http://127.0.0.1:4001/polls/poll-geese-demo/vote", async (route) => {
    attempts.push(route.request().postDataJSON());
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (attempts.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });
  await page.goto("/testing");
  await switchAccount(page, "Demo Resident");
  await page.getByRole("button", { name: "Get voting pass" }).click();
  await expect(page.getByText("Voting pass issued.")).toBeVisible();
  await page.getByRole("button", { name: "Vote support" }).click();
  const submission = page.getByRole("region", { name: "Your submission" });
  await expect(submission).toContainText("We have not confirmed acceptance of this request.");
  await expect(page.getByRole("button", { name: "Vote oppose" })).toBeDisabled();
  expect((await request.post("http://127.0.0.1:4001/polls/poll-geese-demo/close", { data: { curator: "demo-curator", simulateDeadline: true } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Retry same submission" }).click();
  await expect(submission).toContainText("This demo server accepted this submission.");
  expect(attempts).toHaveLength(2);
  expect(attempts[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(attempts[1]).toEqual(attempts[0]);
  await page.getByRole("button", { name: "Check my submission" }).click();
  await expect(submission).toContainText("We have not independently confirmed that it counted.");
  expect(attempts).toHaveLength(2);
  await expect(page.getByRole("button", { name: "Retry same submission" })).toHaveCount(0);
});

test("recovers the original vote after a stalled send and an unavailable status check", async ({ page, request }) => {
  await resetPracticeData(request);
  expect((await request.post("http://127.0.0.1:4001/questions/question-geese-demo/accept", { data: { curator: "demo-curator" } })).ok()).toBe(true);
  const poll = "http://127.0.0.1:4001/polls/poll-geese-demo";
  const attempts: string[] = [];
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  await page.route(poll + "/vote", async route => {
    attempts.push(route.request().postData() ?? "");
    if (attempts.length > 1) return route.continue();
    // Nothing reaches the server until the voter explicitly retries.
    await stalled;
    await route.abort().catch(() => {});
  });
  await page.route(poll + "/submission-status", route => route.abort("internetdisconnected"), { times: 1 });
  await page.goto("/testing");
  await switchAccount(page, "Demo Resident");
  await page.getByRole("button", { name: "Get voting pass" }).click();
  await expect(page.getByText("Voting pass issued.")).toBeVisible();
  const submission = page.getByRole("region", { name: "Your submission" });
  const check = submission.getByRole("button", { name: "Check my submission" });
  try {
    await page.getByRole("button", { name: "Vote support" }).click();
    await expect(submission).toContainText("We have not confirmed acceptance", { timeout: 15_000 });
  } finally { release(); }
  await expect(page.getByRole("button", { name: "Vote oppose" })).toBeDisabled();
  await check.click();
  await expect(submission).toContainText("Checking made no changes.");
  await check.click();
  await expect(submission).toContainText("This demo server has not confirmed this submission.");
  expect(attempts.length).toBe(1);
  await submission.getByRole("button", { name: "Retry same submission" }).click();
  await expect(submission).toContainText("This demo server accepted this submission.");
  expect(attempts.length).toBe(2);
  expect(Boolean(attempts[0]) && attempts[0] === attempts[1]).toBe(true);
  await expect(submission.getByRole("button", { name: "Retry same submission" })).toHaveCount(0);
});

async function resetPracticeData(request: APIRequestContext) {
  const reset = await request.post("http://127.0.0.1:4001/dev/reset");
  expect(reset.ok()).toBe(true);
}
