"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleDollarSign, Clock3, Wallet } from "lucide-react";
import { IconLabel } from "./IconLabel";
import "./poll-funding.css";

type Campaign = {
  purpose: string;
  goalPc: number;
  beneficiaryId: string;
  beneficiary: { displayName: string; username: string };
  backers: number;
  committedPc: number;
  collectedPc: number;
  closesAt: string;
  fundedAt: string | null;
  requirePassingVote: boolean;
  finalSupport: number | null;
  finalOppose: number | null;
  resultArtifactHash: string | null;
  decidedAt: string | null;
  status: "Open" | "Cancelled" | "Funded" | "Expired" | "AwaitingVote" | "VoteFailed";
};
const statusLabels = {
  Open: "Taking pledges", Cancelled: "Cancelled", Funded: "Funded", Expired: "Expired",
  AwaitingVote: "Awaiting final vote", VoteFailed: "Vote did not pass"
};
type WalletView = {
  balancePc: number;
  availablePc: number;
  reservedPc: number;
  pledgeId: string | null;
  pledgePc: number;
  paidPc: number;
};
type Snapshot = { campaign: Campaign | null; wallet: WalletView | null; canStart: boolean; canRequirePassingVote: boolean };
type Props = {
  pollId: string;
  actor?: string;
  closesAt?: string;
  apiCall: <T>(path: string, init?: RequestInit) => Promise<T>;
};
const pc = (amount: number) => amount.toLocaleString("en-US") + " PC";
const date = (value: string) => new Date(value).toLocaleString(undefined,
  { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const valid = (amount: string, limit: number) =>
  /^\d+$/.test(amount) && Number(amount) >= 1 && Number(amount) <= limit;

export function PollFunding({ pollId, closesAt, actor, apiCall }: Props) {
  const path = "/polls/" + encodeURIComponent(pollId) + "/funding";
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [amount, setAmount] = useState("");
  const [purpose, setPurpose] = useState("");
  const [conditional, setConditional] = useState(false);
  const [consent, setConsent] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const campaign = snapshot?.campaign;
  const wallet = snapshot?.wallet;
  const open = campaign?.status === "Open";
  const awaiting = campaign?.status === "AwaitingVote";
  const author = campaign?.beneficiaryId === actor;
  const current = campaign?.committedPc ?? 0;
  const remaining = (campaign?.goalPc ?? 0) - current;
  const limit = Math.min(remaining, wallet?.availablePc ?? 0);
  const canPledge = valid(amount, limit);

  useEffect(() => {
    if (pending || (campaign && !open && !awaiting)) return;
    const token = ++generation.current;
    let timer: number;
    async function refresh() {
      try {
        const next = await apiCall<Snapshot>(path + (actor ? "?userId=" + encodeURIComponent(actor) : ""));
        if (generation.current !== token) return;
        setSnapshot(next);
        setStale(false);
        if (next.campaign && !["Open", "AwaitingVote"].includes(next.campaign.status)) return;
      } catch {
        if (generation.current !== token) return;
        setStale(true);
      }
      timer = window.setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [apiCall, actor, path, pending, campaign?.status, open, awaiting]);

  useEffect(() => {
    if (panel.current && window.location.hash === "#funding") panel.current.scrollIntoView({ block: "start" });
  }, [Boolean(snapshot)]);

  async function submit(action: "" | "/pledge" | "/cancel", body: Record<string, unknown>) {
    if (pending || !actor) return;
    generation.current++;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const updated = await apiCall<Snapshot>(path + action, { method: "POST", body: JSON.stringify({ actor, ...body }) });
      setSnapshot(updated);
      setAmount("");
      setConfirmCancel(false);
      if (action === "/cancel" && !author) setNotice("Pledge cancelled. Your credits are available again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check your wallet before trying again.");
    } finally {
      setConsent(false);
      setPending(false);
    }
  }

  if (!campaign && !snapshot?.canStart) return null;
  const cancel = Boolean(wallet?.pledgePc) || author;
  const recipient = campaign ? "@" + campaign.beneficiary.username : "";
  return (
    <section ref={panel} id="funding" className="panel poll-funding" aria-label="Poll crowdfunding">
      {!campaign ? (
        <details>
          <summary><IconLabel icon={CircleDollarSign}>Add a funding goal</IconLabel></summary>
          <form onSubmit={event => {
            event.preventDefault();
            if (valid(amount, 1_000_000) && purpose.trim().length >= 5)
              void submit("", { goalPc: Number(amount), purpose: purpose.trim(), requirePassingVote: conditional });
          }}>
            <p>Collect demo credits for this project. Pledges transfer to your account only if the full goal is reached
              {closesAt ? " by " + date(closesAt) : " before voting ends"}.</p>
            <label>What will you fund?
              <textarea placeholder="For example, folding chairs for the community picnic" value={purpose}
                required maxLength={240} minLength={5} onChange={e => setPurpose(e.target.value)} />
            </label>
            <label>Funding goal (PC)
              <input required inputMode="numeric" placeholder="100" maxLength={7} value={amount} onChange={e => setAmount(e.target.value)} />
            </label>
            {snapshot?.canRequirePassingVote && (
              <label className="fund-consent">
                <input type="checkbox" checked={conditional} onChange={e => setConditional(e.target.checked)} />
                <span>Require a passing vote before collection</span>
              </label>
            )}
            <p className="fund-rule">{conditional
              ? "At the goal, pledges lock until the final result. Support must exceed opposition among individual voters. Abstentions are excluded. A tie or loss releases all pledges."
              : "Collect automatically when the goal is met, regardless of the vote."}</p>
            <small>Choose 1 to 1,000,000 whole PC. The purpose, goal and payment rule stay fixed after publication.
              You can cancel before the goal is met. Each poll gets one campaign.</small>
            <button className="fund-main" disabled={pending || !valid(amount, 1_000_000) || purpose.trim().length < 5}>Publish funding goal</button>
          </form>
        </details>
      ) : (
        <>
          <div className="fund-heading">
            <h2><IconLabel icon={CircleDollarSign}>Crowdfunding</IconLabel></h2>
            <strong data-status={campaign.status}>{statusLabels[campaign.status]}</strong>
          </div>
          <p className="fund-purpose">{campaign.purpose}</p>
          <div className="fund-totals">
            <span><b>{pc(current)}</b> of {pc(campaign.goalPc)}</span>
            <span>{campaign.backers} {campaign.backers === 1 ? "backer" : "backers"}</span>
          </div>
          <progress aria-label="Funding goal progress" value={current} max={campaign.goalPc} />
          <div className="fund-byline">
            <span>Recipient <b>{recipient}</b></span>
            {open && <span><IconLabel icon={Clock3}>Until {date(campaign.closesAt)}</IconLabel></span>}
          </div>
          {(open || awaiting) && campaign.requirePassingVote ? (
            <div className="fund-rule" role="status">
              <b>{awaiting ? "Goal met · No payment yet" : "Goal and passing vote required"}</b>
              <p>Support must exceed opposition in the final individual vote. Abstentions are excluded.
                A tie or loss releases every pledge.</p>
              <p>{awaiting ? "Credits stay reserved until a curator finalizes a verified result, including any challenges. There is no automatic release date." :
                "Demo credits lock at the goal until the result is final. If the goal is missed, everyone keeps their credits."}</p>
            </div>
          ) : open ? (
            <p>Only demo PC can be pledged. The full amount transfers automatically when the goal is met,
              regardless of the vote. If time runs out, everyone keeps their credits.</p>
          ) : campaign.status === "Funded" ? (
            <div className="fund-receipt" role="status">
              <IconLabel icon={CheckCircle2}>{campaign.requirePassingVote ? "Vote passed" : "Goal met"} · {pc(campaign.collectedPc)} transferred to {recipient}</IconLabel>
              {wallet?.paidPc ? <p>Your contribution of {pc(wallet.paidPc)} was collected automatically.</p> : null}
              {campaign.fundedAt && <small>Paid {date(campaign.fundedAt)} · Demo credits</small>}
            </div>
          ) : (
            <p className="fund-receipt" role="status">{campaign.status === "Cancelled" ? "The author cancelled this goal." :
              campaign.status === "VoteFailed" ? "Support did not exceed opposition." : "The goal was not met in time."}
              {" "}No credits were withdrawn. All reservations have been released.</p>
          )}
          {campaign.resultArtifactHash && <details>
            <summary>Final result · {campaign.finalSupport} support · {campaign.finalOppose} oppose</summary>
            <small>Individual votes, excluding abstentions. {campaign.decidedAt && "Finalized " + date(campaign.decidedAt) + "."}</small>
            <p>Result record <code>{campaign.resultArtifactHash}</code></p>
          </details>}
          {wallet && <div className="fund-wallet">
            <IconLabel icon={Wallet}>Your demo wallet</IconLabel>
            <span>{pc(wallet.availablePc)} available · {pc(wallet.reservedPc)} reserved · {pc(wallet.balancePc)} total</span>
          </div>}
          {open && !actor && <Link className="back-link" href="/login">Log in to pledge</Link>}
          {open && actor && wallet && !cancel && (limit > 0 ? (
            <form onSubmit={event => {
              event.preventDefault();
              if (consent && canPledge) void submit("/pledge", {
                amountPc: Number(amount), authorize: true, requestId: crypto.randomUUID(), requirePassingVote: campaign.requirePassingVote
              });
            }}>
              <label>Pledge amount (PC)
                <input required inputMode="numeric" placeholder={"1 to " + limit} value={amount} maxLength={7}
                  onChange={e => { setAmount(e.target.value); setConsent(false); }} />
              </label>
              <small>{pc(remaining)} still needed. Choose up to {pc(limit)}. You can cancel until the goal is met.</small>
              <label className="fund-consent">
                <input type="checkbox" required disabled={!canPledge} checked={canPledge && consent} onChange={e => setConsent(e.target.checked)} />
                <span>I authorize {canPledge ? pc(Number(amount)) : "this amount"} to be withdrawn from my demo wallet
                  {" "}{campaign.requirePassingVote
                    ? "only if the goal is met and the final vote passes. My credits lock at the goal until finalization, with no release deadline."
                    : canPledge && Number(amount) === remaining ? "immediately. This pledge completes the goal." : "when the goal is met."}</span>
              </label>
              <button className="fund-main" disabled={pending || !consent || !canPledge || stale}>
                {canPledge ? "Pledge " + pc(Number(amount)) : "Pledge"}
              </button>
            </form>
          ) : <p>You have no available demo credits. Check your reservations on other polls.</p>)}
          {(open || awaiting) && !!wallet?.pledgePc && <p role="status" className="fund-receipt">
            {pc(wallet.pledgePc)} reserved for this poll. Nothing has been withdrawn yet.
          </p>}
          {open && cancel && (
            <div className="fund-actions">
              {confirmCancel ? <>
                <p>{author ? "End this campaign and release every pledge? You cannot restart it." : "Release your reservation on this poll?"}</p>
                <button disabled={pending} onClick={() => void submit("/cancel", author ? {} : { pledgeId: wallet?.pledgeId })}>
                  Confirm cancellation
                </button>
                <button disabled={pending} onClick={() => setConfirmCancel(false)}>Keep {author ? "campaign" : "pledge"}</button>
              </> : <button type="button" disabled={pending} onClick={() => setConfirmCancel(true)}>Cancel {author ? "campaign" : "pledge"}</button>}
            </div>
          )}
          <small>Only totals are public. Pledging is optional and does not change your voting rights.</small>
        </>
      )}
      {stale && <p role="alert">Waiting for an updated balance. Check your connection.</p>}
      {error && <p role="alert">{error}</p>}
      {notice && open && <p role="status">{notice}</p>}
    </section>
  );
}
