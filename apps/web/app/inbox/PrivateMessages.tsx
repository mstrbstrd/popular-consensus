"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, CheckCheck, LockKeyhole, MessagesSquare, Search, Send, ShieldCheck } from "lucide-react";
import { inbox, InboxError, type Invitation, type Mailbox, type Person } from "../../src/inbox";
import { privateChannel, textLimit, type ChatLine } from "../../src/private-channel";

type Call = { peer: Person; channel: ReturnType<typeof privateChannel>; chat?: Invitation };
type Props = {
  box: Mailbox; target: string; visible: boolean; disconnected: boolean;
  onRefresh: () => Promise<void>; onSettings: () => void; onNewText: () => void;
};

const chatPath = (id: string) => "/chats/" + encodeURIComponent(id);
export function PersonLabel({ person }: { person: Person }) {
  return <span className="mail-contact"><b aria-hidden>{person.displayName.slice(0, 1).toUpperCase()}</b>
    <span><strong>{person.displayName}</strong><small>@{person.username}</small></span></span>;
}

export function PrivateMessages({ box, target, visible, disconnected, onRefresh, onSettings, onNewText }: Props) {
  const actor = box.me.id;
  const [query, setQuery] = useState(target);
  const [matches, setMatches] = useState<Person[]>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState("");
  const [stage, setStage] = useState<"idle" | "waiting" | "connecting" | "open">("idle");
  const [messages, setMessages] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState("");
  const current = useRef<Call | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const shown = useRef(visible);
  const alert = useRef(onNewText);
  const search = query.trim().replace(/^@/, "");
  const allowed = box.settings.allowMessages;
  const contact = current.current?.peer;
  useEffect(() => { shown.current = visible; alert.current = onNewText; }, [visible, onNewText]);
  useEffect(() => { setConfirmBlock(""); }, [visible, box.offline?.keyId, stage, search]);
  useEffect(() => {
    if (visible && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [visible, messages]);
  useEffect(() => {
    if (!visible || !allowed || !search || stage !== "idle") return;
    const controller = new AbortController();
    setMatches(undefined);
    const timer = window.setTimeout(() => {
      void inbox<{ users: Person[] }>("/people?q=" + encodeURIComponent(search), undefined, controller.signal)
        .then(data => { if (!controller.signal.aborted) setMatches(data.users); })
        .catch(() => { if (!controller.signal.aborted) setNote("Member search is unavailable. Try again."); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [search, allowed, stage, visible, box.blocked.map(p => p.id).join(",")]);

  function release(reason: string) {
    const call = current.current;
    current.current = null;
    call?.channel.close();
    setStage("idle");
    setDraft("");
    setMessages([]);
    setNote(reason);
    return call?.chat;
  }

  useEffect(() => {
    const leave = () => {
      const call = current.current;
      if (!call) return;
      current.current = null;
      call.channel.close();
      if (call.chat) void inbox(chatPath(call.chat.id) + "/close", { actor }).catch(() => undefined);
    };
    const onHide = () => { leave(); release(""); };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); leave(); };
  }, [actor]);

  useEffect(() => {
    const call = current.current;
    if (!call) return;
    if (!allowed || disconnected || box.blocked.some(p => p.id === call.peer.id)) {
      release("Chat closed. The session is no longer available.");
      return;
    }
    if (!call.chat) return;
    const next = box.chats.find(c => c.id === call.chat?.id);
    if (!next) {
      release("Chat closed or invitation expired. Messages have been cleared.");
      return;
    }
    call.channel.setDeadline(next.expiresAt);
    if (!next.incoming && next.answer) {
      setStage(s => s === "waiting" ? "connecting" : s);
      void call.channel.applyAnswer(next.answer);
    }
  }, [box, allowed, disconnected]);

  async function act(path: string, extra: object = {}, done = "") {
    setBusy(true); setNote("");
    try {
      await inbox(path, { actor, ...extra });
      if (done) setNote(done);
    } catch (e) {
      // Both peers may close their channel before signaling is cleared.
      if (path.endsWith("/close") && e instanceof InboxError && e.status === 404) setNote(done || "Chat closed.");
      else setNote(e instanceof InboxError ? e.message : "Could not update this chat. Please retry.");
    }
    finally { await onRefresh(); setBusy(false); }
  }

  async function start(peer: Person, existing?: Invitation) {
    if (current.current || busy || !allowed || disconnected) return;
    if (typeof RTCPeerConnection === "undefined") {
      setNote("This browser cannot open direct chats. Use a browser with WebRTC enabled.");
      return;
    }
    setBusy(true); setStage("connecting"); setNote("");
    try {
      const call: Call = { peer, channel: privateChannel({
        open: () => { if (current.current === call) setStage("open"); },
        closed: reason => {
          if (current.current !== call) return;
          const chat = release(reason);
          if (chat) void act(chatPath(chat.id) + "/close", {}, reason);
        },
        receive: line => {
          if (current.current !== call) return;
          setMessages(prev => [...prev.slice(-199), line]);
          if (!shown.current) alert.current();
        },
        acknowledge: id => {
          if (current.current === call) setMessages(prev => prev.map(m => m.mine && m.id === id ? { ...m, delivered: true } : m));
        }
      }) };
      current.current = call;
      const signal = existing ? { answer: await call.channel.accept(existing.offer!) } :
        { offer: await call.channel.offer(), recipientId: peer.id };
      if (current.current !== call) return;
      const { chat } = await inbox<{ chat: Invitation }>(existing ? chatPath(existing.id) + "/answer" : "/chats", { actor, ...signal });
      if (current.current !== call) {
        await inbox(chatPath(chat.id) + "/close", { actor }).catch(() => undefined);
        return;
      }
      call.chat = chat;
      call.channel.setDeadline(chat.expiresAt);
      if (!existing) setStage("waiting");
      setQuery("");
    } catch (e) {
      release(e instanceof InboxError ? e.message : "Unable to start the chat. Check that both browsers allow direct connections.");
    } finally { await onRefresh(); setBusy(false); }
  }

  function send() {
    const line = current.current?.channel.send(draft.trim());
    if (!line) { setNote("Message was not sent. Check the connection and try again."); return; }
    setNote(""); setMessages(prev => [...prev.slice(-199), line]); setDraft("");
  }
  function block(peer: Person) {
    setConfirmBlock("");
    if (current.current?.peer.id === peer.id) release("");
    setMatches(undefined); setQuery("");
    void act("/block", { userId: peer.id, blocked: true }, "Member blocked. You can unblock them in Settings.");
  }
  const blockButton = (peer: Person) => box.offline && confirmBlock === peer.id ? <div className="mail-danger">
    <p>Blocking @{peer.username} closes chats and deletes offline messages between you for both people.</p>
    <div className="mail-actions">
      <button disabled={busy} onClick={() => setConfirmBlock("")}>Cancel</button>
      <button disabled={busy} onClick={() => block(peer)}>Block and delete</button>
    </div>
  </div> : <button disabled={busy} onClick={() => box.offline ? setConfirmBlock(peer.id) : block(peer)}
    aria-label={"Block @" + peer.username}><Ban size={15}/> Block</button>;

  return <>
    {stage === "open" && <span className="mail-online"><ShieldCheck size={16}/> Connected</span>}
    {note && <p className="mail-note" role="status">{note}</p>}
    {!allowed ? <div className="mail-empty"><LockKeyhole size={25}/><h3>Private chats are off</h3>
      <button onClick={onSettings}>Open settings</button></div> :
    stage !== "idle" ? <>
      <div className="mail-person">
        {contact && <PersonLabel person={contact}/>}
        <div className="mail-actions">
          {contact && blockButton(contact)}
          <button disabled={busy} onClick={() => {
            const previous = release("");
            if (previous) void act(chatPath(previous.id) + "/close", {}, "Chat closed. Messages have been cleared.");
          }}>{stage === "open" ? "End chat" : "Cancel"}</button>
        </div>
      </div>
      {stage !== "open" ? <div className="mail-empty" role="status"><MessagesSquare size={26}/>
        <h3>{stage === "waiting" ? "Waiting for acceptance" : "Connecting…"}</h3>
        <p>Keep this page open. Unanswered invitations expire after two minutes.</p>
      </div> : <>
        <p className="mail-privacy"><LockKeyhole size={15}/> Direct, encrypted chat. Leaving this page clears the conversation.</p>
        <div className="mail-transcript" ref={transcript} role="log" aria-label="Private conversation">
          {!messages.length && <p className="mail-empty">You’re connected. Say hello.</p>}
          {messages.map((line, i) => <div key={i} className="mail-bubble" data-mine={line.mine}>
            <span dir="auto">{line.text}</span>
            <small>{new Date(line.time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              {line.mine && (line.delivered ? <><CheckCheck size={14}/> Delivered</> : " · Sent")}</small>
          </div>)}
        </div>
        <form className="mail-compose" onSubmit={e => { e.preventDefault(); send(); }}>
          <textarea rows={2} aria-label="Private message" maxLength={textLimit} placeholder="Write a private message"
            value={draft} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); if (draft.trim()) send();
            } }}/>
          <button className="mail-primary" disabled={!draft.trim()} aria-label="Send message"><Send size={18}/></button>
        </form>
      </>}
    </> : <>
      <p className="mail-privacy"><LockKeyhole size={16}/><span>Message text travels directly between browsers. Both people must be online.
        Chats end when you leave or after 30 minutes. A direct connection can reveal your network address to the other person.</span></p>
      {box.chats.length > 0 && <section aria-label="Chat invitations">
        <h3>Requests</h3>
        {box.chats.map(chat => {
          const incoming = chat.incoming && chat.status === "Pending";
          return <div className="mail-person" key={chat.id}>
            <PersonLabel person={chat.peer}/>
            <div className="mail-actions">
              {incoming && <button className="mail-primary" disabled={!chat.offer || busy || disconnected}
                onClick={() => void start(chat.peer, chat)}>Accept</button>}
              <button disabled={busy} onClick={() => void act(chatPath(chat.id) + "/close")}>
                {incoming ? "Decline" : chat.status === "Connected" ? "End session" : "Cancel invitation"}</button>
              {blockButton(chat.peer)}
            </div>
          </div>;
        })}
      </section>}
      <h3>Start a chat</h3>
      <label className="mail-search"><Search size={18}/>
        <input type="search" aria-label="Find a member" value={query} maxLength={64}
          autoComplete="off" placeholder="Search by name or @username"
          onChange={e => { setMatches(undefined); setQuery(e.target.value); setNote(""); }}/></label>
      {search && matches?.length === 0 && <p role="status">No matching members.</p>}
      {search && matches?.map(person => <div className="mail-person" key={person.id}>
        <PersonLabel person={person}/>
        <div className="mail-actions">
          <button className="mail-primary" disabled={busy || disconnected || box.chats.some(c => c.peer.id === person.id)}
            onClick={() => void start(person)}>Invite to chat</button>
          {blockButton(person)}
        </div>
      </div>)}
    </>}
  </>;
}
