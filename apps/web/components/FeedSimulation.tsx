"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, BookOpen, Check, ChevronDown, ChevronUp, LockKeyhole, MessageCircle, Pizza, Radio, Scale, ShieldCheck, Sprout, Square, Vote, Waves, Wrench } from "lucide-react";
import { feedVoters, memberName, topics } from "../src/fictional-feed";
import { challengeHours, challengeTopic, releaseDays, releaseTopic } from "../src/feed-funding";
import { cases, cast } from "../src/feed-cast";
import { FundingProgress, reviewCue } from "./FeedFunding";
import { deliveryCopy, deviceCopy } from "./FeedDelivery";
import { CivicFeed, CastFace } from "./CivicFeed";
import type { FeedEvent, FeedRun, FeedState } from "../src/feed-types";
import "./feed-simulation.css";

const endpoint = "/api/simulations/feed";
const active = (run: FeedRun | null) => run?.status === "running" || run?.status === "stopping";

export function useFeedSimulation(onFeed: boolean, focus: boolean) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [run, setRun] = useState<FeedRun | null>(null);
  const [visible, setVisible] = useState(focus);
  const [review, setReview] = useState<{ runId: string; caseId: number | "funding" | "arbitration" | "resubmission" | "messages" | "devices" } | null>(null);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const latest = useRef<FeedRun | null>(null);
  const request = useRef<AbortController | null>(null);
  const hidden = useRef("");
  const sync = useCallback(async (method: "GET" | "POST" | "DELETE") => {
    const writing = method !== "GET";
    if (!writing && request.current) return;
    const previous = latest.current;
    if (writing) {
      request.current?.abort();
      setPending(true);
      hidden.current = "";
      setVisible(true);
    }
    const controller = new AbortController();
    request.current = controller;
    const cursor = !writing && previous ? "?" + new URLSearchParams({
      id: previous.id, from: String(previous.events.length), civicFrom: String(previous.civic?.length ?? 0)
    }) : "";
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(endpoint + cursor, {
        method, cache: "no-store", signal: controller.signal,
        ...(writing && {
          headers: { "Content-Type": "application/json", "X-PC-Simulation": "1" },
          body: JSON.stringify(method === "POST" ? { scenario: "feed" } : { id: previous?.id })
        })
      });
      const state = await response.json() as FeedState;
      if (request.current !== controller) return;
      if (state.enabled === false) { setEnabled(false); setVisible(false); return; }
      if (!response.ok && response.status !== 409) throw new Error();
      const next = state.run;
      if (next?.offset) {
        if (!previous || previous.id !== next.id || next.offset !== previous.events.length) {
          latest.current = null;
          throw new Error();
        }
        next.events = previous.events.concat(next.events);
        next.offset = 0;
      }
      if (next?.civicOffset) {
        if (!previous?.civic || previous.id !== next.id || next.civicOffset !== previous.civic.length || !next.civic) {
          latest.current = null;
          throw new Error();
        }
        next.civic = previous.civic.concat(next.civic);
        next.civicOffset = 0;
      }
      latest.current = next;
      if (next && active(next) && next.id !== hidden.current) setVisible(true);
      setEnabled(true);
      setError(false);
      if (writing || next?.id !== previous?.id || next?.events.length !== previous?.events.length ||
          next?.status !== previous?.status || next?.opened.length !== previous?.opened.length ||
          next?.devices?.length !== previous?.devices?.length ||
          next?.delivery?.length !== previous?.delivery?.length || next?.funding?.length !== previous?.funding?.length || next?.civic?.length !== previous?.civic?.length) setRun(next);
    } catch {
      if (request.current === controller) setError(true);
    } finally {
      clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        if (writing) setPending(false);
      }
    }
  }, []);

  const busy = active(run);
  useEffect(() => {
    if (!onFeed || enabled === false) return;
    let closed = false;
    let timer: number;
    const poll = async () => {
      await sync("GET");
      if (!closed) timer = window.setTimeout(poll,
        document.hidden ? 5000 : active(latest.current) ? 440 : 4000);
    };
    const refresh = () => { if (!document.hidden) void sync("GET"); };
    void poll();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      request.current?.abort();
      request.current = null;
    };
  }, [onFeed, enabled === false, busy, sync]);

  return {
    enabled, run, visible, error, busy, pending,
    review: run?.id === review?.runId ? review : null,
    focusReview: (caseId: number | "funding" | "arbitration" | "resubmission" | "messages" | "devices") => run && setReview({ runId: run.id, caseId }),
    show: () => { hidden.current = ""; setVisible(true); },
    hide: () => { hidden.current = run?.id ?? ""; setVisible(false); },
    start: () => void sync("POST"), stop: () => void sync("DELETE")
  };
}

type Demo = ReturnType<typeof useFeedSimulation>;

export function FeedControls({ demo }: { demo: Demo }) {
  const { run, enabled, error, pending, visible, busy } = demo;
  const showRun = visible && run;
  const stopping = run?.status === "stopping";
  const votes = run?.events.filter(e => e.kind === "vote").length ?? 0;
  const comments = (run?.events.length ?? 0) - votes;
  const device = run?.devices?.at(-1);
  const delivery = run?.delivery?.at(-1);
  const campaign = run?.funding?.filter(e => e.topic === releaseTopic).at(-1);
  const oven = run?.funding?.filter(e => e.topic === challengeTopic).at(-1);
  const challenge = reviewCue(oven);
  const ovenCue = challenge ?? (oven?.status === "AwaitingVote" ? "Pizza oven · " + oven.committedPc + " PC reserved · Waiting for publication" : null);
  const arbitration = run?.civic?.filter(e => cases[e.caseId].arbitrationLabel);
  const refund = arbitration?.find(e => cases[e.caseId].steps[e.step].op === "Refund");
  const renewal = arbitration?.at(-1)?.resubmission;
  const decided = arbitration?.some(e => e.decidedAt);
  const showFinal = arbitration?.some(e => e.arbitratorAssignedAt || (e.councilBallot?.upheld && e.councilBallot.overturned));
  const status = run?.status === "passed" ? "Counts checked" : stopping ? "Stopping" :
    run?.status === "failed" ? "Run failed" : run?.status === "cancelled" ? "Stopped" :
    error ? "Reconnecting" : challenge ? "Result review" : campaign?.day !== undefined ? "Checking pledges" :
    renewal ? "Question resubmission" : showFinal && !refund ? "Final arbitration" : votes === feedVoters ? "Finishing reviews" : "Live simulation";
  return (
    <section className="feed-hero feed-sim-hero">
      <div className="feed-sim-row">
        <h1>Questions</h1>
        <div className="feed-sim-actions">
          <Link className="review-entry" href="/moderation"><ShieldCheck size={16} /> Question review</Link>
          {enabled && (!visible && busy ?
            <button type="button" onClick={demo.show}><Radio size={16} /> Show live feed</button> :
            <>
              {run && (visible ?
                <button type="button" className="feed-sim-quiet" onClick={demo.hide}>Hide simulation</button> :
                <button type="button" className="feed-sim-quiet" onClick={demo.show}>Last run</button>)}
              {busy ?
                <button type="button" onClick={demo.stop} disabled={pending || stopping}><Square size={12} fill="currentColor" /> Stop feed</button> :
                <button type="button" className="feed-sim-start" onClick={demo.start} disabled={pending || error}>
                  <Radio size={16} />{pending ? "Starting…" : "Start live feed"}
                </button>}
            </>
          )}
        </div>
      </div>
      {showRun ? <>
        <div className="feed-sim-status">
          <span role="status" className={busy && !error ? "broadcasting" : ""}>{status}</span>
          <b>{votes} {votes === 1 ? "vote" : "votes"}</b><b>{comments} {comments === 1 ? "comment" : "comments"}</b>
          {run.civic && <b>{run.civic.length} review {run.civic.length === 1 ? "action" : "actions"}</b>}
        </div>
        {device && !delivery && busy && <a className="feed-sim-deadline" href="#live-reviews" onClick={() => demo.focusReview("devices")}>
          <LockKeyhole size={18} aria-hidden />
          <span>Devices · {deviceCopy[device.stage][0]}</span>
          <ArrowDownRight size={16} aria-hidden />
        </a>}
        {delivery && delivery.stage !== "cleared" && busy && <a className="feed-sim-deadline" href="#live-reviews" onClick={() => demo.focusReview("messages")}>
          <LockKeyhole size={18} aria-hidden />
          <span>Messages · {deliveryCopy[delivery.stage][0]}</span>
          <ArrowDownRight size={16} aria-hidden />
        </a>}
        {renewal && <a className="feed-sim-deadline" href="#live-reviews" onClick={() => demo.focusReview("resubmission")}>
          <Sprout size={18} aria-hidden />
          <span>Wildflower strip · {renewal.submittedAt ? "Resubmitted on day 7" :
            renewal.attemptedAt ? "Too early to resubmit" : "155 PC refunded · Seven-day wait"}</span>
          <b>View Appeals <ArrowDownRight size={15} aria-hidden /></b>
        </a>}
        {showFinal && !renewal && !challenge && <a className="feed-sim-deadline" href="#live-reviews" onClick={() => demo.focusReview("arbitration")}>
          <Scale size={18} aria-hidden />
          <span>{refund ? "Final arbitration · One ruling and 155 PC refunded" : decided ? "Final arbitration · One ruling, one appeal pending" : "Final arbitration · Two appeals on the clock"}</span>
          <b>View Appeals <ArrowDownRight size={15} aria-hidden /></b>
        </a>}
        {(!showFinal || refund) && run.civic && (ovenCue || campaign && campaign.status !== "Open") &&
          <a className="feed-sim-deadline" href="#live-reviews" onClick={() => demo.focusReview("funding")}>
            {ovenCue ? <><Pizza size={18} aria-hidden /><span>{ovenCue}</span></> :
              campaign && <><Waves size={18} aria-hidden />
                <span>{topics[releaseTopic].community} · {campaign.day === undefined ? "Goal met" : "Simulated day " + campaign.day + " of " + releaseDays}
                  {" · "}{campaign.committedPc} PC {campaign.status === "Released" ? "released" : "reserved"}</span></>}
            <b>View Funding <ArrowDownRight size={15} aria-hidden /></b>
          </a>}
        <p>Follow arbitration and Pia’s seven-day wait to resubmit in Appeals, then the {challengeHours}-hour challenge window in Funding. All accounts and funds are simulated.</p>
      </> :
        <p>{enabled ? "Watch " + feedVoters + " neighbours vote and fund projects while independent reviewers settle appeals." :
          visible && enabled === false ? "Start the local demo to watch simulated people vote and comment here." :
          "Ask something silly or weigh in on a local issue. Use made-up details in this demo."}</p>}
      {error && <p className="feed-sim-alert" role="alert">Updates interrupted. Reconnecting to the local feed…</p>}
      {showRun && run.status === "failed" && <p className="feed-sim-alert" role="alert">The simulation could not finish. No final count is available.</p>}
    </section>
  );
}

function Face({ person }: { person: number }) {
  const name = memberName(person);
  return <span className={"feed-face tone-" + (person % 7)} aria-hidden="true" title={name}>
    {name.split(" ").map(word => word[0]).join("")}
  </span>;
}

function Stamp({ ts }: { ts: number }) {
  const date = new Date(ts);
  return <time dateTime={date.toISOString()}>{date.toLocaleTimeString("en-US", {
    hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit"
  })}</time>;
}

function note(event: FeedEvent) {
  return topics[event.topic].comments[event.line!];
}

export function FeedActivity({ run, onReview }: { run: FeedRun; onReview: (caseId: number | "messages" | "devices") => void }) {
  const [filter, setFilter] = useState("All activity");
  const recent = [
    ...(filter === "Reviews" ? [] : run.events.filter(e => filter !== "Comments" || e.kind === "comment")),
    ...(filter === "Comments" ? [] : run.civic ?? []),
    ...(filter === "All activity" ? [
      ...(run.delivery ?? []).map(e => ({ ...e, trial: "messages" as const })),
      ...(run.devices ?? []).map(e => ({ ...e, trial: "devices" as const }))
    ] : [])
  ].sort((a, b) => b.ts - a.ts).slice(0, 6);
  return (
    <section className="feed-sim-activity panel" aria-label="Recent simulated activity">
      <h2>{active(run) ? "Happening now" : "Recent activity"}</h2>
      <div className="feed-sim-filter">
        {["All activity", "Comments", ...(run.civic ? ["Reviews"] : [])].map(label =>
          <button type="button" key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}
      </div>
      <ol>{recent.map(event => {
        if ("stage" in event) {
          return <li key={event.stage}><a href="#live-reviews" onClick={() => onReview(event.trial)}>
            <span className="feed-face tone-3"><LockKeyhole size={16} aria-hidden /></span>
            <span><b>{event.trial === "devices" ? deviceCopy[event.stage][0] : deliveryCopy[event.stage][0]}</b><small>Message simulation · <Stamp ts={event.ts} /></small></span>
          </a></li>;
        }
        if ("caseId" in event) {
          const item = cases[event.caseId], step = item.steps[event.step];
          return <li key={step.at}><a href="#live-reviews" onClick={() => onReview(event.caseId)}>
            <CastFace account={step.actor} />
            <span><b>{cast[step.actor].name}</b> {step.action[0].toLowerCase() + step.action.slice(1)}
              <em>{event.resubmission?.submittedAt ? item.revisedTitle : item.title}</em>
              <small>{step.group ?? item.group} · <Stamp ts={event.ts} /></small>
            </span>
          </a></li>;
        }
        return (
        <li key={event.kind + event.person}>
          <a href={"#live-poll-" + event.topic}>
            <Face person={event.person} />
            <span><b>{memberName(event.person)}</b> {event.kind === "vote" ? "voted" : "commented"}
              {event.kind === "comment" && <em>“{note(event)}”</em>}
              <small>{topics[event.topic].community} · <Stamp ts={event.ts} /></small>
            </span>
          </a>
        </li>
      ); })}</ol>
      {!recent.length && <p>{active(run) ? "Waiting for the first update…" : "No activity to show."}</p>}
    </section>
  );
}

const icons = [BookOpen, Pizza, Wrench, Waves];

function PollPost({ run, topic }: { run: FeedRun; topic: number }) {
  const [panel, setPanel] = useState<"votes" | "comments" | null>(null);
  const poll = topics[topic];
  const Icon = icons[topic];
  const votes = run.events.filter(e => e.topic === topic && e.kind === "vote");
  const comments = run.events.filter(e => e.topic === topic && e.kind === "comment");
  const counts = run.status === "passed" ? run.counts?.[topic] : undefined;
  const current = votes.at(-1);
  const expanded = panel === "comments";
  const toggle = (next: typeof panel) => setPanel(panel === next ? null : next);
  return (
    <article id={"live-poll-" + topic} aria-label={poll.title} className={"post feed-post feed-sim-post poll-" + topic}>
      <div className="post-topline">
        <span className="post-community"><Icon size={17}/>{poll.community}</span>
        <small>{counts ? "Final result" : active(run) ? "Demo poll" : "Ended"}</small>
      </div>
      <h2>{poll.title}</h2>
      <p className="post-summary">{poll.body}</p>
      <FundingProgress compact topic={topic} counts={run.counts} funding={run.funding ?? []} stopped={run.status === "cancelled" || run.status === "failed"} />
      {counts && <div className="feed-sim-counts" aria-label="Checked result">
        {["Support", "Oppose", "Abstain"].map((label, i) =>
          <span key={label}>{label} <b>{counts[i]}</b></span>)}
        <span><Check size={15} /> Count checked</span>
      </div>}
      <div className="feed-sim-stats">
        <button type="button" onClick={() => toggle("votes")} aria-expanded={panel === "votes"} disabled={!votes.length}>
          <Vote size={18} />{votes.length} {votes.length === 1 ? "vote" : "votes"}
        </button>
        <button type="button" aria-expanded={expanded} disabled={!comments.length} onClick={() => toggle("comments")}>
          <MessageCircle size={16}/>{comments.length} {comments.length === 1 ? "comment" : "comments"}
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {current && <span className="feed-sim-latest" key={current.person}>
          <Face person={current.person} />{memberName(current.person)} voted
        </span>}
      </div>
      {panel === "votes" && <ul className="feed-sim-voters" aria-label="Fictional participants">
        {votes.map(e => <li key={e.person}><Face person={e.person} />{memberName(e.person)}<Stamp ts={e.ts} /></li>)}
      </ul>}
      {comments.length > 0 && <ol className="feed-sim-thread" aria-label={poll.community + " discussion"}>
        {(expanded ? comments : comments.slice(-1)).map(e => (
          <li key={e.person}>
            <Face person={e.person} />
            <div><b>{memberName(e.person)}</b> <Stamp ts={e.ts} /><p>{note(e)}</p></div>
          </li>
        ))}
      </ol>}
    </article>
  );
}

export function FeedPosts({ run, focus }: { run: FeedRun; focus: Demo["review"] }) {
  return (
    <section className="post-list feed-sim-posts" aria-label="Simulated polls">
      {run.civic && <CivicFeed key={run.id} devices={run.devices} delivery={run.delivery} counts={run.counts} funding={run.funding} events={run.civic} status={run.status} focus={focus} />}
      {!run.opened.length && active(run) && <p role="status">Opening {topics.length} temporary polls…</p>}
      {run.opened.map(topic => <PollPost key={topic} run={run} topic={topic} />)}
    </section>
  );
}
