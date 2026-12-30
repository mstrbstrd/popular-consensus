"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, CheckCheck, CircleCheck, Clock3, LockKeyhole, RotateCcw, TimerOff } from "lucide-react";
import { demoTimers, deliverySteps, type DeliveryEvent } from "../src/feed-delivery";
import "./feed-delivery.css";

export const deliveryCopy = {
  paired: ["Both members opt in", "Pia and Tom register their device keys. Each starts with a seven-day limit."],
  away: ["Tom goes offline", "Tom shortens his limit to 24 hours before leaving. Pia still sees the old setting."],
  short: ["Pia sends a one-hour message", "Tom is away. His timer starts when the service accepts the encrypted message."],
  capped: ["Tom’s shorter limit wins", "Pia requests seven days for her second message. The service caps it at Tom’s new limit of 24 hours."],
  missed: ["The first message expires unread", "Pia checks the queue. Only her second message remains, and Tom is still offline."],
  opened: ["Tom returns and decrypts one message", "His device opens the second message. The first is already gone. Reading the second keeps its original deadline."],
  cleared: ["Both inboxes are empty", "The first message expired unread. Tom opened the second before it disappeared from both inboxes."]
};

function Receipt({ label, event, duration, expired, opened, now, ticking }: {
  label: string; event?: DeliveryEvent; duration: number; expired: boolean; opened?: boolean; now: number; ticking: boolean;
}) {
  const left = event ? Math.max(0, event.ts + duration - now) : 0;
  const Icon = expired ? TimerOff : opened ? CheckCheck : event ? LockKeyhole : Clock3;
  return <div className="delivery-receipt" data-state={expired ? "gone" : event ? "active" : "pending"}>
    <Icon size={18} aria-hidden />
    <div><b>{label}</b>
      <small>{!event ? "Waiting to send" : expired ? opened ? "Opened, then expired" : "Expired unread" :
        opened ? "Decrypted by Tom" : "Queued · Encrypted"}</small>
    </div>
    <strong>{expired ? "Gone" : !event || !ticking ? "—" : left ? Math.ceil(left / 1000) + "s" : "Checking…"}</strong>
    <div className="delivery-timer" aria-hidden><i style={{ width: (expired ? 0 : left / duration * 100) + "%" }} /></div>
  </div>;
}

export function FeedDelivery({ events, live }: { events: DeliveryEvent[]; live: boolean }) {
  const [now, setNow] = useState(Date.now);
  const [start, setStart] = useState<number | null>(null);
  const complete = events.at(-1)?.stage === "cleared";
  const replay = start !== null && complete;
  const ticking = replay || live && !complete;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [ticking]);
  const clock = replay ? events[0].ts + (now - start) * 2 : ticking ? now : events.at(-1)?.ts ?? now;
  const shown = replay ? events.filter(e => e.ts <= clock) : events;
  const last = shown.at(-1);
  const away = shown.length >= 2 && shown.length < 6;
  useEffect(() => {
    if (last?.stage === "cleared") setStart(null);
  }, [last?.stage]);
  const finished = last?.stage === "cleared";
  const stopped = !live && !complete;
  return <section className="delivery" aria-label="Encrypted offline delivery">
    <div className="delivery-title">
      <h2>Disappearing messages</h2>
      {complete && <button type="button" onClick={() => {
        const time = Date.now();
        setNow(time);
        setStart(replay ? null : time);
      }}><RotateCcw size={14} aria-hidden />{replay ? "End replay" : "Replay"}</button>}
    </div>
    <div className="delivery-people">
      <div><span className="feed-face tone-3" aria-hidden>PM</span><div>Pia Moss<small>Sender · 7 days</small></div></div>
      <ArrowRight size={18} aria-hidden />
      <div><span className="feed-face tone-5" aria-hidden>TB</span><div>Tom Birch<small data-away={away}>
        {!last ? "Recipient" : away ? "Offline" : "Online"} · {shown.length >= 2 ? "24 hours" : "7 days"}</small></div></div>
    </div>
    <div className="delivery-story">
      <div className="delivery-phase">
        <span>{finished ? <CircleCheck size={15} aria-hidden /> : <LockKeyhole size={14} aria-hidden />}
          {stopped ? "Stopped" : finished ? "Verified" : replay ? "Replay · 2×" : "Live check"}</span>
        <span>{shown.length} / {deliverySteps.length}</span>
      </div>
      <div className="delivery-steps" aria-hidden>{deliverySteps.map((stage, i) => <i key={stage} data-done={i < shown.length} />)}</div>
      <div aria-live="polite" aria-atomic="true">
        {last ? <><h3>{deliveryCopy[last.stage][0]}</h3><p>{deliveryCopy[last.stage][1]}</p></> :
          <p>{live ? "Signing in two fictional garden club members…" : "No delivery checks recorded."}</p>}
      </div>
    </div>
    <div className="delivery-pair">
      <Receipt label="First · 1 hour" event={shown[2]} duration={demoTimers.short} expired={shown.length >= 5} now={clock} ticking={ticking} />
      <Receipt label="Second · 24 hours" event={shown[3]} duration={demoTimers.capped} expired={finished} opened={shown.length >= 6} now={clock} ticking={ticking} />
    </div>
    <small>Simulation only · 1 hour takes 8 seconds and 24 hours take 20 seconds. Only delivery checks appear here.</small>
    <div className="delivery-footer">
      <span>Live P2P stays separate and leaves no inbox history.</span>
      <Link href="/inbox?tab=messages&mode=offline">Open inbox <ArrowUpRight size={15} aria-hidden /></Link>
    </div>
  </section>;
}
