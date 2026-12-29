import { randomUUID } from "node:crypto";
import { campaigns, type FundingEvent } from "../../apps/web/src/feed-funding.ts";
import { check } from "./metrics.ts";
import type { Poll, Request } from "./poll.ts";

export type FundingNotice = Omit<FundingEvent, "ts"> & { kind: "funding" };

export async function openFunding(call: Request, poll: Poll, topic: number, send: (n: FundingNotice) => Promise<void>) {
  const plan = campaigns.find(p => p.topic === topic);
  if (!plan) return null;
  const { goalPc, purpose, pledges } = plan;
  const path = "/polls/" + poll.pollId + "/funding";
  const supporters = new Map<string, number>();

  async function verify(closed: boolean) {
    const { campaign, wallet } = await call("goal", path);
    const committedPc = Array.from(supporters.values()).reduce((n, amount) => n + amount, 0);
    const funded = committedPc === goalPc;
    const collectedPc = funded ? goalPc : 0;
    const status = funded ? "Funded" : closed ? "Expired" : "Open";
    check(wallet === null && campaign?.pollId === poll.pollId && campaign.beneficiaryId === poll.proposerId &&
      campaign.purpose === purpose && campaign.goalPc === goalPc && campaign.backers === supporters.size &&
      campaign.status === status && campaign.committedPc === committedPc && !!campaign.fundedAt === funded &&
      campaign.collectedPc === collectedPc, "funding-campaign");
    for (const [actor, amount] of [...supporters, [poll.proposerId, 0] as const]) {
      const { wallet: account } = await call("funding-check", path + "?userId=" + encodeURIComponent(actor));
      const reserved = status === "Open" ? amount : 0;
      const paid = funded ? amount : 0;
      const balance = 150 - paid + (actor === poll.proposerId ? collectedPc : 0);
      check(account?.balancePc === balance && account.availablePc === balance - reserved &&
        account.reservedPc === reserved && account.pledgePc === reserved && account.paidPc === paid, "funding-wallet");
    }
    if (!closed || !funded) await send({ kind: "funding", topic, backers: supporters.size, committedPc, collectedPc, status });
  }
  await call("create-goal", path, { actor: poll.proposerId, goalPc, purpose });
  await verify(false);
  return {
    async visit(index: number, actor: string) {
      const next = pledges[supporters.size];
      if (!next || next[0] !== index) return;
      check(!supporters.has(actor), "funding-duplicate");
      const amountPc = next[1];
      await call("pledge", path + "/pledge", { actor, amountPc, authorize: true, requestId: randomUUID() });
      supporters.set(actor, amountPc);
      await verify(false);
    },
    async close() {
      check(supporters.size === pledges.length, "funding-incomplete");
      await verify(true);
    }
  };
}
