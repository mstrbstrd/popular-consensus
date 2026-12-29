import { ArrowDownRight, CheckCircle2, Hourglass, LockOpen, PiggyBank } from "lucide-react";
import { campaigns, type FundingEvent } from "../src/feed-funding";
import { topics } from "../src/fictional-feed";
import "./feed-funding.css";

type Props = { funding: FundingEvent[]; stopped: boolean; counts?: number[][] };

export function FundingProgress({ funding, topic, compact, stopped, counts }: Props & { topic: number; compact?: boolean }) {
  const history = funding.filter(e => e.topic === topic);
  const last = history.at(-1);
  const plan = campaigns.find(c => c.topic === topic);
  if (!last || !plan) return null;
  const { goalPc, purpose, requirePassingVote } = plan;
  const tally = counts?.[topic];
  const { committedPc, backers, status, collectedPc } = last;
  const paid = status === "Funded";
  const expired = status === "Expired";
  const failed = status === "VoteFailed";
  const waiting = status === "AwaitingVote";
  const Icon = paid ? CheckCircle2 : waiting ? Hourglass : expired || failed ? LockOpen : PiggyBank;
  const remaining = goalPc - committedPc;
  const label = paid ? (requirePassingVote ? "Passed · Collected" : "Goal met · Collected") :
    failed ? "Vote failed · Released" : expired ? "Goal missed" : stopped ? "Stopped" : waiting ? "Awaiting final vote" : "Pledges open";
  const title = topics[topic].title;
  return <div className="trial-goal" data-status={status} data-compact={!!compact}>
    <div className="trial-goal-title">
      <span>{compact ? "Funding goal" : topics[topic].community}</span>
      <b><Icon size={15} aria-hidden />{label}</b>
    </div>
    {!compact && <a href={"#live-poll-" + topic}>{title} <ArrowDownRight size={15} aria-hidden /></a>}
    <p>{purpose}</p>
    <div className="funding-rule">{requirePassingVote ? "Goal + passing vote" : "Goal only"}</div>
    <div className="trial-goal-totals">
      <span><strong>{committedPc}</strong> of {goalPc} PC pledged</span>
      <span>{backers} {backers === 1 ? "backer" : "backers"}</span>
    </div>
    <progress aria-label={title + " funding"} value={committedPc} max={goalPc} />
    {requirePassingVote && tally && <div className="funding-votes" aria-label="Final vote">
      <strong>{tally[0]} support</strong><strong>{tally[1]} oppose</strong><span>{tally[2]} abstain</span>
    </div>}
    <p className="trial-goal-result" role={compact ? undefined : "status"}>
      {paid ? collectedPc + " PC automatically collected and credited to the poll author." :
       failed ? committedPc + " PC released to backers. The goal was met but the vote did not pass." :
       expired ? committedPc + " PC released to backers. Nothing was charged." :
       stopped ? "The simulation stopped before collection." :
       waiting ? goalPc + " PC reserved. Nothing collected until a passing vote is final." :
       remaining + " PC to go. Pledges are reserved. Nothing charged yet."}
    </p>
    {!compact && <details className="trial-receipt">
      <summary>Funding history</summary>
      {history.map((entry, i) => {
        const added = entry.committedPc - (history[i - 1]?.committedPc ?? 0);
        return <div key={i}>
          <time dateTime={new Date(entry.ts).toISOString()}>{new Date(entry.ts).toLocaleTimeString("en-GB")}</time>
          {" · "}{!i ? "Goal opened" : entry.resultArtifactHash ? (entry.status === "Funded" ? "Vote passed" : "Vote failed") :
            entry.status === "Expired" ? "Poll closed below goal" : added + " PC pledged"}
          {" · "}{entry.collectedPc} PC collected
          {entry.resultArtifactHash && <code>{entry.resultArtifactHash}</code>}
        </div>;
      })}
    </details>}
  </div>;
}

export function FeedFunding({ funding, stopped, counts }: Props) {
  return <>
    <h2>Poll crowdfunding</h2>
    <p className="civic-note">Authors can require more support than opposition in the final vote. A tie releases pledges. Abstentions do not count toward either side. These demo credits are separate from review bonds.</p>
    {!funding.length && <p>{stopped ? "No funding activity recorded." : "Waiting for poll authors to open their goals…"}</p>}
    {[1, 2, 0].map(topic => <FundingProgress key={topic} {...{ topic, funding, stopped, counts }} />)}
  </>;
}
