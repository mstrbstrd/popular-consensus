import { randomUUID } from "node:crypto";
import { campaigns, dayMs, releaseDays, releaseTopic, type FundingEvent } from "../../apps/web/src/feed-funding.ts";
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
  async function verify(closed: boolean, final?: { passed: boolean; hash: string; counts: number[] }, day?: number) {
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
    } else if (!closed || final || status === "Expired") {
      await send({ ...snapshot, ...(final && { resultArtifactHash: final.hash }) });
    }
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
    async waitForRelease(advanceTo: (instant: number) => Promise<void>, wait: () => Promise<void>) {
      check(delayed && closedAt !== undefined, "funding-not-closed");
      // On each simulated day read the same public endpoint and all the
      // private wallets. The clock alone must make the credits spendable.
      await verify(true, undefined, 0);
      for (let day = 1; day <= releaseDays; day++) {
        await wait();
        await advanceTo(closedAt + day * dayMs);
        await verify(true, undefined, day);
      }
      await wait();
      await advanceTo(closedAt + releaseDays * dayMs + 3_600_000);
    },
    async finalize(counts: number[]) {
      if (!requirePassingVote) return;
      const { result } = await call("finalize-goal", "/polls/" + poll.pollId + "/finalize", { curator: poll.curatorId });
      check(result?.pollId === poll.pollId && result.finalStatus === "Finalized" &&
        typeof result.resultArtifactHash === "string" && counts.length === 3, "funding-final-result");
      // The API derives the decision from its own finalized record. The
      // worker compares that outcome with all accepted synthetic ballots.
      await verify(true, { passed: counts[0] > counts[1], hash: result.resultArtifactHash, counts }, delayed ? releaseDays : undefined);
    }
  };
}
