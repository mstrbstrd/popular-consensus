import { appealWindowSeconds, arbitrationDelaySeconds, arbitrationWindowSeconds, cases, cast, councilEscalationSeconds, openingPc, reserveEscalationSeconds, resubmissionDelaySeconds, reviewGroups } from "./feed-cast";
import { balances, ledger } from "./civic-feed";
import type { CivicBond, CivicEvent, WalletDirectory } from "./feed-types";

const address = (s: unknown): s is string =>
  typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s) && !/^0x0+$/.test(s);

function readDirectory(value: unknown): WalletDirectory | null {
  if (!value || typeof value !== "object") return null;
  const { chainId, addresses, escrowAddresses, treasuryAddress, tokenAddress } = value as Record<string, unknown>;
  if (typeof chainId !== "number" || !Number.isSafeInteger(chainId) || chainId < 1_000_000 || chainId >= 2_000_000_000) return null;
  if (!Array.isArray(addresses) || addresses.length !== cast.length ||
      !Array.isArray(escrowAddresses) || escrowAddresses.length !== reviewGroups.length ||
      !address(treasuryAddress) || !address(tokenAddress)) return null;
  const all = [...addresses, ...escrowAddresses, treasuryAddress, tokenAddress];
  if (!all.every(address) || new Set(all.map(a => a.toLowerCase())).size !== all.length) return null;
  return { chainId, addresses: [...addresses], escrowAddresses: [...escrowAddresses], treasuryAddress, tokenAddress };
}

// Only the worker has a chain connection. The web process independently checks
// the amounts, parties and ordering before displaying its bounded receipt data.
export function checkedSettlement(
  events: CivicEvent[], caseId: number, step: number, bonds: CivicBond[], input: Record<string, unknown>
): Omit<CivicEvent, "caseId" | "step" | "bonds" | "reputation" | "ts"> | null {
  const initial = events.length === 0;
  const directory = initial ? readDirectory(input.directory) : events[0].directory;
  if (!directory || (!initial && input.directory !== undefined) || !input.wallet || typeof input.wallet !== "object") return null;
  const { block, balances: amounts, held, treasury, tx, signer } = input.wallet as Record<string, unknown>;
  const previousBlock = events.at(-1)?.wallet.block ?? 0;
  if (typeof block !== "number" || !Number.isSafeInteger(block) || block <= 0 || block < previousBlock ||
      !Array.isArray(amounts) || amounts.length !== cast.length) return null;
  const positions = [...ledger(events).bonds.filter(b => b.caseId !== caseId), ...bonds];
  const totals = balances(positions);
  const expected = cast.map(() => openingPc);
  for (const b of positions) expected[b.account] += b.refunded + b.reward - b.amount;
  if (held !== totals.held || treasury !== totals.treasury ||
      !expected.every((value, i) => value >= 0 && amounts[i] === value) ||
      expected.reduce((sum, value) => sum + value, 0) + held + treasury !== openingPc * cast.length) return null;
  const steps = cases[caseId].steps;
  const { op, actor } = steps[step];
  const posts = ["Publish", "Challenge", "BondedAppeal"].includes(op);
  const rules = ["Upheld", "Overturned"].includes(op);
  const firstRuling = op === "Sustained" || op === "Rejected";
  const history = events.filter(e => e.caseId === caseId);
  const firstReserve = history.find(e => e.escalatedAt);
  const finalRuling = op === "ArbitratorUpheld" || op === "ArbitratorOverturned";
  const filing = history.find(e => e.filedAt);
  const arbitration = history.find(e => e.arbitratorAssignedAt);
  const lastReview = op === "Arbitrate" || ((op === "ClearConflict" || finalRuling) && !!arbitration);
  const moves = (lastReview && op !== "Arbitrate") || op === "Refund" || op === "CouncilVote" || posts || rules || firstRuling || ["Open", "Settle", "WithdrawJuror", "Council"].includes(op) ||
    (op === "Escalate" && !firstReserve);
  const timing: Pick<CivicEvent, "filedAt" | "arbitrationAt" | "refundAt" | "arbitratorAssignedAt" | "decidedAt" | "appealClosesAt" | "settledAt" | "escalatesAt" | "escalatedAt" | "councilAt" | "councilAssignedAt" | "timedOutJuror"> = {};
  const { appealClosesAt, settledAt } = input;
  if (firstRuling) {
    if (typeof appealClosesAt !== "number" || !Number.isSafeInteger(appealClosesAt) ||
        appealClosesAt <= 0 || appealClosesAt > Date.now() + appealWindowSeconds * 1000) return null;
    timing.appealClosesAt = appealClosesAt;
  } else if (appealClosesAt !== undefined) return null;
  const { filedAt, arbitrationAt, refundAt, arbitratorAssignedAt, decidedAt } = input;
  if (op === "BondedAppeal") {
    const limit = history.find(e => e.appealClosesAt)?.appealClosesAt;
    if (!limit || typeof filedAt !== "number" || !Number.isSafeInteger(filedAt) || filedAt > Date.now() ||
        filedAt < limit - appealWindowSeconds * 1000 || filedAt >= limit ||
        arbitrationAt !== filedAt + arbitrationDelaySeconds * 1000 ||
        refundAt !== arbitrationAt + arbitrationWindowSeconds * 1000) return null;
    Object.assign(timing, { filedAt, arbitrationAt, refundAt });
  } else if (filedAt !== undefined || arbitrationAt !== undefined || refundAt !== undefined) return null;
  if (op !== "Arbitrate" && arbitratorAssignedAt !== undefined) return null;
  if (!finalRuling && decidedAt !== undefined) return null;
  if (finalRuling && !arbitration) return null;
  if (op === "Settle" || op === "Refund") {
    const deadline = events.find(e => e.caseId === caseId && e.appealClosesAt)?.appealClosesAt;
    if (!deadline || typeof settledAt !== "number" || !Number.isSafeInteger(settledAt) ||
        settledAt < deadline || settledAt > Date.now() ||
        settledAt < (history.find(e => e.councilAssignedAt)?.councilAssignedAt ?? 0)) return null;
    if (op === "Refund" && (!filing || settledAt !== filing.refundAt || history.some(e => e.decidedAt))) return null;
    if (op === "Settle" && settledAt < (history.find(e => e.decidedAt)?.decidedAt ?? 0)) return null;
    timing.settledAt = settledAt;
  } else if (settledAt !== undefined) return null;
  const receipt: { tx?: string; signer?: number } = {};
  if (moves) {
    const payer = op === "Publish" ? steps[0].actor : actor;
    if (typeof tx !== "string" || !/^0x[0-9a-f]{64}$/.test(tx) || /^0x0+$/.test(tx) ||
        events.some(e => e.wallet.tx === tx) || block === previousBlock || signer !== payer) return null;
    receipt.tx = tx;
    receipt.signer = payer;
  } else if (tx !== undefined || signer !== undefined) return null;

  const { evidence, escalatesAt, escalatedAt, councilAt, councilAssignedAt, timedOutJuror, panelSelections } = input;
  const councilProof: Pick<CivicEvent, "panelSelections" | "councilBallot"> = {};
  const proof = (value: unknown): value is string => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value) &&
    !/^sha256:0+$/.test(value) && !events.some(e => e.evidence === value || e.councilBallot?.hash === value || e.panelSelections?.includes(value));
  let resubmission: CivicEvent["resubmission"];
  if (op === "Refund" || op === "EarlyResubmission" || op === "Resubmit" || op === "CheckQueue") {
    if (!cases[caseId].revisedTitle || !filing?.refundAt || !input.resubmission || typeof input.resubmission !== "object") return null;
    const { eligibleAt, expiryHash, attemptedAt, submittedAt, submissionHash, queueCheckedAt } =
      input.resubmission as Record<string, unknown>;
    const prior = history.at(-1)?.resubmission;
    const now = Date.now();
    if (eligibleAt !== filing.refundAt + resubmissionDelaySeconds * 1000 || typeof expiryHash !== "string" ||
        expiryHash !== (op === "Refund" ? evidence : prior?.expiryHash)) return null;
    resubmission = { eligibleAt, expiryHash };
    // The original refund is final. Even a successful re-filing only
    // creates an editorial draft, with no new transaction or stake.
    if (op !== "Refund") {
      if (!prior || block !== previousBlock || typeof attemptedAt !== "number" || !Number.isSafeInteger(attemptedAt) ||
          attemptedAt < filing.refundAt || attemptedAt >= eligibleAt || attemptedAt > now ||
          (op !== "EarlyResubmission" && attemptedAt !== prior.attemptedAt)) return null;
      if (op === "CheckQueue" ? !reviewGroups.find(g => g.name === cases[caseId].group)?.moderators.includes(actor) :
        actor !== steps[0].actor) return null;
      resubmission.attemptedAt = attemptedAt;
    } else if (attemptedAt !== undefined) return null;
    if (op === "Resubmit" || op === "CheckQueue") {
      if (!proof(submissionHash) || typeof submittedAt !== "number" || !Number.isSafeInteger(submittedAt) ||
          submittedAt < eligibleAt || submittedAt > now) return null;
      Object.assign(resubmission, { submittedAt, submissionHash });
      if (op === "CheckQueue") {
        if (submissionHash !== prior?.submissionHash || submittedAt !== prior.submittedAt ||
            typeof queueCheckedAt !== "number" || !Number.isSafeInteger(queueCheckedAt) ||
            queueCheckedAt < submittedAt || queueCheckedAt > now) return null;
        resubmission.queueCheckedAt = queueCheckedAt;
      }
    } else if (submittedAt !== undefined || submissionHash !== undefined) return null;
    if (op !== "CheckQueue" && queueCheckedAt !== undefined) return null;
  } else if (input.resubmission !== undefined) return null;
  if (op !== "Council" && panelSelections !== undefined) return null;
  if (!steps[step].vote && input.councilBallot !== undefined) return null;
  if (op !== "Council" && (councilAssignedAt !== undefined || timedOutJuror !== undefined)) return null;
  if (op !== "Escalate" && councilAt !== undefined) return null;
  if (op !== "WithdrawJuror" && escalatesAt !== undefined) return null;
  if (op !== "Escalate" && escalatedAt !== undefined) return null;
  if (op === "Refund") {
    if (!proof(evidence)) return null;
  } else if (lastReview) {
    const group = reviewGroups.find(g => g.name === cases[caseId].group);
    const prior = history.at(-1);
    if (!proof(evidence) || !group?.arbitrationHome || !prior || !filing?.arbitrationAt || !filing.refundAt ||
        group.arbitrator !== actor || [group.councilHome, group.name].includes(group.arbitrationHome) ||
        [group.owner, ...group.councilJurors, ...group.primaryJurors, ...group.reserveJurors].includes(actor) ||
        steps.some(s => s.actor === actor && ["Submit", "Challenge", "Sustained", "Rejected", "BondedAppeal"].includes(s.op))) return null;
    if (op === "Arbitrate") {
      if (arbitration || typeof arbitratorAssignedAt !== "number" || !Number.isSafeInteger(arbitratorAssignedAt) ||
          arbitratorAssignedAt < filing.arbitrationAt || arbitratorAssignedAt >= filing.refundAt ||
          arbitratorAssignedAt > Date.now() || steps[step].juror !== actor ||
          history.some(e => e.settledAt || e.decidedAt || (e.councilBallot && Math.max(e.councilBallot.upheld, e.councilBallot.overturned) >= 2))) return null;
      timing.arbitratorAssignedAt = arbitratorAssignedAt;
    } else if (!arbitration?.arbitratorAssignedAt || steps[prior.step].actor !== actor || !prior.evidence) return null;
    else if (op === "ClearConflict") {
      if (steps[prior.step].op !== "Arbitrate") return null;
    } else {
      if (steps[prior.step].op !== "ClearConflict" || typeof decidedAt !== "number" || !Number.isSafeInteger(decidedAt) ||
          decidedAt < arbitration.arbitratorAssignedAt || decidedAt >= filing.refundAt || decidedAt > Date.now()) return null;
      timing.decidedAt = decidedAt;
    }
  } else if (["SelectJuror", "WithdrawJuror", "Escalate", "Council", "CouncilVote", "ClearConflict"].includes(op) || rules) {
    if (!proof(evidence)) return null;
    const group = reviewGroups.find(g => g.name === cases[caseId].group);
    if (!group) return null;
    const previous = history.at(-1);
    if (!previous) return null;
    const prior = steps[previous.step];
    const withdrawn = history.filter(e => steps[e.step].op === "WithdrawJuror");
    const roster = [...group.primaryJurors, ...group.reserveJurors];
    const primary = group.primaryJurors[withdrawn.length];
    const target = steps[step].juror;
    const reviewer = target ?? actor;
    if (steps.some(s => ["Submit", "Challenge", "Sustained", "BondedAppeal"].includes(s.op) && s.actor === reviewer) ||
        withdrawn.some(e => steps[e.step].actor === reviewer)) return null;
    if (op === "SelectJuror") {
      if (actor !== group.owner || target === undefined || target !== primary ||
          !["BondedAppeal", "WithdrawJuror"].includes(prior.op)) return null;
    } else if (op === "WithdrawJuror") {
      if (!["SelectJuror", "Escalate"].includes(prior.op) || !previous.evidence || prior.juror !== actor ||
          actor !== roster[withdrawn.length]) return null;
      if (withdrawn.length + 1 === group.primaryJurors.length) {
        const delay = reserveEscalationSeconds * 1000;
        const deadline = history.find(e => e.appealClosesAt)?.appealClosesAt;
        if (!deadline || typeof escalatesAt !== "number" || !Number.isSafeInteger(escalatesAt) ||
            escalatesAt < deadline - appealWindowSeconds * 1000 + delay || escalatesAt > Date.now() + delay) return null;
        timing.escalatesAt = escalatesAt;
      } else if (escalatesAt !== undefined) return null;
    } else if (op === "Escalate") {
      const deadline = firstReserve?.escalatedAt ?? previous.escalatesAt;
      if (actor !== group.owner || target === undefined || target !== roster[withdrawn.length] ||
          prior.op !== "WithdrawJuror" || withdrawn.length < group.primaryJurors.length ||
          !withdrawn.every((e, i) => e.evidence && steps[e.step].actor === roster[i]) ||
          !deadline || typeof escalatedAt !== "number" || !Number.isSafeInteger(escalatedAt) ||
          escalatedAt < deadline || escalatedAt > Date.now() ||
          councilAt !== (firstReserve?.councilAt ?? escalatedAt + councilEscalationSeconds * 1000) ||
          escalatedAt >= councilAt) return null;
      timing.escalatedAt = escalatedAt;
      timing.councilAt = councilAt;
    } else if (op === "Council") {
      if (!firstReserve?.councilAt || typeof councilAssignedAt !== "number" || !Number.isSafeInteger(councilAssignedAt) ||
          councilAssignedAt < firstReserve.councilAt || councilAssignedAt > Date.now() || !previous.evidence ||
          !group.councilHome || group.councilHome === group.name || actor !== group.owner ||
          target === undefined || target !== group.councilJurors[0] || roster.includes(target)) return null;
      if (prior.op === "Escalate") {
        if (prior.juror === undefined || timedOutJuror !== prior.juror) return null;
        timing.timedOutJuror = timedOutJuror;
      } else if (prior.op !== "WithdrawJuror" || timedOutJuror !== undefined || withdrawn.length !== roster.length) return null;
      if (group.councilJurors.length !== 3 || new Set(group.councilJurors).size !== 3 ||
          group.councilJurors.some(i => roster.includes(i) || i === group.owner) ||
          !Array.isArray(panelSelections) || panelSelections.length !== 3 || new Set(panelSelections).size !== 3 ||
          panelSelections[0] !== evidence || !panelSelections.every(proof)) return null;
      councilProof.panelSelections = [...panelSelections];
      timing.councilAssignedAt = councilAssignedAt;
    } else if (history.some(e => e.panelSelections)) {
      if (!group.councilJurors.includes(actor) || history.some(e => steps[e.step].actor === actor && e.councilBallot)) return null;
      const clear = history.find(e => steps[e.step].actor === actor && steps[e.step].op === "ClearConflict");
      if (op === "ClearConflict") {
        if (clear) return null;
      } else {
        if (!clear?.evidence || !input.councilBallot || typeof input.councilBallot !== "object") return null;
        const { hash, ruling, upheld, overturned } = input.councilBallot as Record<string, unknown>;
        const votes = history.flatMap(e => e.councilBallot ? [e.councilBallot.ruling] : []);
        if ((ruling !== "Upheld" && ruling !== "Overturned") || ruling !== steps[step].vote || !proof(hash) ||
            (hash === evidence) !== (op === "CouncilVote") ||
            votes.filter(v => v === "Upheld").length >= 2 || votes.filter(v => v === "Overturned").length >= 2) return null;
        votes.push(ruling);
        const yes = votes.filter(v => v === "Upheld").length, no = votes.length - yes;
        if (upheld !== yes || overturned !== no || op !== (yes === 2 ? "Upheld" : no === 2 ? "Overturned" : "CouncilVote")) return null;
        councilProof.councilBallot = { hash, ruling, upheld: yes, overturned: no };
      }
    } else if (op === "ClearConflict") {
      if (!["SelectJuror", "Escalate", "Council"].includes(prior.op) || prior.juror !== actor || !previous.evidence) return null;
    } else if (prior.op !== "ClearConflict" || prior.actor !== actor || !previous.evidence) return null;
  } else if (evidence !== undefined) return null;
  return { wallet: { balances: [...amounts], held, treasury, block, ...receipt },
    ...timing, ...councilProof, ...(resubmission && { resubmission }), ...(initial && { directory }), ...(evidence && { evidence }) };
}
