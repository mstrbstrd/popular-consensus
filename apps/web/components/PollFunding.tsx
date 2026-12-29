"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleDollarSign, Clock3, Wallet } from "lucide-react";
import { IconLabel } from "./IconLabel";
import "./poll-funding.css";

export type FundingReview = {
  publishedAt: string | null;
  revised: boolean;
  challengeWindowSeconds: number;
  challengeEndsAt: string | null;
  challengeOpen: boolean;
  challengeBlockedBy: "Challenge" | "Appeal" | "Settlement" | "Expired" | null;
  releaseAt: string | null;
};
type Campaign = FundingReview & {
  purpose: string;
  goalPc: number;
  beneficiaryId: string;
  beneficiary: { displayName: string; username: string };
  backers: number;
  committedPc: number;
  collectedPc: number;
  closesAt: string;
  closedAt: string | null;
  releasedAt: string | null;
  releaseDelaySeconds: number;
  fundedAt: string | null;
  requirePassingVote: boolean;
  finalSupport: number | null;
  finalOppose: number | null;
  resultArtifactHash: string | null;
  decidedAt: string | null;
  status: "Open" | "Cancelled" | "Funded" | "Expired" | "AwaitingVote" | "VoteFailed" | "Released";
};
const statusLabels = {
  Open: "Taking pledges", Cancelled: "Cancelled", Funded: "Funded", Expired: "Expired",
  AwaitingVote: "Awaiting final vote", VoteFailed: "Vote did not pass", Released: "Pledges released"
};
type WalletView = {
  balancePc: number;
  availablePc: number;
  reservedPc: number;
  pledgeId: string | null;
  pledgePc: number;
  paidPc: number;
};
type Snapshot = {
  campaign: Campaign | null; wallet: WalletView | null;
  canStart: boolean; canRequirePassingVote: boolean; releaseDelaySeconds: number; challengeWindowSeconds: number;
};
export type FundingCheck = {
  pollId: string;
  hold: string | null;
  publishedAt: string | null;
  blockedBy: FundingReview["challengeBlockedBy"];
  decided: boolean;
};
type Props = {
  pollId: string;
  actor?: string;
  closesAt?: string;
  apiCall: <T>(path: string, init?: RequestInit) => Promise<T>;
  onCheck: (check: FundingCheck) => void;
  refreshNonce: number;
};
const pc = (amount: number) => amount.toLocaleString("en-US") + " PC";
const date = (value: string) => new Date(value).toLocaleString(undefined,
  { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const fundingDeadline = (value: string) => new Date(value).toLocaleString(undefined,
  { year: "numeric", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
function releaseDelay(seconds = 604800) {
  return seconds === 604800 ? "seven days" : seconds.toLocaleString("en-US") + " seconds";
}
function challengeDuration(seconds = 172800) {
  return seconds % 3600 === 0 ? (seconds / 3600).toLocaleString("en-US") + " hours" : seconds.toLocaleString("en-US") + " seconds";
}
export function releaseFirst(review: FundingReview) {
  return !!review.releaseAt && !!review.challengeEndsAt && Date.parse(review.releaseAt) <= Date.parse(review.challengeEndsAt);
}
const blockReason = {
  Challenge: "A result challenge needs a ruling.",
  Appeal: "An appeal is still open.",
  Expired: "The appeal ended without a verdict. This result cannot collect pledges.",
  Settlement: "The challenge bonds must settle after the appeal period."
};
function fundingHold(review: FundingReview) {
  if (review.challengeBlockedBy) return blockReason[review.challengeBlockedBy];
  if (!review.publishedAt || !review.challengeEndsAt) return "Waiting for a verified publication time.";
  if (releaseFirst(review)) return "Pledges will release before collection is possible. You can save the result without payment after " +
    fundingDeadline(review.releaseAt!) + ".";
  return review.challengeOpen ? "The result must stay open to challenges until " + fundingDeadline(review.challengeEndsAt) + "." : null;
}

function ChallengePeriod({ review }: { review: FundingReview }) {
  const { publishedAt, challengeEndsAt, challengeOpen, challengeBlockedBy, revised } = review;
  if (challengeBlockedBy === "Expired") return <div className="fund-review">
    <strong>{blockReason.Expired}</strong>
    <small>The appeal bond was refunded. Pledges remain reserved until the separate release deadline.</small>
  </div>;
  const duration = challengeDuration(review.challengeWindowSeconds);
  if (!publishedAt || !challengeEndsAt) return (
    <p>Every published or revised result gets <b>{duration}</b> for challenges before collection.</p>
  );
  const overlap = releaseFirst(review);
  return (
    <div className="fund-review">
      <IconLabel icon={Clock3}>{revised ? "Revised result" : "Result published"}</IconLabel>
      <time dateTime={publishedAt}>{fundingDeadline(publishedAt)}</time>
      <b>{overlap ? "Review would end" : challengeOpen ? "Earliest finalization" : "Minimum review ended"}</b>
      <time dateTime={challengeEndsAt}>{fundingDeadline(challengeEndsAt)}</time>
      <small>{revised ? "Review restarted for the revised result." : "The result is open to challenges."} Minimum review time is {duration}.{" "}
        {overlap ? "The release deadline comes first. These pledges cannot be collected."
          : challengeOpen ? "No collection during review."
          : "A curator still has to finalize the result."}</small>
      {challengeBlockedBy && <strong>Finalization blocked. {blockReason[challengeBlockedBy]}</strong>}
    </div>
  );
}
const valid = (amount: string, limit: number) =>
  /^\d+$/.test(amount) && Number(amount) >= 1 && Number(amount) <= limit;

export function PollFunding({ pollId, closesAt, actor, apiCall, onCheck, refreshNonce }: Props) {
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
  const delay = releaseDelay(campaign?.releaseDelaySeconds ?? snapshot?.releaseDelaySeconds);
  const reviewDuration = challengeDuration(campaign?.challengeWindowSeconds ?? snapshot?.challengeWindowSeconds);
  const author = campaign?.beneficiaryId === actor;
  const current = campaign?.committedPc ?? 0;
  const remaining = (campaign?.goalPc ?? 0) - current;
  const limit = Math.min(remaining, wallet?.availablePc ?? 0);
  const canPledge = valid(amount, limit);

  // Keep finalization controls in sync with the same server response as the backer's receipt.
  const hold = awaiting ? stale ? "Waiting for the latest challenge status." : fundingHold(campaign) : null;
  const blockedBy = awaiting ? campaign.challengeBlockedBy : null;
  const publishedAt = campaign?.publishedAt ?? null;
  const decided = Boolean(campaign?.decidedAt);
  const checked = Boolean(snapshot);
  useEffect(() => {
    if (checked) onCheck({ pollId, hold, publishedAt, blockedBy, decided });
  }, [checked, pollId, hold, publishedAt, blockedBy, decided, onCheck]);

  useEffect(() => {
    if (pending || (campaign && !open && !awaiting)) return;
    const token = ++generation.current;
    let timer: number;
    let busy = false;
    async function refresh() {
      if (busy || generation.current !== token) return;
      busy = true;
      window.clearTimeout(timer);
      let wait = 5000;
      try {
        const next = await apiCall<Snapshot>(path + (actor ? "?userId=" + encodeURIComponent(actor) : ""));
        if (generation.current !== token) return;
        setSnapshot(next);
        setStale(false);
        if (next.campaign && !["Open", "AwaitingVote"].includes(next.campaign.status)) return;
        // The server owns the deadline and the wallet. Ask for confirmation
        // just after the boundary instead of inferring a release locally.
        const deadlines = next.campaign?.status === "AwaitingVote"
          ? [next.campaign.releaseAt, next.campaign.challengeEndsAt] : [next.campaign?.closesAt];
        for (const deadline of deadlines) {
          const remaining = deadline ? Date.parse(deadline) - Date.now() : 0;
          if (remaining > 0) wait = Math.min(wait, remaining + 100);
        }
      } catch {
        if (generation.current !== token) return;
        setStale(true);
      } finally {
        busy = false;
      }
      timer = window.setTimeout(refresh, wait);
    }
    const resume = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    void refresh();
    return () => {
      generation.current++;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [apiCall, actor, path, pending, campaign?.status, open, awaiting, refreshNonce]);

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
            <div className="fund-rule">{conditional ? <>
              <p>Support must exceed opposition in the verified final vote. Abstentions are excluded. A tie or loss releases all pledges.</p>
              <p>Allow <b>{reviewDuration}</b> for challenges after publication. A corrected or restored result restarts review. All disputes must be settled before collection.</p>
              <p>Credits lock at the goal. If the result is still pending <b>{delay} after voting closes</b>, backers can use their credits again. A late result cannot trigger collection.</p>
            </> : "Collect automatically when the goal is met, regardless of the vote."}</div>
            <small>Choose 1 to 1,000,000 whole PC. The purpose, goal and payment rule stay fixed after publication.
              You can cancel before the goal is met. Each poll gets one campaign.</small>
            <button className="fund-main" disabled={pending || !valid(amount, 1_000_000) || purpose.trim().length < 5}>Publish funding goal</button>
          </form>
        </details>
      ) : (
        <>
          <div className="fund-heading">
            <h2><IconLabel icon={CircleDollarSign}>Crowdfunding</IconLabel></h2>
            <strong data-status={campaign.status}>{blockedBy ? "Finalization blocked" :
              awaiting && campaign.challengeOpen ? "Under review" : statusLabels[campaign.status]}</strong>
          </div>
          <p className="fund-purpose">{campaign.purpose}</p>
          <div className="fund-totals">
            <span><b>{pc(current)}</b> of {pc(campaign.goalPc)}{campaign.status === "Released" && " pledged"}</span>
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
              <p>Support must exceed opposition in the verified final vote. Abstentions are excluded.
                A tie or loss releases every pledge.</p>
              <ChallengePeriod review={campaign} />
              {awaiting && campaign.releaseAt ? (
                <div className="fund-deadline">
                  <IconLabel icon={Clock3}>{campaign.closedAt ? "Release deadline" : "Scheduled release deadline"}</IconLabel>
                  <time dateTime={campaign.releaseAt}>{fundingDeadline(campaign.releaseAt)}</time>
                  <small>{campaign.closedAt
                    ? <>Voting closed <time dateTime={campaign.closedAt}>{date(campaign.closedAt)}</time>.</>
                    : "Closing early shortens the wait."} If the result is still pending {delay} after voting closes, all credits become available again. A challenge cannot extend this deadline.</small>
                </div>
              ) : (
                <p>Credits lock at the goal. If the result is still pending <b>{delay} after voting closes</b>, we release every pledge automatically.</p>
              )}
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
          ) : campaign.status === "Released" ? (
            <div className="fund-receipt" role="status">
              <IconLabel icon={CheckCircle2}>No payment · All credits released</IconLabel>
              <p>No verified final result arrived within {delay} after voting closed. A later result cannot collect these pledges.</p>
              {campaign.releasedAt && <small>Released <time dateTime={campaign.releasedAt}>{fundingDeadline(campaign.releasedAt)}</time></small>}
            </div>
          ) : (
            <p className="fund-receipt" role="status">{campaign.status === "Cancelled" ? "The author cancelled this goal." :
              campaign.status === "VoteFailed" ? "Support did not exceed opposition." : "The goal was not met in time."}
              {" "}No credits were withdrawn. All reservations have been released.</p>
          )}
          {actor && awaiting && campaign.publishedAt && blockedBy !== "Expired" && <a className="fund-review-link" href="#result-actions">
            {blockedBy ? "View result actions" : "Review or flag this result"}
          </a>}
          {campaign.resultArtifactHash && <details>
            <summary>Final result · {campaign.finalSupport} support · {campaign.finalOppose} oppose</summary>
            <small>Individual votes, excluding abstentions. {campaign.decidedAt && "Finalized " + fundingDeadline(campaign.decidedAt) + "."}</small>
            {campaign.publishedAt && campaign.challengeEndsAt && <p>
              {campaign.revised ? "Revised result posted" : "Published"} <time dateTime={campaign.publishedAt}>{fundingDeadline(campaign.publishedAt)}</time>.
              {" "}Minimum review ended <time dateTime={campaign.challengeEndsAt}>{fundingDeadline(campaign.challengeEndsAt)}</time>.
            </p>}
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
                    ? <>only if the goal is met and the final vote passes. My credits lock at the goal. Each published or revised result gets <b>{reviewDuration}</b> for challenges. Without a final result, my credits return <b>{delay} after voting closes</b>.</>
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
