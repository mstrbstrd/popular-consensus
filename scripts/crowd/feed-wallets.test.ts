import assert from "node:assert/strict";
import { test } from "node:test";
import { cases, cast, openingPc, reviewGroups } from "../../apps/web/src/feed-cast.ts";
import { civicFixture } from "../../e2e/fixtures/feed-fixture.ts";
import { withFeedWallets } from "./feed-wallets.ts";

const localChain = { skip: process.env.RUN_CROWD_SANDBOX_TESTS !== "true", timeout: 60_000 };

test("a cancelled trial never starts a wallet task", async () => {
  const stop = new AbortController();
  stop.abort();
  let started = false;
  await assert.rejects(withFeedWallets(stop.signal, async () => { started = true; }), { name: "AbortError" });
  assert.equal(started, false);
});

test("real PC transfers match every balance, group escrow, juror and appeal outcome", localChain, async () => {
  await withFeedWallets(new AbortController().signal, async ({ info, step }) => {
    assert.deepEqual(Object.keys(info).sort(), ["addresses", "chainId", "escrowAddresses", "tokenAddress", "treasuryAddress"]);
    assert.ok(info.chainId >= 1_000_000 && info.chainId < 2_000_000_000);
    assert.equal(info.addresses.length, cast.length);
    assert.equal(info.escrowAddresses.length, reviewGroups.length);
    const accounts = [...info.addresses, ...info.escrowAddresses, info.tokenAddress, info.treasuryAddress];
    assert.equal(new Set(accounts).size, accounts.length);
    for (const address of accounts) assert.match(address, /^0x[0-9a-f]{40}$/i);

    const receipts = new Set<string>();
    const appeals = new Set<string>();
    let block = 0;
    for (const event of civicFixture()) {
      const { caseId, step: index, wallet: expected } = event;
      const item = cases[caseId], current = item.steps[index];
      const { wallet } = await step(caseId, index, async () => event.bonds);
      assert.deepEqual(wallet.balances, expected.balances);
      assert.equal(wallet.held, expected.held);
      assert.equal(wallet.treasury, expected.treasury);
      assert.equal(wallet.signer, expected.signer);
      assert.equal(wallet.balances.reduce((a, b) => a + b) + wallet.held + wallet.treasury, openingPc * cast.length);
      if (expected.tx) {
        assert.ok(wallet.tx && wallet.block > block);
        assert.match(wallet.tx, /^0x[0-9a-f]{64}$/i);
        assert.equal(receipts.has(wallet.tx), false);
        receipts.add(wallet.tx);
      } else {
        assert.equal(wallet.tx, undefined);
        if (block) assert.equal(wallet.block, block);
      }
      if (current.op === "Upheld" || current.op === "Overturned") {
        const group = reviewGroups.find(g => g.name === item.group)!;
        assert.equal(wallet.signer, group.appealJuror);
        assert.notEqual(wallet.signer, group.owner);
        assert.notEqual(wallet.signer, item.steps[0].actor);
        assert.notEqual(wallet.signer, item.steps.find(s => s.op === "Challenge")!.actor);
        appeals.add(current.op);
      }
      block = wallet.block;
    }
    assert.deepEqual(appeals, new Set(["Upheld", "Overturned"]));
    assert.equal(receipts.size, civicFixture().filter(e => e.wallet.tx).length);
  });
});

test("a wrong API payer prevents publication and stops further transfers", localChain, async () => {
  await withFeedWallets(new AbortController().signal, async ({ step }) => {
    let mismatch = false;
    for (const { caseId, step: index, bonds } of civicFixture()) {
      if (!bonds.length) {
        await step(caseId, index, async () => bonds);
        continue;
      }
      const wrongPayer = (bonds[0].account + 1) % cast.length;
      await assert.rejects(step(caseId, index, async () => [{ ...bonds[0], account: wrongPayer }]),
        /wallet-transfer-totals/);
      await assert.rejects(step(caseId, index, async () => bonds), /wallet-sequence/);
      mismatch = true;
      break;
    }
    assert.ok(mismatch);
  });
});

test("cancellation interrupts a pending task and the next trial uses fresh identities", localChain, async () => {
  const stop = new AbortController();
  let firstToken = "";
  await assert.rejects(withFeedWallets(stop.signal, async ({ info }) => {
    firstToken = info.tokenAddress;
    stop.abort();
    return new Promise<never>(() => {});
  }), /wallet-interrupted/);
  assert.ok(firstToken);
  await withFeedWallets(new AbortController().signal, async ({ info }) => {
    assert.notEqual(info.tokenAddress, firstToken);
  });
});
