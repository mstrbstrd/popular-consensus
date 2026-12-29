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
  if (!challenge?.appealClosesAt || challenge.settledAt) return null;
  const label = result ? "result" : "question";
  const ready = closed && !challenge.appealPending;
  return <div className="settlement-panel">
    <strong>{ready ? "Ready for settlement" : "Payouts held in escrow"}</strong>
    <p>Appeals {closed ? "closed" : "close"} at <time dateTime={challenge.appealClosesAt}>
      {new Date(challenge.appealClosesAt).toLocaleString()}</time>.
      {challenge.appealPending ? " An appeal still needs a decision." : ready ?
        " A group curator can now settle the final ruling." : " Payouts wait for the deadline and all appeal decisions."}</p>
    {canSettle && <button type="button" onClick={onSettle} disabled={!ready || pending}>
      Settle {label} bonds
    </button>}
  </div>;
}
