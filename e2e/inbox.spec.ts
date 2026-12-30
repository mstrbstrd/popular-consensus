import { test, expect, type Page } from "@playwright/test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const api = "http://127.0.0.1:4001";
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" });

// Disposable wallet sessions in the isolated Playwright cluster. No test-only
// authentication bypass and no mocked peer connections or signaling responses.
async function signIn(page: Page, username: string, displayName: string) {
  const wallet = privateKeyToAccount(generatePrivateKey());
  const pending = await page.request.post(api + "/auth/wallet/challenge", {
    data: { address: wallet.address, username, displayName, bio: "Fictional poll participant." }
  });
  expect(pending.ok()).toBe(true);
  const { challengeId, message } = await pending.json();
  const session = await page.request.post(api + "/auth/wallet/verify", {
    data: { address: wallet.address, challengeId, signature: await wallet.signMessage({ message }) }
  });
  expect(session.ok()).toBe(true);
  const { user } = await session.json();
  await page.addInitScript(id => window.localStorage.setItem("pc.activeUserId", id), user.id);
  return user.id as string;
}

test("signed-out visitors cannot access settings by choosing a demo ID", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("pc.activeUserId", "demo-resident"));
  await page.goto("/inbox?tab=settings");
  await expect(page.getByText("Sign in to your inbox")).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
});

test("two authenticated peers exchange live text, mute invitations and block a member", async ({ page: sender, browser, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const receiver = await browser.newPage({ viewport: { width: 360, height: 810 } });
  const first = "The revised plan leaves a path by the pond.";
  const second = "I will bring the seed list.";
  let leaked = false;
  for (const client of [sender, receiver]) client.on("request", request => {
    const bytes = request.url() + (request.postData() ?? "");
    if ([first, second].some(text => bytes.includes(text) || bytes.includes(encodeURIComponent(text)))) leaked = true;
  });
  try {
    await signIn(sender, "pia_moss", "Pia Moss");
    await signIn(receiver, "tom_birch", "Tom Birch");
    await receiver.goto("/inbox?tab=settings");
    const comments = receiver.getByRole("switch", { name: "Comments" });
    await expect(comments).toBeChecked();
    await comments.click();
    await expect(comments).not.toBeChecked();
    await receiver.reload();
    await expect(comments).not.toBeChecked();
    await sender.goto("/u/tom-birch");
    await sender.getByRole("link", { name: "Message", exact: true }).click();
    await expect(sender.getByRole("searchbox")).toHaveValue("tom_birch");
    await button(sender, "Invite to chat").click();
    await expect(sender.getByText("Waiting for acceptance")).toBeVisible();
    await button(receiver, /Notifications/).click();
    await expect(receiver.getByText("Pia Moss invited you to chat.")).toBeVisible();
    await button(receiver, "Mark all read").click();
    await expect(button(receiver, "Mark all read")).toHaveCount(0);
    await receiver.getByText("Pia Moss invited you to chat.").click();
    await button(receiver, "Accept").click();
    const field = (page: Page) => page.getByRole("textbox", { name: "Private message", exact: true });
    await expect(field(sender)).toBeVisible({ timeout: 20000 });
    await field(sender).fill(first);
    await button(sender, "Send message").click();
    await expect(receiver.getByText(first)).toBeVisible();
    await expect(sender.getByText(/Delivered/)).toBeVisible();
    await field(receiver).fill(second);
    await field(receiver).press("Enter");
    await expect(sender.getByText(second)).toBeVisible();
    expect(await receiver.locator(".mail").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await button(receiver, "Block @pia_moss").click();
    await expect(field(sender)).toHaveCount(0);
    await expect(receiver.getByText(first)).toHaveCount(0);
    await sender.reload();
    await expect(sender.getByText(second)).toHaveCount(0);
    await sender.getByRole("searchbox").fill("tom_birch");
    await expect(sender.getByText("No matching members.")).toBeVisible();
    expect(leaked).toBe(false);
    await button(receiver, "Settings").click();
    await button(receiver, "Unblock").click();
    await expect(button(receiver, "Unblock")).toHaveCount(0);
    await receiver.getByRole("switch", { name: "Chat invitations" }).click();
    await expect(receiver.getByRole("switch", { name: "Chat invitations" })).not.toBeChecked();
    await sender.reload();
    await sender.getByRole("searchbox").fill("tom_birch");
    await button(sender, "Invite to chat").click();
    await expect(sender.getByText("Waiting for acceptance")).toBeVisible();
    await button(receiver, /Notifications/).click();
    await expect(receiver.getByText("You’re all caught up")).toBeVisible();
    await button(receiver, /Messages/).click();
    await button(receiver, "Decline").click();
    await expect(sender.getByText("Waiting for acceptance")).toHaveCount(0);
    await button(receiver, "Settings").click();
    await receiver.getByRole("switch", { name: "Allow private chats" }).click();
    await expect(receiver.getByRole("switch", { name: "Allow private chats" })).not.toBeChecked();
    await button(receiver, /Messages/).click();
    await expect(receiver.getByText("Private chats are off")).toBeVisible();
    await expect(receiver.getByRole("searchbox")).toHaveCount(0);
  } finally {
    await receiver.close();
  }
});
