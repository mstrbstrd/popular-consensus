import { ArrowDownRight, CheckCircle2, LockOpen, PiggyBank } from "lucide-react";
import { campaigns, type FundingEvent } from "../src/feed-funding";
import { topics } from "../src/fictional-feed";
import "./feed-funding.css";

type Props = { funding: FundingEvent[]; stopped: boolean };

export function FundingProgress({ funding, topic, compact, stopped }: Props & { topic: number; compact?: boolean }) {
  const history = funding.filter(e => e.topic === topic);
  const last = history.at(-1);
  const plan = campaigns.find(c => c.topic === topic);
  if (!last || !plan) return null;
  const { goalPc, purpose } = plan;
  const { committedPc, backers, status, collectedPc } = last;
  const paid = status === "Funded";
  const expired = status === "Expired";
  const Icon = paid ? CheckCircle2 : expired ? LockOpen : PiggyBank;
  const remaining = goalPc - committedPc;
  const label = paid ? "Goal met" : expired ? "Goal missed" : stopped ? "Stopped" : "Pledges open";
  const title = topics[topic].title;
  return <div className="trial-goal" data-status={status} data-compact={!!compact}>
    <div className="trial-goal-title">
      <span>{compact ? "Funding goal" : topics[topic].community}</span>
      <b><Icon size={15} aria-hidden />{label}</b>
    </div>
    {!compact && <a href={"#live-poll-" + topic}>{title} <ArrowDownRight size={15} aria-hidden /></a>}
    <p>{purpose}</p>
    <div className="trial-goal-totals">
      <span><strong>{committedPc}</strong> of {goalPc} PC pledged</span>
      <span>{backers} {backers === 1 ? "backer" : "backers"}</span>
    </div>
    <progress aria-label={title + " funding"} value={committedPc} max={goalPc} />
    <p className="trial-goal-result" role={compact ? undefined : "status"}>
      {paid ? collectedPc + " PC automatically collected and credited to the poll author." :
       expired ? committedPc + " PC released to backers. Nothing was charged." :
       stopped ? "This trial ended before the funding goal was reached." :
       remaining + " PC to go. Pledges are reserved. Nothing charged yet."}
    </p>
    {!compact && <details className="trial-receipt">
      <summary>Funding history</summary>
      {history.map((entry, i) => {
        const added = entry.committedPc - (history[i - 1]?.committedPc ?? 0);
        return <div key={i}>
          <time dateTime={new Date(entry.ts).toISOString()}>{new Date(entry.ts).toLocaleTimeString("en-GB")}</time>
          {" · "}{!i ? "Goal opened" : entry.status === "Expired" ? "Poll closed below goal" : added + " PC pledged"}
          {" · "}{entry.collectedPc} PC collected
        </div>;
      })}
    </details>}
  </div>;
}

export function FeedFunding({ funding, stopped }: Props) {
  return <>
    <h2>Poll crowdfunding</h2>
    <p className="civic-note">Backers authorize a single payment if the goal is met before voting closes. The vote result has no effect on collection. These simulated pledges use separate demo PC balances.</p>
    {!funding.length && <p>{stopped ? "No funding activity recorded." : "Waiting for poll authors to open their goals…"}</p>}
    {campaigns.map(({ topic }) => <FundingProgress key={topic} {...{ topic, funding, stopped }} />)}
  </>;
}
