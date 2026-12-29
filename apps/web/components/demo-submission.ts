export type DemoSubmissionStatus = {
  status: "AcceptedHere" | "Unconfirmed";
  countInclusion: "Unconfirmed";
  message: string;
};

export function submissionRequest(command: object): RequestInit {
  // An expired wait leaves the outcome uncertain. The voter can check the
  // original reference, and only an explicit retry sends the command again.
  return {
    method: "POST", body: JSON.stringify(command), signal: AbortSignal.timeout(10_000),
    cache: "no-store", redirect: "error"
  };
}

// Keep useful refusals without displaying unexpected server or transport text.
export function submissionHint(error: unknown, checking = false) {
  switch (error instanceof Error ? error.message : "") {
    case "Voting is not open":
    case "Voting closed before this ballot could be accepted":
      return "Voting is no longer open here. You can still check whether an earlier request was accepted.";
    case "You have already voted on this question":
      return "This pass already has a vote here. Check the original request or ask for help.";
    case "This submission reference was already used for different terms. The earlier submission is unchanged.":
    case "This submission reference conflicts with an earlier request.":
      return "The server reported a conflict with an earlier request. Check the original or ask for help.";
    case "We cannot show submission information here. Use a current voting pass and permitted account for this question.":
    case "Voting pass could not be verified":
    case "This account cannot use this voting pass":
      return "Use a current voting pass and the permitted account for this question.";
    default:
      return checking ? "Try checking again when the connection returns." : "Keep this page open. Check the original request before retrying.";
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readSubmission(body: unknown, vote?: { pollId: string; questionId: string }): DemoSubmissionStatus {
  const incomplete = new Error("The reply did not confirm this request. Keep this page open and check again.");
  if (!record(body) || !record(body.submission)) throw incomplete;
  const { status, countInclusion } = body.submission;
  if ((status !== "AcceptedHere" && status !== "Unconfirmed") || countInclusion !== "Unconfirmed") throw incomplete;
  if (vote) {
    const ballot = body.ballot;
    if (status !== "AcceptedHere" || typeof body.replayed !== "boolean" || !record(ballot) ||
        ballot.pollId !== vote.pollId || ballot.questionId !== vote.questionId ||
        typeof ballot.ballotCommitment !== "string" || !/^sha256:[0-9a-f]{64}$/.test(ballot.ballotCommitment)) throw incomplete;
  } else if (Object.keys(body).length !== 1) throw incomplete;
  return {
    status, countInclusion,
    message: status === "AcceptedHere"
      ? "This demo server accepted this submission. We have not independently confirmed that it counted."
      : "This demo server has not confirmed this submission. A missing local record does not establish that it failed. Checking casts no vote."
  };
}
