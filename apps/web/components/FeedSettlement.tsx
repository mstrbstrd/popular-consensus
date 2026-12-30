import { JuryTimeline, useSecondsLeft } from "./JuryTimeline";
import { ArrowRight, ArrowUpRight, CheckCircle2, Download, LockKeyhole, ShieldCheck, Sprout, Wallet } from "lucide-react";
import { appealWindowSeconds, arbitrationDelaySeconds, arbitrationWindowSeconds, cases, cast, councilEscalationSeconds, openingPc, reserveEscalationSeconds, resubmissionDays, resubmissionDelaySeconds, reviewGroups, type CaseStep } from "../src/feed-cast";
import { balances } from "../src/civic-feed";
import { liveProfileBadges } from "../src/live-profile-badges";
import { campaigns, challengeHours, releaseDays, type FundingEvent } from "../src/feed-funding";
import { topics } from "../src/fictional-feed";
import type { DeliveryEvent, DeviceEvent } from "../src/feed-delivery";
import type { CivicEvent } from "../src/feed-types";
import "./feed-settlement.css";

type View = { events: CivicEvent[]; show: (account: number) => void; choose: (caseId: number) => void };
const step = (e: CivicEvent) => cases[e.caseId].steps[e.step];
const short = (hash: string) => hash.slice(0, 8) + "…" + hash.slice(-6);
const format = (pc: number) => pc.toLocaleString("en-US") + " PC";
const groupOf = (e: CivicEvent) => step(e).group ?? cases[e.caseId].group;

export function Receipt({ event, events }: { event: CivicEvent; events: CivicEvent[] }) {
  const directory = events[0]?.directory;
  const { wallet, evidence } = event;
  if (!directory || (!wallet.tx && !evidence)) return null;
  const group = reviewGroups.findIndex(g => g.name === groupOf(event));
  const signer = wallet.signer;
  const prev = events[events.indexOf(event) - 1]?.wallet;
  return <details className="trial-receipt">
    <summary>
      <CheckCircle2 size={14} aria-hidden />
      {wallet.tx ? "Confirmed · Block " + wallet.block + " · " + cast[signer!].name : "Review record"}
    </summary>
    {wallet.tx && signer !== undefined && <>
      <div>Transaction <code>{wallet.tx}</code></div>
      <div>Signer · {cast[signer].name} <code>{directory.addresses[signer]}</code></div>
      <div>Escrow · {groupOf(event)} <code>{directory.escrowAddresses[group]}</code></div>
      {prev && <div>{prev.held === wallet.held && <p>{step(event).action} · No funds moved</p>}
        {wallet.balances.map((pc, i) => pc !== prev.balances[i] &&
        <p key={i}>{cast[i].name} · {prev.balances[i]} → {format(pc)}</p>)}
        {prev.held !== wallet.held && <p>Held in escrow · {prev.held} → {format(wallet.held)}</p>}
        {prev.treasury !== wallet.treasury && <p>Treasury · {prev.treasury} → {format(wallet.treasury)}</p>}
      </div>}
    </>}
    {event.panelSelections?.map((hash, i) => <div key={hash}>
      {cast[reviewGroups[group].councilJurors[i]].name} · Appointment <code>{hash}</code>
    </div>)}
    {event.councilBallot && <div>Ballot · {event.councilBallot.ruling} <code>{event.councilBallot.hash}</code></div>}
    {evidence && !event.panelSelections && event.councilBallot?.hash !== evidence && <div>Review artifact <code>{evidence}</code></div>}
  </details>;
}

function saveRecord(events: CivicEvent[], status: string, funding: FundingEvent[], delivery: DeliveryEvent[], devices: DeviceEvent[], counts?: number[][]) {
  const directory = events[0].directory!;
  const record = {
    scope: "Local simulation on a disposable test chain.",
    status, unit: "PC", initialPerPerson: openingPc, chainId: directory.chainId, token: directory.tokenAddress,
    treasury: directory.treasuryAddress,
    escrows: reviewGroups.map((g, i) => ({ name: g.name, address: directory.escrowAddresses[i],
      primaryJurors: g.primaryJurors, reserveJurors: g.reserveJurors, councilHome: g.councilHome, councilJurors: g.councilJurors,
      arbitrationHome: g.arbitrationHome, arbitrator: g.arbitrator })),
    appealWindowSeconds, reserveEscalationSeconds, councilEscalationSeconds, arbitrationDelaySeconds, arbitrationWindowSeconds,
    resubmissionDays, resubmissionDelaySeconds,
    devices: devices.map(({ stage, ts }) => ({ stage, time: new Date(ts).toISOString() })),
    delivery: delivery.map(({ stage, ts }) => ({ stage, time: new Date(ts).toISOString() })),
    crowdfunding: {
      scope: "Separate local demo ledger. Public campaign totals only.",
      clock: "Each time field records when the demo observed an update. Funding deadlines use simulated UTC.",
      goals: campaigns.map(({ topic, goalPc, purpose, requirePassingVote }) => ({
        question: topics[topic].title, goalPc, purpose, requirePassingVote,
        ...(requirePassingVote && { simulatedTime: true, challengeWindowHours: challengeHours, releaseAfterDays: releaseDays }),
        finalTally: counts?.[topic] && { support: counts[topic][0], oppose: counts[topic][1], abstain: counts[topic][2] },
        history: funding.filter(e => e.topic === topic)
          .map(e => ({ time: new Date(e.ts).toISOString(), status: e.status, backers: e.backers,
            committedPc: e.committedPc, collectedPc: e.collectedPc, resultArtifactHash: e.resultArtifactHash,
            hour: e.hour, earlyBlocked: e.earlyBlocked,
            publishedAt: e.publishedAt !== undefined ? new Date(e.publishedAt).toISOString() : undefined,
            challengeEndsAt: e.challengeEndsAt !== undefined ? new Date(e.challengeEndsAt).toISOString() : undefined,
            challengeEvidenceHash: e.challengeEvidenceHash, challengeResolutionHash: e.challengeResolutionHash,
            decidedAt: e.decidedAt !== undefined ? new Date(e.decidedAt).toISOString() : undefined,
            day: e.day, closedAt: e.closedAt !== undefined ? new Date(e.closedAt).toISOString() : undefined,
            releaseAt: e.releaseAt !== undefined ? new Date(e.releaseAt).toISOString() : undefined,
            ...(e.releasedAt !== undefined && { releasedAt: new Date(e.releasedAt).toISOString(), releasedPc: e.committedPc }),
            lateResultArtifactHash: e.lateResultArtifactHash }))
      }))
    },
    actors: cast.map((person, i) => ({ name: person.name, role: person.role, address: directory.addresses[i],
      badges: liveProfileBadges(events, i) })),
    events: events.map(e => ({
      time: new Date(e.ts).toISOString(), group: groupOf(e), question: cases[e.caseId].title,
      appealClosesAt: e.appealClosesAt && new Date(e.appealClosesAt).toISOString(),
      filedAt: e.filedAt && new Date(e.filedAt).toISOString(),
      arbitrationAt: e.arbitrationAt && new Date(e.arbitrationAt).toISOString(),
      refundAt: e.refundAt && new Date(e.refundAt).toISOString(),
      arbitratorAssignedAt: e.arbitratorAssignedAt && new Date(e.arbitratorAssignedAt).toISOString(),
      decidedAt: e.decidedAt && new Date(e.decidedAt).toISOString(),
      assignedJuror: e.panelSelections ? undefined : step(e).juror,
      panelAssignments: e.panelSelections?.map((hash, i) => ({
        delegate: reviewGroups.find(g => g.name === groupOf(e))!.councilJurors[i], selectionHash: hash
      })),
      councilBallot: e.councilBallot,
      escalatesAt: e.escalatesAt && new Date(e.escalatesAt).toISOString(),
      escalatedAt: e.escalatedAt && new Date(e.escalatedAt).toISOString(),
      councilAt: e.councilAt && new Date(e.councilAt).toISOString(),
      councilAssignedAt: e.councilAssignedAt && new Date(e.councilAssignedAt).toISOString(),
      timedOutJuror: e.timedOutJuror,
      settledAt: e.settledAt && new Date(e.settledAt).toISOString(),
      resubmission: e.resubmission && {
        expiryHash: e.resubmission.expiryHash, eligibleAt: new Date(e.resubmission.eligibleAt).toISOString(),
        attemptedAt: e.resubmission.attemptedAt && new Date(e.resubmission.attemptedAt).toISOString(),
        earlyBlocked: !!e.resubmission.attemptedAt, submissionHash: e.resubmission.submissionHash,
        submittedAt: e.resubmission.submittedAt && new Date(e.resubmission.submittedAt).toISOString(),
        queueCheckedAt: e.resubmission.queueCheckedAt && new Date(e.resubmission.queueCheckedAt).toISOString(),
        ...(e.resubmission.submittedAt && { revisedTitle: cases[e.caseId].revisedTitle, status: "Pending" })
      },
      actor: cast[step(e).actor].name, action: step(e).op, details: step(e).detail,
      artifact: e.evidence, ...e.wallet, reputation: e.reputation, questionBonds: e.bonds
    }))
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "local-pc-" + directory.chainId + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Wallets({ events, show, choose, status, funding, delivery, devices, counts }: View & { devices: DeviceEvent[]; delivery: DeliveryEvent[]; status: string; funding: FundingEvent[]; counts?: number[][] }) {
  const directory = events[0]?.directory;
  const wallet = events.at(-1)?.wallet;
  if (!wallet || !directory) return <p>Wallet balances appear after the local funding check.</p>;
  const transactions = events.filter(e => e.wallet.tx).reverse();
  const last = transactions[0];
  const total = wallet.balances.reduce((sum, n) => sum + n, 0);
  const active = Array.from(new Set(events.flatMap(e => e.bonds.map(b => b.account))));
  const indexes = [...active, ...cast.map((_, i) => i).filter(i => !active.includes(i))];
  return <>
    <div className="trial-title">
      <h2>Funded test wallets</h2>
      <button type="button" onClick={() => saveRecord(events, status, funding, delivery, devices, counts)}><Download size={15} /> Save record</button>
    </div>
    <div className="trial-funding">
      <b><Wallet size={17} />{format(total)} in wallets</b>
      <span>{format(wallet.held)} in escrow</span>
      <span>{format(wallet.treasury)} in treasury</span>
      <strong><CheckCircle2 size={14} /> {format(openingPc * cast.length)} accounted for</strong>
    </div>
    <p className="civic-note">Each person starts with {openingPc} PC on a fresh local chain. Only test tokens move. Balances below reflect confirmed transactions.</p>
    {last && <div className="trial-recent" key={last.wallet.tx}>
      <small>Latest transaction · {transactions.length} confirmed</small>
      <button type="button" className="civic-link" onClick={() => choose(last.caseId)}>
        {step(last).action} · {cases[last.caseId].title}<ArrowUpRight size={14} />
      </button>
      <Receipt event={last} events={events} />
    </div>}
    <div className="trial-wallets" aria-label="Wallet balances">
      <div className="trial-column"><span>Participant</span><span>Address</span><span>Change</span><span>Balance</span></div>
      {indexes.map(i => {
        const pc = wallet.balances[i], delta = pc - openingPc;
        return <button type="button" key={i} onClick={() => show(i)}>
          <span>{cast[i].name}</span>
          <code>{short(directory.addresses[i])}</code>
          <span data-sign={Math.sign(delta)}>{delta > 0 ? "+" : ""}{delta}</span>
          <b>{format(pc)}</b>
        </button>;
      })}
    </div>
    <details className="trial-receipt">
      <summary>Local contracts and transaction history</summary>
      <p>Local chain {directory.chainId} · The addresses and transaction references remain visible after cleanup.</p>
      <div>PC token <code>{directory.tokenAddress}</code></div>
      <div>Treasury <code>{directory.treasuryAddress}</code></div>
      {reviewGroups.map((g, i) => <div key={g.name}>{g.name} <code>{directory.escrowAddresses[i]}</code></div>)}
      {transactions.map(event => <div key={event.wallet.tx}>
        <b>{groupOf(event)} · {step(event).action}</b>
        <Receipt event={event} events={events} />
      </div>)}
    </details>
  </>;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB");

function appealRecord(events: CivicEvent[], caseId: number) {
  const history = events.filter(e => e.caseId === caseId);
  const find = (op: CaseStep["op"]) => history.find(e => step(e).op === op);
  return {
    history, current: history.at(-1)!, original: history.find(e => e.appealClosesAt),
    filed: find("BondedAppeal"), assigned: find("SelectJuror"), clear: find("ClearConflict"),
    assignedFinal: find("Arbitrate"), refund: find("Refund"),
    verdict: find("Upheld") ?? find("Overturned") ?? find("ArbitratorUpheld") ?? find("ArbitratorOverturned"),
    settled: find("Settle") ?? find("Refund")
  };
}

export function EscrowStatus({ events, caseId, live }: { events: CivicEvent[]; caseId: number; live: boolean }) {
  const { original, current, verdict, settled, filed, refund } = appealRecord(events, caseId);
  const deadline = original?.appealClosesAt;
  const left = useSecondsLeft(deadline, live && !settled);
  if (!deadline) return null;
  const pending = filed && !verdict;
  const { held } = balances(current.bonds);
  const recipient = settled?.bonds.find(b => b.reward);
  const status = refund ? "No decision · No fees or rewards" : !live ? "Run stopped before settlement" : left ?
    (verdict ? "Verdict recorded" : pending ? "Appeal pending" : "Appeal window open") + " · " + left + "s left" :
    pending ? "Window closed · Awaiting verdict" : "Window closed · Awaiting settlement";
  return <div className="trial-hold" data-paid={!!settled}>
    {settled ? <CheckCircle2 size={18} /> : <LockKeyhole size={17} />}
    <div>
      <b>{refund ? "155 PC refunded at " + clock(refund.settledAt!) : settled ? "Settled at " + clock(settled.settledAt!) : held + " PC held in escrow"}</b>
      <span>{settled && recipient ? cast[recipient.account].name + " +" + recipient.reward + " PC reward" : status}</span>
      <small>Appeal deadline · {clock(deadline)}
        {settled ? held ? " · " + held + " PC held until voting opens" : " · Escrow cleared" :
          pending ? " · Funds locked until settlement or automatic refund" : " · No payouts yet"}</small>
    </div>
  </div>;
}

function FinalCase({ caseId, events, live, choose }: Pick<View, "events" | "choose"> & { caseId: number; live: boolean }) {
  const { history, current, filed, assignedFinal, verdict, refund, settled } = appealRecord(events, caseId);
  const waiting = useSecondsLeft(filed?.arbitrationAt, live && !assignedFinal && !settled);
  const remaining = useSecondsLeft(filed?.refundAt, live && !verdict && !settled);
  if (!filed?.arbitrationAt || !filed.refundAt) return null;
  const plan = cases[caseId];
  const final = assignedFinal && step(assignedFinal);
  const clear = final && history.find(e => step(e).op === "ClearConflict" && step(e).actor === final.actor);
  const council = history.filter(e => e.councilBallot).at(-1)?.councilBallot;
  const snapshot = balances(current.bonds);
  const lead = refund ? "Automatic refund" : verdict ? step(verdict).op === "ArbitratorUpheld" ? "Ruling upheld" : "Ruling overturned" :
    !live ? "Trial stopped" : !remaining ? "Confirming refund" : waiting && !assignedFinal ?
      "Arbitration in " + waiting + "s" : "Decision due in " + remaining + "s";
  const cause = council ? "Council split " + council.upheld + "–" + council.overturned :
    assignedFinal ? "Primary did not respond" : "Waiting for the jury";
  const detail = refund ? "No decision. All three deposits returned without fees or rewards." :
    verdict ? step(verdict).detail : !remaining && live ? "The decision period ended. Checking the final receipt." : final ? cast[final.actor].name + (clear ? " cleared the conflict check. Awaiting a ruling." : " accepted the case. Checking conflicts.") :
    council ? "The third delegate can still break the tie until handoff." : "A missing reviewer cannot extend the deadline.";
  return <section className="final-case" data-state={refund ? "refunded" : settled ? "settled" : "waiting"} aria-label={plan.arbitrationLabel}>
    <div className="final-heading"><span>{plan.group}</span><span>{cause}</span></div>
    <button type="button" className="civic-link" onClick={() => choose(caseId)}>{plan.arbitrationLabel}<ArrowUpRight size={16} /></button>
    <strong role="status">{lead}</strong>
    <progress aria-label="Time used in final arbitration" max={arbitrationWindowSeconds}
      value={refund ? arbitrationWindowSeconds : verdict?.decidedAt ? (verdict.decidedAt - filed.arbitrationAt) / 1000 :
        !live ? 0 : Math.max(0, arbitrationWindowSeconds - remaining)} />
    <div className="final-times"><span>Handoff {clock(filed.arbitrationAt)}</span><span>Deadline {clock(filed.refundAt)}</span></div>
    <p>{verdict && <b>{cast[step(verdict).actor].name} · {clock(verdict.decidedAt!)}<br /></b>}{detail}</p>
    <div className="final-transfer">
      <b>{settled ? refund ? snapshot.refunded + " PC refunded" : "Settled · " + snapshot.held + " PC held" :
        snapshot.held + " PC held in escrow"}</b>
      {settled ? <>
        {[...new Set(current.bonds.map(b => b.account))].map(a => {
          const amount = balances(current.bonds.filter(b => b.account === a));
          return <div key={a}><span>{cast[a].name}</span><b>{amount.refunded + amount.reward} PC</b></div>;
        })}
        <div><span>Treasury</span><b>{snapshot.treasury} PC</b></div>
        <Receipt event={settled} events={events} />
      </> : <span>{verdict ? "Verdict recorded. Waiting for settlement." : "No decision in time returns every deposit."}</span>}
    </div>
  </section>;
}

function FinalReview({ events, choose, live }: Pick<View, "events" | "choose"> & { live: boolean }) {
  const filings = events.filter(e => e.filedAt && cases[e.caseId].arbitrationLabel);
  if (!filings.length) return null;
  return <section className="final-review" aria-label="Final arbitration">
    <h2>Final arbitration</h2>
    <p className="civic-note">The Mediation Guild reviews cases still open {arbitrationDelaySeconds}s after filing. Its independent arbitrator has {arbitrationWindowSeconds}s to rule. Ordinary appeals allow 72 hours, then 24 hours.</p>
    <div className="final-compare">
      {filings.map(f => <FinalCase key={f.caseId} caseId={f.caseId} {...{ events, choose, live }} />)}
    </div>
  </section>;
}

export function Resubmission({ events, live }: { events: CivicEvent[]; live: boolean }) {
  const current = events.filter(e => e.resubmission).at(-1);
  const record = current?.resubmission;
  const left = useSecondsLeft(record?.eligibleAt, live && !record?.submittedAt);
  if (!current || !record) return null;
  const item = cases[current.caseId];
  const history = events.filter(e => e.caseId === current.caseId);
  const refund = history.find(e => step(e).op === "Refund")!;
  const author = cast[item.steps[0].actor].name;
  const draft = history.find(e => step(e).op === "Resubmit");
  const day = (instant: number) => Math.min(resubmissionDays, Math.max(0,
    Math.floor((instant - refund.settledAt!) / (resubmissionDelaySeconds * 1000 / resubmissionDays))));
  const blockedDay = record.attemptedAt ? day(record.attemptedAt) : undefined;
  const elapsed = draft ? resubmissionDays : live ? day(record.eligibleAt - left * 1000) : day(current.ts);
  const state = record.queueCheckedAt ? "Pending moderator review" : draft ? "Submitted for review" :
    !live ? "Trial stopped" : !left ? "Checking submission" : record.attemptedAt ? "Too early" : "Waiting period";
  const refunded = balances(refund.bonds).refunded;
  return <section className="trial-resubmission" aria-label="Question resubmission" data-pending={!!draft}>
    <div className="renewal-title">
      <h2><Sprout size={21} aria-hidden /> Question resubmission</h2>
      <strong role="status">{state}</strong>
    </div>
    <div className="renewal-clock">
      <div><b>Day {elapsed} of {resubmissionDays}</b>
        <span>{!draft && left && live ? left + "s left · " : ""}{resubmissionDelaySeconds / resubmissionDays}s per simulated day</span>
      </div>
      <div aria-hidden="true">{Array.from({ length: resubmissionDays }, (_, i) => <i key={i} data-elapsed={i < elapsed} />)}</div>
    </div>
    <div className="renewal-question">
      <small>{item.group} · {author} · {draft ? "Revised question" : "Expired question"}</small>
      <h3>{draft ? item.revisedTitle : item.title}</h3>
      <p>{draft ? step(draft).detail : "Only the author can resubmit after seven days. The original case stays closed."}</p>
    </div>
    <div className="renewal-log">
      <span>Day 0</span><p>The appeal expired. All {refunded} PC returned.</p>
      {blockedDay !== undefined && <><span>Day {blockedDay}</span><p><b>Too early.</b> The server blocked {author}’s first attempt.</p></>}
      {draft && <><span>Day {resubmissionDays}</span><p><b>{author}</b> resubmitted. No new bond or votes.</p></>}
    </div>
    {record.queueCheckedAt && <p className="renewal-queue">
      <ShieldCheck size={17} aria-hidden /><span><b>{cast[step(current).actor].name}</b> checked the revised draft against the original dispute. A new decision is required.</span>
    </p>}
    <details className="trial-receipt">
      <summary>Original dispute · {refunded} PC refunded</summary>
      <p><b>{item.title}</b></p>
      {history.filter(e => ["Challenge", "Sustained", "BondedAppeal", "Refund"].includes(step(e).op)).map(e => <div key={e.step}>
        <b>{cast[step(e).actor].name} · {step(e).action}</b>
        <p>{step(e).detail}</p>
      </div>)}
      <div>Expiry receipt <code>{record.expiryHash}</code></div>
      {record.submissionHash && <div>New submission <code>{record.submissionHash}</code></div>}
      <Receipt event={refund} events={events} />
    </details>
  </section>;
}

export function Appeals({ events, show, choose, live, highlight, arbitrationFirst }: View & {
  live: boolean; highlight?: number; arbitrationFirst: boolean
}) {
  const rank = (e: CivicEvent) => e.caseId === highlight ? 0 : events.some(x => x.caseId === e.caseId && step(x).op === "BondedAppeal") ? 1 : 2;
  const rulings = events.filter(e => e.appealClosesAt).sort((a, b) => rank(a) - rank(b));
  return <>
    {highlight === undefined && <>
      {!arbitrationFirst && <Resubmission events={events} live={live} />}
      <FinalReview {...{ events, choose, live }} />
      {arbitrationFirst && <Resubmission events={events} live={live} />}
    </>}
    <h2>Appeals and escrow</h2>
    <p className="civic-note">Appeals open for {appealWindowSeconds}s. After {councilEscalationSeconds}s without a reserve ruling, three outside delegates can hear the case. Two matching votes decide it before the arbitration deadline.</p>
    {!rulings.length && <div className="trial-recent">
      <b>Waiting for the first registry ruling</b>
      <p>Watch the water station and costume swap appeals about a minute in. One group runs out of reserves. The other gets no reply.</p>
    </div>}
    {rulings.map(original => {
      const { caseId } = original;
      const { history, current, filed, assigned, clear, verdict, settled, refund } = appealRecord(events, caseId);
      const won = verdict && ["Overturned", "ArbitratorOverturned"].includes(step(verdict).op);
      const group = reviewGroups.find(g => g.name === groupOf(original))!;
      const reviewer = verdict ? step(verdict).actor : group.primaryJurors[0];
      const actor = step(original).actor;
      const bond = current.bonds.find(b => b.type === "Appeal");
      const stage = verdict ?? refund ?? (settled && !filed ? undefined : current);
      return <article className="trial-appeal" key={caseId}>
        <div className="civic-heading"><span>{groupOf(original)}</span>
          <b data-op={stage && step(stage).op}>{stage ? step(stage).stage : "No appeal filed"}</b></div>
        <button type="button" className="civic-link" onClick={() => choose(caseId)}>
          {cases[caseId].title}<ArrowUpRight size={15} />
        </button>
        <EscrowStatus events={events} caseId={caseId} live={live} />
        {filed && bond ? <>
          {group.reserveJurors.length > 0 ?
            <JuryTimeline {...{ events, caseId, live, show }} /> :
            <div className="trial-jurors">
            <button type="button" onClick={() => show(actor)}><small>First ruling</small>{cast[actor].name}</button>
            <ArrowRight size={16} aria-hidden />
            <button type="button" onClick={() => show(reviewer)}><small>{assigned ? "Assigned juror" : "Standing juror"}</small>{cast[reviewer].name}</button>
            <span><ShieldCheck size={16} />{clear ? "No conflict declared" : assigned ? "Disclosure pending" : "Assignment pending"}</span>
          </div>}
          <p><b>{cast[bond.account].name} appealed</b> · {step(filed).detail}</p>
          {verdict?.councilBallot ? <p><b>Majority decision</b> · {won ? "Overturned" : "Upheld"} at {clock(verdict.ts)} · {cast[step(verdict).actor].name} cast the deciding vote.</p> :
          verdict && <p><b>{cast[reviewer].name} {won ? "overturned" : "upheld"}</b> at {clock(verdict.ts)} · {step(verdict).detail}</p>}
          <p className="trial-result">Appeal bond · {bond.amount} PC {bond.refunded ? "returned to " + cast[bond.account].name :
            bond.slashed ? "sent to treasury" : "held for review"}</p>
        </> : <p>{cast[actor].name} {step(original).action.toLowerCase()}. {step(original).detail}</p>}
        <details className="trial-receipt">
          <summary>Review history and receipts</summary>
          {history.slice(history.indexOf(original)).map(e => <div key={e.step}>
            <b>{clock(e.ts)} · {cast[step(e).actor].name} · {step(e).action}</b>
            <p>{step(e).detail}</p>
            <Receipt event={e} events={events} />
          </div>)}
        </details>
      </article>;
    })}
  </>;
}
