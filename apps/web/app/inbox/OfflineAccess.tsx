"use client";

import { useState } from "react";
import { KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { inbox, InboxError, type Mailbox, type OfflineMailbox } from "../../src/inbox";
import { createDevice, forgetDevice, loadDevice, restoreDevice, saveDevice, type MailDevice } from "../../src/mail-crypto";
import { matches, readMail, withDeviceLock } from "./offlineTransport";
import { DemoTimer, TimerSelect } from "./OfflineTimer";
import type { TtlHours } from "../../src/offline-crypto";

type Enrollment = Awaited<ReturnType<typeof createDevice>>;
type Props = { actor: string; disabled: boolean; refresh: () => Promise<void> };

async function install(device: MailDevice, previousKey: string | null, publish: () => Promise<void>) {
  const actor = device.userId;
  return withDeviceLock(actor, async () => {
    const { box } = await readMail(actor);
    const existing = await loadDevice(actor);
    if ((box.device?.keyId ?? null) !== previousKey || (existing && matches(existing, box.devices))) {
      throw new InboxError(409, "A device changed in another window. Check the device list.");
    }
    if (existing) await forgetDevice(actor, existing.deviceId);
    // Save the private keys before making this device addressable. A lost POST
    // response must never orphan a successful registration on the server.
    await saveDevice(device);
    await publish();
  });
}

export function Enroll({ actor, disabled, refresh, timersMs }: Props & { timersMs: Mailbox["timersMs"] }) {
  const [hours, setHours] = useState<TtlHours>(24);
  const [bundle, setBundle] = useState<Enrollment>();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = disabled || busy;

  async function generate() {
    if (locked) return;
    setBusy(true); setError(""); setSaved(false);
    try { setBundle(await createDevice(actor)); }
    catch { setError("This browser couldn’t create secure keys. Use a trusted browser with private storage available."); }
    finally { setBusy(false); }
  }
  async function enable() {
    if (locked || !bundle || !saved) return;
    setBusy(true); setError("");
    const { identity: { keyId, publicKey }, registration, device, backup } = bundle;
    try {
      await install(device, null, () => inbox("/offline/enable", {
        actor, keyId, publicKey, retentionHours: hours, backup, registration
      }));
    } catch (e) {
      setError(e instanceof InboxError ? e.message : "Couldn’t confirm enrollment. Check the connection and browser storage, then refresh.");
    } finally {
      setBundle(undefined); setSaved(false);
      await refresh(); setBusy(false);
    }
  }

  return <div className="mail-enroll">
    <span className="mail-symbol"><ShieldCheck size={21}/></span>
    <h3>Reach someone while they’re away</h3>
    <p>Both people opt in. Your browser encrypts a copy for each linked device.
      The server stores encrypted text and sees who exchanged it and when.</p>
    <label className="mail-option">
      <span><strong>Offline retention</strong>
        <small>Messages expire at the shorter of your limits, even if unread. Either person can still save a copy.</small>
        <DemoTimer timersMs={timersMs} hours={hours}/>
      </span>
      <TimerSelect label="Offline retention" value={hours} change={setHours} disabled={locked} />
    </label>
    {error && <p role="alert" className="mail-warning">{error}</p>}
    {!bundle ? <>
      <p className="mail-privacy"><KeyRound size={16}/> Save a recovery code to link up to five devices or replace lost ones.
        New devices receive future messages only.</p>
      <button className="mail-primary" disabled={locked} onClick={() => void generate()}>
        Create recovery code
      </button>
    </> : <>
      <div className="mail-secret">
        <strong>Save your recovery code</strong>
        <p>Keep this code in a password manager. You’ll see it only during setup.
          Anyone with your code and account access can link a device.</p>
        <textarea readOnly rows={2} aria-label="Your recovery code" value={bundle.code}
          autoComplete="off" spellCheck={false} onFocus={e => e.target.select()} />
        <label><input type="checkbox" checked={saved} disabled={locked}
          onChange={e => setSaved(e.target.checked)}/> I saved my recovery code</label>
      </div>
      <div className="mail-actions">
        <button className="mail-primary" disabled={locked || !saved} onClick={() => void enable()}>
          Enable offline messages
        </button>
        <button disabled={locked} onClick={() => setBundle(undefined)}>Cancel</button>
      </div>
    </>}
  </div>;
}

export function LinkDevice({ actor, disabled, refresh, box, settings }: Props & {
  box: OfflineMailbox; settings: () => void;
}) {
  const [code, setCode] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = disabled || busy;
  const { backup, device: identity, devices } = box;
  async function link(replace: boolean) {
    if (locked || !code.trim() || !backup || !identity) return;
    setBusy(true); setError("");
    const { publicKey, keyId } = identity;
    try {
      // The recovery code is only used locally to certify a fresh device.
      const { device, registration } = await restoreDevice({ userId: actor, publicKey, keyId }, backup, code)
        .catch(() => { throw new InboxError(400, "Check your recovery code and try again."); });
      await install(device, keyId, () => inbox("/offline/link", {
        actor, keyId, registration, replace, ...(replace && { expectedDeviceIds: devices.map(d => d.deviceId) })
      }));
    } catch (e) {
      setError(e instanceof InboxError ? e.message : "Couldn’t link this browser. Check your connection and browser storage.");
    } finally {
      setCode(""); setReplacing(false);
      await refresh(); setBusy(false);
    }
  }

  return <div className="mail-enroll">
    <span className="mail-symbol"><LockKeyhole size={21}/></span>
    <h3>This browser doesn’t have your key</h3>
    {error && <p className="mail-warning" role="alert">{error}</p>}
    {identity?.version === 2 && backup ? <>
      <p>Enter your recovery code to receive future messages here. Older messages stay on the devices that received them.</p>
      <label className="mail-code-entry">Recovery code
        <input aria-label="Recovery code" type="password" autoComplete="off" spellCheck={false} autoCapitalize="none"
          value={code} maxLength={128} disabled={locked || replacing} onChange={e => { setError(""); setCode(e.target.value); }}/>
      </label>
      {replacing ? <div className="mail-danger" role="group" aria-label="Recover lost devices">
        <strong>Revoke every linked device?</strong>
        <p>This removes all {devices.length} existing devices and their message copies from the server.
          Other people keep their copies until deletion or expiry. Only this browser will receive new messages.</p>
        <div className="mail-actions">
          <button autoFocus disabled={busy} onClick={() => setReplacing(false)}>Cancel</button>
          <button disabled={locked} onClick={() => void link(true)}>Revoke and recover</button>
        </div>
      </div> : <>
        {devices.length >= 5 && <p>All five device slots are in use. Revoke one in Settings to link this browser.</p>}
        <div className="mail-actions">
          <button className="mail-primary" disabled={locked || !code.trim() || devices.length >= 5}
            onClick={() => void link(false)}>Link this device</button>
          <button disabled={locked || !code.trim()} onClick={() => setReplacing(true)}>Recover and replace devices</button>
        </div>
        <p>Lost the code? Return to a linked browser, or disable offline messages in Settings to start over.
          Disabling deletes offline history for both people.</p>
      </>}
    </> : <p>Return to the original browser to read existing messages. To start over with linked devices, disable offline messages
      in Settings. This deletes offline messages for both people.</p>}
    <button onClick={settings}>Open settings</button>
  </div>;
}
