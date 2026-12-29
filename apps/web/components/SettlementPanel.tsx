"use client";

import { useDemoDeadline } from "./DemoBallot";
import "./settlement-panel.css";

export type ReviewChallenge = {
  id: string;
  reasonCode: string;
  ruling: string;
  challenger: string;
  appealClosesAt?: string | null;
  appealPending?: boolean;
  settlementTerms?: { appealBondPc: number } | null;
  appealId?: string | null;
  appealStatus?: string | null;
  appealResolvedAt?: string | null;
  arbitrationAt?: string | null;
  refundAt?: string | null;
  appealExpired?: boolean;
  escalationAt?: string | null;
  councilAt?: string | null;
  settledAt?: string | null;
  finalRuling?: string | null;
};

export function awaitingSettlement(challenge: ReviewChallenge) {
  return !!challenge.appealClosesAt && !challenge.settledAt;
}

export function expiredAppeal(challenge: ReviewChallenge) {
  return challenge.appealExpired || challenge.finalRuling === "Expired";
}

export function AppealTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short"
  })}</time>;
}

export function SettlementPanel({ challenge, result, canSettle, pending, onSettle }: {
  challenge?: ReviewChallenge | null;
  result?: boolean;
  canSettle: boolean;
  pending: boolean;
  onSettle: () => void;
}) {
  const closed = useDemoDeadline(challenge?.appealClosesAt ?? undefined);
  const escalated = useDemoDeadline(challenge?.escalationAt ?? undefined);
  const councilDue = useDemoDeadline(challenge?.councilAt ?? undefined);
  const finalStage = useDemoDeadline(challenge?.arbitrationAt ?? undefined);
  const refundDue = useDemoDeadline(challenge?.refundAt ?? undefined);
  if (!challenge?.appealClosesAt) return null;
  const label = result ? "result" : "question";
  if (expiredAppeal(challenge) && !challenge.settledAt) return <div className="settlement-panel">
    <strong>Appeal bond refunded · No verdict</strong>
    <p>Other bonds stay in escrow until the filing window closes and all appeals end.</p>
    <p>Filing deadline <AppealTime value={challenge.appealClosesAt} /></p>
  </div>;
  if (expiredAppeal(challenge)) return <div className="settlement-panel" data-refunded>
    <strong>All bonds refunded · No verdict</strong>
    <p>The arbitration deadline passed without a decision. Each depositor received their full bond.
      No fee or reward was paid. {result ? "This result cannot be finalized." : "This question cannot open for voting."}</p>
    {challenge.settlementTerms && <p>Appeal bond returned · {challenge.settlementTerms.appealBondPc} demo PC</p>}
    {challenge.settledAt && <p>Refund effective <AppealTime value={challenge.settledAt} /></p>}
  </div>;
  if (challenge.settledAt) return null;
  const ready = closed && !challenge.appealPending;
  const initialReview = challenge.appealPending && !finalStage;
  return <div className="settlement-panel">
    <strong>{ready ? "Ready for settlement" : challenge.appealPending && refundDue ? "Checking automatic refund" : "Payouts held in escrow"}</strong>
    {(!challenge.appealPending || !finalStage) && <p>Appeals {closed ? "closed" : "close"} at <AppealTime value={challenge.appealClosesAt} />.
      {challenge.appealPending ? " An appeal still needs a decision." : ready ?
        " The final ruling can now be settled." : " Payouts wait for the deadline and all appeal decisions."}</p>}
    {initialReview && challenge.escalationAt && <p>
      No eligible primary jurors remain. The reserve escalation deadline {escalated ? "passed" : "is"} at{" "}
      <AppealTime value={challenge.escalationAt} />.
      {!challenge.councilAt && " Only reserves appointed before the challenge can serve."}
    </p>}
    {initialReview && challenge.councilAt && <p>
      The cross-community council deadline {councilDue ? "passed" : "is"} at{" "}
      <AppealTime value={challenge.councilAt} />.
      {councilDue
        ? " Reserve authority has expired. Two matching votes from three outside delegates decide the case at this stage."
        : " If the reserves withdraw or miss this deadline, a curator can then refer the appeal to three outside delegates."}
    </p>}
    {challenge.appealPending && challenge.arbitrationAt && challenge.refundAt && <>
      <div className="appeal-dates">
        <span>Arbitration {finalStage ? "opened" : "opens"}</span><AppealTime value={challenge.arbitrationAt} />
        <span>Refund deadline</span><AppealTime value={challenge.refundAt} />
      </div>
      <p>{refundDue ? "The decision period has ended. Waiting for the server to confirm the outcome." :
        "Only an independent arbitrator may decide during the final period. Without a decision, the appeal bond returns automatically. Remaining bonds return once filings and reviews close."}</p>
    </>}
    {canSettle && <button type="button" onClick={onSettle} disabled={!ready || pending}>
      Settle {label} bonds
    </button>}
  </div>;
}
