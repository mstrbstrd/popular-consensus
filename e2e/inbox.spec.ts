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


test("opted-in peers deliver encrypted mail after a reload and honor timers through a disconnect", async ({ page: sender, browser, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const receiver = await browser.newPage({ viewport: { width: 360, height: 810 } });
  const url = "/inbox?tab=messages&mode=offline";
  const notes = ["I’m at the nursery until noon.", "The seed list is in the garden office.", "I can drop off the spare pots."];
  const message = (p: Page, n: number) => p.getByRole("log").getByText(notes[n], { exact: true });
  const retention = (p: Page) => p.getByRole("combobox", { name: "Offline retention" });
  const timer = (p: Page) => p.getByRole("combobox", { name: "Disappear after" });
  const send = async (p: Page, n: number) => {
    await p.getByRole("textbox", { name: "Offline message", exact: true }).fill(notes[n]);
    await button(p, "Send encrypted message").click();
    await expect(message(p, n)).toBeVisible();
  };
  let leaked = false;
  for (const client of [sender, receiver]) client.on("request", r => {
    const bytes = r.url() + (r.postData() ?? "");
    if (notes.some(text => bytes.includes(text) || bytes.includes(encodeURIComponent(text)))) leaked = true;
  });
  try {
    await signIn(sender, "pia_moss", "Pia Moss");
    await signIn(receiver, "tom_birch", "Tom Birch");
    for (const p of [sender, receiver]) {
      await p.goto(url);
      await expect(retention(p)).toHaveValue("24");
      if (p === sender) await retention(p).selectOption("168");
      await button(p, "Enable offline messages").click();
      await expect(p.getByRole("searchbox", { name: "Find an offline contact" })).toBeVisible();
    }
    await receiver.goto("about:blank");
    await sender.getByRole("searchbox").fill("tom_birch");
    await button(sender, "Write to @tom_birch").click();
    await expect(timer(sender)).toHaveValue("24");
    expect(await timer(sender).evaluate(select => (select as HTMLSelectElement).options[2].disabled)).toBe(true);
    await timer(sender).selectOption("1");
    await send(sender, 0);
    await expect(message(sender, 0)).toHaveCount(0, { timeout: 14000 });
    await timer(sender).selectOption("24");
    await send(sender, 1);
    const wire = await receiver.request.get(api + "/inbox/offline");
    const box = await wire.json();
    expect(box.messages).toHaveLength(1);
    expect(box.messages[0].ciphertext.length).toBeGreaterThan(30);
    expect(JSON.stringify(box).includes(notes[1])).toBe(false);
    await receiver.goto("/inbox?tab=alerts");
    await receiver.getByText("Offline message", { exact: true }).click();
    await expect(message(receiver, 1)).toBeVisible();
    await expect(message(receiver, 0)).toHaveCount(0);
    for (const p of [sender, receiver]) {
      expect(await p.locator(".mail").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(await p.evaluate(lines => lines.some(line => [localStorage, sessionStorage].some(
        store => JSON.stringify(store).includes(line))), notes)).toBe(false);
    }
    // The recipient stops receiving API responses while their screen is open.
    await receiver.context().setOffline(true);
    await expect(message(receiver, 1)).toHaveCount(0, { timeout: 24000 });
    await expect(message(sender, 1)).toHaveCount(0);
    await receiver.context().setOffline(false);
    await expect(receiver.getByRole("log")).toBeVisible();
    await sender.reload();
    await sender.getByRole("searchbox").fill("tom_birch");
    await button(sender, "Write to @tom_birch").click();
    await send(sender, 2);
    await button(sender, "Delete message").click();
    await button(sender, "Delete for both").click();
    await expect(message(sender, 2)).toHaveCount(0);
    expect((await (await receiver.request.get(api + "/inbox/offline")).json()).messages).toHaveLength(0);
    await button(sender, "Settings").click();
    await retention(sender).selectOption("1");
    await expect(retention(sender)).toHaveValue("1");
    await sender.reload();
    await expect(retention(sender)).toHaveValue("1");
    await button(sender, "Disable offline messages").click();
    await button(sender, "Disable and delete").click();
    await expect(button(sender, "Set up")).toBeVisible();
    await sender.goto(url);
    await expect(button(sender, "Enable offline messages")).toBeVisible();
    await button(sender, "Live P2P").click();
    await expect(sender.getByRole("searchbox")).toBeVisible();
    expect(leaked).toBe(false);
  } finally {
    await receiver.close();
  }
});


test("a second browser stays locked, and replacement keys require explicit approval", async ({ page: sender, browser, request }) => {
  expect((await request.post(api + "/dev/reset")).ok()).toBe(true);
  const receiver = await browser.newPage();
  const url = "/inbox?tab=messages&mode=offline";
  const connect = async (p: Page) => {
    await p.goto(url);
    await button(p, "Enable offline messages").click();
    await expect(p.getByRole("searchbox")).toBeVisible();
  };
  const text = "Meet at the north entrance.";
  const field = sender.getByRole("textbox", { name: "Offline message", exact: true });
  const send = async () => {
    await field.fill(text);
    await button(sender, "Send encrypted message").click();
    await expect(sender.getByRole("log").getByText(text)).toBeVisible();
  };
  try {
    await signIn(sender, "pia_moss", "Pia Moss");
    await signIn(receiver, "tom_birch", "Tom Birch");
    await connect(sender);
    await connect(receiver);
    await sender.getByRole("searchbox").fill("tom_birch");
    await button(sender, "Write to @tom_birch").click();
    await send();
    // Same signed-in member, cookies and account preferences, no IndexedDB key.
    const other = await browser.newPage({ storageState: await receiver.context().storageState({ indexedDB: false }) });
    try {
      await other.goto(url);
      await expect(other.getByText("This browser doesn’t have your key")).toBeVisible();
      await expect(other.getByText(text)).toHaveCount(0);
      await button(other, "Open settings").click();
      await button(other, "Disable offline messages").click();
      await button(other, "Disable and delete").click();
      await expect(button(other, "Set up")).toBeVisible();
      await connect(other);
      await expect(sender.getByText("Encryption key changed")).toBeVisible();
      await expect(field).toHaveCount(0);
      await button(sender, "Trust new key").click();
      await expect(field).toBeVisible();
      await send();
      await button(other, "Open conversation with @pia_moss").click();
      await expect(other.getByRole("log").getByText(text)).toBeVisible();
      await button(other, "Settings").click();
      await button(other, "Clear offline history").click();
      await button(other, "Clear for everyone").click();
      await expect(other.getByText("Offline history cleared")).toBeVisible();
      await expect(sender.getByRole("log").getByText(text)).toHaveCount(0);
      await expect(field).toBeVisible();
      await receiver.reload();
      await expect(receiver.getByText("This browser doesn’t have your key")).toBeVisible();
    } finally {
      await other.close();
    }
  } finally {
    await receiver.close();
  }
});
