"use client";

import { type FormEvent, useId, useState } from "react";

type QuestionContext = { questionRef: string; questionVersion: number; questionBodyHash: string };
type HelpRequestProps = {
  questionRef?: string;
  questionVersion?: number;
  questionBodyHash?: string;
  apiBase?: string;
  className?: string;
};
type LocalReceipt = {
  caseId: string;
  filedAt: string;
  status: "Recorded";
  scope: "LocalRehearsal";
  reviewerAssigned: false;
  contextStatus: "FilerSuppliedUnverified" | "NotProvided";
};
type PreparedRequest = {
  requestId: string;
  caseId: string;
  capability: string;
  reasonCode: string;
  context: QuestionContext | null;
};

const reasons = [
  ["AccessProblem", "I need help getting access"],
  ["MissingConfirmation", "I can’t confirm what happened"],
  ["QuestionConcern", "The wording or choices concern me"],
  ["OtherProcessIssue", "Another process problem"]
] as const;
const defaultApiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

function currentContext(props: HelpRequestProps): QuestionContext | null {
  return props.questionRef && /^question-[A-Za-z0-9_-]{1,120}$/.test(props.questionRef)
    && Number.isInteger(props.questionVersion) && props.questionVersion! > 0
    && props.questionBodyHash && /^sha256:[a-f0-9]{64}$/.test(props.questionBodyHash)
    ? { questionRef: props.questionRef, questionVersion: props.questionVersion!, questionBodyHash: props.questionBodyHash }
    : null;
}

function prepareReference(reasonCode: string, context: QuestionContext | null): PreparedRequest {
  if (!globalThis.crypto?.getRandomValues) throw new Error("This device could not prepare a private checking reference. No filing was sent.");
  const requestBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const secretBytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const randomId = Array.from(requestBytes, (value) => value.toString(16).padStart(2, "0")).join("");
  const secret = btoa(String.fromCharCode(...secretBytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  return { requestId: `hrq_${randomId}`, caseId: `help_${randomId}`, capability: `pc_help_${secret}`, reasonCode, context };
}

export function HelpRequest(props: HelpRequestProps) {
  const id = useId();
  const context = currentContext(props);
  const [reasonCode, setReasonCode] = useState<string>("AccessProblem");
  const [attachedContext, setAttachedContext] = useState<QuestionContext | null>(null);
  const attached = attachedContext && context && attachedContext.questionRef === context.questionRef
    && attachedContext.questionVersion === context.questionVersion && attachedContext.questionBodyHash === context.questionBodyHash
    ? attachedContext : null;
  const [prepared, setPrepared] = useState<PreparedRequest | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [receipt, setReceipt] = useState<LocalReceipt | null>(null);
  const [checkingReference, setCheckingReference] = useState("");
  const [checkedReceipt, setCheckedReceipt] = useState<LocalReceipt | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"filing" | "checking" | null>(null);
  const secretReference = prepared ? `${prepared.caseId}.${prepared.capability}` : "";

  async function call(path: string, body: Record<string, unknown>) {
    const response = await fetch(`${props.apiBase ?? defaultApiBase}${path}`, {
      method: "POST", headers: { "content-type": "application/json" },
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "This local help step is unavailable.");
    const next = data.receipt as LocalReceipt | undefined;
    if (!next || !/^help_[a-f0-9]{32}$/.test(next.caseId) || next.status !== "Recorded" || next.scope !== "LocalRehearsal"
      || next.reviewerAssigned !== false || !Number.isFinite(Date.parse(next.filedAt))) {
      throw new Error("The reply did not confirm a local record. Keep your reference and check this same request.");
    }
    return next;
  }

  function prepareRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || prepared) return;
    setMessage("");
    try {
      const next = prepareReference(reasonCode, attached);
      setPrepared(next);
      setCheckingReference(`${next.caseId}.${next.capability}`);
      setAttempted(false);
      setReceipt(null);
      setCheckedReceipt(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No checking reference could be prepared. No filing was sent.");
    }
  }

  async function fileRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !prepared || receipt) return;
    setBusy("filing");
    setAttempted(true);
    setMessage("");
    setCheckedReceipt(null);
    try {
      const nextReceipt = await call("/demo/help-requests", {
        requestId: prepared.requestId, capability: prepared.capability, reasonCode: prepared.reasonCode, ...(prepared.context ?? {})
      });
      if (nextReceipt.caseId !== prepared.caseId) throw new Error("The reply did not match this prepared request. Keep its reference and check its status.");
      setReceipt(nextReceipt);
    } catch (error) {
      setMessage(error instanceof Error && error.message !== "Failed to fetch"
        ? error.message : "We could not confirm what happened. Keep this reference. Check its status or retry this same prepared request.");
    } finally {
      setBusy(null);
    }
  }

  async function checkRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parts = /^(help_[a-f0-9]{32})\.(pc_help_[A-Za-z0-9_-]{43})$/.exec(checkingReference.trim());
    setCheckedReceipt(null);
    setMessage("");
    if (!parts) {
      setMessage("Paste the complete private checking reference from your saved receipt.");
      return;
    }
    setBusy("checking");
    try {
      const checked = await call("/demo/help-requests/status", { caseId: parts[1], capability: parts[2] });
      if (checked.caseId !== parts[1]) throw new Error("The reply did not match this checking reference. Its status remains uncertain.");
      setCheckedReceipt(checked);
      if (prepared?.caseId === checked.caseId && prepared.capability === parts[2]) {
        setReceipt(checked);
        setAttempted(true);
      }
    } catch (error) {
      setMessage(error instanceof Error && error.message !== "Failed to fetch"
        ? error.message : "Checking is unavailable. Your request may still be recorded locally.");
    } finally {
      setBusy(null);
    }
  }

  function saveReceipt() {
    if (!prepared || !secretReference) return;
    const text = [
      "Popular Consensus — private local help reference",
      `Private checking reference: ${secretReference}`,
      `Prepared request ID: ${prepared.requestId}`,
      `Reason: ${reasons.find(([value]) => value === prepared.reasonCode)?.[1] ?? prepared.reasonCode}`,
      ...(receipt ? [`Recorded by the local operator’s clock: ${receipt.filedAt}`] : ["Prepared reference only. This does not confirm that a request was filed."]),
      ...(prepared.context ? [
        `Context supplied by the filer, unverified: ${prepared.context.questionRef}`,
        `Question version: ${prepared.context.questionVersion}`,
        `Question body reference: ${prepared.context.questionBodyHash}`
      ] : ["No question context supplied."]),
      "No independent reviewer is assigned.",
      "This is not an authoritative appeal or independent timestamp. It does not change votes, results or deadlines.",
      "Keep this checking reference private. Anyone holding it can check this local case."
    ].join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "popular-consensus-local-help-receipt.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <details className={`civic-actions-panel help-request ${props.className ?? ""}`}>
      <summary>Get help for free</summary>
      <p>This local rehearsal can record a process concern without an account, token or fee. Use fictional examples only.</p>
      <p>The demo operator can see your reason, any attached question reference, timing and connection details. This request does not include whether you voted. Timing may still link your visits.</p>
      <p>No independent reviewer is assigned. Filing does not change votes, results or deadlines, and does not establish an authoritative appeal.</p>
      {!prepared ? (
        <form onSubmit={prepareRequest}>
          <label className="field-label" htmlFor={`${id}-reason`}>
            What kind of help do you need?
            <select id={`${id}-reason`} value={reasonCode} disabled={Boolean(busy)} onChange={(event) => setReasonCode(event.target.value)}>
              {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {context ? (
            <label className="help-request-context">
              <input type="checkbox" checked={Boolean(attached)} disabled={Boolean(busy)} onChange={(event) => setAttachedContext(event.target.checked ? context : null)} />
              <span>Attach this question version ({context.questionRef}, version {context.questionVersion})</span>
            </label>
          ) : null}
          <p className="action-hint">Attached context is recorded as supplied, without checking the question or whether you took part. Do not send an answer, name, voting pass or secret.</p>
          <button type="submit" disabled={Boolean(busy)}>Prepare private checking reference</button>
        </form>
      ) : (
        <section className="help-request-receipt" aria-label="Private local help receipt">
          <h3>{receipt ? "Recorded locally" : "Private checking reference prepared"}</h3>
          {receipt ? <p>Local operator’s clock: <time dateTime={receipt.filedAt}>{receipt.filedAt}</time>. No independent reviewer is assigned.</p>
            : <p>{attempted ? "A filing was attempted. Its outcome may still be uncertain; checking cannot file another request." : "Nothing has been filed yet. Save this reference privately before filing."}</p>}
          <p>Reason: {reasons.find(([value]) => value === prepared.reasonCode)?.[1]}.</p>
          <p>{prepared.context ? `Unverified context: ${prepared.context.questionRef}, version ${prepared.context.questionVersion}.` : "No question context supplied."}</p>
          <label className="field-label" htmlFor={`${id}-receipt`}>
            Private checking reference
            <textarea id={`${id}-receipt`} readOnly value={secretReference} spellCheck={false} autoComplete="off" />
          </label>
          <p>Save this privately before leaving or starting a separate request. It is kept only on this page; there is no recovery route for a lost secret. Anyone holding it can check this case.</p>
          <button type="button" onClick={saveReceipt}>Save private receipt</button>
          {!receipt ? <form onSubmit={fileRequest}><button type="submit" disabled={Boolean(busy)}>{busy === "filing" ? "Recording request…" : attempted ? "Retry this same request" : "Record local help request"}</button></form> : null}
          <p className="action-hint">{attempted ? "Retrying keeps these exact details and the original filing time if it was already recorded. A separate request is a new filing." : "These details are fixed to this checking reference. Preparing it sent nothing to the server."}</p>
          <button type="button" disabled={Boolean(busy)} onClick={() => { setPrepared(null); setReceipt(null); setAttempted(false); setMessage(""); }}>
            {attempted ? "Prepare a separate request" : "Change prepared details"}
          </button>
        </section>
      )}
      <form onSubmit={checkRequest}>
        <h3>Check an existing request</h3>
        <p>Checking only reads its local status. It never files another request.</p>
        <label className="field-label" htmlFor={`${id}-check`}>
          Saved private checking reference
          <input id={`${id}-check`} type="password" autoComplete="off" spellCheck={false} value={checkingReference} disabled={Boolean(busy)} onChange={(event) => setCheckingReference(event.target.value)} />
        </label>
        <button type="submit" disabled={Boolean(busy) || !checkingReference.trim()}>{busy === "checking" ? "Checking…" : "Check local request"}</button>
      </form>
      {checkedReceipt ? <p role="status">Recorded locally at {checkedReceipt.filedAt} by the local operator’s clock. No independent reviewer is assigned. Votes, results and deadlines are unchanged.</p> : null}
      {message ? <p role="status" className="message">{message}</p> : null}
    </details>
  );
}
