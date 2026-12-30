"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, ChevronRight, Inbox as Tray, LockKeyhole, MessageCircle, MessagesSquare, Radio, Settings2, ShieldCheck } from "lucide-react";
import { inbox, InboxError, type AlertItem, type Mailbox, type Preferences } from "../../src/inbox";
import { PrivateMessages } from "./PrivateMessages";
import { OfflineMessages, OfflineSettings } from "./OfflineMessages";
import { snapshot } from "./offlineTransport";

const tabs = [
  ["alerts", "Notifications", Bell], ["messages", "Messages", MessagesSquare], ["settings", "Settings", Settings2]
] as const;
type Tab = typeof tabs[number][0];

const options: [keyof Preferences, string, string][] = [
  ["comments", "Comments", "When someone joins the discussion on your question."],
  ["reviews", "Question review", "When moderators review a draft or you can resubmit an expired question."],
  ["messages", "Chat invitations", "Show invitations and offline message alerts in Notifications and the unread count."],
  ["allowMessages", "Allow private chats", "Turning this off closes chats and invitations and deletes offline messages for both people."]
];

function Notifications({ box, open, mark, pending }: {
  box: Mailbox; open: (peerId?: string) => void; mark: (ids: string[]) => Promise<void>; pending: boolean;
}) {
  const icons = { comment: MessageCircle, message: MessagesSquare, review: ShieldCheck };
  const names = { comment: "Discussion", message: "Private chat", review: "Question review" };
  const unread = box.notifications.filter(n => !n.read).map(n => n.id);
  const row = (alert: AlertItem) => {
    const Icon = alert.peerId ? LockKeyhole : icons[alert.kind];
    const content = <>
      <span className="mail-symbol"><Icon size={19} /></span>
      <span className="mail-body">
        <span className="mail-meta"><strong>{alert.peerId ? "Offline message" : names[alert.kind]}</strong>
          <time dateTime={alert.createdAt}>{new Date(alert.createdAt).toLocaleString(undefined,
            { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
        </span>
        <span>{alert.text}</span>
      </span>
      <ChevronRight size={18} />
    </>;
    const read = () => { if (!alert.read) void mark([alert.id]); };
    return <li key={alert.id} data-unread={!alert.read}>
      {alert.kind === "message" ?
        <button className="mail-item" onClick={() => { if (!alert.peerId) read(); open(alert.peerId); }}>{content}</button> :
        <Link className="mail-item" href={alert.questionId ? "/q/" + encodeURIComponent(alert.questionId) : "/moderation"}
          onClick={read}>{content}</Link>}
    </li>;
  };
  return <>
    <div className="mail-heading"><h2>Notifications</h2>
      {unread.length > 0 && <button disabled={pending} onClick={() => void mark(unread)}><CheckCheck size={16}/> Mark all read</button>}
    </div>
    {box.notifications.length ? <ul className="mail-alerts">{box.notifications.map(row)}</ul> :
      <div className="mail-empty"><Tray size={32}/><h3>You’re all caught up</h3>
        <p>Choose which updates appear here in Settings.</p></div>}
  </>;
}

export function Inbox() {
  const [box, setBox] = useState<Mailbox>();
  const [guest, setGuest] = useState(false);
  const [failure, setFailure] = useState("");
  const [actionError, setActionError] = useState("");
  const [saved, setSaved] = useState("");
  const [active, setActive] = useState<Tab>("alerts");
  const [offline, setOffline] = useState(false);
  const [peerId, setPeerId] = useState<string>();
  const [confirmOff, setConfirmOff] = useState("");
  const [pending, setPending] = useState(false);
  const [target, setTarget] = useState("");
  const [newText, setNewText] = useState(0);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const user = window.localStorage.getItem("pc.activeUserId");
      if (!user) throw new InboxError(401, "Sign in to open your inbox.");
      const next = await inbox<Mailbox>("?userId=" + encodeURIComponent(user), undefined, AbortSignal.timeout(9000));
      if (id !== request.current) return;
      if (next.me.id !== user || window.localStorage.getItem("pc.activeUserId") !== user) {
        throw new InboxError(403, "Your account changed.");
      }
      setBox(next);
      setGuest(false);
      setFailure("");
      window.dispatchEvent(new CustomEvent("pc-inbox-count", { detail: next.unread }));
    } catch (e) {
      if (id !== request.current) return;
      if (e instanceof InboxError && [401, 403].includes(e.status)) {
        setGuest(true);
        setBox(undefined);
        setFailure("");
      } else setFailure("Unable to refresh the inbox. Please reconnect and try again.");
    }
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setTarget(params.get("to") ?? "");
    setOffline(params.get("mode") === "offline");
    setActive(tabs.find(t => t[0] === params.get("tab"))?.[0] ?? "alerts");
    const clear = () => {
      request.current++;
      setBox(undefined);
      setNewText(0);
      setPeerId(undefined);
      setConfirmOff("");
      setSaved("");
      setActionError("");
      setTarget("");
    };
    const reset = () => {
      clear();
      setGuest(!window.localStorage.getItem("pc.activeUserId"));
      if (window.localStorage.getItem("pc.activeUserId")) void refresh();
    };
    const changed = (event: StorageEvent) => {
      if (!event.key || ["pc.activeUserId", "pc.authToken"].includes(event.key)) reset();
    };
    void refresh();
    window.addEventListener("pc-auth-changed", reset);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("storage", changed);
    window.addEventListener("online", refresh);
    return () => {
      request.current++;
      window.removeEventListener("pc-auth-changed", reset);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (guest) return;
    let timer: number;
    let disposed = false;
    const wait = () => {
      timer = window.setTimeout(async () => {
        if (!document.hidden || box?.chats.length) await refresh();
        if (!disposed) wait();
      }, box?.chats.length || active === "messages" ? 1700 : 8500);
    };
    wait();
    const resume = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [active, box?.chats.length, guest, refresh]);

  function choose(key: Tab, encrypted = offline, peer?: string) {
    setActive(key);
    setActionError(""); setSaved(""); setConfirmOff("");
    setOffline(encrypted);
    setPeerId(peer);
    if (key === "messages" && !encrypted) setNewText(0);
    window.history.replaceState(null, "", "/inbox?tab=" + key + (key === "messages" && encrypted ? "&mode=offline" : ""));
    void refresh();
  }
  async function update(path: string, changes: object, notice = "") {
    if (!box || pending) return;
    setActionError(""); setPending(true); setSaved("");
    try {
      await inbox(path, { actor: box.me.id, ...changes });
      await refresh();
      setSaved(notice);
    } catch (e) { setActionError(e instanceof InboxError ? e.message : "Update failed. Try again."); }
    finally { setPending(false); }
  }

  const invites = box?.chats.filter(c => c.incoming && c.status === "Pending").length ?? 0;
  const waiting = box?.notifications.filter(n => n.peerId && !n.read).length ?? 0;
  const live = active === "messages" && !offline;
  const registration = box?.offline ? [box.offline.keyId, ...box.devices.map(d => d.deviceId).sort()].join(":") : "";
  // Reconcile local keys for revoked devices and removed mail even while the
  // user is reading alerts, managing settings or chatting over live P2P.
  useEffect(() => {
    if (!box || (active === "messages" && offline && box.offline)) return;
    const controller = new AbortController();
    void snapshot(box.me.id, box.offline, undefined,
      AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]), true).catch(() => undefined);
    return () => controller.abort();
  }, [box, active, offline]);
  return <section className="mail">
    <div className="mail-title"><div><h1>Inbox</h1>{box && <p>@{box.me.username}</p>}</div>
      {box && <Link href="/account">My account <ChevronRight size={15}/></Link>}
    </div>
    {failure && <div className="mail-warning" role="alert">{failure} <button onClick={refresh}>Retry</button></div>}
    {guest ? <div className="mail-surface mail-empty">
      <span className="mail-symbol"><LockKeyhole size={24}/></span>
      <h2>Sign in to your inbox</h2><p>Manage notification settings and start a private chat with another member.</p>
      <div className="mail-actions"><Link className="button-link" href="/login">Log in</Link>
      <Link className="button-link secondary" href="/signup">Create account</Link></div>
    </div> : !box ? !failure && <p role="status">Checking inbox…</p> :
    <div className="mail-layout">
      <nav className="mail-nav" aria-label="Inbox">
        {tabs.map(([key, name, Icon]) => {
          const count = key === "alerts" ? box.unread : key === "messages" ? invites + newText + waiting : 0;
          return <button key={key} aria-current={active === key ? "page" : undefined} onClick={() => choose(key)}>
            <Icon size={19}/><span>{name}</span>{count > 0 && <b>{count}</b>}
          </button>;
        })}
      </nav>
      <div className="mail-surface">
        {actionError && <p className="mail-warning" role="alert">{actionError}</p>}
        {active === "alerts" && <Notifications box={box} open={id => choose("messages", !!id, id)}
          pending={pending} mark={ids => update("/read", { ids })}/>}
        {active === "settings" && <>
          <div className="mail-heading"><h2>Notification settings</h2><span role="status">{pending ? "Saving…" : saved}</span></div>
          <p>Choose which in-app notifications to receive.</p>
          {options.map(([key, name, hint]) => <label key={key} className="mail-option">
            <span><strong>{name}</strong><small>{hint}</small></span>
            <input type="checkbox" role="switch" aria-label={name} checked={box.settings[key]} disabled={pending}
              onChange={e => {
                if (key === "allowMessages" && !e.target.checked) {
                  if (box.offline) setConfirmOff(registration);
                  else void update("/settings", { allowMessages: false, keyId: null }, "Saved");
                } else void update("/settings", { [key]: e.target.checked }, "Saved");
              }} />
          </label>)}
          {box.settings.allowMessages && <OfflineSettings key={box.me.id + ":" + registration} box={box} onRefresh={refresh}
            disabled={pending || !!failure} confirmOff={!!registration && confirmOff === registration} cancel={() => setConfirmOff("")}
            open={() => choose("messages", true)} />}
          <h3>Blocked members</h3>
          {box.blocked.length ? box.blocked.map(person => <div className="mail-person" key={person.id}>
            <span>@{person.username}</span>
            <button disabled={pending} onClick={() => void update("/block", { userId: person.id, blocked: false }, "Unblocked")}>Unblock</button>
          </div>) : <p>You haven’t blocked anyone.</p>}
        </>}
        {active === "messages" && <>
          <div className="mail-heading"><h2>Private messages</h2></div>
          <div className="mail-modes" role="group" aria-label="Message delivery">
            <button aria-pressed={!offline} onClick={() => choose("messages", false)}>
              <Radio size={16}/> Live P2P {invites + newText > 0 && <b aria-hidden>{invites + newText}</b>}
            </button>
            <button aria-pressed={offline} onClick={() => choose("messages", true)}>
              <LockKeyhole size={16}/> Offline messages {waiting > 0 && <b aria-hidden>{waiting}</b>}
            </button>
          </div>
          {offline && <OfflineMessages key={box.me.id} box={box} target={target} initialPeer={peerId}
            onRefresh={refresh} disabled={!!failure} onSettings={() => choose("settings")} />}
        </>}
        <div hidden={!live}>
          <PrivateMessages key={box.me.id} box={box} target={target} visible={live} onRefresh={refresh}
            disconnected={!!failure} onNewText={() => setNewText(count => count + 1)} onSettings={() => choose("settings")} />
        </div>
      </div>
    </div>}
  </section>;
}
