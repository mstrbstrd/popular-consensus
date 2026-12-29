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
  escalationAt?: string | null;
  councilAt?: string | null;
  settledAt?: string | null;
  finalRuling?: string | null;
};

export function awaitingSettlement(challenge: ReviewChallenge) {
  return !!challenge.appealClosesAt && !challenge.settledAt;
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
  if (!challenge?.appealClosesAt || challenge.settledAt) return null;
  const label = result ? "result" : "question";
  const ready = closed && !challenge.appealPending;
  return <div className="settlement-panel">
    <strong>{ready ? "Ready for settlement" : "Payouts held in escrow"}</strong>
    <p>Appeals {closed ? "closed" : "close"} at <time dateTime={challenge.appealClosesAt}>
      {new Date(challenge.appealClosesAt).toLocaleString()}</time>.
      {challenge.appealPending ? " An appeal still needs a decision." : ready ?
        " A group curator can now settle the final ruling." : " Payouts wait for the deadline and all appeal decisions."}</p>
    {challenge.appealPending && challenge.escalationAt && <p>
      No eligible primary jurors remain. The reserve escalation deadline {escalated ? "passed" : "is"} at{" "}
      <time dateTime={challenge.escalationAt}>{new Date(challenge.escalationAt).toLocaleString()}</time>.
      {!challenge.councilAt && " Only reserves appointed before the challenge can serve. If none qualify, funds stay locked."}
    </p>}
    {challenge.appealPending && challenge.councilAt && <p>
      The cross-community council deadline {councilDue ? "passed" : "is"} at{" "}
      <time dateTime={challenge.councilAt}>{new Date(challenge.councilAt).toLocaleString()}</time>.
      {councilDue
        ? " Reserve authority has expired. Two matching votes from three outside delegates are required before settlement."
        : " If the reserves withdraw or miss this deadline, a curator can then refer the appeal to three outside delegates."}
    </p>}
    {canSettle && <button type="button" onClick={onSettle} disabled={!ready || pending}>
      Settle {label} bonds
    </button>}
  </div>;
}
