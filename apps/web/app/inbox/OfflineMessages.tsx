"use client";

import { useEffect, useState } from "react";
import { LockKeyhole, Monitor } from "lucide-react";
import { inbox, InboxError, type Mailbox } from "../../src/inbox";
import { fingerprint, forgetDevice as forgetLegacy, type TtlHours } from "../../src/offline-crypto";
import { forgetDevice, loadDevice } from "../../src/mail-crypto";
import { Enroll } from "./OfflineAccess";
import { DemoTimer, TimerSelect } from "./OfflineTimer";
import { OfflineThreads } from "./OfflineThreads";
import { matches, withDeviceLock } from "./offlineTransport";

type Props = { box: Mailbox; disabled: boolean; onRefresh: () => Promise<void> };
type Action = "clear" | "disable" | "turnOff" | "revoke";

function useRegistration({ box, disabled, onRefresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const actor = box.me.id;
  async function change(action: Action | "retention", retentionHours?: TtlHours, deviceId?: string) {
    if (busy || disabled || !box.offline) return;
    setBusy(true); setError(""); setNotice("");
    const { keyId, version } = box.offline;
    try {
      if (action === "retention") {
        await inbox("/offline/retention", { actor, keyId, retentionHours });
        setNotice("Retention saved");
      } else if (action === "clear") {
        await inbox("/offline/delete", { actor, keyId });
        setNotice("Offline history cleared");
      } else {
        await withDeviceLock(actor, async () => {
          const local = await loadDevice(actor).catch(() => null);
          if (action === "revoke") {
            await inbox("/offline/revoke", { actor, keyId, deviceId });
            if (local && local.deviceId === deviceId) await forgetDevice(actor, local.deviceId);
            setNotice("Device revoked");
            return;
          }
          const guard = version === 2 ? { expectedDeviceIds: box.devices.map(d => d.deviceId) } : {};
          if (action === "turnOff") await inbox("/settings", { actor, allowMessages: false, keyId, ...guard });
          else await inbox("/offline/disable", { actor, keyId, ...guard });
          if (version === 1) await forgetLegacy(actor, keyId);
          else if (local?.keyId === keyId) await forgetDevice(actor, local.deviceId);
        });
      }
    } catch (e) {
      setError(e instanceof InboxError ? e.message : "Couldn’t update this device. Check your connection and browser storage.");
    } finally { await onRefresh(); setBusy(false); }
  }
  const status = error ? <p role="alert" className="mail-warning">{error}</p> :
    (busy || notice) && <p role="status" className="mail-note">{busy ? "Saving…" : notice}</p>;
  return { change, status, locked: busy || disabled };
}

function DeviceList({ box, locked, revoke }: { box: Mailbox; locked: boolean; revoke: (id: string) => void }) {
  const [current, setCurrent] = useState<string>();
  const actor = box.me.id;
  useEffect(() => {
    let visible = true;
    void loadDevice(actor).then(local => {
      if (visible) setCurrent(local && matches(local, box.devices) ? local.deviceId : "");
    }).catch(() => setCurrent(""));
    return () => { visible = false; };
  }, [actor, box.devices]);
  return <section aria-label="Device management">
    <h3>Linked devices</h3>
    <p>To link another browser, open Offline messages there and enter your recovery code. New devices receive future messages only.</p>
    <ul className="mail-devices">
      {box.devices.map(d => {
        const mine = current === d.deviceId;
        return <li key={d.deviceId}>
          <Monitor size={18} aria-hidden/>
          <div>
            <strong>{mine ? "This device" : "Browser"} · {d.deviceId.slice(0, 8).toUpperCase()}</strong>
            <small>Linked {new Date(d.createdAt).toLocaleDateString()} · {d.remaining} one-time keys</small>
            {d.remaining < 12 && !mine && <small>Open the inbox on this device to replenish keys.</small>}
          </div>
          {box.devices.length > 1 && current !== undefined && <button disabled={locked}
            aria-label={mine ? "Revoke this device" : "Revoke other device"} onClick={() => revoke(d.deviceId)}>Revoke</button>}
        </li>;
      })}
    </ul>
  </section>;
}

export function OfflineSettings(props: Props & { confirmOff: boolean; cancel: () => void; open: () => void }) {
  const { box, confirmOff, cancel, open } = props;
  const { change, status, locked } = useRegistration(props);
  const [prompt, setPrompt] = useState<{ action: Action; id?: string }>();
  const action = confirmOff ? "turnOff" : prompt?.action;
  const dismiss = () => { setPrompt(undefined); cancel(); };
  const account = box.offline;
  const titles = { clear: "Clear all offline history?", disable: "Disable offline messages?", turnOff: "Turn off all private chats?",
    revoke: "Revoke device " + prompt?.id?.slice(0, 8).toUpperCase() + "?" };
  const buttons = { clear: "Clear for everyone", disable: "Disable and delete", turnOff: "Turn off and delete", revoke: "Confirm revocation" };
  return <section className="mail-device" aria-label="Offline delivery settings">
    {status}
    {!account ? <div className="mail-option">
      <span><strong>Offline messages</strong><small>Choose a browser to receive encrypted messages.</small></span>
      <button onClick={open}>Set up</button>
    </div> : action ? <div className="mail-danger" role="group" aria-labelledby="offline-confirm">
      <strong id="offline-confirm">{titles[action]}</strong>
      {action === "revoke" ? <p>This device stops receiving messages and its copies are removed from the server.
        Other devices keep their copies. A disconnected device may still show messages until expiry or reconnection.</p> :
        <p>This deletes all your offline messages for you and everyone you exchanged them with.
          {action === "clear" ? " Your linked devices and retention settings stay the same." :
            confirmOff ? " All devices lose access and live chats close." :
            " All devices lose access. Live P2P stays available."}</p>}
      <div className="mail-actions">
        <button autoFocus disabled={locked} onClick={dismiss}>Cancel</button>
        <button disabled={locked} onClick={() => void change(action, undefined, prompt?.id).then(dismiss)}>
          {buttons[action]}
        </button>
      </div>
    </div> : <>
      <label className="mail-option">
        <span><strong>Offline retention</strong>
          <small>A shorter limit also applies to existing messages from the time they were sent. A longer limit only affects new messages.</small>
          <DemoTimer timersMs={box.timersMs} hours={account.retentionHours}/>
        </span>
        <TimerSelect label="Offline retention" value={account.retentionHours} disabled={locked}
          change={n => void change("retention", n)} />
      </label>
      {account.version === 2 ? <DeviceList box={box} locked={locked} revoke={id => setPrompt({ action: "revoke", id })}/> :
        <p className="mail-note">Your old inbox is read-only. Disable it and set it up again to link devices.
          Disabling deletes all prior offline messages for both people.</p>}
      <div className="mail-device-actions">
        <details><summary>Registered key</summary><code>{fingerprint(account.keyId)}</code></details>
        <button disabled={locked} onClick={() => setPrompt({ action: "clear" })}>Clear offline history</button>
        <button disabled={locked} onClick={() => setPrompt({ action: "disable" })}>Disable offline messages</button>
      </div>
    </>}
  </section>;
}

export function OfflineMessages(props: Props & { target: string; initialPeer?: string; onSettings: () => void }) {
  const { box, onSettings } = props;
  if (!box.settings.allowMessages) return <div className="mail-empty">
    <LockKeyhole size={24}/><h3>Private chats are off</h3>
    <button onClick={onSettings}>Open settings</button>
  </div>;
  if (box.offline) return <OfflineThreads key={box.offline.keyId} {...props} registration={box.offline} />;
  return <Enroll actor={box.me.id} disabled={props.disabled} timersMs={box.timersMs} refresh={props.onRefresh}/>;
}
