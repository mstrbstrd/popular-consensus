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
  const seconds = useSecondsLeft(deadline, live && !escalated);
  const councilSeconds = useSecondsLeft(escalated?.councilAt, live && !council);
  if (!group.reserveJurors.length || !history.length) return null;
  const selected = history.filter(e => action(e).juror !== undefined).at(-1);
  const current = selected && action(selected).juror;
  const cleared = history.find(e => action(e).op === "ClearConflict");
  const verdict = history.find(e => ["Upheld", "Overturned"].includes(action(e).op));
  const paid = history.find(e => e.settledAt);
  const { held } = balances(history.at(-1)!.bonds);
  const appellant = history.find(e => action(e).op === "BondedAppeal");
  const name = current !== undefined ? cast[current].name : "";
  const recused = withdrawals.some(e => action(e).actor === current);
  const exhausted = group.reserveJurors.every(a => withdrawals.some(e => action(e).actor === a));
  const title = verdict ? name + " " + action(verdict).action.toLowerCase()
    : council ? name + (cleared ? " is reviewing for the council" : " assigned by council order")
    : exhausted ? "All reserves withdrew"
    : escalated ? recused ? "Next reserve pending" : name + " assigned from the reserve jury"
    : deadline ? "All primary jurors withdrew"
    : withdrawals.length ? withdrawals.length + " of " + group.primaryJurors.length + " primary jurors withdrew"
    : "Primary jury";
  const status = !live && !paid ? "Review stopped" : paid ? "Settled" : verdict ? "Awaiting settlement"
    : council ? cleared ? "No conflict declared" : "Disclosure pending"
    : escalated ? councilSeconds ? "Council eligible in " + councilSeconds + "s" : "Council eligible · Awaiting assignment"
    : deadline ? seconds ? "Reserve eligible in " + seconds + "s" : "Reserve eligible · Awaiting assignment"
    : current !== undefined && !recused ? "Disclosure pending" : "Assignment pending";
  const Icon = verdict ? CheckCircle2 : council ? Landmark : deadline ? Clock3 : UsersRound;
  const phase = verdict ? "decided" : council ? "council" : deadline ? "waiting" : "review";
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
          council?.timedOutJuror === account ? "Timed out" :
          active ? verdict ? "Ruled" : cleared ? "Reviewing" : escalated && !council ? "Awaiting reply" : "Assigned" :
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
        : exhausted ? "Both reserves declared conflicts." : "If no reserve rules in time, an outside delegate can take the case."}
        {council?.councilAssignedAt ? " Referred at " + clock(council.councilAssignedAt) + "." : " Funds stay locked."}</p>
      {list(group.councilJurors, group.councilHome + " · Outside " + group.name)}
    </div>}
    {!!withdrawals.length && <details className="trial-receipt">
      <summary>Why jurors withdrew ({withdrawals.length})</summary>
      {withdrawals.map(e => <div key={e.step}><b>{cast[action(e).actor].name}</b> · {action(e).detail}</div>)}
    </details>}
  </section>;
}
