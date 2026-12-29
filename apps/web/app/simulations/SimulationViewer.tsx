"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity, ArrowRight, Check, CircleCheck, Clock3, Gauge, LoaderCircle, MonitorSmartphone, Pause, Play,
  Radio, RefreshCw, RotateCcw, ServerOff, ShieldCheck, Square, UsersRound, WifiOff, Zap
} from "lucide-react";
import { scenarios, type Progress, type Run, type Scenario, type SimulationState } from "../../src/simulation-types";
import { numberOf, summarize, type Replay, type Result } from "../../src/simulation-summary";
import recordings from "../../src/simulation-replays.json";

const replays = recordings as unknown as Record<Scenario, Replay>;
const options = {
  mixed: { name: "Everyday traffic", caption: "300 visitors", icon: UsersRound,
    story: "People read, vote, ask for help and check their receipts. Some return after closing." },
  rush: { name: "Voting rush", caption: "500 voters at once", icon: Zap,
    story: "Everyone submits together. Some send twice to check that only one vote is accepted." },
  sustained: { name: "Sustained traffic", caption: "35 arrivals per second", icon: Activity,
    story: "10,500 people arrive over five minutes. The poll closes after the last visits finish." },
  network: { name: "Lost connections", caption: "3 interruptions", icon: WifiOff,
    story: "Watch a request get cut off before delivery, after acceptance and when a reply times out." },
  outage: { name: "Service outages", caption: "API and database", icon: ServerOff,
    story: "The test stops and restarts its own services. Earlier votes should survive both outages." },
  recovery: { name: "Reconnecting", caption: "300 voters", icon: RefreshCw,
    story: "60 people vote before the outage. Of the 240 interrupted, 140 retry before closing and 100 after." },
  browser: { name: "Browser speed", caption: "6 desktop and phone visits", icon: MonitorSmartphone,
    story: "Chromium opens the poll at desktop and phone widths, then repeats with eight background readers." }
};
const isCrowd = (s: Scenario) => s === "mixed" || s === "rush" || s === "sustained";
const durationText = (ms: number) => Math.floor(ms / 60000) + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const speedFor = (s: Scenario) => s === "sustained" ? 10 : s === "rush" || s === "outage" || s === "recovery" || s === "network" ? 0.5 : 1;
const ongoing = (run: Run | null) => run?.status === "running" || run?.status === "stopping";

function Crowd({ frame, total }: { frame: Progress; total: number }) {
  const prefix = useId().replaceAll(":", "");
  const scale = total > 600 ? 25 : 1;
  const units = Math.ceil(total / scale);
  const voted = frame.accepted ?? 0, done = frame.finished ?? 0, arrived = frame.arrivals ?? 0;
  const groups = [
    { end: units, color: "#dfe6e9", label: "Waiting" },
    { end: Math.round(arrived / scale), color: "#199bca", label: "Active" },
    { end: Math.round(done / scale), color: "#9a84c2", label: "Finished without a vote" },
    { end: Math.round(voted / scale), color: "#e7448a", label: "Vote accepted" }
  ];
  // Fill the same ordered grid from aggregate counts. Positions carry no identity.
  function field(columns: number, compact: boolean) {
    const width = columns * 16, height = Math.ceil(units / columns) * 19;
    return (
      <svg className={compact ? "people-small" : "people-wide"} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          {groups.map(({ color }, i) => (
            <pattern key={color} id={prefix + columns + "-" + i} width="16" height="19" patternUnits="userSpaceOnUse">
              <circle cx="8" cy="5" r="3.25" fill={color} />
              <path d="M2.7 15.2v-1.1c0-3 2.3-4.7 5.3-4.7s5.3 1.7 5.3 4.7v1.1c0 .8-.6 1.3-1.4 1.3H4.1c-.8 0-1.4-.5-1.4-1.3Z" fill={color} />
            </pattern>
          ))}
        </defs>
        {groups.map(({ end, color }, i) => {
          const h = Math.floor(end / columns) * 19, w = (end % columns) * 16;
          return <path key={color} d={`M0 0 H${width} V${h} H${w} v19 H0 Z`} fill={`url(#${prefix}${columns}-${i})`} />;
        })}
      </svg>
    );
  }
  return (
    <div className="crowd-view">
      <div className="crowd-grid" role="img" aria-label={`${arrived} arrived, ${frame.active ?? 0} active, ${voted} accepted, ${done - voted} finished without a vote`}>
        {field(total === 300 ? 30 : total === 500 ? 50 : 42, false)}
        {field(total === 300 ? 20 : total === 500 ? 25 : 21, true)}
      </div>
      <div className="crowd-legend">{groups.map(g => <span key={g.color}><i style={{ background: g.color }} />{g.label}</span>)}</div>
      <p className="crowd-key">{scale === 1 ? "One icon per visit" : "One icon per 25 visits, rounded"} · {numberOf(frame.requests ?? 0)} requests</p>
    </div>
  );
}

function Outcomes({ result }: { result: Result }) {
  const total = result.counts.reduce((a, b) => a + b, 0);
  return (
    <section className="sim-outcome" aria-label="Final results">
      <div>
        <h3>Final count <span>{numberOf(total)} votes</span></h3>
        {["Support", "Oppose", "Abstain"].map((choice, i) => (
          <div className="sim-bar" key={choice}><span>{choice}</span>
            <span className="sim-track"><i style={{ width: 100 * result.counts[i] / total + "%" }} /></span>
            <b>{numberOf(result.counts[i])}</b></div>
        ))}
      </div>
      <div><h3>Run details</h3>
        <dl>{result.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
      <ul>{result.checks.map(check => <li key={check}><Check size={16} aria-hidden />{check}</li>)}</ul>
    </section>
  );
}

function Events({ events }: { events: Array<Progress & { ms: number }> }) {
  return <ol className="sim-events" aria-label="Observed activity, newest first">
    {events.slice().reverse().map((event, i) =>
      <li key={i}><Clock3 size={15} aria-hidden /><time>{(event.ms / 1000).toFixed(1)}s</time><span>{event.phase}</span></li>)}
  </ol>;
}

function Stat({ label, count, total }: { label: string; count: number; total?: number }) {
  return <div><dt>{label}</dt><dd>{numberOf(count)}{total !== undefined && <small> / {numberOf(total)}</small>}</dd></div>;
}

export function SimulationViewer() {
  const [scenario, setScenario] = useState<Scenario>("mixed");
  const [position, setPosition] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [last, setLast] = useState<Run | null>(null);
  const outcome = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [liveResult, setLiveResult] = useState<Result | null>(null);
  const requestNumber = useRef(0);
  const replay = replays[scenario];
  const opt = options[scenario];
  const active = ongoing(run);
  const recorded = !run;
  const atEnd = position >= replay.duration;
  const done = recorded ? atEnd : !!liveResult;
  const shownEvents = recorded ? replay.frames.filter(f => f.ms <= position) : run.events ?? [];
  const frame: Progress = (recorded ? shownEvents.at(-1) : run.progress) ?? { phase: "Starting temporary services" };
  const result = recorded ? atEnd ? replay.result : null : liveResult;
  const crowd = isCrowd(scenario);
  const total = replay.frames[0].total ?? 0;
  const count = result?.counts.reduce((a, b) => a + b, 0) ?? frame.accepted ?? 0;
  const currentMs = recorded ? position : elapsed;
  const failed = run?.status === "failed" || run?.status === "passed" && !liveResult;
  const status = done ? "Count checked" : failed ? "Run failed" : run?.status === "cancelled" ? "Stopped" :
    run?.status === "stopping" ? "Stopping" : recorded ? playing ? "Replay" : "Paused" : "Live";

  const choose = useCallback((next: Scenario, play = true) => {
    const data = replays[next];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const first = data.frames.find(f => (f.arrivals ?? 0) > 0);
    setScenario(next);
    setPosition(reduced || !play ? data.duration : first?.ms ?? data.frames[0].ms);
    setSpeed(speedFor(next));
    setPlaying(play && !reduced);
    setRun(null);
    setLiveResult(null);
    setNotice("");
  }, []);

  const sync = useCallback(async (method: "GET" | "POST" | "DELETE", data?: object, follow = false) => {
    const serial = ++requestNumber.current;
    const writing = method !== "GET";
    if (writing) setSending(true);
    try {
      const response = await fetch("/api/simulations", {
        method, cache: "no-store", signal: AbortSignal.timeout(6000),
        ...(data && { headers: { "Content-Type": "application/json", "X-PC-Simulation": "1" }, body: JSON.stringify(data) })
      });
      const state = await response.json() as SimulationState;
      if (serial !== requestNumber.current) return;
      setAvailable(state.enabled);
      if (!response.ok && response.status !== 409) throw new Error();
      const next = state.run;
      setNotice(response.status === 409 ? "Another tab changed the active run. Showing its current status." : "");
      if (!next) {
        setRun(previous => previous && ongoing(previous) ? { ...previous, status: "failed" } : previous);
        return;
      }
      if (next.status === "passed" && next.report) setLast(next);
      if (!ongoing(next) && !writing && !follow) return;
      setPlaying(false);
      setScenario(next.scenario);
      setRun(next);
      setElapsed(Math.max(0, (next.endedAt ?? Date.now()) - next.startedAt));
      setLiveResult(null);
      if (next.status === "passed" && next.report) setLiveResult(summarize(next.scenario, next.report));
    } catch {
      if (serial === requestNumber.current) setNotice("Can’t reach the local runner. Check its status before starting another run.");
    } finally { if (writing) setSending(false); }
  }, []);

  useEffect(() => {
    choose("mixed");
    void sync("GET");
    return () => { requestNumber.current++; };
  }, [choose, sync]);

  useEffect(() => {
    if (!active || sending) return;
    let cancelled = false, timer: number;
    const poll = async () => {
      await sync("GET", undefined, true);
      if (!cancelled) timer = window.setTimeout(poll, 360);
    };
    timer = window.setTimeout(poll, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, sending, sync]);

  useEffect(() => {
    if (!playing || !recorded) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      setPosition(prev => Math.min(replay.duration, prev + (now - last) * speed));
      last = now;
    }, 80);
    return () => window.clearInterval(timer);
  }, [playing, recorded, replay.duration, speed]);
  useEffect(() => { if (atEnd) setPlaying(false); }, [atEnd]);

  const change = (next: Scenario) => { if (!active && !sending) choose(next); };
  const scrub = (ms: number) => { setPlaying(false); setPosition(ms); };
  const showResult = () => {
    if (recorded) scrub(replay.duration);
    requestAnimationFrame(() => outcome.current?.scrollIntoView({ block: "nearest" }));
  };
  const lastResult = () => {
    if (!last?.report) return;
    setPlaying(false);
    setScenario(last.scenario);
    setElapsed((last.endedAt ?? last.startedAt) - last.startedAt);
    setRun(last);
    setLiveResult(summarize(last.scenario, last.report));
    requestAnimationFrame(() => outcome.current?.scrollIntoView({ block: "nearest" }));
  };
  const clock = durationText(currentMs);
  return (
    <div className="simulation-lab">
      <header className="sim-heading">
        <div><h1>Simulations</h1><p>Watch a recorded poll or run a new one with fictional voters.</p></div>
        <div className="sim-feed-entry">
          <Link href="/feed?live=1"><UsersRound size={18} aria-hidden /> Watch votes and comments in the feed <ArrowRight size={16} aria-hidden /></Link>
          <span className="sim-safe"><ShieldCheck size={17} aria-hidden /> Separate from your saved polls</span>
        </div>
      </header>
      <div className="sim-layout">
        <aside className="scenario-picker" aria-label="Simulation scenarios">
          <h2>Scenarios</h2>
          <div className="scenario-list">{scenarios.map(key => {
            const item = options[key], Icon = item.icon;
            return <button type="button" key={key} onClick={() => change(key)} disabled={active || sending} aria-pressed={key === scenario}>
              <Icon size={20} aria-hidden /><span>{item.name}<small>{item.caption}</small></span>
              {scenario === key && <ArrowRight size={17} aria-hidden />}
            </button>;
          })}</div>
          <select aria-label="Choose a scenario" value={scenario} disabled={active || sending} onChange={e => change(e.target.value as Scenario)}>
            {scenarios.map(key => <option key={key} value={key}>{options[key].name} · {options[key].caption}</option>)}
          </select>
        </aside>
        <div className="sim-main">
          <section className="sim-panel" aria-label="Simulation player">
            <div className="sim-top">
              <div className="sim-title">
                <div className="sim-label"><span className={active ? "is-live" : ""}>{recorded ? "Recorded run" : active ? "Live run" : "Local run"}</span>
                  <span className="sim-dot" /><span>{opt.caption}</span></div>
                <h2>{opt.name}</h2>
              </div>
              {active ? <button type="button" className="sim-start sim-stop" disabled={sending || run?.status === "stopping"} onClick={() => void sync("DELETE", { id: run?.id })}>
                <Square size={14} fill="currentColor" /> Stop run</button> :
              <button type="button" className="sim-start" disabled={!available || sending} onClick={() => void sync("POST", { scenario })}>
                {sending ? <LoaderCircle size={17} /> : <Radio size={18} />} {sending ? "Starting…" : "Run live"}</button>}
            </div>
            <p className="sim-story">{opt.story}</p>
            {available === false && <p className="sim-notice">Replays are available here. Start the local demo to run a fresh simulation.</p>}
            {notice && <p role="alert" className="sim-notice">{notice} <button type="button" onClick={() => void sync("GET", undefined, true)}>Check status</button></p>}
            <div className="sim-stage">
              <dl className="sim-numbers">
                {crowd ? <>
                  <Stat label="Arrived" count={frame.arrivals ?? 0} total={total} />
                  <Stat label={done ? "Peak active" : "Active now"} count={(done ? frame.peak : frame.active) ?? 0} />
                </> : <>
                  <Stat label="Steps done" count={frame.finished ?? 0} total={total} />
                  <Stat label="Visits planned" count={{ network: 4, outage: 5, recovery: 300, browser: 6, mixed: 300, rush: 500, sustained: 10500 }[scenario]} />
                </>}
                <Stat label={done ? "Counted" : "Accepted here"} count={count} />
              </dl>
              {crowd ? <Crowd total={total} frame={frame} /> : <Events events={shownEvents} />}
            </div>
            <div className="sim-phase" role="status">
              <span>{done ? <CircleCheck size={17} /> : active || playing ? <Activity size={17} /> : <Clock3 size={17} />}{status}</span>
              <span>{done ? "The final tally matches the planned votes." : failed ? "No verified result. Check the local demo tools and try again." :
                run?.status === "cancelled" ? "The temporary run ended without a result." : run?.status === "stopping" ? "Waiting for cleanup…" : frame.phase}</span>
            </div>
            {recorded ? <div className="sim-player">
              <button type="button" className="play-toggle" aria-label={playing ? "Pause replay" : atEnd ? "Replay from start" : "Play replay"}
                onClick={() => { if (atEnd) setPosition(0); setPlaying(!playing); }}>
                {playing ? <Pause size={16} fill="currentColor" /> : atEnd ? <RotateCcw size={17} /> : <Play size={16} fill="currentColor" />}</button>
              <input type="range" aria-label="Replay position" aria-valuetext={clock} min={0} max={replay.duration} step={1}
                value={Math.floor(position)} onChange={e => scrub(e.target.valueAsNumber)} />
              <time>{clock} / {durationText(replay.duration)}</time>
              <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
                {[0.5, 1, 2, 5, 10].map(n => <option key={n} value={n}>{n}×</option>)}
              </select>
              <button type="button" className="sim-jump" onClick={showResult}>Results <ArrowRight size={15} /></button>
            </div> : <div className="sim-runline">
              <time>{clock} elapsed</time>
              {active ? <progress aria-label="Run progress" value={frame.finished ?? 0} max={total} /> :
                <button type="button" className="sim-jump" onClick={() => choose(scenario)}><RotateCcw size={15} /> Replay</button>}
              {liveResult && <button type="button" className="sim-jump" onClick={showResult}>Results <ArrowRight size={15} /></button>}
            </div>}
          </section>
          <section className="sim-poll" ref={outcome}>
            <div className="sim-question"><span><Gauge size={17} /> Practice poll</span>
              <h2>Should the fictional picnic include a shaded reading corner?</h2></div>
            {result ? <Outcomes result={result} /> : <p>{failed || run?.status === "cancelled" ? "No count was verified." : "Answers stay hidden until voting closes and the count is checked."}</p>}
          </section>
          {recorded && last?.report && <button type="button" className="sim-jump sim-previous" onClick={lastResult} disabled={sending}>
            Last live result · {options[last.scenario].name} <ArrowRight size={15} /></button>}
          <p className="sim-caption">These local tests use fictional answers. The demo operator can read votes. Acceptance here doesn’t prove independent inclusion.</p>
        </div>
      </div>
    </div>
  );
}
