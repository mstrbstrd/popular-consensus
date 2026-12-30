"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Ban, ChevronRight, Search, Send, ShieldCheck, Timer, Trash2 } from "lucide-react";
import { inbox, InboxError, type Mailbox, type OfflineContact, type OfflineKey, type OfflineLetter, type Person } from "../../src/inbox";
import { fingerprint, type PublicDevice, type TtlHours } from "../../src/offline-crypto";
import * as legacy from "../../src/offline-crypto";
import * as mail from "../../src/mail-crypto";
import type { Targets } from "../../src/mail-v2";
import { discardLocal, sendMail, type LocalDevice } from "./offlineTransport";
import { LinkDevice } from "./OfflineAccess";
import { DemoTimer, TimerSelect } from "./OfflineTimer";
import { PersonLabel } from "./PrivateMessages";
import { useOffline } from "./useOffline";

type Props = {
  box: Mailbox; registration: OfflineKey; disabled: boolean; target: string; initialPeer?: string;
  onRefresh: () => Promise<void>; onSettings: () => void;
};
type Letters = ReturnType<typeof useOffline>["active"];

function pinPeer(device: LocalDevice, peer: PublicDevice, previous?: string) {
  return "deviceId" in device ? mail.pinPeer(device, peer, previous) : legacy.pinPeer(device, peer, previous);
}

export function OfflineThreads(props: Props) {
  const [peer, select] = useState(props.initialPeer);
  // Changing conversations drops any draft, decrypted text and key approval.
  return <View key={peer ?? ""} {...props} peerId={peer} select={select} />;
}

function View({ box, registration, peerId, select, disabled, target, onRefresh, onSettings }: Props & {
  peerId?: string; select: (id?: string) => void;
}) {
  const { data, active, error, refresh, discard } = useOffline(box.me.id, registration, peerId, onRefresh);
  const peer = data?.box.peer;
  const blocked = (id: string) => box.blocked.some(p => p.id === id);
  const locked = disabled || !!error;
  return <>
    {error && !disabled && <div className="mail-warning" role="alert">{error} <button onClick={refresh}>Retry</button></div>}
    {!data ? !error && <p role="status">Checking this browser…</p> :
      !data.device ? <LinkDevice actor={box.me.id} box={data.box} disabled={locked} settings={onSettings}
        key={data.box.devices.map(d => d.deviceId).sort().join(":")}
        refresh={async () => { await Promise.all([refresh(), onRefresh()]); }} /> : !peerId ? <>
        <div className="mail-registered"><span className="mail-online"><ShieldCheck size={17}/> This browser is registered</span>
          <button onClick={onSettings}>Manage retention</button></div>
        {registration.version === 1 && <p className="mail-note">This inbox is read-only.
          Open Settings to start over with linked devices.</p>}
        <Directory readOnly={registration.version === 1} actor={box.me.id} select={select} target={target} disabled={locked}
          letters={active.filter(item => !blocked(item.letter.peer.id))} blocked={blocked} />
      </> : <>
        <button className="mail-back" onClick={() => select()}><ArrowLeft size={15}/> All conversations</button>
        {!peer || blocked(peerId) ? <p role="status">This member is unavailable for offline messages.</p> :
          peer.offline.version !== registration.version ? <p role="status">This member uses a different version of
            offline messaging. Invite them to Live P2P instead.</p> :
          <Conversation key={peer.offline.keyId + ("deviceId" in data.device ? data.device.deviceId : "")}
            device={data.device} recipient={peer} now={data.now} targets={data.box.targets}
            timersMs={data.box.timersMs} limit={Math.min(registration.retentionHours, data.box.device!.retentionHours,
              peer.offline.retentionHours) as TtlHours}
            notifications={box.notifications} letters={active.filter(item => item.letter.peer.id === peerId)}
            disabled={locked} refresh={refresh} onRefresh={onRefresh} discard={discard} back={() => select()} />}
      </>}
  </>;
}

function Directory({ actor, letters, target, disabled, select, blocked, readOnly }: {
  readOnly: boolean;
  actor: string; letters: Letters; target: string; disabled: boolean; select: (id: string) => void; blocked: (id: string) => boolean;
}) {
  const [query, setQuery] = useState(readOnly ? "" : target);
  const [matches, setMatches] = useState<(Person & { offline: OfflineKey | null })[]>([]);
  const [status, setStatus] = useState("");
  const search = query.trim().replace(/^@/, "");
  useEffect(() => {
    setStatus("");
    setMatches([]);
    if (!search) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await inbox<{ users: typeof matches }>("/people?" + new URLSearchParams({ q: search, userId: actor }),
          undefined, controller.signal);
        if (controller.signal.aborted) return;
        setMatches(data.users);
        if (!data.users.length) setStatus("No matching members.");
      } catch { if (!controller.signal.aborted) setStatus("Couldn’t search members. Try again."); }
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [actor, search]);
  const recent = new Map<string, OfflineContact>();
  for (const { letter } of letters) {
    recent.delete(letter.peer.id);
    recent.set(letter.peer.id, letter.peer);
  }
  return <>
    {!readOnly && <label className="mail-search"><Search size={18}/>
      <input type="search" aria-label="Find an offline contact" placeholder="Search by name or @username"
        value={query} maxLength={64} autoComplete="off" onChange={e => setQuery(e.target.value)} /></label>}
    {search && status && <p role="status">{status}</p>}
    {search ? matches.filter(person => !blocked(person.id)).map(person => <div className="mail-person" key={person.id}>
      <PersonLabel person={person}/>
      {person.offline?.version === 2 ? <button className="mail-primary" disabled={disabled} aria-label={"Write to @" + person.username}
        onClick={() => select(person.id)}>Write message</button> : <small>Offline delivery unavailable</small>}
    </div>) : recent.size ? <>
      <h3>Conversations</h3>
      {[...recent.values()].reverse().map(person =>
        <button className="mail-thread" key={person.id} aria-label={"Open conversation with @" + person.username}
          onClick={() => select(person.id)}><PersonLabel person={person}/><ChevronRight size={18}/></button>)}
    </> : <div className="mail-empty">
      <Timer size={25}/><h3>No saved messages</h3>
      {!readOnly && <p>Search for someone who has enabled offline messages. Conversations disappear here when the last message expires.</p>}
    </div>}
  </>;
}

function Conversation({ device, recipient, now, targets, timersMs, limit, letters, notifications, disabled, refresh, onRefresh, discard, back }: {
  now: () => number; targets: Targets | null;
  device: LocalDevice; recipient: OfflineContact; timersMs: Mailbox["timersMs"]; limit: TtlHours;
  letters: Letters; notifications: Mailbox["notifications"]; disabled: boolean;
  refresh: () => Promise<void>; onRefresh: () => Promise<void>; discard: (id: string) => void; back: () => void;
}) {
  const actor = device.userId;
  const { id: userId, offline: { keyId, publicKey } } = recipient;
  const peer = useMemo(() => ({ userId, keyId, publicKey }), [userId, keyId, publicKey]);
  const [pin, setPin] = useState<string | null>();
  const [error, setError] = useState("");
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [hours, setHours] = useState(limit);
  const transcript = useRef<HTMLDivElement>(null);
  const ttl = Math.min(hours, limit) as TtlHours;
  const locked = busy || disabled;
  const lastId = letters.at(-1)?.letter.clientId;

  useEffect(() => {
    let cancelled = false;
    void pinPeer(device, peer).then(previous => { if (!cancelled) setPin(previous); })
      .catch(() => { if (!cancelled) setError("Unable to check the encryption key. Reopen this conversation."); });
    return () => { cancelled = true; };
  }, [device, peer]);
  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [lastId, pin]);

  // An unlinked or newly linked browser cannot read earlier deliveries.
  // Opening its notification must leave alerts for the original devices intact.
  const unread = notifications.filter(n => n.peerId === userId && !n.read &&
    letters.some(({ letter }) => letter.senderId === userId && letter.createdAt === n.createdAt)).map(n => n.id).join(",");
  useEffect(() => {
    if (pin !== null || !unread || disabled || !lastId) return;
    void inbox("/read", { actor, ids: unread.split(",") }).then(onRefresh).catch(() => undefined);
  }, [actor, pin, unread, disabled, lastId, onRefresh]);

  async function act(action: () => Promise<void>) {
    if (locked) return;
    setBusy(true); setError("");
    try { await action(); }
    catch (e) { setError(e instanceof InboxError ? e.message : "Couldn’t complete this action. Check your connection and try again."); }
    finally { await Promise.all([refresh(), onRefresh()]); setBusy(false); }
  }
  function send() {
    if (!draft.trim() || pin !== null || confirmBlock || !targets || !("deviceId" in device)) return;
    void act(async () => {
      const previous = await pinPeer(device, peer);
      if (previous) { setPin(previous); return; }
      // Only the encrypted envelope enters fetch. Drafts never have a form name
      // and are held solely in this conversation's local state.
      await sendMail(device, peer, targets, ttl, draft.trim());
      setDraft("");
    });
  }

  return <>
    <div className="mail-person">
      <PersonLabel person={recipient}/>
      <button aria-label={"Block @" + recipient.username} disabled={locked} onClick={() => setConfirmBlock(true)}>
        <Ban size={15}/> Block</button>
    </div>
    {error && <p className="mail-warning" role="alert">{error}</p>}
    {confirmBlock ? <div className="mail-danger">
      <strong>Block @{recipient.username}?</strong>
      <p>This closes live chats and deletes offline messages between you for both people.</p>
      <div className="mail-actions">
        <button disabled={busy} onClick={() => setConfirmBlock(false)}>Cancel</button>
        <button disabled={locked} onClick={() => void act(async () => {
          await inbox("/block", { actor, userId, blocked: true });
          back();
        })}>Block and delete</button>
      </div>
    </div> : pin === undefined ? !error && <p role="status">Checking encryption key…</p> :
      pin ? <div className="mail-danger">
        <strong>Encryption key changed</strong>
        <p>Messaging is paused. Compare the new fingerprint with @{recipient.username} through another trusted channel.</p>
        <small>Previous key</small><code>{fingerprint(pin)}</code>
        <small>New key</small><code>{fingerprint(keyId)}</code>
        <button disabled={locked} onClick={() => void act(async () => setPin(await pinPeer(device, peer, pin)))}>
          Trust new key
        </button>
      </div> : <>
        <details className="mail-verification"><summary>Compare encryption keys</summary>
          <p>This browser remembers the first key it sees. Compare fingerprints through another trusted channel.</p>
          <small>Your key</small><code>{fingerprint(device.keyId)}</code>
          <small>@{recipient.username}</small><code>{fingerprint(keyId)}</code>
        </details>
        <div ref={transcript} className="mail-transcript mail-offline-log" role="log" aria-label="Encrypted conversation">
          {!letters.length && <p className="mail-empty">No messages left in this conversation.</p>}
          {letters.map(({ letter, remaining }) => <Bubble key={letter.clientId + ("parcel" in letter ? letter.parcel.signature : letter.iv)}
            now={now} device={device} peer={peer} letter={letter}
            remaining={remaining} disabled={locked} remove={() => void act(async () => {
              await inbox("/offline/delete", { actor, keyId: device.keyId, clientId: letter.clientId });
              discard(letter.clientId);
              if ("deviceId" in device) await discardLocal(device, letter.clientId);
            })}/>)}
        </div>
        {!("deviceId" in device) ? <p className="mail-note">This conversation is read-only.</p> :
        !targets ? <p className="mail-note" role="status">Sending is paused. A linked device needs fresh one-time keys.
          Open its inbox to replenish them, or revoke it in Settings if it’s yours.</p> : <>
        <div className="mail-clock">
          <label><Timer size={16}/> Disappear after
            <TimerSelect label="Disappear after" value={ttl} limit={limit} change={setHours} disabled={locked}/>
          </label>
          <DemoTimer timersMs={timersMs} hours={ttl}/>
        </div>
        <small>From send time, even if unread. The shorter retention limit applies to both people.</small>
        <div className="mail-compose">
          <textarea aria-label="Offline message" rows={2} autoComplete="off" enterKeyHint="send" spellCheck={false} maxLength={2000}
            placeholder="Write an encrypted message" value={draft} readOnly={busy}
            onChange={e => setDraft(e.target.value)} onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}/>
          <button className="mail-primary" disabled={locked || !draft.trim()} onClick={send} aria-label="Send encrypted message">
            <Send size={18}/></button>
        </div>
        </>}
      </>}
  </>;
}

function Bubble({ device, peer, letter, now, remaining, disabled, remove }: {
  now: () => number;
  device: LocalDevice; peer: PublicDevice; letter: OfflineLetter; remaining: number; disabled: boolean; remove: () => void;
}) {
  const [text, setText] = useState<string | null>();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let current = true;
    const decrypt = "deviceId" in device && "parcel" in letter ? mail.decryptMessage(device, peer, letter, now()) :
      !("deviceId" in device) && !("parcel" in letter) ? legacy.decryptMessage(device, peer, letter) : Promise.reject();
    void decrypt.then(result => { if (current) setText(result); })
      .catch(() => { if (current) setText(null); });
    return () => { current = false; };
  }, [device, peer, letter.clientId, letter.senderId, letter.recipientId, letter.senderKeyId, letter.recipientKeyId,
    letter.ttlHours, "parcel" in letter ? letter.parcel.ciphertext : letter.ciphertext]);
  const seconds = Math.ceil(remaining / 1000);
  const expiry = seconds <= 60 ? seconds + "s" : seconds < 3600 ? Math.ceil(seconds / 60) + " min" :
    new Date(letter.expiresAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return <div className="mail-bubble" data-mine={letter.senderId === device.userId}>
    <span dir="auto">{text === null ? "Couldn’t verify this message." : text ?? "Decrypting…"}</span>
    <small>
      <Timer size={13}/><time dateTime={letter.expiresAt} title={new Date(letter.expiresAt).toLocaleString()}>
        {seconds < 3600 ? "Disappears in " : "Disappears "}{expiry}
      </time>
      {!confirm && <button aria-label="Delete message" disabled={disabled} onClick={() => setConfirm(true)}><Trash2 size={15}/></button>}
    </small>
    {confirm && <div className="mail-actions">
      <button onClick={() => setConfirm(false)}>Cancel</button>
      <button disabled={disabled} onClick={remove}>Delete for both</button>
    </div>}
  </div>;
}
