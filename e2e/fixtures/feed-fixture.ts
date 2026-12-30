import { challengeHours, challengeTopic, dayMs, hourMs, releaseDays, releaseTopic, reviewHours, type FundingEvent } from "../../apps/web/src/feed-funding.ts";
import { cases, cast, reviewIntervalMs } from "../../apps/web/src/feed-cast.ts";
import type { CivicBond, CivicEvent, WalletDirectory } from "../../apps/web/src/feed-types.ts";

function bond(type: CivicBond["type"], account: number, amount: number): CivicBond {
  return { account, type, amount, refunded: 0, slashed: 0, reward: 0, treasury: 0 };
}

function directory(): WalletDirectory {
  const address = (n: number) => "0x" + n.toString(16).padStart(40, "a");
  return {
    chainId: 17000000,
    addresses: cast.map((_, i) => address(i + 1)),
    escrowAddresses: [address(101), address(102), address(105), address(106)],
    treasuryAddress: address(103), tokenAddress: address(104)
  };
}

// Independent expectations for the local test groups. Apply each transfer to
// the wallets so the oracle can catch errors in the worker's bond arithmetic.
// Addresses, blocks and hashes are synthetic placeholders in browser tests.
export function civicFixture(startedAt = 0): CivicEvent[] {
  const schedule = cases.flatMap(({ steps }, caseId) =>
    steps.map(({ at, actor, op }, step) => ({ caseId, step, at, actor, op }))
  ).sort((a, b) => a.at - b.at);
  const positions = cases.map((): CivicBond[] => []);
  const reputation = cast.map(() => 0);
  const balances = cast.map(() => 150);
  const deadlines = new Map<number, number>();
  let held = 0, treasury = 0, block = 32;
  return schedule.map(({ caseId, step, at, actor, op }) => {
    const bonds = positions[caseId];
    const [proposal, challenge, appeal] = bonds;
    const author = cases[caseId].steps[0].actor;
    const final = cases[caseId].steps.slice(0, step).some(s => s.op === "Arbitrate");
    const settles = (op === "ClearConflict" && final) || op === "Refund" || op.startsWith("Arbitrator") || (op === "Escalate" && !deadlines.has(caseId)) || ["Publish", "Challenge", "Sustained", "Rejected", "Open", "Settle", "BondedAppeal", "WithdrawJuror", "Council", "CouncilVote", "Upheld", "Overturned"].includes(op);
    const review = op.startsWith("Arbitrat") || op === "Refund" || ["SelectJuror", "WithdrawJuror", "Escalate", "Council", "CouncilVote", "ClearConflict", "Upheld", "Overturned"].includes(op);
    switch (op) {
      case "Publish":
        bonds.push(bond("Proposal", author, 100));
        balances[author] -= 100;
        held += 100;
        break;
      case "Challenge":
        bonds.push(bond("Challenge", actor, 50));
        balances[actor] -= 50;
        held += 50;
        break;
      case "Sustained":
      case "Rejected":
      case "ArbitratorUpheld":
      case "ArbitratorOverturned":
        reputation[actor] += 2;
        break;
      case "Upheld":
      case "Overturned":
        for (const member of [18, 19, 20]) reputation[member] += 2;
        break;
      case "BondedAppeal":
        bonds.push(bond("Appeal", actor, 5));
        balances[actor] -= 5;
        held += 5;
        break;
      case "Refund":
        for (const b of bonds) {
          b.refunded = b.amount;
          balances[b.account] += b.amount;
          held -= b.amount;
        }
        break;
      case "Settle":
        if (caseId === 4 || caseId === 6) {
          proposal.slashed = 100;
          proposal.treasury = 5;
          challenge.refunded = 50;
          challenge.reward = 95;
          balances[challenge.account] += 145;
          reputation[challenge.account] += 5;
          appeal.slashed = 5;
          appeal.treasury = 5;
          treasury += 10;
          held -= 155;
        } else {
          challenge.slashed = 50;
          challenge.treasury = 5;
          proposal.reward = 45;
          balances[author] += 45;
          treasury += 5;
          held -= 50;
          if (caseId === 5) {
            appeal.refunded = 5;
            balances[author] += 5;
            held -= 5;
            reputation[author] += 2;
          }
        }
        break;
      case "Open":
        proposal.refunded = 100;
        balances[author] += 100;
        held -= 100;
        reputation[actor] += 2;
        break;
    }
    const ts = startedAt + cases[caseId].steps[step].tick * reviewIntervalMs;
    const proof = (n: number) => "sha256:" + n.toString(16).padStart(64, "c");
    const chain = cases[caseId].steps;
    const expiry = chain.find(s => s.op === "Refund");
    const timeOf = (action: string) => startedAt + chain.find(s => s.op === action)!.tick * reviewIntervalMs;
    const vote = cases[caseId].steps[step].vote;
    const votes = cases[caseId].steps.slice(0, step + 1).filter(s => s.vote);
    if (settles) block++;
    if (op === "Escalate" && !deadlines.has(caseId)) deadlines.set(caseId, ts + 12_000);
    return {
      caseId, step, ts,
      ...((op === "Sustained" || op === "Rejected") && { appealClosesAt: ts + 15000 }),
      ...(op === "Settle" && { settledAt: ts }),
      ...(op === "BondedAppeal" && { filedAt: ts, arbitrationAt: ts + 72000, refundAt: ts + 90000 }),
      ...(op === "Arbitrate" && { arbitratorAssignedAt: ts }),
      ...(op.startsWith("Arbitrator") && { decidedAt: ts }),
      ...(op === "Refund" && { settledAt: timeOf("BondedAppeal") + 90000 }),
      ...(expiry && at >= expiry.at && { resubmission: {
        eligibleAt: timeOf("BondedAppeal") + 90000 + 14000, expiryHash: proof(expiry.at),
        ...(op !== "Refund" && { attemptedAt: timeOf("EarlyResubmission") }),
        ...((op === "Resubmit" || op === "CheckQueue") && { submittedAt: timeOf("Resubmit"), submissionHash: proof(901) }),
        ...(op === "CheckQueue" && { queueCheckedAt: ts })
      } }),
      ...(op === "WithdrawJuror" && (actor === 15 || caseId === 5 || caseId === 6) && { escalatesAt: ts + 8000 }),
      ...(op === "Escalate" && { escalatedAt: ts, councilAt: deadlines.get(caseId) }),
      ...(op === "Council" && { panelSelections: [proof(at), proof(100 + at), proof(200 + at)], councilAssignedAt: ts, ...((caseId === 5 || caseId === 6) && { timedOutJuror: 16 }) }),
      bonds: bonds.map(b => ({ ...b })), reputation: [...reputation],
      wallet: {
        balances: [...balances], held, treasury, block,
        ...(settles && { tx: "0x" + block.toString(16).padStart(64, "b"), signer: op === "Publish" ? author : actor })
      },
      ...(at === 0 && { directory: directory() }),
      ...(review && { evidence: proof(at) }),
      ...(vote && { councilBallot: { ruling: vote, hash: proof(op === "CouncilVote" ? at : at + 300),
        upheld: votes.filter(s => s.vote === "Upheld").length, overturned: votes.filter(s => s.vote === "Overturned").length } })
    };
  });
}

export function fundingFixture(startedAt = 0): FundingEvent[] {
  const snapshot = (topic: number, backers: number, committedPc: number, seconds: number,
      status: FundingEvent["status"] = "Open"): FundingEvent => ({
    topic, backers, committedPc, status, collectedPc: status === "Funded" ? committedPc : 0, ts: startedAt + seconds * 1000,
    ...(topic && ["Funded", "VoteFailed"].includes(status) ? { resultArtifactHash: "sha256:" + String(topic).repeat(64) } : {})
  });
  const closedAt = startedAt + 134000;
  const releaseAt = closedAt + releaseDays * dayMs;
  const publishedAt = closedAt + hourMs;
  const challengeEndsAt = publishedAt + challengeHours * hourMs;
  const dayEvent = (day: number, seconds: number): FundingEvent => ({
    ...snapshot(releaseTopic, 3, 80, seconds, day === releaseDays ? "Released" : "AwaitingVote"),
    day, closedAt, releaseAt, ...(day === releaseDays && { releasedAt: releaseAt })
  });
  const reviewEvent = (topic: number, hour: number, seconds: number): FundingEvent => {
    const oven = topic === challengeTopic;
    return {
      ...snapshot(topic, 4, oven ? 120 : 100, seconds, hour < challengeHours ? "AwaitingVote" : oven ? "Funded" : "VoteFailed"),
      hour, publishedAt, challengeEndsAt,
      ...((hour === 0 || hour === 47) && { earlyBlocked: true }),
      ...(oven && hour === 24 && { challengeEvidenceHash: "sha256:" + "4".repeat(64) }),
      ...(oven && hour === 36 && { challengeResolutionHash: "sha256:" + "5".repeat(64) }),
      ...(hour === challengeHours && { decidedAt: challengeEndsAt })
    };
  };
  return [
    snapshot(0, 0, 0, 0), snapshot(1, 0, 0, 0), snapshot(2, 0, 0, 0), snapshot(releaseTopic, 0, 0, 0),
    snapshot(1, 1, 20, 7), snapshot(0, 1, 25, 9), snapshot(2, 1, 15, 9), snapshot(releaseTopic, 1, 20, 9),
    snapshot(1, 2, 55, 20), snapshot(0, 2, 60, 32, "Funded"), snapshot(2, 2, 45, 32),
    snapshot(1, 3, 95, 35), snapshot(releaseTopic, 2, 55, 35), snapshot(1, 4, 120, 53, "AwaitingVote"),
    snapshot(2, 3, 70, 60), snapshot(releaseTopic, 3, 80, 60, "AwaitingVote"), snapshot(2, 4, 100, 75, "AwaitingVote"),
    dayEvent(0, 135),
    ...reviewHours.flatMap((hour, i) => {
      const observed = 135 + i * 3;
      return [
        ...(hour === 24 || hour === 47 ? [dayEvent(hour === 24 ? 1 : 2, observed - 0.1)] : []),
        reviewEvent(challengeTopic, hour, observed), reviewEvent(2, hour, observed)
      ];
    }),
    ...Array.from({ length: releaseDays - 2 }, (_, i) => dayEvent(i + 3, 150 + (i + 1) * 1.65)),
    { ...dayEvent(releaseDays, 160), lateResultArtifactHash: "sha256:" + "3".repeat(64) }
  ];
}
