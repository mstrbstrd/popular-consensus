import { randomUUID } from "node:crypto";
import {
  campaigns, challengeHours, challengeTopic, dayMs, hourMs, releaseDays, releaseTopic, reviewHours, type FundingEvent
} from "../../apps/web/src/feed-funding.ts";
import { check } from "./metrics.ts";
import type { Poll, Request } from "./poll.ts";

export type FundingNotice = Omit<FundingEvent, "ts"> & { kind: "funding" };

export async function openFunding(call: Request, poll: Poll, topic: number, send: (n: FundingNotice) => Promise<void>) {
  const plan = campaigns.find(p => p.topic === topic);
  if (!plan) return null;
  const { goalPc, purpose, pledges, requirePassingVote } = plan;
  const path = "/polls/" + poll.pollId + "/funding";
  const supporters = new Map<string, number>();

  let closedAt: number | undefined;
  const delayed = topic === releaseTopic;
  const oven = topic === challengeTopic;
  const route = "/polls/" + poll.pollId;
  let challengeId: string | undefined;
  type Review = {
    hour: number; publishedAt: number; challengeEndsAt: number;
    earlyBlocked?: true; challengeEvidenceHash?: string; challengeResolutionHash?: string;
  };
  async function verify(closed: boolean, final?: { passed: boolean; hash: string; counts: number[] },
    day?: number, review?: Review) {
    const { campaign, wallet } = await call("goal", path);
    const committedPc = Array.from(supporters.values()).reduce((n, amount) => n + amount, 0);
    const full = committedPc === goalPc;
    const released = delayed && day === releaseDays;
    const funded = full && !released && (!requirePassingVote || !!final?.passed);
    const collectedPc = funded ? goalPc : 0;
    const status = released ? "Released" : funded ? "Funded" : full ? final ? "VoteFailed" : "AwaitingVote" : closed ? "Expired" : "Open";
    check(campaign?.requirePassingVote === requirePassingVote &&
      (final && !released ? campaign.resultArtifactHash === final.hash &&
        campaign.finalSupport === final.counts[0] && campaign.finalOppose === final.counts[1] : !campaign.resultArtifactHash), "funding-condition");
    check(wallet === null && campaign?.pollId === poll.pollId && campaign.beneficiaryId === poll.proposerId &&
      campaign.purpose === purpose && campaign.goalPc === goalPc && campaign.backers === supporters.size &&
      campaign.status === status && campaign.committedPc === committedPc && !!campaign.fundedAt === funded &&
      campaign.collectedPc === collectedPc, "funding-campaign");
    if (delayed && closed) {
      closedAt ??= Date.parse(campaign.closedAt);
      check(Number.isSafeInteger(closedAt) && closedAt === Date.parse(campaign.closedAt) &&
        Date.parse(campaign.releaseAt) === closedAt + releaseDays * dayMs && !campaign.decidedAt &&
        (released ? campaign.releasedAt === campaign.releaseAt : campaign.releasedAt === null), "funding-deadline");
    }
    if (review) {
      const { hour, publishedAt, challengeEndsAt } = review;
      const block = oven && hour === 24 ? "Challenge" : oven && hour === 36 ? "Settlement" : null;
      check(Date.parse(campaign.publishedAt) === publishedAt && Date.parse(campaign.challengeEndsAt) === challengeEndsAt &&
        campaign.challengeWindowSeconds === challengeHours * 3600, "funding-review-clock");
      check(campaign.challengeBlockedBy === block && (block || campaign.challengeOpen === !final), "funding-review-state");
      check(final ? Date.parse(campaign.decidedAt) === challengeEndsAt : !campaign.decidedAt, "funding-review-payment");
    }
    for (const [actor, amount] of [...supporters, [poll.proposerId, 0] as const]) {
      const { wallet: account } = await call("funding-check", path + "?userId=" + encodeURIComponent(actor));
      const reserved = status === "Open" || status === "AwaitingVote" ? amount : 0;
      const paid = funded ? amount : 0;
      const balance = 150 - paid + (actor === poll.proposerId ? collectedPc : 0);
      check(account?.balancePc === balance && account.availablePc === balance - reserved &&
        account.reservedPc === reserved && account.pledgePc === reserved && account.paidPc === paid, "funding-wallet");
    }
    const snapshot = { kind: "funding" as const, topic, backers: supporters.size, committedPc, collectedPc, status } as const;
    if (day !== undefined && closedAt !== undefined) {
      const releaseAt = closedAt + releaseDays * dayMs;
      await send({ ...snapshot, day, closedAt, releaseAt, ...(released && { releasedAt: releaseAt }),
        ...(final && { lateResultArtifactHash: final.hash }) });
    } else if (review) {
      await send({ ...snapshot, ...review, ...(final && { resultArtifactHash: final.hash, decidedAt: Date.parse(campaign.decidedAt) }) });
    } else if (!closed || status === "Expired") {
      await send(snapshot);
    }
  }
  async function finalize(counts: number[], review?: Review) {
    const { result } = await call("finalize-goal", route + "/finalize", { curator: poll.curatorId });
    check(result?.pollId === poll.pollId && result.finalStatus === "Finalized" &&
      typeof result.resultArtifactHash === "string" && counts.length === 3, "funding-final-result");
    // The server derives eligibility from the verified result. Compare it with
    // the separately audited ballot count and each backer's actual balance.
    await verify(true, { passed: counts[0] > counts[1], hash: result.resultArtifactHash, counts },
      delayed ? releaseDays : undefined, review);
  }

  await call("create-goal", path, { actor: poll.proposerId, goalPc, purpose, requirePassingVote });
  await verify(false);
  return {
    async visit(index: number, actor: string) {
      const next = pledges[supporters.size];
      if (!next || next[0] !== index) return;
      check(!supporters.has(actor), "funding-duplicate");
      const amountPc = next[1];
      await call("pledge", path + "/pledge", { actor, amountPc, authorize: true, requirePassingVote, requestId: randomUUID() });
      supporters.set(actor, amountPc);
      await verify(false);
    },
    async close() {
      check(supporters.size === pledges.length, "funding-incomplete");
      await verify(true);
    },
    async observeDay(day: number) {
      check(delayed && closedAt !== undefined, "funding-not-closed");
      await verify(true, undefined, day);
      return closedAt;
    },
    async review(hour: number, publishedAt: number, counts: number[]) {
      check(requirePassingVote && !delayed, "funding-unexpected-review");
      const step: Review = { hour, publishedAt, challengeEndsAt: publishedAt + challengeHours * hourMs };
      const filings = route + "/results/challenges";
      if (oven && hour === 24) {
        const challenger = supporters.keys().next().value;
        check(challenger, "funding-challenger");
        const { resultChallenge, evidenceArtifact } = await call("file-result-challenge", filings, {
          challenger, reasonCode: "TallyProofFailure", evidence: "Please check the published turnout against the accepted ballots."
        });
        check(resultChallenge?.pollId === poll.pollId && resultChallenge.ruling === "Pending" &&
          resultChallenge.challenger === challenger && resultChallenge.evidenceHash === evidenceArtifact?.hash &&
          typeof resultChallenge.id === "string", "funding-challenge");
        challengeId = resultChallenge.id;
        step.challengeEvidenceHash = resultChallenge.evidenceHash;
      }
      if (oven && hour === 36) {
        check(challengeId, "funding-missing-filing");
        const { resultChallenge, resolutionArtifact } = await call("rule-result-challenge", filings + "/" + challengeId + "/ruling", {
          juror: poll.curatorId, ruling: "Rejected",
          resolution: "The accepted ballot records match the published turnout and counts."
        });
        check(resultChallenge?.id === challengeId && resultChallenge.ruling === "Rejected" &&
          resultChallenge.resolutionHash === resolutionArtifact?.hash, "funding-ruling");
        step.challengeResolutionHash = resultChallenge.resolutionHash;
      }
      if (oven && hour === 47) {
        check(challengeId, "funding-missing-ruling");
        const { resultChallenge } = await call("settle-result-challenge", filings + "/" + challengeId + "/settle", {
          curator: poll.curatorId
        });
        check(resultChallenge?.id === challengeId && resultChallenge.finalRuling === "Rejected" &&
          resultChallenge.settledAt, "funding-challenge-settlement");
      }
      if (hour === 0 || hour === 47) {
        // Ask the actual server both before a dispute and after settlement.
        // A generic conflict is insufficient evidence for this specific hold.
        const reply = await call("early-finalize", route + "/finalize", { curator: poll.curatorId }, true);
        check(typeof reply?.error === "string" && reply.error.includes("challenge window") &&
          reply.error.includes(new Date(step.challengeEndsAt).toISOString()), "funding-wrong-early-conflict");
        step.earlyBlocked = true;
      }
      if (hour === challengeHours) await finalize(counts, step);
      else await verify(true, undefined, undefined, step);
    },
    async lateResult(counts: number[]) {
      check(delayed, "funding-unexpected-late-result");
      await finalize(counts);
    }
  };
}

type Thread = {
  funding: NonNullable<Awaited<ReturnType<typeof openFunding>>>;
  publish(): Promise<number[]>;
};

// A single monotonic API clock serves every campaign. Keep the hour and day
// observations in order, including the overlap at day 2 / review hour 47.
export async function runFundingTimeline(threads: Thread[], advanceTo: (instant: number) => Promise<void>,
  wait: (ms: number) => Promise<void>) {
  const bridge = threads[releaseTopic];
  const reviews = campaigns.filter(c => c.requirePassingVote && c.topic !== releaseTopic);
  const tallies: number[][] = [];
  tallies[0] = await threads[0].publish();
  const closedAt = await bridge.funding.observeDay(0);
  const publishedAt = closedAt + hourMs;
  await advanceTo(publishedAt);
  for (const { topic } of reviews) tallies[topic] = await threads[topic].publish();

  for (const hour of reviewHours) {
    if (hour !== 0) {
      await wait(3000);
      if (hour === 24 || hour === 47) {
        const day = hour === 24 ? 1 : 2;
        await advanceTo(closedAt + day * dayMs);
        await bridge.funding.observeDay(day);
      }
      if (hour !== 47) await advanceTo(publishedAt + hour * hourMs);
    }
    for (const { topic } of reviews) await threads[topic].funding.review(hour, publishedAt, tallies[topic]);
  }

  for (let day = 3; day <= releaseDays; day++) {
    await wait(1650);
    await advanceTo(closedAt + day * dayMs);
    await bridge.funding.observeDay(day);
  }
  await wait(1650);
  await advanceTo(closedAt + releaseDays * dayMs + hourMs);
  tallies[releaseTopic] = await bridge.publish();
  await bridge.funding.lateResult(tallies[releaseTopic]);
  return tallies;
}
