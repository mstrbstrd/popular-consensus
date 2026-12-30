import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { balances, changes, ledger, reviewSteps } from "../../apps/web/src/civic-feed.ts";
import { cases, cast } from "../../apps/web/src/feed-cast.ts";
import { appendFunding, type FundingEvent } from "../../apps/web/src/feed-funding.ts";
import { deliverySteps, appendDelivery, appendDevice, deviceSteps, type DeliveryEvent, type DeviceEvent } from "../../apps/web/src/feed-delivery.ts";
import { FeedManager, feedResponse } from "../../apps/web/src/feed-manager.ts";
import { civicFixture, fundingFixture } from "../../e2e/fixtures/feed-fixture.ts";

const host = "127.0.0.1:3000";
const headers = { host, origin: "http://" + host, "content-type": "application/json", "x-pc-simulation": "1" };
const root = "/local/demo";
const request = (method: string, body?: unknown, query = "", overrides = {}) =>
  new Request("http://" + host + "/api/simulations/feed" + query, {
    method, headers: { ...headers, ...overrides }, body: JSON.stringify(body)
  });

function fixture(timeout?: number) {
  const launches: string[] = [], signals: unknown[] = [];
  const child = new ChildProcess();
  child.kill = signal => { signals.push(signal); return true; };
  const manager = new FeedManager(cwd => { launches.push(cwd); return child; }, timeout);
  const start = () => feedResponse(request("POST", { scenario: "feed" }), manager, root);
  const cancel = (id: string) => feedResponse(request("DELETE", { id }), manager, root);
  const read = () => manager.read(new URLSearchParams())!;
  const send = (input: unknown) => child.emit("message", input);
  const fill = (reviews = civicFixture()) => {
    for (let topic = 0; topic < 4; topic++) send({ kind: "open", topic });
    for (const event of fundingFixture().filter(e => e.hour === undefined && e.day === undefined)) send({ kind: "funding", ...event });
    let review = 0;
    for (let person = 0; person < 400; person++) {
      if (review < reviews.length && person === Math.floor(400 * review / reviews.length)) {
        send({ kind: "civic", ...reviews[review++] });
      }
      const topic = person % 4;
      send({ kind: "vote", topic, person });
      if (person < 72) send({ kind: "comment", topic, person, line: Math.floor(person / 4) });
    }
    if (reviews.length === reviewSteps) for (const event of fundingFixture().filter(e => e.hour !== undefined || e.day !== undefined)) send({ kind: "funding", ...event });
  };
  return { manager, child, send, fill, signals, launches, start, cancel, read };
}

test("reading the feed never starts a trial, and only the local preset may launch", async () => {
  const { manager, launches } = fixture();
  const preset = { scenario: "feed" };
  const get = await feedResponse(request("GET"), manager, root);
  assert.deepEqual(await get.json(), { enabled: true, run: null });
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.equal((await feedResponse(request("POST", preset), manager)).status, 403);
  for (const overrides of [{ origin: "" }, { origin: "http://localhost:3000" }, { host: "example.invalid" },
    { "x-pc-simulation": "" }, { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await feedResponse(request("POST", preset, "", overrides), manager, root)).status, 403);
  }
  for (const input of [{ scenario: "mixed" }, { ...preset, users: 100 }, null, { scenario: ["feed"] }]) {
    assert.equal((await feedResponse(request("POST", input), manager, root)).status, 400);
  }
  assert.equal((await feedResponse(request("POST", preset, "?from=1"), manager, root)).status, 400);
  assert.deepEqual(launches, []);
});

test("resuming needs a matching run, advances each cursor independently and sanitizes both streams", async () => {
  const { manager, send, child, start } = fixture();
  const { run } = await (await start()).json();
  send({ kind: "open", topic: 2 });
  send({ kind: "vote", person: 6, topic: 2, choice: "hidden", ts: 0 });
  send({ kind: "comment", person: 6, topic: 2, line: 0, body: "hidden" });
  const [first, second, published] = civicFixture();
  const directory = { ...first.directory!, privateKey: "hidden", rpcUrl: "hidden" };
  send({ kind: "civic", ...first, directory });
  directory.addresses[0] = "hidden";
  directory.escrowAddresses[0] = "hidden";
  send({ kind: "civic", ...second });
  const raw = {
    kind: "civic", ...published, ts: 0, reason: "hidden", accountId: "hidden",
    wallet: { ...published.wallet, key: "hidden", calldata: "hidden" },
    bonds: [{ ...published.bonds[0], owner: "hidden" }]
  };
  send(raw);
  raw.bonds[0].amount = 0;
  raw.reputation[0] = 999;
  raw.wallet.balances[0] = 999;
  raw.wallet.tx = "hidden";
  const get = async (suffix: string) => (await (await feedResponse(request("GET", undefined, suffix), manager, root)).json()).run;
  const current = await get("");
  assert.deepEqual(current.opened, [2]);
  assert.equal(current.events.length, 2);
  assert.ok(current.events[0].ts >= run.startedAt);
  assert.equal(current.civicOffset, 0);
  assert.equal(current.civic.length, 3);
  assert.ok(current.civic[2].ts >= run.startedAt);
  assert.deepEqual({ ...current.civic[0], ts: first.ts }, civicFixture()[0]);
  assert.deepEqual({ ...current.civic[2], ts: published.ts }, civicFixture()[2]);
  assert.doesNotMatch(JSON.stringify(current), /hidden/);
  const query = "?id=" + run.id + "&from=";
  assert.deepEqual(await get(query + 1), { ...current, offset: 1, events: current.events.slice(1) });
  assert.deepEqual(await get(query + "1&civicFrom=2"), {
    ...current, offset: 1, events: current.events.slice(1), civicOffset: 2, civic: current.civic.slice(2)
  });
  assert.deepEqual(await get(query + "2&civicFrom=3"), { ...current, offset: 2, events: [], civicOffset: 3, civic: [] });
  assert.deepEqual(await get(query + "3&civicFrom=1"), { ...current, civicOffset: 1, civic: current.civic.slice(1) });
  for (const bad of ["-1", "4", "1.5", "1e0", "0001"]) {
    assert.deepEqual(await get(query + "1&civicFrom=" + bad), { ...current, offset: 1, events: current.events.slice(1) });
  }
  for (const suffix of [query + 3, query + "-1", query + "1.5", "?id=stale&from=1&civicFrom=1", "?from=1&civicFrom=1"]) {
    assert.deepEqual(await get(suffix), current);
  }
  child.emit("close", 0);
  assert.equal((await get("")).status, "failed");
});

test("only a complete, successful run publishes four aggregate results after worker cleanup", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const mode of ["success", "missing-device", "incomplete-delivery", "exit-error", "missing", "duplicate", "bad-count", "fraction", "funding-mismatch"]) {
    const { manager, send, fill, read, child } = fixture();
    manager.start(root);
    fill();
    const start = Date.now();
    t.mock.timers.tick(30000);
    if (mode !== "missing-device") deviceSteps.forEach(stage => send({ kind: "device", stage, ts: start }));
    const steps = mode === "incomplete-delivery" ? deliverySteps.slice(0, -1) : deliverySteps;
    steps.forEach((stage, i) => send({ kind: "delivery", stage, ts: start + [0, 3, 6, 10, 14, 18, 30][i] * 1000 }));
    const counts = [51, 39, 10];
    for (const topic of [1, 0, 3]) send({ kind: "result", topic, counts });
    if (mode !== "missing") send({ kind: "result", topic: mode === "duplicate" ? 1 : 2,
      counts: mode === "bad-count" ? [50, 50, 1] : mode === "fraction" ? [0.5, 99.5, 0] : mode === "funding-mismatch" ? counts : [39, 51, 10] });
    assert.equal(read().counts, undefined);
    child.emit("close", mode === "exit-error" ? 1 : 0);
    assert.equal(read().status, mode === "success" ? "passed" : "failed");
    assert.deepEqual(read().counts, mode === "success" ? [counts, counts, [39, 51, 10], counts] : undefined);
    assert.equal(read().events.length, 472);
    assert.equal(read().civic?.length, reviewSteps);
  }
});

test("a complete vote and comment stream cannot publish results without the final civic settlement", () => {
  for (const incomplete of [[], civicFixture().slice(0, -1)]) {
    const { manager, send, fill, read, child, signals } = fixture();
    manager.start(root);
    fill(incomplete);
    assert.equal(read().status, "running");
    assert.equal(read().events.length, 472);
    for (const topic of [0, 1, 2, 3]) send({ kind: "result", topic, counts: [55, 35, 10] });
    assert.deepEqual(signals, ["SIGTERM"]);
    child.emit("close", 0);
    assert.equal(read().status, "failed");
    assert.equal(read().counts, undefined);
  }
});

function rejectSnapshot(reviews: ReturnType<typeof civicFixture>) {
  return (at: number, invalid: object) => {
    const { manager, send, read, signals, child } = fixture();
    manager.start(root);
    for (const event of reviews.slice(0, at)) send({ kind: "civic", ...event });
    assert.equal(read().status, "running");
    send({ kind: "civic", ...reviews[at], ...invalid });
    assert.deepEqual(signals, ["SIGTERM"], JSON.stringify(invalid));
    send({ kind: "civic", ...reviews[at] });
    child.emit("close", 0);
    assert.equal(read().status, "failed");
    assert.equal(read().civic?.length, at);
    assert.equal(read().counts, undefined);
  };
}

test("out-of-order, duplicated or invalid civic snapshots stop the run at the last valid step", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  reject(0, reviews[1]);
  reject(1, reviews[0]);
  reject(1, reviews[2]);
  for (const invalid of [
    { caseId: -1 }, { caseId: cases.length }, { step: "0" }, { step: 1.5 }, { step: 3 },
    { reputation: null }, { reputation: [] }, { bonds: null }, { bonds: [null] }, { bonds: reviews[2].bonds }
  ]) reject(0, invalid);

  const published = reviews[2].bonds[0];
  reject(2, { bonds: [] });
  reject(2, { bonds: [published, published] });
  for (const invalid of [
    { account: 1 }, { account: cast.length }, { type: "Challenge" }, { type: "Other" },
    { amount: 1 }, { amount: 100.5 }, { amount: 10001 }, { refunded: 101 }, { slashed: -1 }, { treasury: 5 }
  ]) reject(2, { bonds: [{ ...published, ...invalid }] });

  const ruling = reviews.findIndex(e => cases[e.caseId].steps[e.step].op === "Sustained");
  const { reputation, bonds: [proposal, challenge] } = reviews[ruling];
  for (const value of [5, 4, 6, -1, 5.1, "5", 10001]) {
    const points: unknown[] = [...reputation];
    points[challenge.account] = value;
    reject(ruling, { reputation: points });
  }
  reject(ruling, { reputation: reviews[ruling - 1].reputation });
  reject(ruling, { bonds: [proposal] });
  reject(ruling, { bonds: [proposal, { ...challenge, reward: 94 }] });
  // Still balances, but pays the wrong fee or person.
  reject(ruling, { bonds: [{ ...proposal, treasury: 6 }, { ...challenge, reward: 94 }] });
  reject(ruling, { bonds: [{ ...proposal, reward: 95 }, { ...challenge, reward: 0 }] });
  const appeal = reviews.findIndex(e => cases[e.caseId].steps[e.step].op === "BondedAppeal");
  reject(appeal, { bonds: [proposal, challenge] });
  reject(appeal, { bonds: [{ ...proposal, slashed: 100, treasury: 5 }, { ...challenge, refunded: 50, reward: 95 }, reviews[appeal].bonds[2]] });
});

test("wallet funding requires one distinct address per account, escrow, token and treasury", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const directory = reviews[0].directory!;
  const { addresses, escrowAddresses, treasuryAddress, tokenAddress } = directory;
  reject(0, { directory: undefined });
  reject(1, { directory });
  const caseAlias = "0x" + addresses[0].slice(2).toUpperCase();
  for (const invalid of [
    { chainId: 1 }, { chainId: "17000000" }, { chainId: 0 }, { chainId: undefined },
    { chainId: 2_000_000_000 }, { chainId: 17_000_000.5 },
    { addresses: addresses.slice(1) }, { addresses: [...addresses, treasuryAddress] },
    { addresses: [caseAlias, addresses[0], ...addresses.slice(2)] },
    { addresses: ["0x" + "0".repeat(40), ...addresses.slice(1)] },
    { escrowAddresses: [escrowAddresses[0]] }, { escrowAddresses: [tokenAddress, escrowAddresses[1]] },
    { treasuryAddress: addresses[0] }, { treasuryAddress: "0x1234" }, { tokenAddress: treasuryAddress },
    { tokenAddress: tokenAddress + "/hidden" }
  ]) reject(0, { directory: { ...directory, ...invalid } });
});

test("a conserved total cannot hide the wrong recipient, fee, or amount held", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const { wallet } = reviews[0];
  reject(0, { wallet: undefined });
  reject(0, { wallet: { ...wallet, balances: wallet.balances.slice(1) } });
  for (const value of [149, 150.5, -1, "150", null]) {
    reject(0, { wallet: { ...wallet, balances: [value, ...wallet.balances.slice(1)] } });
  }
  for (const [i, e] of reviews.entries()) {
    const { balances, treasury, held } = e.wallet;
    if (!e.wallet.tx) continue;
    reject(i, { wallet: { ...e.wallet, balances: [balances[0] - 1, balances[1] + 1, ...balances.slice(2)] } });
    reject(i, { wallet: { ...e.wallet, held: held + 1 } });
    reject(i, { wallet: { ...e.wallet, treasury: treasury + 1 } });
  }
});

test("every settlement needs a fresh receipt from the correct signer and a later block", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const publication = reviews[2].wallet;
  for (const block of [0, -1, 32.5, "32", Number.MAX_SAFE_INTEGER + 1]) {
    reject(0, { wallet: { ...reviews[0].wallet, block } });
  }
  reject(1, { wallet: { ...reviews[1].wallet, block: reviews[0].wallet.block - 1 } });
  for (const tx of ["0x" + "0".repeat(64), "0xabc", publication.tx + "hidden", null]) {
    reject(2, { wallet: { ...publication, tx } });
  }
  for (const [i, { wallet, caseId, step }] of reviews.entries()) {
    const { op, actor } = cases[caseId].steps[step];
    if (!wallet.tx) {
      reject(i, { wallet: { ...wallet, tx: publication.tx, signer: actor } });
      reject(i, { wallet: { ...wallet, signer: actor } });
      continue;
    }
    assert.equal(wallet.signer, op === "Publish" ? cases[caseId].steps[0].actor : actor);
    reject(i, { wallet: { ...wallet, tx: undefined } });
    reject(i, { wallet: { ...wallet, signer: undefined } });
    const wrongSigner = op === "Publish" ? actor : (actor + 1) % cast.length;
    reject(i, { wallet: { ...wallet, signer: wrongSigner } });
    reject(i, { wallet: { ...wallet, block: reviews[i - 1].wallet.block } });
    if (i > 2) reject(i, { wallet: { ...wallet, tx: publication.tx } });
  }
});

test("bonded appeals require distinct selection, disclosure and decision evidence from a separate reviewer", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const first = reviews.find(e => e.evidence)!.evidence;
  reject(0, { evidence: first });
  const seen = new Set<string>();
  for (const [i, { caseId, step, evidence, wallet, reputation }] of reviews.entries()) {
    const { steps } = cases[caseId];
    const { op, actor } = steps[step];
    if (!["SelectJuror", "WithdrawJuror", "Escalate", "Council", "CouncilVote", "ClearConflict", "Upheld", "Overturned", "Arbitrate", "ArbitratorUpheld", "Refund"].includes(op)) {
      assert.equal(evidence, undefined);
      continue;
    }
    assert.ok(evidence && !seen.has(evidence));
    if (seen.size) reject(i, { evidence: first });
    seen.add(evidence);
    for (const bad of [undefined, "sha256:" + "0".repeat(64), "sha256:abc", evidence.toUpperCase(), null]) {
      reject(i, { evidence: bad });
    }
    if (op !== "Upheld" && op !== "Overturned" && !op.startsWith("Arbitrator")) continue;
    const original = steps.find(s => s.op === "Sustained")!.actor;
    assert.ok(steps.some(s => s.op === "ClearConflict" && s.actor === actor));
    for (const party of [original, steps[0].actor, steps.find(s => s.op === "Challenge")!.actor]) {
      assert.notEqual(actor, party);
      reject(i, { wallet: { ...wallet, signer: party } });
    }
    const misassigned = [...reputation];
    misassigned[actor] -= 2;
    misassigned[original] += 2;
    reject(i, { reputation: misassigned });
    if (op === "Overturned") {
      const earlyAward = [...reputation];
      earlyAward[steps[0].actor] += 2;
      reject(i, { reputation: earlyAward });
    }
  }
  assert.equal(seen.size, 41);
});

test("civic ledger uses the latest positions per question and the latest reputation across questions", () => {
  const reviews = civicFixture();
  const { latest, bonds, reputation, totals } = ledger(reviews);
  assert.equal(reviews.length, 89);
  assert.equal(cases.length, 8);
  assert.equal(cast.length, 29);
  assert.equal(latest.size, cases.length);
  assert.equal(bonds.length, 16);
  assert.deepEqual(totals, { posted: 970, refunded: 660, slashed: 310, reward: 280, treasury: 30, held: 0, net: -30 });
  assert.deepEqual(reputation, [0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 10, 8, 0, 2, 0, 0, 0, 0, 4, 4, 4, 0, 2, 0, 5, 0, 0, 0, 0]);
  assert.equal(reviews.filter(e => e.wallet.tx).length, 53);
  assert.deepEqual(reviews.at(-1)?.wallet.balances, [150, 150, 150, 195, 45, 150, 150, 150, 245, 50, 150, 150, 150, 195, 150, 150, 150, 150, 150, 150, 150, 150, 150, 45, 245, 150, 150, 150, 150]);
  for (const { wallet } of reviews) {
    assert.equal(wallet.balances.reduce((a, b) => a + b, 0) + wallet.held + wallet.treasury, 4350);
  }
  assert.deepEqual(latest.get(2)?.bonds, []); // A moderation appeal has no bond.
  assert.deepEqual(balances(bonds.filter(b => b.caseId === 3)), {
    posted: 150, refunded: 100, slashed: 50, reward: 45, treasury: 5, held: 0, net: -5
  });
  assert.deepEqual(balances(bonds.filter(b => b.caseId === 4)), {
    posted: 155, refunded: 50, slashed: 105, reward: 95, treasury: 10, held: 0, net: -10
  });
  assert.deepEqual(balances(bonds.filter(b => b.caseId === 5)), {
    posted: 155, refunded: 105, slashed: 50, reward: 45, treasury: 5, held: 0, net: -5
  });
  for (const [name, expected] of [["Rex Hart", -105], ["Dion Scott", 95], ["Nell James", -100], ["Sana Malik", 45], ["Inez Cole", 45]] as const) {
    assert.equal(balances(bonds.filter(b => cast[b.account].name === name)).net, expected);
  }
});

test("changes compares bonds to the previous step of that case and points to the previous global snapshot", () => {
  const reviews = civicFixture();
  const movements: Record<string, Partial<ReturnType<typeof changes>>> = {
    Publish: { posted: 100 }, Open: { refunded: 100 }, Challenge: { posted: 50 },
    BondedAppeal: { posted: 5 }, Refund: { refunded: 155 }
  };
  for (const [index, event] of reviews.entries()) {
    const { op, actor, at } = cases[event.caseId].steps[event.step];
    assert.equal(at, index);
    const points = cast.map(() => 0);
    if (["Open", "Rejected", "Sustained", "ArbitratorUpheld"].includes(op)) points[actor] = 2;
    if (["Upheld", "Overturned"].includes(op)) for (const i of [18, 19, 20]) points[i] = 2;
    if (op === "Settle") {
      if ([4, 6].includes(event.caseId)) points[event.bonds[1].account] = 5;
      if (event.caseId === 5) points[event.bonds[2].account] = 2;
      movements.Settle = [4, 6].includes(event.caseId) ? { refunded: 50, slashed: 105, reward: 95, treasury: 10 } :
        { refunded: event.caseId === 5 ? 5 : 0, slashed: 50, reward: 45, treasury: 5 };
    }
    assert.deepEqual(changes(reviews, event), {
      posted: 0, refunded: 0, slashed: 0, reward: 0, treasury: 0, points, ...movements[op]
    }, op);
  }
});

test("misordered, duplicate, or invalid writes stop the trial without publishing counts", () => {
  for (const bad of [
    { kind: "vote", person: 1, topic: 1 }, { kind: "open", topic: 0 }, { kind: "open", topic: 4 },
    { kind: "vote", person: 0, topic: 0 }, { kind: "vote", person: 400, topic: 0 },
    { kind: "vote", person: 1, topic: 0 }, { kind: "comment", person: 0, topic: 0, line: 1 },
    { kind: "comment", person: 4, topic: 0, line: 0 }, { kind: "comment", person: 4, topic: 0, line: 18 },
    { kind: "result", topic: 0, counts: [50, 40, 10] }
  ]) {
    const { manager, child, send, signals, read } = fixture();
    manager.start(root);
    send({ kind: "open", topic: 0 });
    send({ kind: "vote", person: 0, topic: 0 });
    send({ kind: "comment", person: 0, topic: 0, line: 0 });
    send(bad);
    assert.deepEqual(signals, ["SIGTERM"]);
    child.emit("close", 0);
    assert.equal(read().status, "failed");
    assert.equal(read().events.length, 2);
    assert.equal(read().counts, undefined);
  }
});

test("only the current run can be stopped and the slot remains occupied until close", async () => {
  const { start, cancel, child, signals, launches, read, send } = fixture();
  assert.equal((await start()).status, 202);
  const id = read().id;
  assert.equal((await start()).status, 409);
  assert.equal((await cancel("another run")).status, 409);
  assert.equal((await cancel(id)).status, 202);
  assert.equal((await start()).status, 409);
  assert.deepEqual(launches, [root]);
  assert.deepEqual(signals, ["SIGTERM"]);
  assert.equal(read().status, "stopping");
  send({ kind: "open", topic: 0 });
  assert.deepEqual(read().opened, []);
  child.emit("close", 1);
  assert.equal(read().status, "cancelled");
  assert.equal((await start()).status, 202);
  assert.equal((await cancel(id)).status, 409);
  child.emit("close", 1);
});

test("timeout and launch errors mark the run failed", async () => {
  const { manager, signals, child, read } = fixture(5);
  manager.start(root);
  await pause(25);
  assert.deepEqual(signals, ["SIGTERM"]);
  child.emit("close", 0);
  assert.equal(read().status, "failed");
  const broken = new FeedManager(() => { throw new Error("Unavailable"); });
  broken.start(root);
  assert.equal(broken.read(new URLSearchParams())?.status, "failed");
});

test("payouts require a deadline and an explicit settlement after the window and any appeal", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  reject(0, { settledAt: 15_000 });
  reject(1, { appealClosesAt: 15_000 });
  for (const id of [3, 4, 5, 6, 7]) {
    const history = reviews.filter(e => e.caseId === id);
    const first = history.find(e => e.appealClosesAt)!;
    const settled = history.find(e => e.settledAt)!;
    const verdict = history.find(e => ["Upheld", "Overturned"].includes(cases[id].steps[e.step].op));
    const deadline = first.ts + 15_000;
    assert.equal(first.appealClosesAt, deadline);
    assert.ok(settled.settledAt! >= deadline);
    if (id === 4) assert.ok(verdict!.ts > deadline);
    if (id === 5) assert.ok(verdict!.ts > deadline);
    for (const e of history.filter(e => e.ts >= first.ts && e.ts < settled.ts)) {
      assert.ok(e.bonds.every(b => b.refunded + b.reward + b.slashed + b.treasury === 0));
      assert.equal(e.reputation[e.bonds[1].account], 0);
      reject(reviews.indexOf(e), { bonds: settled.bonds });
    }
    reject(reviews.indexOf(first), { appealClosesAt: undefined });
    reject(reviews.indexOf(first), { appealClosesAt: Date.now() + 60_000 });
    for (const settledAt of [deadline - 1, undefined, Date.now() + 60_000]) {
      reject(reviews.indexOf(settled), { settledAt });
    }
    if (verdict) reject(reviews.indexOf(settled), { reputation: reviews[reviews.indexOf(settled) - 1].reputation });
  }
});

test("both primary jurors must withdraw before reserve selection, without advancing payments", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const indexes = (op: string) => reviews.flatMap((e, i) => cases[e.caseId].steps[e.step].op === op ? [i] : []);
  const [first, last] = indexes("WithdrawJuror").filter(i => reviews[i].caseId === 4);
  const [escalate] = indexes("Escalate");
  const deadline = reviews[last].ts + 8000;
  assert.equal(reviews[first].escalatesAt, undefined);
  assert.equal(reviews[last].escalatesAt, deadline);
  assert.ok(reviews[escalate].escalatedAt! >= deadline);
  reject(first, { escalatesAt: deadline });
  reject(last, { escalatedAt: deadline });
  for (const escalatesAt of [undefined, "8", null, 0, Date.now() + 60_000]) reject(last, { escalatesAt });
  for (const escalatedAt of [undefined, null, deadline - 1, Date.now() + 60_000]) reject(escalate, { escalatedAt });
  for (const i of [first, last, escalate]) {
    const { wallet, bonds } = reviews[i];
    assert.deepEqual(wallet.balances, reviews[i - 1].wallet.balances);
    assert.equal(balances(bonds).held, 155);
    assert.equal(wallet.treasury, reviews[i - 1].wallet.treasury);
    reject(i, { evidence: undefined });
    reject(i, { wallet: { ...wallet, signer: 16 } });
  }
  const [verdict] = indexes("Upheld");
  for (const signer of [14, 15, 16]) reject(verdict, { wallet: { ...reviews[verdict].wallet, signer } });
});

test("outside assignments require a frozen council deadline and distinguish silence from withdrawal", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  for (const id of [4, 5]) {
    const at = (op: string) => reviews.flatMap((e, i) => e.caseId === id && cases[id].steps[e.step].op === op ? [i] : []);
    const reserves = at("Escalate"), [council] = at("Council");
    const deadline = reviews[reserves[0]].ts + 12000;
    for (const i of reserves) {
      assert.equal(reviews[i].councilAt, deadline);
      for (const councilAt of [undefined, 0, null, deadline + 1, deadline - 1]) reject(i, { councilAt });
    }
    for (const councilAssignedAt of [undefined, 0, deadline - 1, Date.now() + 60_000]) reject(council, { councilAssignedAt });
    assert.ok(reviews[council].councilAssignedAt! >= deadline);
    assert.equal(reviews[council].timedOutJuror, id === 4 ? undefined : 16);
    reject(council, { timedOutJuror: id === 4 ? 16 : undefined });
    reject(council, { timedOutJuror: 12 });
    reject(council - 1, { councilAssignedAt: deadline });
    reject(council, { evidence: undefined });
    const [decision] = at(id === 4 ? "Upheld" : "Overturned");
    assert.equal(reviews[decision].wallet.signer, 20);
    reject(decision, { wallet: { ...reviews[decision].wallet, signer: 16 } });
    for (const i of [council, decision]) assert.equal(balances(reviews[i].bonds).held, 155);
  }
});

test("funding snapshots require verified totals, no early collections and no supporter data", () => {
  const snapshots = fundingFixture();
  for (const [index, e] of snapshots.entries()) {
    for (const invalid of [{ backers: e.backers + 1 }, { status: e.status === "Open" ? "Funded" : "Open" },
      { committedPc: e.committedPc + 1 }, { collectedPc: e.collectedPc ? 0 : e.committedPc + 1 }]) {
      const { manager, send, signals, read, child } = fixture();
      manager.start(root);
      for (const topic of [0, 1, 2, 3]) send({ kind: "open", topic });
      if (e.hour !== undefined || e.day !== undefined) {
        for (let person = 0; person < 400; person++) send({ kind: "vote", person, topic: person % 4 });
        for (const review of civicFixture()) send({ kind: "civic", ...review });
      }
      for (const prior of snapshots.slice(0, index)) send({ kind: "funding", ...prior, name: "hidden", secret: "hidden" });
      assert.equal(read().status, "running");
      assert.doesNotMatch(JSON.stringify(read()), /hidden/);
      send({ kind: "funding", ...e, ...invalid });
      assert.deepEqual(signals, ["SIGTERM"]);
      child.emit("close", 1);
      assert.equal(read().funding?.length, index);
    }
  }
});

test("only a majority can close each three-seat panel, with one verified ballot per cleared signer", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  for (const caseId of [4, 5]) {
    const seats = reviews.find(e => e.caseId === caseId && e.panelSelections)!;
    const hashes = seats.panelSelections!;
    reject(reviews.indexOf(seats), { panelSelections: hashes.slice(0, 2) });
    reject(reviews.indexOf(seats), { panelSelections: [hashes[0], hashes[1], hashes[1]] });
    const votes = reviews.filter(e => e.caseId === caseId && e.councilBallot);
    assert.deepEqual(votes.map(e => e.wallet.signer), [18, 19, 20]);
    assert.deepEqual(votes.map(e => [e.councilBallot!.upheld, e.councilBallot!.overturned]),
      caseId === 4 ? [[1,0],[1,1],[2,1]] : [[0,1],[1,1],[1,2]]);
    for (const v of votes) {
      const i = reviews.indexOf(v);
      assert.equal(balances(v.bonds).held, 155);
      assert.deepEqual(v.wallet.balances, reviews[i-1].wallet.balances);
      reject(i, { councilBallot: undefined });
      reject(i, { councilBallot: { ...v.councilBallot, hash: hashes[2] } });
      reject(i, { councilBallot: { ...v.councilBallot, upheld: v.councilBallot!.upheld + 1 } });
      reject(i, { councilBallot: { ...v.councilBallot, ruling: v.councilBallot!.ruling === "Upheld" ? "Overturned" : "Upheld" } });
    }
  }
});

test("funding requires 48 hours for review or a seven-day release with no late collection", () => {
  const events: FundingEvent[] = [];
  const fixture = fundingFixture();
  for (const e of fixture) {
    const invalid = (patch: Partial<FundingEvent>) => {
      const before = events.length;
      assert.equal(appendFunding(events, { ...e, ...patch }), false);
      assert.equal(events.length, before);
    };
    if (e.hour !== undefined) {
      invalid({ hour: e.hour + 1 });
      invalid({ publishedAt: e.publishedAt! - 1 });
      invalid({ challengeEndsAt: e.challengeEndsAt! - 1 });
      invalid({ earlyBlocked: e.earlyBlocked ? undefined : true });
      invalid({ challengeEvidenceHash: e.challengeEvidenceHash ? undefined : "sha256:" + "b".repeat(64) });
      invalid({ challengeResolutionHash: e.challengeResolutionHash ? undefined : "sha256:" + "b".repeat(64) });
      invalid({ decidedAt: e.challengeEndsAt! - 1 });
      if (e.hour < 48) {
        invalid({ status: "Funded", collectedPc: e.committedPc, resultArtifactHash: "sha256:" + "1".repeat(64) });
        invalid({ status: "VoteFailed", resultArtifactHash: "sha256:" + "2".repeat(64) });
      } else {
        invalid({ resultArtifactHash: "sha256:" + "4".repeat(64) });
        invalid({ resultArtifactHash: undefined });
      }
    } else invalid({ hour: 0 });
    if (e.day === undefined) invalid({ day: 0 });
    else {
      invalid({ day: e.day + 1 });
      invalid({ closedAt: e.closedAt! - 1 });
      invalid({ releaseAt: e.releaseAt! - 1 });
      invalid({ collectedPc: 80, status: "Funded" });
      invalid({ resultArtifactHash: "sha256:" + "a".repeat(64) });
      if (e.day < 7) invalid({ status: "Released", releasedAt: e.releaseAt });
      else invalid({ releasedAt: undefined });
      if (e.lateResultArtifactHash) {
        invalid({ lateResultArtifactHash: undefined });
        invalid({ lateResultArtifactHash: "sha256:" + "0".repeat(64) });
        invalid({ lateResultArtifactHash: fixture.find(item => item.resultArtifactHash)!.resultArtifactHash });
      } else invalid({ lateResultArtifactHash: "sha256:" + "b".repeat(64) });
    }
    assert.equal(appendFunding(events, { ...e }), true);
    if (e.day !== undefined || e.hour !== undefined) invalid({});
  }
});

test("the last appeal stage checks both frozen deadlines, the independent signer and a neutral refund", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  for (const [i, e] of reviews.entries()) {
    const { op } = cases[e.caseId].steps[e.step];
    const filing = reviews.find(r => r.caseId === e.caseId && r.filedAt);
    if (op === "BondedAppeal") {
      assert.equal(e.arbitrationAt, e.filedAt! + 72000);
      assert.equal(e.refundAt, e.arbitrationAt! + 18000);
      for (const field of ["filedAt", "arbitrationAt", "refundAt"] as const) {
        reject(i, { [field]: undefined });
        reject(i, { [field]: e[field]! + 1 });
      }
    }
    if (op === "Arbitrate") {
      for (const arbitratorAssignedAt of [undefined, filing!.arbitrationAt! - 1, filing!.refundAt]) reject(i, { arbitratorAssignedAt });
      assert.equal(balances(e.bonds).held, 155);
    }
    if (op === "ArbitratorUpheld") {
      for (const decidedAt of [undefined, filing!.arbitrationAt, filing!.refundAt]) reject(i, { decidedAt });
      assert.equal(e.wallet.signer, 22);
      for (const signer of [11, 18, 19, 20, 23, 24]) reject(i, { wallet: { ...e.wallet, signer } });
      assert.equal(balances(e.bonds).held, 155);
      assert.deepEqual(e.reputation.slice(18, 21), [4, 4, 4]);
    }
    if (op === "Refund") {
      assert.equal(e.settledAt, filing!.refundAt);
      reject(i, { settledAt: filing!.refundAt! - 1 });
      reject(i, { decidedAt: filing!.refundAt });
      reject(i, { bonds: reviews[i - 1].bonds });
      assert.deepEqual(balances(e.bonds), { posted: 155, refunded: 155, slashed: 0, treasury: 0, reward: 0, held: 0, net: 0 });
      assert.deepEqual(e.wallet.balances.slice(25, 27), [150, 150]);
      assert.deepEqual(e.reputation, reviews[i - 1].reputation);
    }
  }
});

test("a revised draft must follow expiry, a real refusal and seven days without changing the original ledger", () => {
  const reviews = civicFixture();
  const reject = rejectSnapshot(reviews);
  const [refund, early, draft, queue] = reviews.slice(-4);
  const start = reviews.length - 4;
  const eligibleAt = refund.settledAt! + 14000;
  reject(start - 1, { resubmission: refund.resubmission });
  for (const [i, e] of [refund, early, draft, queue].entries()) {
    const at = start + i;
    reject(at, { resubmission: undefined });
    const bad = (change: Record<string, unknown>) => reject(at, { resubmission: { ...e.resubmission, ...change } });
    bad({ expiryHash: reviews.find(e => e.evidence)?.evidence });
    bad({ eligibleAt: eligibleAt - 1 });
    if (!i) {
      bad({ attemptedAt: refund.settledAt });
      continue;
    }
    reject(at, { wallet: { ...e.wallet, block: e.wallet.block + 1 } });
    reject(at, { bonds: [] });
    for (const attemptedAt of [undefined, refund.settledAt! - 1, eligibleAt]) bad({ attemptedAt });
    assert.deepEqual(e.bonds, refund.bonds);
    assert.deepEqual(e.wallet.balances, refund.wallet.balances);
    assert.deepEqual(e.reputation, refund.reputation);
    if (i < 2) bad({ submittedAt: eligibleAt });
    else {
      for (const submittedAt of [undefined, eligibleAt - 1, Date.now() + 99999]) bad({ submittedAt });
      for (const submissionHash of [undefined, refund.evidence, "invalid"]) bad({ submissionHash });
    }
    if (i < 3) bad({ queueCheckedAt: eligibleAt });
    else {
      bad({ submissionHash: "sha256:" + "a".repeat(64) });
      bad({ submittedAt: eligibleAt + 1 });
      bad({ queueCheckedAt: undefined });
      bad({ queueCheckedAt: draft.resubmission!.submittedAt! - 1 });
    }
  }
});

test("only bounded resubmission timestamps and commitments reach spectators", () => {
  const { manager, send, read, child } = fixture();
  manager.start(root);
  for (const event of civicFixture()) {
    send({ kind: "civic", ...event,
      ...(event.resubmission && { resubmission: { ...event.resubmission, id: "private", draft: "private" } }) });
  }
  const rows = read().civic!;
  assert.equal(rows.length, 89);
  assert.doesNotMatch(JSON.stringify(rows.at(-1)), /private/);
  child.emit("close", 0);
});


test("delivery milestones reject private fields, reordered checks and impossible expiration times", () => {
  const origin = Date.now() - 60000;
  const events: DeliveryEvent[] = [];
  const append = (stage: string, ms: number, extra = {}) =>
    appendDelivery(events, { kind: "delivery", stage, ts: origin + ms, ...extra }, origin);
  for (const field of ["ciphertext", "keyId", "text", "userId", "token"]) assert.equal(append("paired", 0, { [field]: "hidden" }), false);
  assert.equal(append("paired", -1), false);
  assert.equal(append("paired", 0), true);
  assert.equal(append("paired", 1), false);
  assert.equal(append("away", 1000), true);
  assert.equal(append("opened", 1001), false);
  assert.equal(append("short", 2000), true);
  assert.equal(append("capped", 10000), false);
  assert.equal(append("capped", 3000), true);
  assert.equal(append("missed", 9999), false);
  assert.equal(append("missed", 10000), true);
  assert.equal(append("opened", 23000), false);
  assert.equal(append("opened", 15000), true);
  assert.equal(append("cleared", 22999), false);
  assert.equal(append("cleared", 23000), true);
  assert.equal(append("cleared", 23001), false);
  assert.deepEqual(events.map(e => e.stage), deliverySteps);
  assert.doesNotMatch(JSON.stringify(events), /hidden/);
});


test("device milestones cannot skip recovery, leak key material or repeat a link", () => {
  const ts = Date.now() - 2000;
  const log: DeviceEvent[] = [];
  const record = (stage: string, extra = {}) => appendDevice(log, { kind: "device", stage, ts, ...extra }, ts);
  for (const field of ["code", "backup", "deviceId", "publicKey", "userId", "packet", "secret"]) {
    assert.equal(record("registered", { [field]: "private" }), false);
  }
  assert.equal(record("registered", { ts: ts - 500 }), false);
  assert.equal(record("registered", { ts: ts + 60000 }), false);
  for (const stage of deviceSteps) {
    if (stage !== "resumed") assert.equal(record("resumed"), false);
    assert.equal(record(stage), true);
    assert.equal(record(stage), false);
  }
  assert.deepEqual(log, deviceSteps.map(stage => ({ stage, ts })));
});
