import type { Bond, Challenge, Prisma, ResultChallenge } from "@pc/db";
import { GovernanceParameterInputSchema } from "@pc/shared";
import { requireState } from "./question-review";

type Review = Challenge | ResultChallenge;
type Terms = ReturnType<typeof GovernanceParameterInputSchema.parse>;
type Tx = Prisma.TransactionClient;

// A null window identifies a pre-upgrade ruling whose original bonds already
// moved, or a pre-ruling amendment. Never pay those original bonds again.
export function unpaidRuling(row: Review) {
  return !!row.appealClosesAt && !row.settledAt;
}

export function outstandingChallenge(row: Review) {
  return row.ruling === "Pending" || unpaidRuling(row);
}

export function challengeWindow(settlementTerms: Terms) {
  const ruledAt = new Date();
  const seconds = process.env.PC_CROWD_SANDBOX === "true" && process.env.PC_BOND_APPEAL_WINDOW_SECONDS
    ? Number(process.env.PC_BOND_APPEAL_WINDOW_SECONDS)
    : settlementTerms.challengeWindowHours * 3600;
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error("Invalid appeal window");
  return { ruledAt, appealClosesAt: new Date(ruledAt.getTime() + seconds * 1000), settlementTerms };
}

export function frozenTerms(row: Review) {
  requireState(row.ruledAt && row.appealClosesAt && row.settlementTerms, 409, "No open appeal window for this ruling.");
  return GovernanceParameterInputSchema.parse(row.settlementTerms);
}

// Scope each update to the original escrow, debit only the actual deposit,
// and calculate any reward from the losing side using the original schedule.
function slash(bond: Bond, terms: Terms) {
  return { status: "Slashed", slashedPc: bond.amountPc, treasuryPc: Math.min(terms.protocolFeePc, bond.amountPc) };
}

function refund(bond: Bond) {
  return { status: "Refunded", refundedPc: bond.amountPc };
}

export function resolveAppealBond(bond: Bond, verdict: string, terms: Terms) {
  requireState(verdict === "Upheld" || verdict === "Overturned", 409, "An appeal is still pending.");
  return verdict === "Overturned" ? refund(bond) : slash(bond, terms);
}

// Called under the same question row lock as filing, opening and finalizing.
// All bond changes, protocol commitments and reputation awards commit together.
export async function settleChallengeBonds(tx: Tx, questionId: string, challengeId: string, pollId?: string) {
  const question = await tx.question.findUniqueOrThrow({ where: { id: questionId } });
  const review = pollId
    ? await tx.resultChallenge.findFirst({ where: { id: challengeId, pollId, poll: { questionId } }, include: { appeals: true } })
    : await tx.challenge.findFirst({ where: { id: challengeId, questionId }, include: { appeals: true } });
  requireState(review, 404, "Challenge not found.");
  const expired = review.appeals.some(a => a.status === "Expired");
  const now = new Date();
  requireState(review.appealClosesAt && !review.settledAt, 409, "This challenge has no unsettled ruling.");
  requireState(now >= review.appealClosesAt, 409, "The appeal window is still open.");
  const settledAt = expired ? new Date(Math.max(review.appealClosesAt.getTime(),
    ...review.appeals.map(a => a.resolvedAt?.getTime() ?? 0))) : now;
  requireState(review.appeals.every(a => a.resolvedAt && a.resolutionHash && a.status !== "Pending"),
    409, "Resolve every appeal before settlement.");
  const terms = frozenTerms(review);
  const overturned = review.appeals.some(a => a.status === "Overturned");
  const finalRuling = expired ? "Expired" : !overturned ? review.ruling : review.ruling === "Rejected" ? "Sustained" : "Rejected";
  requireState(["Sustained", "Rejected", "Remanded", "Expired"].includes(finalRuling), 409, "The original ruling is missing.");
  const escrow = await tx.bond.findMany({ where: { questionId, status: "Escrowed" } });
  const challenge = escrow.find(b => b.id === review.challengeBondId && b.bondType === "Challenge" &&
    b.owner === review.challenger && (pollId ? b.resultChallengeId : b.challengeId) === challengeId);
  requireState(challenge, 409, "The original challenge bond is not in escrow.");
  const released: Bond[] = [];
  const awards: Array<{ account: string; reason: string; weight: number; sourceId: string }> = [];
  async function release(bond: Bond, payment: ReturnType<typeof slash> | (ReturnType<typeof refund> & { rewardPc?: number })) {
    const updated = await tx.bond.update({
      where: { id: bond.id, status: "Escrowed" }, data: { ...payment, settledAt }
    });
    released.push(updated);
  }

  let rewardPc = terms.successfulChallengeRewardPc;
  let proposerRewardPc = 0;
  if (!pollId) {
    const proposal = escrow.find(b => b.id === question.proposalBondId && b.bondType === "Proposal" && b.owner === question.proposer);
    requireState(proposal, 409, "The proposal bond is not in escrow.");
    if (expired) {
      await release(proposal, refund(proposal));
    } else if (finalRuling === "Sustained") {
      const loss = slash(proposal, terms);
      rewardPc = Math.min(rewardPc, loss.slashedPc - loss.treasuryPc);
      await release(proposal, loss);
    } else {
      // Principal normally waits for opening. An expired round can never open.
      const loss = slash(challenge, terms);
      if (finalRuling === "Rejected") proposerRewardPc = Math.min(terms.failedChallengeProposerRewardPc, loss.slashedPc - loss.treasuryPc);
      if (settledAt > question.closesAt) await release(proposal, { ...refund(proposal), rewardPc: proposal.rewardPc + proposerRewardPc });
      else if (proposerRewardPc > 0) await tx.bond.update({
        where: { id: proposal.id, status: "Escrowed" }, data: { rewardPc: { increment: proposerRewardPc } }
      });
    }
  }

  if (expired) {
    await release(challenge, refund(challenge));
  } else if (finalRuling === "Rejected") {
    await release(challenge, slash(challenge, terms));
  } else if (finalRuling === "Remanded" && !pollId) {
    await release(challenge, refund(challenge));
    awards.push({ account: question.proposer, reason: "AcceptedAmendment", weight: terms.acceptedAmendmentReputation, sourceId: challengeId });
  } else {
    await release(challenge, { ...refund(challenge), rewardPc });
    awards.push({ account: review.challenger, reason: "SuccessfulChallenge", weight: terms.successfulChallengeReputation, sourceId: challengeId });
  }

  for (const appeal of review.appeals) {
    const bond = escrow.find(b => b.id === appeal.appealBondId && b.bondType === "Appeal" && b.owner === appeal.appellantId &&
      b.challengeAppealId === appeal.id && (pollId ? b.resultChallengeId : b.challengeId) === challengeId);
    // A remand allows two separate filings. If one timed out earlier,
    // its owner has already received their own appeal deposit.
    if (appeal.status === "Expired" && !bond) {
      const prior = await tx.bond.findFirst({ where: {
        id: appeal.appealBondId, questionId, challengeAppealId: appeal.id, owner: appeal.appellantId, bondType: "Appeal",
        status: "Refunded", amountPc: terms.appealBondPc, refundedPc: terms.appealBondPc, settledAt: appeal.refundAt,
        ...(pollId ? { resultChallengeId: challengeId } : { challengeId })
      } });
      requireState(prior, 409, "The earlier refund could not be verified.");
      continue;
    }
    requireState(bond && bond.amountPc === terms.appealBondPc, 409, "The appeal bond is not in escrow.");
    if (expired) {
      await release(bond, refund(bond));
      continue;
    }
    await release(bond, resolveAppealBond(bond, appeal.status, terms));
    if (appeal.status === "Overturned") {
      awards.push({ account: appeal.appellantId, reason: "SuccessfulAppeal", weight: terms.acceptedAmendmentReputation, sourceId: appeal.id });
    }
  }

  if (expired) {
    // No vote or collection can proceed from a disputed, undecided record.
    await tx.question.update({ where: { id: questionId }, data: { status: "Expired" } });
    if (pollId) await tx.result.update({ where: { pollId }, data: { finalStatus: "Expired" } });
  }
  const data = { finalRuling, settledAt };
  const where = { id: challengeId, settledAt: null };
  const updated = pollId
    ? await tx.resultChallenge.update({ where, data })
    : await tx.challenge.update({ where, data: { ...data, proposerRewardPc } });
  const bonds = await tx.bond.findMany({ where: { questionId }, orderBy: { createdAt: "asc" } });
  return { updated, released, awards, bonds };
}
