"use client";

import { useEffect, useRef, useState } from "react";
import type { AnswerSchema, BallotResponse } from "@pc/shared";

type BallotCommunity = {
  id: string;
  name: string;
  slug: string;
  kind?: "Group" | "Profile";
  parentId?: string | null;
  registryStatus?: string;
  isMember: boolean;
};

type DemoBallotProps = {
  question: {
    id?: string;
    version?: number;
    communityId?: string | null;
    community?: { id: string } | null;
    answerSchemaId: string;
    resultMode?: "PeopleVote" | "CommunitiesSignal" | "ShowBoth";
    closesAt?: string;
    roundGroups?: { status: "Announced" | "Unavailable"; communityIds: string[] };
    poll?: { status: string } | null;
  };
  communities: BallotCommunity[];
  activeAnswerSchema: AnswerSchema;
  disabledReason: string;
  actionPending: boolean;
  canCheckSubmission?: boolean;
  onVote: (response: BallotResponse, representedCommunityId: string | undefined, requestId: string) => Promise<DemoSubmissionStatus>;
  onCheckSubmission?: (requestId: string) => Promise<DemoSubmissionStatus>;
};

export type DemoSubmissionStatus = {
  status: "AcceptedHere" | "Unconfirmed";
  countInclusion: "Unconfirmed";
  message: string;
};

type LocalSubmissionAttempt = { requestId: string; response: BallotResponse | null; representedCommunityId?: string };

export const acceptedDemoSubmission: DemoSubmissionStatus = {
  status: "AcceptedHere", countInclusion: "Unconfirmed",
  message: "This demo server accepted this submission. We have not independently confirmed that it counted."
};

const emptyResponseDraft = {
  choices: [] as string[],
  ranking: {} as Record<string, number>,
  allocations: {} as Record<string, number>,
  text: "",
  numericValue: ""
};

// A local clock is a hint for the UI. The server decides which votes arrived on time.
export function useDemoDeadline(closesAt?: string) {
  const deadline = Date.parse(closesAt ?? "");
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(deadline) || Date.now() > deadline) return;
    let timer: number;
    function checkDeadline() {
      const remaining = deadline - Date.now();
      if (remaining < 0) refresh((value) => value + 1);
      else timer = window.setTimeout(checkDeadline, Math.min(remaining + 1, 2_147_483_647));
    }
    checkDeadline();
    return () => window.clearTimeout(timer);
  }, [deadline]);
  return Number.isFinite(deadline) && Date.now() > deadline;
}

export function resultActionHint(status: string) {
  if (status === "Closed") return "No result posted. Even one vote can produce a result. Posting small totals can reveal a person’s choice.";
  if (status === "Open") return "A guide can close voting. Results stay hidden until a separate decision to count and post.";
  if (status === "ResultPublished") return "The demo result is ready for review.";
  return "A community lead or guide can close voting and post a result in separate steps.";
}

export function resultActionError(error: unknown) {
  if (error instanceof Error && error.message.startsWith("Results are on hold.")) {
    return new Error("Results are on hold. No totals were posted. Voting stays closed. Try counting again only after the issue is resolved.");
  }
  return error;
}

export function DemoVoteNotice({ closesAt }: { closesAt?: string }) {
  const deadline = closesAt ? new Date(closesAt) : null;
  const date = deadline && Number.isFinite(deadline.getTime())
    ? deadline.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "long", timeZone: "America/Vancouver" })
    : null;
  return (
    <div className="demo-vote-notice">
      <strong>Practice vote · Use made-up answers</strong>
      <p><b>Your choice</b> goes to the demo server. The operator can read it. You can skip this vote or submit once.</p>
      <p><b>Your participation</b> stays off the social feed. The operator can see who voted, and timing may give you away.</p>
      <p><b>Closing</b>{date ? ` is planned for ${date}.` : " has no listed date."} A community guide can simulate the deadline at any time.</p>
      <p><b>Results</b> stay hidden until a guide separately counts and posts them. Even one vote can produce a result. Small totals can reveal your answer.</p>
    </div>
  );
}

export function DemoBallot({ question, communities, activeAnswerSchema, disabledReason, actionPending, canCheckSubmission = false, onVote, onCheckSubmission }: DemoBallotProps) {
  const [responseDraft, setResponseDraft] = useState(emptyResponseDraft);
  const [representedCommunityId, setRepresentedCommunityId] = useState("");
  const [attempt, setAttempt] = useState<LocalSubmissionAttempt | null>(null);
  const attemptRef = useRef<LocalSubmissionAttempt | null>(null);
  const [submission, setSubmission] = useState<DemoSubmissionStatus | null>(null);
  const [submissionBusy, setSubmissionBusy] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const parentId = question.communityId ?? question.community?.id;
  const groupRequired = question.resultMode === "CommunitiesSignal";
  const roundUnavailable = question.poll?.status === "Open" && question.roundGroups?.status !== "Announced";
  const announcedGroupIds = new Set(question.roundGroups?.status === "Announced" ? question.roundGroups.communityIds : []);
  const groups = question.resultMode === "PeopleVote" || !parentId ? [] : communities.filter(
    (group) => announcedGroupIds.has(group.id) && group.kind === "Group" && group.registryStatus === "Active" && group.parentId === parentId && group.isMember
  );
  useEffect(() => {
    setResponseDraft(emptyResponseDraft);
    setRepresentedCommunityId("");
  }, [question.id, question.version, question.poll?.status, question.roundGroups?.status]);
  useEffect(() => {
    attemptRef.current = null;
    setAttempt(null);
    setSubmission(null);
    setSubmissionError("");
  }, [question.id, question.version]);
  const selected = groups.find((group) => group.id === representedCommunityId);
  const selectionReason = groupRequired && !groups.length
    ? "This vote needs a subgroup. You don’t belong to an eligible subgroup here."
    : groupRequired && !selected
    ? "Choose a subgroup to include your answer in its count."
    : representedCommunityId && !selected
    ? "Your subgroup is no longer available. Please choose again."
    : "";
  const ballotDisabledReason = question.poll?.status === "Open"
    ? roundUnavailable
      ? "Voting is on hold while the announced rules are checked. Please try again later."
      : selectionReason || disabledReason
    : disabledReason;
  const disabled = Boolean(ballotDisabledReason) || actionPending || submissionBusy || Boolean(attempt) || question.poll?.status !== "Open";
  if (!question.poll || activeAnswerSchema.answerSchemaId !== question.answerSchemaId) {
    return <small className="action-hint">A matching ballot is unavailable.</small>;
  }

  async function submit(response: BallotResponse) {
    if (disabled || attemptRef.current || (groupRequired && !selected) || Date.now() > Date.parse(question.closesAt ?? "")) return;
    const next = { requestId: crypto.randomUUID(), response, representedCommunityId: selected?.id };
    attemptRef.current = next;
    setAttempt(next);
    await sendAttempt(next);
  }

  async function sendAttempt(current: LocalSubmissionAttempt) {
    if (!current.response) return;
    setSubmissionBusy(true);
    setSubmissionError("");
    setSubmission({ status: "Unconfirmed", countInclusion: "Unconfirmed", message: "Sending this request. Acceptance is not confirmed yet." });
    try {
      const status = await onVote(current.response, current.representedCommunityId, current.requestId);
      setSubmission(status);
      if (status.status === "AcceptedHere") {
        const receipt = { ...current, response: null };
        attemptRef.current = receipt;
        setAttempt(receipt);
        setResponseDraft(emptyResponseDraft);
        setRepresentedCommunityId("");
      }
    } catch (error) {
      setSubmission({ status: "Unconfirmed", countInclusion: "Unconfirmed", message: "We have not confirmed acceptance of this request. Checking will not cast another vote." });
      setSubmissionError(error instanceof Error ? error.message : "The reply was unavailable.");
    } finally { setSubmissionBusy(false); }
  }

  async function checkSubmission() {
    if (!attempt || !onCheckSubmission || !canCheckSubmission) return;
    setSubmissionBusy(true);
    setSubmissionError("");
    try {
      const status = await onCheckSubmission(attempt.requestId);
      setSubmission(status);
      if (status.status === "AcceptedHere") {
        const receipt = { ...attempt, response: null };
        attemptRef.current = receipt;
        setAttempt(receipt);
        setResponseDraft(emptyResponseDraft);
      }
    } catch (error) {
      setSubmission({ status: "Unconfirmed", countInclusion: "Unconfirmed", message: "Submission information is unavailable here. Checking made no changes." });
      setSubmissionError(error instanceof Error ? error.message : "Submission information is unavailable.");
    } finally { setSubmissionBusy(false); }
  }

  function renderBallotControls() {
    if (activeAnswerSchema.responseShape === "SingleChoice") {
      return (
        <>
          {activeAnswerSchema.options.map((option) => (
            <button type="button"
              key={option.id}
              onClick={() => submit({ type: "single_choice", choice: option.id })}
              disabled={disabled}
              title={ballotDisabledReason || undefined}
            >
              Vote {option.label.toLowerCase()}
            </button>
          ))}
          {activeAnswerSchema.allowsAbstain ? (
            <button type="button"
              onClick={() => submit({ type: "single_choice", choice: "abstain" })}
              disabled={disabled}
              title={ballotDisabledReason || undefined}
            >
              Vote abstain
            </button>
          ) : null}
        </>
      );
    }

    if (activeAnswerSchema.responseShape === "MultipleChoice") {
      return (
        <div className="ballot-control">
          {activeAnswerSchema.options.map((option) => (
            <label key={option.id}>
              <input
                type="checkbox"
                checked={responseDraft.choices.includes(option.id)}
                onChange={(event) =>
                  setResponseDraft((current) => ({
                    ...current,
                    choices: event.target.checked ? [...current.choices, option.id] : current.choices.filter((choice) => choice !== option.id)
                  }))
                }
                disabled={disabled}
                title={ballotDisabledReason || undefined}
              />
              {option.label}
            </label>
          ))}
          <button type="button" onClick={() => submit({ type: "multiple_choice", choices: responseDraft.choices })} disabled={disabled} title={ballotDisabledReason || undefined}>
            Submit response
          </button>
        </div>
      );
    }

    if (activeAnswerSchema.responseShape === "RankedChoice") {
      const ordered = activeAnswerSchema.options
        .map((option) => ({ id: option.id, rank: responseDraft.ranking[option.id] ?? 0 }))
        .filter((option) => option.rank !== 0)
        .sort((a, b) => a.rank - b.rank);
      const ranking = ordered.map((option) => option.id);
      const validRanks = ranking.length >= activeAnswerSchema.minSelections && ranking.length <= activeAnswerSchema.maxSelections &&
        ordered.every((option, index) => option.rank === index + 1);
      return (
        <div className="ballot-control">
          {activeAnswerSchema.options.map((option) => (
            <label key={option.id}>
              {option.label}
              <input
                aria-label={`Rank ${option.label}`}
                min={0}
                max={activeAnswerSchema.options.length}
                type="number"
                value={responseDraft.ranking[option.id] ?? 0}
                onChange={(event) =>
                  setResponseDraft((current) => ({
                    ...current,
                    ranking: { ...current.ranking, [option.id]: Number(event.target.value) }
                  }))
                }
                disabled={disabled}
                title={ballotDisabledReason || undefined}
              />
            </label>
          ))}
          <small>Start at 1 and use each rank once, without gaps. Leave other choices at 0.</small>
          <button type="button" onClick={() => submit({ type: "ranked_choice", ranking })} disabled={disabled || !validRanks} title={ballotDisabledReason || undefined}>
            Submit ranking
          </button>
        </div>
      );
    }

    if (activeAnswerSchema.responseShape === "Scale") {
      const min = activeAnswerSchema.validationRules.minValue ?? 1;
      const max = activeAnswerSchema.validationRules.maxValue ?? 5;
      const values = Array.from({ length: max - min + 1 }, (_, index) => min + index);
      return (
        <>
          {values.map((value) => (
            <button type="button"
              key={value}
              onClick={() => submit({ type: "scale", value })}
              disabled={disabled}
              title={ballotDisabledReason || undefined}
            >
              {value}
            </button>
          ))}
          {activeAnswerSchema.allowsAbstain ? (
            <button type="button"
              onClick={() => submit({ type: "single_choice", choice: "abstain" })}
              disabled={disabled}
              title={ballotDisabledReason || undefined}
            >
              Vote abstain
            </button>
          ) : null}
        </>
      );
    }

    if (activeAnswerSchema.responseShape === "BudgetAllocation") {
      const budgetTotal = activeAnswerSchema.validationRules.budgetTotal ?? 100;
      const currentTotal = activeAnswerSchema.options.reduce((sum, option) => sum + (responseDraft.allocations[option.id] ?? 0), 0);
      const validAllocation = Object.values(responseDraft.allocations).every((amount) => amount >= 0 && Number.isInteger(amount));
      return (
        <div className="ballot-control">
          {activeAnswerSchema.options.map((option) => (
            <label key={option.id}>
              {option.label}
              <input
                aria-label={`Allocate to ${option.label}`}
                min={0}
                max={budgetTotal}
                type="number"
                value={responseDraft.allocations[option.id] ?? 0}
                onChange={(event) =>
                  setResponseDraft((current) => ({
                    ...current,
                    allocations: { ...current.allocations, [option.id]: Number(event.target.value) }
                  }))
                }
                disabled={disabled}
                title={ballotDisabledReason || undefined}
              />
            </label>
          ))}
          <small>{currentTotal}/{budgetTotal}</small>
          <button type="button"
            onClick={() => submit({ type: "budget_allocation", allocations: responseDraft.allocations })}
            disabled={disabled || !validAllocation || currentTotal !== budgetTotal}
            title={ballotDisabledReason || (currentTotal !== budgetTotal ? `Allocate exactly ${budgetTotal} points before submitting.` : undefined)}
          >
            Submit allocation
          </button>
        </div>
      );
    }

    if (activeAnswerSchema.responseShape === "FreeText") {
      return (
        <div className="ballot-control">
          <textarea
            aria-label="Text response"
            placeholder="Response"
            maxLength={activeAnswerSchema.validationRules.maxLength}
            value={responseDraft.text}
            onChange={(event) => setResponseDraft((current) => ({ ...current, text: event.target.value }))}
            disabled={disabled}
            title={ballotDisabledReason || undefined}
          />
          <button type="button"
            onClick={() => submit({ type: "free_text", text: responseDraft.text })}
            disabled={disabled || !responseDraft.text.trim()}
            title={ballotDisabledReason || (!responseDraft.text.trim() ? "Enter a response before submitting." : undefined)}
          >
            Submit response
          </button>
        </div>
      );
    }

    if (activeAnswerSchema.responseShape !== "Numeric") return <small>This answer format is unavailable.</small>;
    const { minValue, maxValue } = activeAnswerSchema.validationRules;
    const numeric = Number(responseDraft.numericValue);
    const validNumber = responseDraft.numericValue !== "" && Number.isFinite(numeric) &&
      (minValue === undefined || numeric >= minValue) && (maxValue === undefined || numeric <= maxValue);
    return (
      <div className="ballot-control">
        <input
          aria-label="Numeric response"
          min={minValue}
          max={maxValue}
          type="number"
          value={responseDraft.numericValue}
          onChange={(event) => setResponseDraft((current) => ({ ...current, numericValue: event.target.value }))}
          disabled={disabled}
          title={ballotDisabledReason || undefined}
        />
        <button type="button" onClick={() => submit({ type: "numeric", value: numeric })} disabled={disabled || !validNumber} title={ballotDisabledReason || undefined}>
          Submit response
        </button>
      </div>
    );
  }

  return (
    <>
      {groups.length || representedCommunityId ? (
        <label className="field-label compact-field">
          {groupRequired ? "Which subgroup should count your vote?" : "Also count my vote with a subgroup"}
          <select
            aria-label="Represented community"
            value={representedCommunityId}
            disabled={roundUnavailable || Boolean(attempt) || submissionBusy || actionPending || question.poll.status !== "Open"}
            onChange={(event) => setRepresentedCommunityId(event.target.value)}
          >
            {representedCommunityId && !selected ? <option value={representedCommunityId} disabled>Unavailable subgroup</option> : null}
            <option value="">{groupRequired ? "Choose a subgroup" : "Just my own vote"}</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name} (p/{group.slug})</option>)}
          </select>
          <small>Choosing a subgroup links your answer to its count. You speak only for yourself. A tie gives the group no winner.</small>
        </label>
      ) : null}
      <div className="actions ballot-actions">{renderBallotControls()}</div>
      {ballotDisabledReason ? <small className="action-hint">{ballotDisabledReason}</small> : null}
      {attempt ? (
        <section className="demo-submission" aria-label="Your submission">
          <p role="status">{submission?.message}</p>
          {submissionError ? <p className="action-hint">{submissionError}</p> : null}
          <div className="actions">
            <button type="button" onClick={() => void checkSubmission()} disabled={!canCheckSubmission || !onCheckSubmission || actionPending || submissionBusy}>Check my submission</button>
            {attempt.response ? <button type="button" onClick={() => void sendAttempt(attempt)} disabled={actionPending || submissionBusy || !canCheckSubmission}>Retry same submission</button> : null}
          </div>
          <small className="action-hint">Keep this page open to check with the voting pass already held here. A local acceptance does not confirm independent count inclusion.</small>
        </section>
      ) : null}
    </>
  );
}
