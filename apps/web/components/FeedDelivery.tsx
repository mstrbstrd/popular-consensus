"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, CheckCheck, CircleCheck, Clock3, KeyRound, Laptop, LockKeyhole, RotateCcw, ShieldCheck, Smartphone, TimerOff } from "lucide-react";
import { demoTimers, deliverySteps, deviceSteps, type DeliveryEvent, type DeviceEvent } from "../src/feed-delivery";
import "./feed-delivery.css";

export const deliveryCopy = {
  paired: ["Both members opt in", "Pia and Tom start this trial with a seven-day limit on both accounts."],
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

function useReplay<T extends { ts: number }>(events: T[], complete: boolean, live: boolean) {
  const [now, setNow] = useState(Date.now);
  const [start, setStart] = useState<number | null>(null);
  const replay = start !== null && complete;
  const ticking = replay || live && !complete;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [ticking]);
  const clock = replay ? events[0].ts + (now - start) * 2 : ticking ? now : events.at(-1)?.ts ?? now;
  const shown = replay ? events.filter(e => e.ts <= clock) : events;
  const done = complete && shown.length === events.length;
  useEffect(() => { if (done) setStart(null); }, [done]);
  const control = complete && <button type="button" onClick={() => {
    const time = Date.now();
    setNow(time);
    setStart(replay ? null : time);
  }}><RotateCcw size={14} aria-hidden />{replay ? "End replay" : "Replay"}</button>;
  return { clock, shown, ticking, replay, control };
}

export function FeedDelivery({ events, live }: { events: DeliveryEvent[]; live: boolean }) {
  const complete = events.at(-1)?.stage === "cleared";
  const { clock, shown, ticking, replay, control } = useReplay(events, complete, live);
  const last = shown.at(-1);
  const away = shown.length >= 2 && shown.length < 6;
  const finished = last?.stage === "cleared";
  const stopped = !live && !complete;
  return <section className="delivery" aria-label="Encrypted offline delivery">
    <div className="delivery-title">
      <h2>Disappearing messages</h2>
      {control}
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
          <p>{live ? "The timer trial begins after device recovery…" : "No delivery checks recorded."}</p>}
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


export const deviceCopy = {
  registered: ["Tom saves his recovery code", "Pia and Tom set up encrypted mail. Tom’s laptop registers its own key. His code protects an encrypted backup of his messaging identity."],
  linked: ["Tom links a phone", "The phone uses Tom’s code locally. His laptop and phone now share one identity, each with its own set of one-time keys."],
  distributed: ["One message, three encrypted copies", "Pia sends a note. Her browser encrypts a different copy for Tom’s laptop, his phone and her own sent history."],
  retired: ["All three one-time keys retired", "Each device opened its own copy and discarded the private key used for delivery. Local history has a separate key until expiry."],
  revoked: ["Tom removes the laptop", "The service refuses the laptop’s next mailbox request. The phone still has its own copy."],
  refused: ["A wrong recovery code fails", "Tom loses his phone. An incorrect code cannot open his identity backup on a new phone. The device list stays unchanged."],
  recovered: ["Identity restored, history stays behind", "With the saved code, Tom replaces the lost phone. The old phone is refused. The replacement cannot open the earlier delivery."],
  resumed: ["Tom receives a new message", "Pia’s next note reaches Tom’s replacement phone. His identity is unchanged. Neither previous device receives a copy."]
} as const;

export function FeedDevices({ events, live }: { events: DeviceEvent[]; live: boolean }) {
  const complete = events.at(-1)?.stage === "resumed";
  const { shown, replay, control } = useReplay(events, complete, live);
  const last = shown.at(-1);
  const seen = (stage: DeviceEvent["stage"]) => shown.some(e => e.stage === stage);
  const done = seen("resumed");
  const stopped = !live && !complete;
  const onDevice = seen("retired") ? "Key retired" : seen("distributed") ? "Encrypted copy" : "Linked";
  const endpoints = [
    { name: "Laptop", Icon: Laptop, status: seen("revoked") ? "Revoked" : last ? onDevice : "Waiting", disabled: seen("revoked") },
    { name: "First phone", Icon: Smartphone, status: seen("recovered") ? "Revoked" : seen("refused") ? "Lost" :
      seen("linked") ? onDevice : "Waiting", disabled: seen("refused") },
    { name: "New phone", Icon: Smartphone, status: done ? "New mail" : seen("recovered") ? "Restored" :
      seen("refused") ? "Code rejected" : "Waiting", disabled: last?.stage === "refused" }
  ];
  return <section className="delivery device-demo" aria-label="Device recovery simulation">
    <div className="delivery-title"><h2>Tom’s linked devices</h2>{control}</div>
    <div className="device-roster">
      {endpoints.map(({ name, Icon, status, disabled }) => <div key={name} data-state={disabled ? "removed" : status === "Waiting" ? "waiting" : "ready"}>
        <Icon size={20} aria-hidden /><span><b>{name}</b><small>{status}</small></span>
      </div>)}
    </div>
    <div className="delivery-story">
      <div className="delivery-phase">
        <span><ShieldCheck size={16} aria-hidden />{stopped ? "Stopped" : done ? "Verified" : replay ? "Replay · 2×" : "Live check"}</span>
        <span>{shown.length} / {deviceSteps.length}</span>
      </div>
      <div className="delivery-steps" aria-hidden>{deviceSteps.map((stage, i) => <i key={stage} data-done={i < shown.length} />)}</div>
      <div aria-live="polite" aria-atomic="true">
        {last ? <><h3>{deviceCopy[last.stage][0]}</h3><p>{deviceCopy[last.stage][1]}</p></> :
          <p>{live ? "Signing in Pia and Tom on the local test service…" : "No device checks recorded."}</p>}
      </div>
    </div>
    <div className="device-evidence">
      <div><KeyRound size={17} aria-hidden /><span><b>Forward secrecy</b>
        <small>{seen("retired") ? "3 of 3 one-time keys discarded" : "Waiting for both members to open the note"}</small></span></div>
      <div><LockKeyhole size={17} aria-hidden /><span><b>Previous message</b>
        <small>{seen("recovered") ? "Unreadable on the new phone" : "Recovery check pending"}</small></span></div>
    </div>
    <div className="delivery-footer"><span>Fictional accounts · Only check names and times are public.</span>
      <Link href="/inbox?tab=messages&mode=offline">Open inbox <ArrowUpRight size={15} aria-hidden /></Link>
    </div>
  </section>;
}
