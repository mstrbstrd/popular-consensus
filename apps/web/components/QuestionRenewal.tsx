"use client";

import Link from "next/link";
import { History, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { splitCamel } from "./copy";
import { AppealTime } from "./SettlementPanel";
import "./question-renewal.css";

export type Resubmission = {
  originalQuestionId: string | null;
  successorQuestionId: string | null;
  expiredAt: string | null;
  eligibleAt: string | null;
  ready: boolean;
  submissionId?: string;
  submissionStatus?: string;
};

type RecordItem = {
  id: string; reasonCode: string; ruling: string; finalRuling: string | null; settledAt?: string | null;
  evidenceHash?: string; resolutionHash?: string;
};
type Filing = {
  id: string; challengeId: string | null; resultChallengeId: string | null;
  appeal: string; status: string; resolution: string | null; resolvedAt: string | null;
};
type Props = {
  id: string; actor?: string; author: string; title: string; review: Resubmission;
  apiCall: <T>(path: string, init?: RequestInit) => Promise<T>;
  refresh: () => Promise<void>;
};

function DisputeRecord({ id, actor, apiCall }: Pick<Props, "id" | "actor" | "apiCall">) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [record, setRecord] = useState<{ items: RecordItem[]; filings: Filing[] }>();
  useEffect(() => {
    if (!open || record) return;
    const controller = new AbortController();
    const path = "/questions/" + encodeURIComponent(id);
    const user = actor ? "?userId=" + encodeURIComponent(actor) : "";
    const options = { signal: controller.signal, cache: "no-store" as const };
    setError("");
    void Promise.all([
      apiCall<{ challenges: RecordItem[]; resultChallenges?: RecordItem[] }>(path + "/history" + user, options),
      apiCall<{ appeals: Filing[] }>(path + "/challenge-appeals" + user, options)
    ]).then(([history, { appeals }]) => {
      if (!controller.signal.aborted) setRecord({ items: [...history.challenges, ...(history.resultChallenges ?? [])], filings: appeals });
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load the original dispute. Reopen to retry."); });
    return () => controller.abort();
  }, [open, record, id, actor, apiCall]);
  return <details id="dispute-history" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Original dispute history</summary>
    {error ? <p role="alert">{error}</p> : !record ? <p>Loading history…</p> :
      record.items.map(challenge => <article key={challenge.id}>
        <strong>{splitCamel(challenge.reasonCode)} · {splitCamel(challenge.ruling)}</strong>
        {record.filings.filter(f => f.challengeId === challenge.id || f.resultChallengeId === challenge.id).map(f =>
          <div key={f.id}><p>Appeal · {f.appeal}</p><p><b>{f.status === "Expired" ? "No final decision" : splitCamel(f.status)}</b>
            {f.resolvedAt && <> · <AppealTime value={f.resolvedAt} /></>}</p>{f.resolution && <p>{f.resolution}</p>}</div>)}
        {challenge.settledAt && <p>{challenge.finalRuling === "Expired" ? "Bonds refunded" : "Settled"} · <AppealTime value={challenge.settledAt}/></p>}
        {challenge.evidenceHash && <small>Evidence reference · {challenge.evidenceHash}</small>}
        {challenge.resolutionHash && <small>Ruling reference · {challenge.resolutionHash}</small>}
      </article>)}
  </details>;
}

export function QuestionRenewal({ id, actor, author, title, review, apiCall, refresh }: Props) {
  const [editing, setEditing] = useState(false);
  const [question, setQuestion] = useState(title);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const mine = actor === author;
  const status = review.submissionStatus ?? (submitted ? "Pending" : null);
  const original = review.originalQuestionId;
  const next = review.successorQuestionId;
  const expired = !!review.expiredAt && !!review.eligibleAt;
  if (!expired && !original) return null;

  async function submit() {
    if (!actor || !mine || !review.ready || sending || status || !body.trim() || !question.trim()) return;
    setSending(true); setError("");
    try {
      await apiCall("/questions/" + encodeURIComponent(id) + "/resubmit", {
        method: "POST", body: JSON.stringify({ actor, title: question.trim(), body: body.trim() })
      });
      setSubmitted(true); setEditing(false); setBody("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm submission. Check Question review before retrying.");
    } finally { setSending(false); }
  }
  return <section className="panel question-renewal" aria-label="Question resubmission">
    <h2><History size={20}/>{expired ? "Question resubmission" : "Resubmitted question"}</h2>
    {original && <p>This question has its own review and vote. <Link href={"/q/" + encodeURIComponent(original)}>
      View the earlier question and dispute</Link></p>}
    {expired && <>
      {next ? <p>The author returned with a new draft. <Link href={"/q/" + encodeURIComponent(next)}>View the new question</Link></p> :
        mine && status ? <p role="status"><b>{status === "Pending" ? "Awaiting moderator review" : splitCamel(status)}</b>
          {" · "}<Link href="/moderation">View submission</Link></p> :
        mine && review.ready ? <p>Seven days have passed. You can submit one revised question to the same group for fresh review.</p> :
          <p>The author may submit a revision seven days after expiry. The waiting period ends <AppealTime value={review.eligibleAt!}/>.</p>}
      <p>The original dispute stays on record. Votes, pledges and bond balances stay with the original question.</p>
    </>}
    <DisputeRecord id={expired ? id : original!} actor={actor} apiCall={apiCall} />
    {expired && mine && review.ready && !next && !status && (!editing ?
      <button type="button" onClick={() => setEditing(true)}><RotateCcw size={16}/> Resubmit question</button> :
      <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <label>Revised question<input value={question} maxLength={240} required onChange={e => setQuestion(e.target.value)} /></label>
        <label>New description<textarea rows={4} value={body} maxLength={10000} required
          placeholder="Explain your proposal and address the original concern." onChange={e => setBody(e.target.value)} /></label>
        <p>The audience and sponsor disclosure stay the same. This sends your draft to moderators without posting a bond.</p>
        {error && <p role="alert">{error}</p>}
        <div className="button-row">
          <button disabled={sending || !body.trim() || !question.trim()}>{sending ? "Submitting…" : "Send for fresh review"}</button>
          <button type="button" disabled={sending} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>)}
  </section>;
}
