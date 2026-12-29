import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appealWindowSeconds, cases, cast, councilEscalationSeconds, openingPc, reserveEscalationSeconds, reviewGroups
} from "../../apps/web/src/feed-cast.ts";
import type { WalletSnapshot } from "../../apps/web/src/feed-types.ts";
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
    const rulings = new Map<number, number>();
    const settlements = new Set<number>();
    const withdrawals = cases.map((): number[] => []);
    const lastPrimary = new Map<number, number>();
    const firstReserve = new Map<number, number>();
    const referred = new Set<number>();
    const votes = cases.map(() => new Map<number, string>());
    const routes = new Set<string>();
    let previous: WalletSnapshot | undefined;
    let block = 0;
    for (const event of civicFixture()) {
      const { caseId, step: index, wallet: expected } = event;
      const item = cases[caseId], current = item.steps[index];
      const started = Date.now();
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
      if (current.op === "Sustained" || current.op === "Rejected") rulings.set(caseId, started);
      if (["Sustained", "Rejected", "WithdrawJuror", "Escalate", "Council", "CouncilVote", "Upheld", "Overturned"].includes(current.op)) {
        assert.ok(previous);
        if (current.op !== "Escalate" || !firstReserve.has(caseId)) assert.ok(wallet.tx);
        assert.deepEqual(wallet.balances, previous.balances);
        assert.equal(wallet.treasury, previous.treasury);
        assert.equal(wallet.held, previous.held);
      }
      const group = reviewGroups.find(g => g.name === item.group)!;
      const withdrawn = withdrawals[caseId];
      if (current.op === "WithdrawJuror") {
        assert.equal(wallet.signer, [...group.primaryJurors, ...group.reserveJurors][withdrawn.length]);
        withdrawn.push(wallet.signer!);
        if (withdrawn.length === group.primaryJurors.length) lastPrimary.set(caseId, started);
      }
      if (current.op === "Escalate") {
        const reserve = withdrawn.length - group.primaryJurors.length;
        assert.equal(current.juror, group.reserveJurors[reserve]);
        if (firstReserve.has(caseId)) {
          assert.ok(reserve > 0);
          assert.equal(wallet.tx, undefined);
          assert.equal(wallet.signer, undefined);
        } else {
          assert.equal(wallet.signer, group.owner);
          assert.deepEqual(withdrawn, group.primaryJurors);
          assert.ok(Date.now() - lastPrimary.get(caseId)! >= (reserveEscalationSeconds - 1) * 1000);
          firstReserve.set(caseId, Date.now());
        }
      }
      if (current.op === "Council") {
        assert.equal(wallet.signer, group.owner);
        assert.equal(current.juror, group.councilJurors[0]);
        assert.notEqual(group.councilHome, group.name);
        assert.equal(referred.has(caseId), false);
        assert.ok(Date.now() - firstReserve.get(caseId)! >= (councilEscalationSeconds - 1) * 1000);
        referred.add(caseId);
        routes.add(withdrawn.length === group.primaryJurors.length + group.reserveJurors.length ? "exhausted" : "silent");
      }
      if (current.op === "Settle") {
        // Block timestamps have whole-second precision. No simulated time skips.
        assert.ok(Date.now() - rulings.get(caseId)! >= (appealWindowSeconds - 1) * 1000);
        assert.ok(previous && wallet.tx && wallet.held < previous.held && wallet.treasury > previous.treasury);
        assert.equal(settlements.has(caseId), false);
        settlements.add(caseId);
      }
      if (current.op === "CouncilVote" || current.op === "Upheld" || current.op === "Overturned") {
        assert.ok(referred.has(caseId));
        assert.ok(current.vote && wallet.signer !== undefined);
        const ballots = votes[caseId];
        assert.ok(!ballots.has(wallet.signer));
        assert.ok(group.councilJurors.slice(0, 3).includes(wallet.signer));
        ballots.set(wallet.signer, current.vote);
        const count = [...ballots.values()].filter(vote => vote === current.vote).length;
        assert.ok(!withdrawn.includes(wallet.signer!));
        assert.notEqual(wallet.signer, group.owner);
        assert.notEqual(wallet.signer, item.steps[0].actor);
        assert.notEqual(wallet.signer, item.steps.find(s => s.op === "Challenge")!.actor);
        if (current.op === "CouncilVote") {
          assert.equal(count, 1);
          assert.equal(event.bonds.reduce((sum, bond) => sum + bond.amount - bond.refunded - bond.slashed, 0), 155);
        } else {
          assert.equal(count, 2);
          assert.equal(current.vote, current.op);
          appeals.add(current.op);
        }
      }
      previous = wallet;
      block = wallet.block;
    }
    assert.deepEqual(settlements, new Set(rulings.keys()));
    assert.deepEqual(referred, new Set(firstReserve.keys()));
    for (const id of referred) assert.equal(votes[id].size, 3);
    assert.deepEqual(routes, new Set(["silent", "exhausted"]));
    assert.equal(withdrawals.flat().length, 5);
    assert.equal(settlements.size, 3);
    assert.equal(previous?.held, 0);
    assert.equal(previous?.treasury, 20);
    assert.deepEqual(appeals, new Set(["Upheld", "Overturned"]));
    assert.equal(receipts.size, 35);
  });
});

test("an API reporting a premature reward stops the run before settlement", localChain, async () => {
  await withFeedWallets(new AbortController().signal, async ({ step }) => {
    for (const { caseId, step: index, bonds } of civicFixture()) {
      if (cases[caseId].steps[index].op !== "Sustained") {
        await step(caseId, index, async () => bonds);
        continue;
      }
      const [proposal, challenge] = bonds;
      // This was the old, balanced but premature payout on the first ruling.
      await assert.rejects(step(caseId, index, async () => [
        { ...proposal, slashed: 100, treasury: 5 }, { ...challenge, refunded: 50, reward: 95 }
      ]), /wallet-early-payout/);
      await assert.rejects(step(caseId, index, async () => bonds), /wallet-sequence/);
      return;
    }
    assert.fail("No sustained challenge in fixture");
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
