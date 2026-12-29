import { useEffect, useState } from "react";
import { ArrowUpRight, CheckCircle2, Clock3, Landmark, UsersRound } from "lucide-react";
import { balances } from "../src/civic-feed";
import { cases, cast, reserveEscalationSeconds, reviewGroups } from "../src/feed-cast";
import type { CivicEvent } from "../src/feed-types";
import "./jury-timeline.css";

const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB");
const action = (event: CivicEvent) => cases[event.caseId].steps[event.step];

// A timer can only report eligibility. Assignment, verdict and settlement
// each require their own confirmed event, including after a reconnection.
export function useSecondsLeft(deadline: number | undefined, live: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline || !live) return;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (time >= deadline) clearInterval(timer);
    };
    const timer = setInterval(tick, 250);
    tick();
    return () => clearInterval(timer);
  }, [deadline, live]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}

type Props = {
  events: CivicEvent[];
  caseId: number;
  live: boolean;
  show: (account: number) => void;
  openAppeal?: () => void;
};

export function JuryTimeline({ events, caseId, live, show, openAppeal }: Props) {
  const history = events.filter(e => e.caseId === caseId);
  const group = reviewGroups.find(g => g.name === cases[caseId].group)!;
  const withdrawals = history.filter(e => action(e).op === "WithdrawJuror");
  const deadline = withdrawals.find(e => e.escalatesAt)?.escalatesAt;
  const escalated = history.find(e => e.escalatedAt);
  const council = history.find(e => e.councilAssignedAt);
  const handoff = history.find(e => e.arbitratorAssignedAt);
  const finalRuling = history.find(e => e.decidedAt);
  const refund = history.find(e => action(e).op === "Refund");
  const filing = history.find(e => e.filedAt);
  const finalSeconds = useSecondsLeft(filing?.refundAt, live && !!handoff && !finalRuling && !refund);
  const seconds = useSecondsLeft(deadline, live && !escalated);
  const councilSeconds = useSecondsLeft(escalated?.councilAt, live && !council);
  if (!group.reserveJurors.length || !history.length) return null;
  const selected = history.filter(e => action(e).juror !== undefined).at(-1);
  const current = selected && action(selected).juror;
  const cleared = history.filter(e => action(e).op === "ClearConflict");
  const votes = history.filter(e => e.councilBallot);
  const tally = votes.at(-1)?.councilBallot;
  const split = tally?.upheld === 1 && tally.overturned === 1;
  const verdict = history.find(e => ["Upheld", "Overturned"].includes(action(e).op));
  const paid = history.find(e => e.settledAt);
  const { held } = balances(history.at(-1)!.bonds);
  const appellant = history.find(e => action(e).op === "BondedAppeal");
  const name = current !== undefined ? cast[current].name : "";
  const recused = withdrawals.some(e => action(e).actor === current);
  const exhausted = group.reserveJurors.every(a => withdrawals.some(e => action(e).actor === a));
  const title = refund ? "All deposits refunded" : finalRuling ? "Arbitrator " +
    (action(finalRuling).op === "ArbitratorUpheld" ? "upheld" : "overturned") + " the ruling" :
    handoff ? "Final arbitration · " + name : verdict ? "Council " + (action(verdict).op === "Upheld" ? "upheld" : "overturned") + " the ruling · 2–1"
    : split ? "Council split 1–1"
    : council ? votes.length ? "First council vote recorded" : "Three delegates assigned"
    : exhausted ? "All reserves withdrew"
    : escalated ? recused ? "Next reserve pending" : name + " assigned from the reserve jury"
    : deadline ? "All primary jurors withdrew"
    : withdrawals.length ? withdrawals.length + " of " + group.primaryJurors.length + " primary jurors withdrew"
    : "Primary jury";
  const status = !live && !paid ? "Review stopped" : refund ? "No decision" : paid ? "Settled" :
    handoff && !finalRuling ? finalSeconds ? finalSeconds + "s until refund" : "Checking refund" : verdict || finalRuling ? "Awaiting settlement"
    : split ? "Deciding vote pending"
    : council ? votes.length ? "Two matching votes needed" :
      cleared.length === 3 ? "All conflicts checked" : cleared.length + " of 3 conflicts checked"
    : escalated ? councilSeconds ? "Council eligible in " + councilSeconds + "s" : "Council eligible · Awaiting assignment"
    : deadline ? seconds ? "Reserve eligible in " + seconds + "s" : "Reserve eligible · Awaiting assignment"
    : current !== undefined && !recused ? "Disclosure pending" : "Assignment pending";
  const Icon = verdict || paid ? CheckCircle2 : council ? Landmark : deadline ? Clock3 : UsersRound;
  const phase = verdict || paid ? "decided" : council ? "council" : deadline ? "waiting" : "review";
  if (openAppeal) return <button type="button" className="jury-strip" onClick={openAppeal} data-phase={phase}>
    <Icon size={18} aria-hidden />
    <span><small>{appellant && cast[action(appellant).actor].name + "’s appeal · "}{group.name} · {held ? held + " PC held" : status}</small>
      <strong>{title}</strong></span>
    <span>{paid ? "View appeal" : status} <ArrowUpRight size={15} aria-hidden /></span>
  </button>;

  function list(accounts: number[], label: string) {
    return <div className="jury-list">
      <strong>{label}</strong>
      {accounts.map(account => {
        const withdrawal = withdrawals.find(e => action(e).actor === account);
        const active = current === account && !withdrawal;
        const note = withdrawal ? "Withdrew · " + clock(withdrawal.ts) :
          (handoff && !council && history.some(e => action(e).juror === account)) || council?.timedOutJuror === account ? "Timed out" :
          active ? verdict ? "Ruled" : cleared.length ? "Reviewing" : escalated && !council ? "Awaiting reply" : "Assigned" :
          label === "Reserve jury" ? "On reserve" : "Available";
        return <button type="button" key={account} onClick={() => show(account)} data-active={active}>
          <span>{cast[account].name}</span><small>{note}</small>
        </button>;
      })}
    </div>;
  }

  return <section className="jury-timeline" aria-label="Jury assignments" data-phase={phase}>
    <div className="jury-state">
      <Icon size={17} aria-hidden /><b>{title}</b><span>{status}</span>
    </div>
    {filing?.arbitrationAt && filing.refundAt && <div className="jury-clock">
      <span>Final arbitration · {clock(filing.arbitrationAt)}</span>
      <span>Refund if undecided · {clock(filing.refundAt)}</span>
    </div>}
    {handoff && current !== undefined && <div>
      <button type="button" className="civic-link" onClick={() => show(current)}>{name} · {group.arbitrationHome} <ArrowUpRight size={15} /></button>
      <p>{action(handoff).detail} {cleared.some(e => action(e).actor === current) && "Conflict check passed."}</p>
    </div>}
    {deadline ? <div className="jury-clock">
      <span>Escalation deadline · {clock(deadline)}</span>
      {escalated?.escalatedAt ? <span>Reserve assigned · {clock(escalated.escalatedAt)}</span> :
        <span>{reserveEscalationSeconds}s after the last withdrawal</span>}
    </div> : <p>Rosters and council partners were set before the challenge. Reserves wait for every primary juror to step aside.</p>}
    <div className="jury-rosters">
      {list(group.primaryJurors, "Primary jury")}
      {list(group.reserveJurors, "Reserve jury")}
    </div>
    {escalated?.councilAt && <div className="jury-council">
      <div className="jury-clock">
        <strong><Landmark size={15} aria-hidden /> Cross-community appeals council</strong>
        <span>Council deadline · {clock(escalated.councilAt)}</span>
      </div>
      <p>{council?.timedOutJuror !== undefined
        ? cast[council.timedOutJuror].name + " did not respond. The reserve assignment expired."
        : exhausted ? "Both reserves declared conflicts." : "If no reserve rules in time, three outside delegates can take the case."}
        {council?.councilAssignedAt ? " Referred at " + clock(council.councilAssignedAt) + "." : " Funds stay locked."}</p>
      <div className="jury-votes" aria-label="Council votes">
        <div className="jury-score">
          <strong>{group.councilHome} · Outside {group.name}</strong>
          {council && <span role="status">{tally?.upheld ?? 0} uphold · {tally?.overturned ?? 0} overturn</span>}
        </div>
        <div className="jury-seats">
          {group.councilJurors.map(account => {
            const ballot = votes.find(e => action(e).actor === account)?.councilBallot;
            const clear = cleared.some(e => action(e).actor === account);
            return <button type="button" key={account} onClick={() => show(account)} data-vote={ballot?.ruling}>
              <span>{cast[account].name}</span>
              <b>{ballot ? ballot.ruling === "Upheld" ? "Uphold" : "Overturn" :
                handoff ? "No vote" : clear ? "Ready to vote" : council ? "Checking conflicts" : "On standby"}</b>
            </button>;
          })}
        </div>
        {council && <p>{verdict ? "Majority reached." : handoff ? "Voting ended without a majority." : split ? "One vote each way. The last vote decides." :
          "Two matching votes decide the appeal."} {votes.length > 0 && !paid && "Escrow stays locked."}</p>}
      </div>
      {votes.length > 0 && <details className="trial-receipt">
        <summary>How the council voted ({votes.length})</summary>
        {votes.map(e => <div key={e.step}><b>{cast[action(e).actor].name} · {action(e).action}</b><p>{action(e).detail}</p></div>)}
      </details>}
    </div>}
    {!!withdrawals.length && <details className="trial-receipt">
      <summary>Why jurors withdrew ({withdrawals.length})</summary>
      {withdrawals.map(e => <div key={e.step}><b>{cast[action(e).actor].name}</b> · {action(e).detail}</div>)}
    </details>}
  </section>;
}
