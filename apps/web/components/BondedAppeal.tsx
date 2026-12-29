"use client";

import { useEffect, useState } from "react";
import { Scale } from "lucide-react";
import { splitCamel } from "./copy";
import { useDemoDeadline } from "./DemoBallot";
import { AppealTime, SettlementPanel, expiredAppeal, type ReviewChallenge } from "./SettlementPanel";

type Review = {
  status: string;
  active: boolean;
  eligible: boolean;
  canSettle: boolean;
  assignment: { id: string; status: string; jurorId: string; conflictStatus: string } | null;
  appeal?: string;
  evidence?: string;
  resolution?: string;
};

type Props = {
  challenge: ReviewChallenge;
  questionId: string;
  actor?: string;
  proposer: string;
  base: string;
  result: boolean;
  curator: boolean;
  apiCall: <T>(path: string, init?: RequestInit) => Promise<T>;
  onRefresh: () => Promise<void>;
};

// Keep actions bound to the account and the case. A refresh may reveal another
// pending appeal on the same challenge or a previously absent decision.
export function BondedAppeal(props: Props) {
  const { actor, challenge } = props;
  if (actor && challenge.ruling === "Remanded" && challenge.appealId) {
    return <RemandReviews key={[actor, props.questionId, challenge.id].join("/")} {...props} actor={actor} />;
  }
  return <ReviewPanel key={[actor, challenge.id, challenge.appealId, challenge.appealStatus].join("/")} {...props} />;
}

type Filing = {
  id: string; questionId: string; challengeId: string | null; resultChallengeId: string | null;
  appellantId: string; status: string; resolvedAt: string | null; resolvedBy: string | null;
  escalationAt: string | null; councilAt: string | null; arbitrationAt: string | null; refundAt: string | null;
};

// The question summary identifies only one appeal. A remand allows both parties
// to file, so refresh their separate deadlines with each new question snapshot.
function RemandReviews(props: Props & { actor: string }) {
  const { challenge, actor, questionId, result, apiCall, proposer } = props;
  const [filings, setFilings] = useState<Filing[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const url = "/questions/" + encodeURIComponent(questionId) + "/challenge-appeals?userId=" + encodeURIComponent(actor);
    void apiCall<{ appeals: Filing[] }>(url, { cache: "no-store" }).then(({ appeals }) => {
      if (!active) return;
      const matching = appeals.filter(a => a.questionId === questionId &&
        (result ? a.resultChallengeId : a.challengeId) === challenge.id);
      if (!matching.some(a => a.id === challenge.appealId)) throw new Error("Missing appeal");
      setFilings(matching);
      setFailed(false);
    }).catch(() => {
      if (active) { setFilings([]); setFailed(true); }
    });
    return () => { active = false; };
  }, [apiCall, actor, questionId, challenge, result, retry]);

  if (!filings.some(a => a.id === challenge.appealId && a.status === challenge.appealStatus)) {
    return <>
      <ReviewPanel key={challenge.appealId} {...props} />
      {failed && <p role="alert">Could not confirm other appeals. <button onClick={() => setRetry(n => n + 1)}>Retry</button></p>}
    </>;
  }
  // Keep settlement on a single panel, behind every pending decision. If a
  // deadline lapsed, the refund receipt takes precedence over any other ruling.
  const primary = filings.find(a => a.status === "Pending") ?? filings.find(a => a.status === "Expired")
    ?? filings.find(a => a.resolvedBy === actor) ?? filings[0];
  const alreadyFiled = filings.some(a => a.appellantId === actor);
  return filings.map(a => (
    <ReviewPanel key={[a.id, a.status].join("/")} {...props}
      party={a.appellantId === proposer ? "Author" : "Challenger"}
      secondary={a !== primary} allowSecondFiling={a === primary && !alreadyFiled}
      challenge={{ ...challenge, appealId: a.id, appealPending: a.status === "Pending",
        appealStatus: a.status, appealResolvedAt: a.resolvedAt, appealExpired: a.status === "Expired",
        escalationAt: a.escalationAt, councilAt: a.councilAt, arbitrationAt: a.arbitrationAt, refundAt: a.refundAt }} />
  ));
}

function ReviewPanel({ actor, challenge, proposer, base, result, curator, apiCall, onRefresh,
  party, secondary, allowSecondFiling }: Props & { party?: string; secondary?: boolean; allowSecondFiling?: boolean }) {
  const { appealId, appealPending, appealStatus, appealResolvedAt, settledAt, ruling, settlementTerms } = challenge;
  const closed = useDemoDeadline(challenge.appealClosesAt ?? undefined);
  const finalStage = useDemoDeadline(challenge.arbitrationAt ?? undefined);
  const refundDue = useDemoDeadline(challenge.refundAt ?? undefined);
  const [review, setReview] = useState<Review>();
  const [stale, setStale] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [choice, setChoice] = useState("");
  const [consent, setConsent] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [notice, setNotice] = useState("");
  const [filed, setFiled] = useState(false);
  const bond = settlementTerms?.appealBondPc;
  const route = appealId ? "/challenge-appeals/" + encodeURIComponent(appealId) : null;
  const path = base + "/challenges/" + encodeURIComponent(challenge.id);
  const expired = secondary ? challenge.appealExpired : expiredAppeal(challenge);
  const label = result ? "Result" : "Question";
  const title = label + " appeal" + (party ? " · " + party : "");
  const affected = (["Sustained", "Remanded"].includes(ruling) && actor === proposer) ||
    (["Rejected", "Remanded"].includes(ruling) && actor === challenge.challenger);
  const canFile = !filed && ((!appealPending && !appealId) || allowSecondFiling) && actor && affected && !closed && !settledAt &&
    !!challenge.appealClosesAt && bond !== undefined && Number.isSafeInteger(bond) && bond >= 0;
  const checkAccess = actor && !settledAt && !expired && route &&
    ((!appealPending && !curator && !secondary && closed) || (appealPending && finalStage && !refundDue)) ?
    route + "/arbitration?userId=" + encodeURIComponent(actor) : null;

  useEffect(() => {
    if (!checkAccess || pending) return;
    let active = true, busy = false;
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const state = await apiCall<Review>(checkAccess!, { cache: "no-store" });
        if (active) { setReview(state); setStale(false); }
      } catch {
        if (active) { setReview(undefined); setStale(true); }
      } finally { busy = false; }
    }
    void load();
    const timer = appealPending ? window.setInterval(load, 5000) : undefined;
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [checkAccess, pending, revision, apiCall, appealPending]);

  const post = async (url: string, payload: object, success: string) => {
    if (!actor || pending) return;
    setPending(true); setError(""); setNotice("");
    try {
      await apiCall(url, { method: "POST", body: JSON.stringify(payload) });
      if (url === path + "/appeals") setFiled(true);
      setReview(undefined); setText(""); setChoice(""); setWithdraw(false); setConsent(false); setNotice(success);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not confirm the action. Refresh before retrying.");
    } finally { setPending(false); }
  };

  if (!canFile && !appealId && !expired) return null;
  const mayAct = !!(actor && route && appealPending && finalStage && !refundDue &&
    checkAccess && review?.active && review.eligible && review.status === "Pending");
  const assignment = review?.assignment;
  const mine = mayAct && assignment?.status === "Selected" && assignment.jurorId === actor;
  const clear = mine && assignment.conflictStatus === "Clear";
  const question = splitCamel(challenge.reasonCode);
  return <section className="panel bonded-appeal" aria-label={title} id={secondary ? undefined : result ? "result-appeal" : "question-appeal"}>
    <div className="appeal-heading">
      <h2><Scale size={20} aria-hidden />{title}</h2>
      <span>{expired ? "No decision" : settledAt ? "Settled" : appealPending ?
        (refundDue ? "Decision period ended" : finalStage ? "Final arbitration" : "Under review") :
        !appealId && canFile ? "Appeal window open" : "Decision recorded"}</span>
    </div>
    <p>{question} · Original flag {ruling.toLowerCase()}</p>
    {canFile && <details>
      <summary>Appeal this ruling · {bond} PC bond</summary>
      <form onSubmit={e => {
        e.preventDefault();
        if (consent && text.trim() && !closed) void post(path + "/appeals", { appellantId: actor, appeal: text.trim() }, "Appeal filed.");
      }}>
        <p>File before <AppealTime value={challenge.appealClosesAt!} />. Your reason becomes part of the case record.
          If the ruling stands you lose your bond. A reversal or an expired appeal returns it.</p>
        <label>Why should the ruling change?
          <textarea value={text} required maxLength={2000} onChange={e => setText(e.target.value)} />
        </label>
        <label className="appeal-consent">
          <input type="checkbox" checked={consent} required onChange={e => setConsent(e.target.checked)} />
          I agree to place {bond} demo PC in escrow for this appeal.
        </label>
        <button disabled={!text.trim() || !consent || pending}>File bonded appeal</button>
      </form>
    </details>}
    {(appealId || expired) && <>
      {!expired && (appealStatus === "Upheld" || appealStatus === "Overturned") && <p>
        <b>Ruling {appealStatus.toLowerCase()}</b>{appealResolvedAt && <> · <AppealTime value={appealResolvedAt} /></>}
      </p>}
      {secondary && !appealPending ? (expired && <p>Appeal bond refunded · No verdict
        {appealResolvedAt && <> · <AppealTime value={appealResolvedAt} /></>}</p>) :
        settledAt && !expired ? <p>Bonds settled <AppealTime value={settledAt} />.</p> :
        <SettlementPanel challenge={challenge} result={result} pending={pending}
          canSettle={!secondary && !appealPending && (curator || !!review?.canSettle)}
          onSettle={() => void post(path + "/settle", { curator: actor }, "Bonds settled.")} />}
    </>}
    {mayAct && <>
      <div className="appeal-record">
        <strong>Case record</strong>
        <span>Evidence</span><p>{review?.evidence || "Unavailable"}</p>
        <span>First ruling</span><p>{review?.resolution || "Unavailable"}</p>
        <span>Appeal</span><p>{review?.appeal || "Unavailable"}</p>
      </div>
      {!assignment && <button type="button" disabled={pending} onClick={() => void post(route + "/juror-selection", {
        selectedBy: actor, jurorId: actor, selectionReason: "Accepting final arbitration as the eligible outside appointee."
      }, "Assignment accepted. Disclose any conflicts before deciding.")}>Accept final arbitration</button>}
      {mine && (assignment.conflictStatus === "PendingDisclosure" || withdraw) && <form onSubmit={e => {
        e.preventDefault();
        if (!text.trim() || !choice) return;
        const conflict = choice === "withdraw";
        void post("/juror-assignments/" + encodeURIComponent(assignment.id) + "/conflict-disclosure",
          { jurorId: actor, hasConflict: conflict, disclosure: text.trim() },
          conflict ? "You withdrew from this appeal." : "Disclosure recorded. You can now decide the appeal.");
      }}>
        {!withdraw && <label>Conflict check
          <select required value={choice} onChange={e => setChoice(e.target.value)}>
            <option value="">Select a disclosure</option>
            <option value="clear">I have no conflict</option><option value="withdraw">I have a conflict. I will withdraw.</option>
          </select>
        </label>}
        <label>Explain your disclosure
          <textarea value={text} required maxLength={1000} onChange={e => setText(e.target.value)} />
        </label>
        <div className="appeal-buttons">
          <button disabled={pending || !choice || !text.trim()}>{choice === "withdraw" ? "Confirm withdrawal" : "Submit disclosure"}</button>
          {withdraw && <button type="button" disabled={pending} onClick={() => { setWithdraw(false); setChoice(""); setText(""); }}>Cancel withdrawal</button>}
        </div>
      </form>}
      {clear && !withdraw && <form onSubmit={e => {
        e.preventDefault();
        if (choice && text.trim() && review?.appeal && review.evidence && review.resolution)
          void post(route + "/ruling", { juror: actor, ruling: choice, resolution: text.trim() }, "Final decision recorded.");
      }}>
        <label>Final decision
          <select required value={choice} onChange={e => setChoice(e.target.value)}>
            <option value="">Select a ruling</option>
            <option value="Upheld">Uphold the original ruling</option><option value="Overturned">Overturn the original ruling</option>
          </select>
        </label>
        <label>Explain the decision
          <textarea value={text} required maxLength={2000} onChange={e => setText(e.target.value)} />
        </label>
        <div className="appeal-buttons">
          <button disabled={pending || !choice || !text.trim() || !review?.appeal || !review.evidence || !review.resolution}>Record final decision</button>
          <button type="button" disabled={pending} onClick={() => { setWithdraw(true); setChoice("withdraw"); setText(""); setNotice(""); }}>Withdraw for conflict</button>
        </div>
      </form>}
    </>}
    {checkAccess && stale && <p role="alert">Unable to confirm your role. <button onClick={() => setRevision(n => n + 1)}>Retry</button></p>}
    {error && <p role="alert">{error}</p>}
    {notice && !settledAt && <p role="status">{notice}</p>}
  </section>;
}
