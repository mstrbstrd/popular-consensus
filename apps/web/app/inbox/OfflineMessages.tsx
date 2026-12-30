"use client";

import { useState } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { inbox, InboxError, type Mailbox, type OfflineMailbox } from "../../src/inbox";
import { ensureDevice, fingerprint, forgetDevice, loadDevice, type TtlHours } from "../../src/offline-crypto";
import { DemoTimer, TimerSelect } from "./OfflineTimer";
import { OfflineThreads } from "./OfflineThreads";

type Props = { box: Mailbox; disabled: boolean; onRefresh: () => Promise<void> };

// Serialize enrollment and removal in this browser. Without a cross-tab lock
// never rotate a stored key, as another tab may be registering it right now.
function changeDevice(userId: string, action: (exclusive: boolean) => Promise<void>) {
  return navigator.locks ? navigator.locks.request("pc-offline:" + userId, () => action(true)) : action(false);
}

function useRegistration({ box, disabled, onRefresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const actor = box.me.id;
  async function change(action: "enable" | "retention" | "disable" | "turnOff" | "clear", retentionHours?: TtlHours) {
    if (busy || disabled) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (action === "enable") {
        await changeDevice(actor, async exclusive => {
          const local = await loadDevice(actor);
          if (local && exclusive) {
            const fresh = await inbox<OfflineMailbox>("/offline?userId=" + encodeURIComponent(actor));
            if (fresh.userId !== actor || fresh.device) return;
            await forgetDevice(actor, local.keyId);
          }
          const { publicKey, keyId } = await ensureDevice(actor);
          await inbox("/offline/enable", { actor, publicKey, keyId, retentionHours });
        });
      } else if (box.offline) {
        const { keyId } = box.offline;
        if (action === "retention") {
          await inbox("/offline/retention", { actor, keyId, retentionHours });
          setNotice("Retention saved");
        } else if (action === "clear") {
          await inbox("/offline/delete", { actor, keyId });
          setNotice("Offline history cleared");
        } else {
          await changeDevice(actor, async () => {
            const local = await loadDevice(actor).catch(() => null);
            if (action === "turnOff") await inbox("/settings", { actor, allowMessages: false, keyId });
            else await inbox("/offline/disable", { actor, keyId });
            if (local) await forgetDevice(actor, local.keyId);
          });
          setNotice("Offline messages disabled");
        }
      }
    } catch (e) {
      setError(e instanceof InboxError ? e.message : "Couldn’t update this device. Check your connection and browser storage.");
    } finally { await onRefresh(); setBusy(false); }
  }
  const status = error ? <p role="alert" className="mail-warning">{error}</p> :
    (busy || notice) && <p role="status" className="mail-note">{busy ? "Saving…" : notice}</p>;
  return { change, status, locked: busy || disabled };
}

export function OfflineSettings(props: Props & { confirmOff: boolean; cancel: () => void; open: () => void }) {
  const { box, confirmOff, cancel, open } = props;
  const { change, status, locked } = useRegistration(props);
  const [prompt, setPrompt] = useState<"clear" | "disable">();
  const action = confirmOff ? "turnOff" : prompt;
  const dismiss = () => { setPrompt(undefined); cancel(); };
  const device = box.offline;
  return <section className="mail-device" aria-label="Offline delivery settings">
    {status}
    {!device ? <div className="mail-option">
      <span><strong>Offline messages</strong><small>Choose a browser to receive encrypted messages.</small></span>
      <button onClick={open}>Set up</button>
    </div> : action ? <div className="mail-danger" role="group" aria-labelledby="offline-confirm">
      <strong id="offline-confirm">{action === "clear" ? "Clear all offline history?" :
        confirmOff ? "Turn off all private chats?" : "Disable offline messages?"}</strong>
      <p>This deletes all your offline messages for you and everyone you exchanged them with.
        {action === "clear" ? " Your registered browser and retention settings stay the same." :
          confirmOff ? " Your registered browser is removed and live chats close." :
          " Your registered browser is removed. Live P2P stays available."}</p>
      <div className="mail-actions">
        <button autoFocus disabled={locked} onClick={dismiss}>Cancel</button>
        <button disabled={locked} onClick={() => void change(action).then(dismiss)}>
          {action === "clear" ? "Clear for everyone" : confirmOff ? "Turn off and delete" : "Disable and delete"}
        </button>
      </div>
    </div> : <>
      <label className="mail-option">
        <span><strong>Offline retention</strong>
          <small>A shorter limit also applies to existing messages from the time they were sent. A longer limit only affects new messages.</small>
          <DemoTimer timersMs={box.timersMs} hours={device.retentionHours}/>
        </span>
        <TimerSelect label="Offline retention" value={device.retentionHours} disabled={locked}
          change={n => void change("retention", n)} />
      </label>
      <div className="mail-device-actions">
        <details><summary>Registered key</summary><code>{fingerprint(device.keyId)}</code></details>
        <button disabled={locked} onClick={() => setPrompt("clear")}>Clear offline history</button>
        <button disabled={locked} onClick={() => setPrompt("disable")}>Disable offline messages</button>
      </div>
    </>}
  </section>;
}

export function OfflineMessages(props: Props & { target: string; initialPeer?: string; onSettings: () => void }) {
  const { box, onSettings } = props;
  const [hours, setHours] = useState<TtlHours>(24);
  const { change, status, locked } = useRegistration(props);
  if (!box.settings.allowMessages) return <div className="mail-empty">
    <LockKeyhole size={24}/><h3>Private chats are off</h3>
    <button onClick={onSettings}>Open settings</button>
  </div>;
  if (box.offline) return <OfflineThreads key={box.offline.keyId} {...props} registration={box.offline} />;
  return <div className="mail-enroll">
    <span className="mail-symbol"><ShieldCheck size={21}/></span>
    <h3>Reach someone while they’re away</h3>
    <p>Both people opt in. Your browser encrypts each message before sending it.
      The server stores encrypted text and sees who exchanged it and when.</p>
    <label className="mail-option">
      <span><strong>Offline retention</strong>
        <small>Messages expire at the shorter of your limits, even if unread. Either person can still save a copy.</small>
        <DemoTimer timersMs={box.timersMs} hours={hours}/>
      </span>
      <TimerSelect label="Offline retention" value={hours} change={setHours} disabled={locked} />
    </label>
    <p className="mail-privacy"><LockKeyhole size={16}/> Only this browser can open your offline messages.
      Clearing its site data loses the key. Use a trusted device.</p>
    {status}
    <button className="mail-primary" disabled={locked} onClick={() => void change("enable", hours)}>
      Enable offline messages
    </button>
  </div>;
}
