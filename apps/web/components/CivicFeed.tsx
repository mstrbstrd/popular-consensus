"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, Coins, History, LockKeyhole, PiggyBank, Radio, Scale, ShieldCheck, UsersRound, Wallet } from "lucide-react";
import { cases, cast, reviewGroups, reviewTerms as terms } from "../src/feed-cast";
import { balances, changes, ledger, previousBonds, reviewSteps } from "../src/civic-feed";
import type { CivicEvent, FeedRun } from "../src/feed-types";
import "./civic-feed.css";
import { BadgePreview, ProfileBadges } from "./ProfileBadges";
import { liveProfileBadges } from "../src/live-profile-badges";
import { Appeals, EscrowStatus, Receipt, Resubmission, Wallets } from "./FeedSettlement";
import { campaigns, challengeTopic, releaseDays, releaseTopic, type FundingEvent } from "../src/feed-funding";
import { FeedFunding, reviewCue } from "./FeedFunding";
import { FeedDelivery, FeedDevices } from "./FeedDelivery";
import { JuryTimeline } from "./JuryTimeline";

type Book = ReturnType<typeof ledger>;
type Select = (index: number) => void;
const signed = (n: number) => n > 0 ? "+" + n : String(n);

export function CastFace({ account }: { account: number }) {
  return <span className={"feed-face tone-" + account % 7} aria-hidden>
    {cast[account].name.split(" ").map(word => word[0]).join("")}
  </span>;
}

function Name({ account, show }: { account: number; show: Select }) {
  return <button type="button" className="civic-name" onClick={() => show(account)}>
    {cast[account].name}<ArrowUpRight size={13} aria-hidden />
  </button>;
}

function Movement({ events, event }: { events: CivicEvent[]; event: CivicEvent }) {
  const delta = changes(events, event);
  const previous = previousBonds(events, event);
  const { op } = cases[event.caseId].steps[event.step];
  const notes: string[] = [];
  if (op === "Appeal") notes.push("Editorial appeal · No bond");
  for (const field of ["posted", "refunded", "slashed", "reward", "treasury"] as const) {
    const value = delta[field];
    if (!value) continue;
    if (field === "treasury") {
      notes.push(value + " PC to treasury");
      continue;
    }
    const key = field === "posted" ? "amount" : field;
    const movements = new Map<number, number>();
    for (const bond of event.bonds) {
      const change = bond[key] - (previous.find(old => old.type === bond.type)?.[key] ?? 0);
      if (change > 0) movements.set(bond.account, (movements.get(bond.account) ?? 0) + change);
    }
    for (const [account, amount] of movements) {
      notes.push(cast[account].name + (field === "reward" ? " +" : " · ") + amount + " PC " + field);
    }
  }
  delta.points.forEach((value, i) => {
    if (value) notes.push(cast[i].name + " +" + value + " reputation");
  });
  return notes.length ? <div className="civic-delta">{notes.map(note => <span key={note}>{note}</span>)}</div> : null;
}

function Action({ event, events, show }: { event: CivicEvent; events: CivicEvent[]; show: Select }) {
  const item = cases[event.caseId], step = item.steps[event.step];
  const date = new Date(event.ts);
  return <div className="civic-action">
    <CastFace account={step.actor} />
    <div>
      <div className="civic-byline">
        <Name account={step.actor} show={show} />
        <span>{cast[step.actor].role}</span>
        <time dateTime={date.toISOString()}>{date.toLocaleTimeString("en-GB")}</time>
      </div>
      <strong>{step.action}</strong>
      {item.steps.some(s => s.group) && <small> · {step.group ?? item.group}</small>}
      <p>{step.detail}</p>
      <Movement events={events} event={event} />
      {event.appealClosesAt && <p className="civic-note">No payout at the first ruling. Appeals close at {new Date(event.appealClosesAt).toLocaleTimeString("en-GB")}.</p>}
      <Receipt event={event} events={events} />
    </div>
  </div>;
}

function Reviews({ events, book, selected, choose, show, live, appeals }: {
  events: CivicEvent[]; book: Book; selected: number | null;
  choose: (id: number | null) => void; show: Select; live: boolean; appeals: (id?: number) => void;
}) {
  const current = selected === null ? events.at(-1) : book.latest.get(selected);
  if (!current) return <p>{live ? "Funding local test wallets and appointing appeal jurors…" : "No review actions recorded."}</p>;
  const item = cases[current.caseId], step = item.steps[current.step];
  const group = step.group ?? item.group;
  const history = events.filter(e => e.caseId === current.caseId && e !== current).reverse();
  const fixed = selected !== null;
  const recused = [...new Set(events.filter(e => ["WithdrawJuror", "Arbitrate"].includes(cases[e.caseId].steps[e.step].op) &&
    (!fixed || e.caseId === selected)).map(e => e.caseId))];
  return <>
    {recused.filter(id => fixed || !book.latest.get(id)?.bonds.every(b => b.slashed || b.refunded)).map(id => <JuryTimeline key={id} events={events} caseId={id} live={live} show={show} openAppeal={() => appeals(id)} />)}
    <div className="civic-picker">
      <select aria-label="Follow a question" value={selected ?? ""} onChange={e => choose(e.target.value === "" ? null : Number(e.target.value))}>
        <option value="">{live ? "Follow live reviews" : "Latest review"}</option>
        {Array.from(book.latest, ([id, event]) =>
          <option value={id} key={id}>{event.resubmission?.submittedAt ? cases[id].revisedTitle : cases[id].title} · {cases[id].steps[event.step].stage}</option>)}
      </select>
      {fixed && <button type="button" onClick={() => choose(null)}><Radio size={15} />{live ? "Follow live" : "Latest"}</button>}
    </div>
    {current.resubmission && !fixed ? <Resubmission events={events} live={live} /> :
    <div className="civic-story" aria-live="polite" aria-atomic="true">
      <div className="civic-heading">
        <span>{group}</span>
        <b data-op={step.op}>{step.stage}</b>
      </div>
      <h2>{current.resubmission?.submittedAt ? item.revisedTitle : item.title}</h2>
      <Action key={step.at} event={current} events={events} show={show} />
    </div>}
    {(!current.resubmission || fixed) && <EscrowStatus events={events} caseId={current.caseId} live={live} />}
    {!recused.length && events.some(e => e.appealClosesAt) && <button type="button" className="civic-track" onClick={() => appeals()}>
      <Scale size={15} /> Compare appeal windows and payouts
    </button>}
    {!fixed ? <button type="button" className="civic-track" onClick={() => choose(current.caseId)}>
      <History size={15} /> Follow this question · {current.step + 1} {current.step ? "actions" : "action"}
    </button> : <div className="civic-history">
      <p><b>{group} rule</b> · {reviewGroups.find(g => g.name === group)?.rule}</p>
      {history.map(event => <Action key={event.step} event={event} events={events} show={show} />)}
    </div>}
  </>;
}

function Registry({ book, show, choose }: { book: Book; show: Select; choose: Select }) {
  const { totals } = book;
  return <div className="civic-book">
    <h2>Token-curated registry (TCR)</h2>
    <p>These groups require {terms.proposalBondPc} PC to publish, {terms.challengeBondPc} to challenge and {terms.appealBondPc} to appeal a registry ruling. Editorial appeals are free.</p>
    <p><b>{totals.posted} PC posted</b> · {totals.refunded} returned · {totals.slashed} slashed · {totals.held} held</p>
    {Array.from(book.latest, ([id, event]) => event.bonds.length > 0 && <div key={id} className="civic-position">
      <button type="button" className="civic-link" onClick={() => choose(id)}>{cases[id].title} <ArrowUpRight size={14} /></button>
      {event.bonds.map(bond => {
        const { held, net } = balances([bond]);
        return <div key={bond.type} className="civic-bond">
          <div><Name account={bond.account} show={show} /> <small>{bond.type} · {bond.amount} PC</small></div>
          <span>{held ? held + " held" : bond.slashed ? bond.slashed + " slashed" : bond.refunded + " returned"}
            {bond.reward > 0 && " · " + bond.reward + " reward"}
            {bond.treasury > 0 && " · " + bond.treasury + " fee"}</span>
          <b data-positive={net > 0}>{signed(net)} PC net</b>
        </div>;
      })}
    </div>)}
    {!book.bonds.length && <p>The first bond appears when a moderator approves a question.</p>}
    <p className="civic-note">Net change is refunds plus rewards minus posted bonds. The Wallets tab shows the corresponding transfers on the local test chain.</p>
  </div>;
}

function People({ book, events, account, show, choose }: {
  book: Book; events: CivicEvent[]; account: number | null;
  show: (account: number | null) => void; choose: Select;
}) {
  const note = <p className="civic-note">At settlement a winning challenge earns {terms.successfulChallengeReputation} points and a successful appeal earns {terms.acceptedAmendmentReputation}. Jurors earn {terms.jurorRewardWeight} for each ruling or poll opening. Badges and points never increase voting weight.</p>;
  const wallet = events.at(-1)?.wallet;
  if (account === null) return <>
    <h2>People in review</h2>
    {note}
    <div className="civic-cast">
      {cast.map((person, i) => <button type="button" key={i} onClick={() => show(i)}>
        <CastFace account={i} />
        <span>{person.name}<small>{person.role}{wallet && " · " + wallet.balances[i] + " PC"}</small>
          <BadgePreview badges={liveProfileBadges(events, i)} /></span>
        <b>{book.reputation[i] ?? 0} pts</b>
      </button>)}
    </div>
  </>;
  const person = cast[account];
  const position = balances(book.bonds.filter(b => b.account === account));
  const activity = events.filter(e => {
    const action = cases[e.caseId].steps[e.step];
    return action.actor === account || changes(events, e).points[account] ||
      ((action.op === "Settle" || action.op === "Refund") && e.bonds.some(b => b.account === account));
  }).reverse();
  return <div className="civic-profile">
    <button type="button" className="civic-track" onClick={() => show(null)}><ArrowLeft size={15} /> All people</button>
    <div className="civic-identity"><CastFace account={account} /><h2>{person.name}</h2><span>{person.role}</span></div>
    <p>{person.bio}</p>
    <ProfileBadges badges={liveProfileBadges(events, account)} />
    <div className="civic-person-stats">
      <b>{book.reputation[account] ?? 0} reputation points</b>
      {wallet && <b>{wallet.balances[account]} PC available</b>}
      <b>{signed(position.net)} PC net change</b>
      <b>{position.held} PC held</b>
    </div>
    {position.posted > 0 && <p>{position.posted} PC posted · {position.refunded} returned · {position.slashed} slashed · {position.reward} in rewards</p>}
    {events[0]?.directory && <small>Test wallet · <code>{events[0].directory.addresses[account]}</code></small>}
    {note}
    {activity.map(e => {
      const item = cases[e.caseId], action = item.steps[e.step], points = changes(events, e).points[account];
      const wonAppeal = e.bonds.some(b => b.account === account && b.type === "Appeal" && b.refunded > 0);
      return <button type="button" className="civic-link" key={action.at} onClick={() => choose(e.caseId)}>
        <span>{action.actor === account ? action.action : action.op === "Refund" ? "Deposits refunded" : !points ? "Bonds settled" : wonAppeal ? "Won an appeal" : "Won a challenge"}{points > 0 && " · +" + points + " points"}
          <small>{e.resubmission?.submittedAt ? item.revisedTitle : item.title}</small></span><ArrowUpRight size={15} />
      </button>;
    })}
    {!activity.length && <p>No actions yet in this run.</p>}
  </div>;
}

const views = [["Moderation", ShieldCheck], ["Appeals", Scale], ["Funding", PiggyBank], ["Messages", LockKeyhole], ["Wallets", Wallet], ["PC ledger", Coins], ["People", UsersRound]] as const;

export function CivicFeed({ events, status, focus, devices = [], delivery = [], funding = [], counts }: {
  events: CivicEvent[]; devices?: FeedRun["devices"]; delivery?: FeedRun["delivery"]; funding?: FundingEvent[]; counts?: number[][]; status: FeedRun["status"]; focus: { caseId: number | "funding" | "arbitration" | "resubmission" | "messages" | "devices" } | null;
}) {
  const [deviceView, setDeviceView] = useState(true);
  const [highlight, setHighlight] = useState<number>();
  const [arbitrationFirst, setArbitrationFirst] = useState(false);
  const [tab, setTab] = useState<typeof views[number][0]>("Moderation");
  const [selected, setSelected] = useState<number | null>(null);
  const [account, setAccount] = useState<number | null>(null);
  const book = ledger(events);
  const { totals } = book;
  const live = status === "running";
  const conditional = new Map(funding.filter(e => campaigns.some(c => c.topic === e.topic && c.requirePassingVote)).map(e => [e.topic, e]));
  const reserved = [...conditional.values()].filter(e => e.status === "AwaitingVote").reduce((n, e) => n + e.committedPc, 0);
  const release = [...conditional.values()].find(e => e.status === "VoteFailed");
  const collection = [...conditional.values()].find(e => e.status === "Funded");
  const bridge = conditional.get(releaseTopic);
  const challenge = reviewCue(conditional.get(challengeTopic));
  function reveal() {
    const panel = document.getElementById("live-reviews");
    if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: "start" });
  }
  function choose(id: number | null) {
    setSelected(id);
    setTab("Moderation");
    reveal();
  }
  function show(id: number | null) {
    setAccount(id);
    setTab("People");
    reveal();
  }
  useEffect(() => {
    const review = new URLSearchParams(window.location.search).get("review");
    if (review === "arbitration" || review === "resubmission" || review === "messages" || review === "devices") {
      setDeviceView(review !== "messages");
      setArbitrationFirst(review === "arbitration");
      setTab(review === "messages" || review === "devices" ? "Messages" : "Appeals");
      if (window.location.hash === "#live-reviews") document.getElementById("live-reviews")?.scrollIntoView();
    }
  }, []);
  useEffect(() => {
    if (focus?.caseId === "arbitration" || focus?.caseId === "resubmission") {
      setArbitrationFirst(focus.caseId === "arbitration");
      setTab("Appeals");
      setHighlight(undefined);
    }
    else if (focus?.caseId === "messages" || focus?.caseId === "devices") {
      setDeviceView(focus.caseId === "devices");
      setTab("Messages");
    }
    else if (focus?.caseId === "funding") setTab("Funding");
    else if (focus) choose(focus.caseId);
  }, [focus]);
  return <section id="live-reviews" className="civic" aria-label="Live question review">
    <div className="civic-tabs">
      {views.map(([label, Icon]) =>
        <button key={label} type="button" aria-pressed={tab === label}
          onClick={() => { setTab(label); setAccount(null); setHighlight(undefined); }}>
          <Icon size={17} aria-hidden />{label}
        </button>)}
      <span>{events.length} / {reviewSteps} actions</span>
    </div>
    {tab !== "Funding" && tab !== "Messages" && <dl className="civic-metrics" aria-label="Local PC totals">
      {[["Held", totals.held], ["Refunded", totals.refunded], ["Slashed", totals.slashed],
        ["Rewards", totals.reward], ["Treasury", totals.treasury]].map(([title, value]) =>
        <div key={title}><dt>{title}</dt><dd>{value} <small>PC</small></dd></div>)}
    </dl>}
    <div className="civic-content">
      {tab === "Moderation" && (live || status === "passed") && (reserved > 0 || release || bridge?.status === "Released") &&
        <button type="button" className="civic-funding-link" onClick={() => { setTab("Funding"); reveal(); }}>
          <PiggyBank size={17} aria-hidden />
          {challenge ? <span>{challenge}</span> : bridge?.day !== undefined ?
            <span>Footbridge · Day {bridge.day} of {releaseDays} · {bridge.committedPc} PC {bridge.status === "Released" ? "released" : "reserved"}</span> :
            <span>{collection && collection.collectedPc + " PC collected · "}
              {release ? release.committedPc + " PC released after the vote" : reserved + " PC waiting for a passing vote"}</span>}
          <ArrowUpRight size={15} aria-hidden />
        </button>}
      {tab === "Moderation" && <Reviews {...{ events, book, selected, choose, show, live }}
        appeals={id => { setHighlight(id); setTab("Appeals"); reveal(); }} />}
      {tab === "Appeals" && <Appeals {...{ events, show, choose, live, highlight, arbitrationFirst }} />}
      {tab === "Funding" && <FeedFunding funding={funding} stopped={status === "cancelled" || status === "failed"} counts={counts} />}
      {tab === "Messages" && <>
        <div className="message-trials" role="group" aria-label="Message simulations">
          <button type="button" aria-pressed={deviceView} onClick={() => setDeviceView(true)}>Devices &amp; recovery</button>
          <button type="button" aria-pressed={!deviceView} onClick={() => setDeviceView(false)}>Disappearing messages</button>
        </div>
        {deviceView ? <FeedDevices events={devices} live={live} /> : <FeedDelivery events={delivery} live={live} />}
      </>}
      {tab === "Wallets" && <Wallets {...{ devices, delivery, events, show, choose, status, funding, counts }} />}
      {tab === "PC ledger" && <Registry {...{ book, show, choose }} />}
      {tab === "People" && <People {...{ book, events, account, show, choose }} />}
    </div>
  </section>;
}
