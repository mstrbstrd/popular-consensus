import { appendDelivery, appendDevice, deliverySteps, deviceSteps, type DeliveryEvent, type DeviceEvent } from "./feed-delivery";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { localRunnerResponse } from "./simulation-manager";
import type { CivicBond, CivicEvent, FeedRun } from "./feed-types";
import { cast, cases, reviewTerms as rules, type CaseStep } from "./feed-cast";
import { balances, ledger, reviewSteps } from "./civic-feed";
import { feedComments, feedVoters, topics, votesPerTopic } from "./fictional-feed";
import { appendFunding, campaigns, releaseTopic, type FundingEvent } from "./feed-funding";
import { checkedSettlement } from "./feed-wallet-validation";

function launch(root: string) {
  const { PATH, HOME, TMPDIR, CROWD_PG_BIN } = process.env;
  return spawn(process.execPath, ["--import", "tsx", "scripts/crowd/feed.ts"], {
    cwd: root, shell: false, stdio: ["ignore", "ignore", "ignore", "ipc"],
    env: { PATH, HOME, TMPDIR, CROWD_PG_BIN, NODE_ENV: "test", NEXT_TELEMETRY_DISABLED: "1" }
  });
}

function index(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < limit;
}

function appendReview(events: CivicEvent[], input: Record<string, unknown>) {
  const { caseId, step, bonds, reputation } = input;
  if (!index(caseId, cases.length) || !index(step, cases[caseId].steps.length) ||
      cases[caseId].steps[step].at !== events.length ||
      !Array.isArray(reputation) || reputation.length !== cast.length ||
      !reputation.every((n, i) => index(n, 10001) && n >= (events.at(-1)?.reputation[i] ?? 0)) ||
      !Array.isArray(bonds) || bonds.length > 3) return false;
  const positions: CivicBond[] = [];
  for (const raw of bonds) {
    if (!raw || typeof raw !== "object") return false;
    const { account, type, amount, refunded, slashed, reward, treasury } = raw;
    if (!index(account, cast.length) || !["Proposal", "Challenge", "Appeal"].includes(type) ||
        positions.some(bond => bond.type === type) || ![amount, refunded, slashed, reward, treasury].every(n => index(n, 10001)) ||
        !amount || refunded + slashed > amount) return false;
    positions.push({ account, type, amount, refunded, slashed, reward, treasury });
  }
  // Match the action to its actual paying party. A balanced ledger alone
  // would also accept a missing bond or an award to the wrong account.
  const steps = cases[caseId].steps.slice(0, step + 1);
  const actor = (op: CaseStep["op"]) => steps.find(s => s.op === op)?.actor;
  const has = (op: CaseStep["op"]) => actor(op) !== undefined;
  const matches = (type: CivicBond["type"], owner: number | undefined, amount: number,
    returned: boolean, lost: boolean, earned: number) => {
    const bond = positions.find(b => b.type === type);
    return owner === undefined ? !bond : bond?.account === owner && bond.amount === amount &&
      bond.refunded === (returned ? amount : 0) && bond.slashed === (lost ? amount : 0) &&
      bond.treasury === (lost ? rules.protocolFeePc : 0) && bond.reward === earned;
  };
  const settled = has("Settle"), expired = has("Refund");
  const overturned = has("Overturned") || has("ArbitratorOverturned");
  const upheld = has("Upheld") || has("ArbitratorUpheld");
  if (expired && (settled || overturned || upheld)) return false;
  const sustained = settled && has("Sustained") !== overturned;
  const rejected = settled && !sustained;
  if (!matches("Proposal", has("Publish") ? actor("Submit") : undefined, rules.proposalBondPc,
        has("Open") || expired, sustained, rejected ? rules.failedChallengeProposerRewardPc : 0) ||
      !matches("Challenge", actor("Challenge"), rules.challengeBondPc,
        sustained || expired, rejected, sustained ? rules.successfulChallengeRewardPc : 0) ||
      !matches("Appeal", actor("BondedAppeal"), rules.appealBondPc, expired || (settled && overturned), settled && upheld, 0)) return false;
  const current = steps[step];
  const expected = events.at(-1)?.reputation.slice() ?? cast.map(() => 0);
  if (["Open", "Sustained", "Rejected", "ArbitratorUpheld", "ArbitratorOverturned"].includes(current.op)) expected[current.actor] += rules.jurorRewardWeight;
  if (current.op === "Upheld" || current.op === "Overturned") {
    for (const voter of steps.filter(s => !!s.vote || s === current)) expected[voter.actor] += rules.jurorRewardWeight;
  }
  if (current.op === "Settle") {
    if (has("BondedAppeal") && !upheld && !overturned) return false;
    if (sustained) expected[actor("Challenge")!] += rules.successfulChallengeReputation;
    if (overturned) expected[actor("BondedAppeal")!] += rules.acceptedAmendmentReputation;
  }
  if (!expected.every((value, i) => reputation[i] === value)) return false;
  const { slashed, treasury, reward } = balances(positions);
  if (treasury + reward !== slashed) return false;
  const settlement = checkedSettlement(events, caseId, step, positions, input);
  if (!settlement) return false;
  events.push({ caseId, step, ts: Date.now(), bonds: positions, reputation: [...reputation], ...settlement });
  return true;
}

// Publish fixed indexes, bounded ledger values and trial-only public receipts.
// No arbitrary text, ballot choices, credentials, or raw responses cross into the browser.
function logFor(run: FeedRun) {
  const voters = new Set<number>(), authors = new Set<number>(), lines = new Set<number>();
  const results: number[][] = [];
  const reviews: CivicEvent[] = [];
  run.civic = reviews;
  const funding: FundingEvent[] = [];
  run.funding = funding;
  const delivery: DeliveryEvent[] = [];
  run.delivery = delivery;
  const devices: DeviceEvent[] = [];
  run.devices = devices;
  const complete = () => {
    if (devices.length !== deviceSteps.length || delivery.length !== deliverySteps.length) return false;
    if (voters.size !== feedVoters || authors.size !== feedComments || reviews.length !== reviewSteps) return false;
    if (!campaigns.every(c => funding.some(e => e.topic === c.topic && (c.topic === releaseTopic ?
      e.status === "Released" && e.lateResultArtifactHash : e.status === "Funded" || e.status === "VoteFailed")))) return false;
    const { totals, reputation } = ledger(reviews);
    return totals.held === 0 && totals.reward > 0 && totals.treasury > 0 && reputation.some(n => n > 0);
  };

  function append(message: unknown): boolean {
    if (!message || typeof message !== "object" || Array.isArray(message)) return false;
    const { kind, topic, person, line, counts } = message as Record<string, unknown>;
    if (kind === "device") return run.opened.length === topics.length &&
      appendDevice(devices, message as Record<string, unknown>, run.startedAt);
    if (kind === "delivery") return devices.length === deviceSteps.length &&
      appendDelivery(delivery, message as Record<string, unknown>, devices.at(-1)!.ts);
    if (kind === "civic") return appendReview(reviews, message as Record<string, unknown>);
    if (!index(topic, topics.length)) return false;
    if (kind === "open") {
      if (run.opened.includes(topic)) return false;
      run.opened.push(topic);
      return true;
    }
    if (!run.opened.includes(topic)) return false;
    if (kind === "funding") {
      const snapshot = message as Record<string, unknown>;
      if ((snapshot.hour !== undefined || snapshot.day !== undefined) &&
          (voters.size !== feedVoters || reviews.length !== reviewSteps)) return false;
      if (typeof snapshot.day === "number" && snapshot.day >= 3 && !campaigns.every(c => !c.requirePassingVote || c.topic === releaseTopic ||
          funding.some(e => e.topic === c.topic && e.resultArtifactHash))) return false;
      return appendFunding(funding, snapshot);
    }
    if (kind === "result") {
      if (!complete() || results[topic] || !Array.isArray(counts) || counts.length !== 3 ||
          !counts.every(n => index(n, votesPerTopic + 1)) || counts[0] + counts[1] + counts[2] !== votesPerTopic) return false;
      if (topic === releaseTopic && counts[0] <= counts[1]) return false;
      const conditional = funding.find(e => e.topic === topic && e.resultArtifactHash);
      if (conditional && (counts[0] > counts[1]) !== (conditional.status === "Funded")) return false;
      results[topic] = [counts[0], counts[1], counts[2]];
      return true;
    }
    if (!index(person, feedVoters) || person % topics.length !== topic) return false;
    if (kind === "vote" && !voters.has(person)) {
      voters.add(person);
      run.events.push({ kind, topic, person, ts: Date.now() });
      return true;
    }
    if (kind === "comment" && index(line, topics[topic].comments.length) && !authors.has(person) && !lines.has(line * topics.length + topic)) {
      authors.add(person);
      lines.add(line * topics.length + topic);
      run.events.push({ kind, topic, person, line, ts: Date.now() });
      return true;
    }
    return false;
  }

  return { append, counts: () => complete() && topics.every((_, topic) => results[topic]) ? results : undefined };
}

export class FeedManager {
  private current: FeedRun | null = null;
  private stopChild?: (failed: boolean) => void;

  constructor(private readonly startChild: (root: string) => ChildProcess = launch, private readonly timeoutMs = 5 * 60_000) {}

  read(query: URLSearchParams) {
    const run = this.current;
    if (!run) return null;
    const cursor = (key: string, length: number) => {
      const from = query.get(key);
      return query.get("id") === run.id && from && /^\d{1,3}$/.test(from) && +from <= length ? +from : 0;
    };
    const offset = cursor("from", run.events.length);
    const civicOffset = cursor("civicFrom", run.civic?.length ?? 0);
    return { ...run, offset, civicOffset, events: run.events.slice(offset), civic: run.civic?.slice(civicOffset) };
  }

  start(root: string) {
    if (this.stopChild) return false;
    const run: FeedRun = { id: randomUUID(), status: "running", startedAt: Date.now(), opened: [], offset: 0, events: [] };
    this.current = run;
    let child: ChildProcess;
    try { child = this.startChild(root); }
    catch { run.status = "failed"; return true; }

    const log = logFor(run);
    let failed = false;
    const stop = (error: boolean) => {
      if (run.status !== "running") return;
      failed ||= error;
      run.status = "stopping";
      // Wait for the worker to dispose of its database before reopening the slot.
      child.kill("SIGTERM");
    };
    this.stopChild = stop;
    const timer = setTimeout(() => stop(true), this.timeoutMs);
    timer.unref();
    child.on("message", message => {
      if (run.status === "running" && !log.append(message)) stop(true);
    });
    child.once("error", () => { failed = true; });
    child.once("close", code => {
      clearTimeout(timer);
      const counts = !failed && run.status === "running" && code === 0 ? log.counts() : undefined;
      if (counts) {
        run.counts = counts;
        run.status = "passed";
      } else run.status = !failed && run.status === "stopping" ? "cancelled" : "failed";
      this.stopChild = undefined;
    });
    return true;
  }

  cancel(id: string) {
    if (!this.stopChild || this.current?.id !== id || this.current.status !== "running") return false;
    this.stopChild(false);
    return true;
  }
}

export function feedResponse(request: Request, manager: FeedManager, root?: string) {
  return localRunnerResponse(request, root, ["feed"], query => manager.read(query),
    cwd => manager.start(cwd), id => manager.cancel(id));
}
