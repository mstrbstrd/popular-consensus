import { ArrowDownRight, CheckCircle2, FastForward, Hourglass, LockOpen, PiggyBank } from "lucide-react";
import { campaigns, releaseDays, releaseTopic, type FundingEvent } from "../src/feed-funding";
import { topics } from "../src/fictional-feed";
import "./feed-funding.css";

type Props = { funding: FundingEvent[]; stopped: boolean; counts?: number[][] };

function DeadlineTime({ at }: { at: number }) {
  const date = new Date(at);
  return <time dateTime={date.toISOString()} title={date.toISOString()}>
    {date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
  </time>;
}

function ReleaseClock({ event, compact }: { event: FundingEvent; compact?: boolean }) {
  const { day, closedAt, releaseAt } = event;
  if (day === undefined || closedAt === undefined || releaseAt === undefined) return null;
  return <div className="trial-release-clock">
    <div className="trial-release-stage">
      <strong>Day {day} of {releaseDays}</strong>
      <span><FastForward size={14} aria-hidden />Simulated time{!compact && " · about 1.65 seconds per day"}</span>
    </div>
    {!compact && <>
      <div className="trial-release-track" role="progressbar" aria-label="Days since voting closed"
        aria-valuenow={day} aria-valuemin={0} aria-valuemax={releaseDays}>
        {Array.from({ length: releaseDays }, (_, i) => <span key={i} data-elapsed={i < day} />)}
      </div>
      <div className="trial-release-dates">
        <span>Voting closed <DeadlineTime at={closedAt} /></span>
        <span>Release deadline <DeadlineTime at={releaseAt} /></span>
      </div>
    </>}
  </div>;
}

function fundingAction(entry: FundingEvent, previous?: FundingEvent) {
  if (!previous) return "Goal opened";
  if (entry.lateResultArtifactHash) return "Day " + entry.day + " · Vote passed after release";
  if (entry.status === "Released") return "Day " + entry.day + " · " + entry.committedPc + " PC released to backers";
  if (entry.day === 0) return "Day 0 · Voting closed";
  if (entry.day !== undefined) return "Day " + entry.day + " · Waiting for final tally";
  if (entry.resultArtifactHash) return entry.status === "Funded" ? "Vote passed" : "Vote failed";
  if (entry.status === "Expired") return "Poll closed below goal";
  return (entry.committedPc - previous.committedPc) + " PC pledged";
}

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
  const released = status === "Released";
  const waiting = status === "AwaitingVote";
  const Icon = paid ? CheckCircle2 : waiting ? Hourglass : expired || failed || released ? LockOpen : PiggyBank;
  const remaining = goalPc - committedPc;
  const label = paid ? (requirePassingVote ? "Passed · Collected" : "Goal met · Collected") :
    released ? "Deadline reached · Released" :
    failed ? "Vote failed · Released" : expired ? "Goal missed" : stopped ? "Stopped" : waiting ? "Awaiting final vote" : "Pledges open";
  const title = topics[topic].title;
  return <div className="trial-goal" data-topic={topic} data-status={status} data-compact={!!compact}>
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
    <ReleaseClock event={last} compact={compact} />
    {requirePassingVote && tally && <div className="funding-votes" aria-label="Final vote">
      <strong>{tally[0]} support</strong><strong>{tally[1]} oppose</strong><span>{tally[2]} abstain</span>
    </div>}
    <p className="trial-goal-result" role={compact ? undefined : "status"}>
      {paid ? collectedPc + " PC automatically collected and credited to the poll author." :
       released ? committedPc + " PC released to backers. " + collectedPc + " PC collected." :
       failed ? committedPc + " PC released to backers. The goal was met but the vote did not pass." :
       expired ? committedPc + " PC released to backers. Nothing was charged." :
       stopped ? "The simulation stopped before collection." :
       waiting && topic === releaseTopic ? goalPc + " PC reserved. Pledges release automatically unless a passing tally is final before day " + releaseDays + "." :
       waiting ? goalPc + " PC reserved. Nothing collected until a passing vote is final." :
       remaining + " PC to go. Pledges are reserved. Nothing charged yet."}
    </p>
    {last.lateResultArtifactHash && <div className="trial-late-result">
      <strong>Vote passed after release.</strong> The late result cannot charge backers.
    </div>}
    {!compact && <details className="trial-receipt">
      <summary>Funding history</summary>
      {history.map((entry, i) => (
        <div key={i}>
          <time dateTime={new Date(entry.ts).toISOString()}>{new Date(entry.ts).toLocaleTimeString("en-GB")}</time>
          {" · "}{fundingAction(entry, history[i - 1])}
          {" · "}{entry.collectedPc} PC collected
          {entry.resultArtifactHash && <code>{entry.resultArtifactHash}</code>}
          {entry.lateResultArtifactHash && <code>{entry.lateResultArtifactHash}</code>}
        </div>
      ))}
    </details>}
  </div>;
}

export function FeedFunding({ funding, stopped, counts }: Props) {
  return <>
    <h2>Poll crowdfunding</h2>
    <p className="civic-note">A passing vote needs more support than opposition. Ties release pledges. These demo credits are separate from review bonds.</p>
    {!funding.length && <p>{stopped ? "No funding activity recorded." : "Waiting for poll authors to open their goals…"}</p>}
    {[releaseTopic, 1, 2, 0].map(topic => <FundingProgress key={topic} {...{ topic, funding, stopped, counts }} />)}
  </>;
}
