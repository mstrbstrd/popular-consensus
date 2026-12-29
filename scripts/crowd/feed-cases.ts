// The feed is a spectator of a disposable local API. It never takes an actor,
// question, amount or ruling from a browser. Only local test wallets sign.
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { appealWindowSeconds, cases, cast, reviewGroups, reviewIntervalMs, reviewTerms as rules, type CaseStep } from "../../apps/web/src/feed-cast.ts";
import type { CivicBond as Bond, CivicEvent } from "../../apps/web/src/feed-types.ts";
import { liveProfileBadges } from "../../apps/web/src/live-profile-badges.ts";
import { check } from "./metrics.ts";
import { withFeedWallets } from "./feed-wallets.ts";
import type { Request } from "./poll.ts";

export type CivicNotice = Omit<CivicEvent, "ts"> & { kind: "civic" };
type Records = {
  submissionId?: string; questionId?: string; challengeId?: string; appealId?: string;
  assignmentId?: string; selection?: string; disclosure?: string; ruling?: string;
  appealClosesAt?: number; settledAt?: number; openedAt?: number;
};
type Setup = { users: string[]; groups: Map<string, string>; credentialSchemaId: string };

function id(value: unknown) {
  check(typeof value === "string" && value.length > 0, "civic-identifier");
  return value;
}

async function prepare(call: Request, credentialSchemaId: string): Promise<Setup> {
  const users: string[] = [], groups = new Map<string, string>();
  for (const [index, { name, bio }] of cast.entries()) {
    const username = `review_guest_${index}`;
    const { user } = await call("cast", "/users", { username, displayName: name, bio });
    check(user?.id === "user-" + username && user.displayName === name && user.bio === bio && user.reputation === 0, "civic-profile");
    users.push(user.id);
  }
  for (const [index, { name, owner, moderators, rule, appealJuror }] of reviewGroups.entries()) {
    const actor = users[owner];
    const { community } = await call("group", "/communities", {
      creatorId: actor, name, slug: `review-group-${index}`, description: rule, visibility: "Public", credentialSchemaId
    });
    const communityId = id(community?.id), path = `/communities/${communityId}`;
    check(community.name === name && community.createdBy === actor && community.visibility === "Public", "civic-group");
    groups.set(name, communityId);
    const policy = await call("rule", path + "/question-review", { actor, enabled: true, rule });
    check(policy.enabled === true && policy.rule === rule, "civic-rule");
    const members = new Set(cases.flatMap(c => c.steps.filter(s => (s.group ?? c.group) === name).map(s => s.actor)));
    members.add(appealJuror);
    members.delete(owner);
    for (const member of members) {
      const userId = users[member];
      const { membership } = await call("join", path + "/join", { userId });
      check(membership?.userId === userId && membership.communityId === communityId && membership.status === "Active", "civic-member");
      if (!moderators.includes(member)) continue;
      const grant = await call("moderator", path + "/question-moderators", { actor, userId, grant: true });
      check(grant.userId === userId && grant.moderator === true, "civic-moderator");
    }
    const appointed = await call("appoint", path + "/appeal-jurors", { actor, userId: users[appealJuror], grant: true });
    check(appointed.userId === users[appealJuror] && appointed.appealJuror === true, "civic-appointment");
    const governance = path + "/governance/parameters";
    const proposal = await call("governance", governance + "/proposals", {
      steward: actor, rationale: "Account for every local PC in the fictional bond ledger.", ...rules
    });
    const key = id(proposal.parameterSet?.id);
    const { parameterSet } = await call("activate", `${governance}/${key}/activate`, {
      steward: actor, activationRecord: "Use these local bond and reputation rules for this group only."
    });
    check(parameterSet?.id === key && parameterSet.communityId === communityId && parameterSet.status === "Active" &&
      Object.entries(rules).every(([key, value]) => parameterSet[key] === value), "civic-governance");
  }
  return { groups, users, credentialSchemaId };
}

async function perform(call: Request, setup: Setup, refs: Records, caseId: number, step: number) {
  const spec = cases[caseId], { op, actor: account, detail, group = spec.group } = spec.steps[step];
  const actor = setup.users[account], communityId = id(setup.groups.get(group));
  const review = () => `/question-reviews/${id(refs.submissionId)}`;
  const question = () => `/questions/${id(refs.questionId)}`;
  const challenge = () => `${question()}/challenges/${id(refs.challengeId)}`;
  switch (op) {
    case "Submit": {
      const { submission } = await call("submit", "/questions", {
        proposer: actor, communityId, credentialSchemaId: setup.credentialSchemaId, audience: "Public", resultMode: "PeopleVote",
        title: spec.title, body: detail, sponsorDisclosure: spec.disclosure ?? "Fictional submission. No real sponsor or payment.",
        answerSchemaId: "answer-binary-support-oppose", geoScope: group, topicIds: ["simulation"],
        methodologyLabel: "Fictional local review exercise."
      });
      check(submission?.status === "Pending" && submission.mine && submission.communityId === communityId &&
        submission.title === spec.title && submission.body === detail && !submission.questionId, "civic-submission");
      refs.submissionId = id(submission.id);
      break;
    }
    case "Suggest":
    case "Decline": {
      const destination = spec.steps[step + 1]?.group;
      const response = await call("decision", review() + "/decision", {
        actor, action: op, reason: detail, ...(op === "Suggest" ?
          { code: "OffTopic", destinationId: id(setup.groups.get(id(destination))) } : { code: "Other" })
      });
      check(response.status === (op === "Suggest" ? "Suggested" : "Declined"), "civic-decision");
      break;
    }
    case "Redirect": {
      const response = await call("redirect", review() + "/response", { actor, action: op });
      check(response.status === "Redirected" && response.submission?.status === "Pending" &&
        response.submission.id !== refs.submissionId, "civic-redirect");
      refs.submissionId = id(response.submission.id);
      const { submissions } = await call("destination", `/question-reviews?userId=${actor}`);
      check(submissions?.some((row: any) => row.id === refs.submissionId && row.mine && row.status === "Pending" &&
        row.title === spec.title && row.communityId === communityId), "civic-destination");
      break;
    }
    case "Appeal": {
      const response = await call("review-appeal", review() + "/appeal", { actor, reason: detail });
      check(response.status === "Appealed", "civic-appeal");
      break;
    }
    case "Uphold":
    case "Reopen": {
      const response = await call("review-ruling", review() + "/appeal-decision", { actor, action: op, reason: detail });
      check(response.status === (op === "Uphold" ? "Upheld" : "Pending"), "civic-appeal-decision");
      break;
    }
    case "Publish": {
      const response = await call("publish", review() + "/decision", { actor, action: op });
      check(response.status === "Published", "civic-publish");
      refs.questionId = id(response.questionId);
      const saved = await call("published", question());
      check(saved.question?.id === refs.questionId && saved.question.communityId === communityId &&
        saved.question.title === spec.title && saved.question.proposer === setup.users[spec.steps[0].actor] &&
        saved.question.status === "Submitted", "civic-published");
      break;
    }
    case "Challenge": {
      const saved = await call("challenge", question() + "/challenges", {
        challenger: actor, reasonCode: spec.challengeReason, evidence: detail
      });
      check(saved.challenge?.questionId === refs.questionId && saved.challenge.challenger === actor &&
        saved.challenge.ruling === "Pending", "civic-challenge");
      refs.challengeId = id(saved.challenge.id);
      break;
    }
    case "Sustained":
    case "Rejected": {
      const saved = await call("ruling", challenge() + "/ruling", { juror: actor, ruling: op, resolution: detail });
      check(saved.challenge?.id === refs.challengeId && saved.challenge.ruling === op && saved.question?.id === refs.questionId &&
        saved.question.status === (op === "Sustained" ? "Rejected" : "Accepted"), "civic-ruling");
      refs.appealClosesAt = Date.parse(saved.challenge.appealClosesAt);
      check(refs.appealClosesAt - Date.parse(saved.challenge.ruledAt) === appealWindowSeconds * 1000 &&
        !saved.challenge.settledAt, "civic-deadline");
      break;
    }
    case "BondedAppeal": {
      const { appeal } = await call("bonded-appeal", challenge() + "/appeals", { appellantId: actor, appeal: detail });
      check(appeal?.questionId === refs.questionId && appeal.challengeId === refs.challengeId &&
        appeal.appellantId === actor && appeal.status === "Pending", "civic-bonded-appeal");
      refs.appealId = id(appeal.id);
      break;
    }
    case "SelectJuror": {
      const groupSpec = reviewGroups.find(g => g.name === group)!;
      const jurorId = setup.users[groupSpec.appealJuror];
      const { assignment, selectionArtifact } = await call("assignment", `/challenge-appeals/${id(refs.appealId)}/juror-selection`, {
        selectedBy: actor, jurorId, selectionReason: detail
      });
      const excluded = spec.steps.filter(s => ["Submit", "Challenge", "Sustained", "BondedAppeal"].includes(s.op))
        .map(s => setup.users[s.actor]);
      check(assignment?.challengeAppealId === refs.appealId && assignment.jurorId === jurorId &&
        assignment.selectedBy === actor && assignment.status === "Selected" && assignment.conflictStatus === "PendingDisclosure" &&
        assignment.selectionHash === selectionArtifact?.hash && !excluded.includes(jurorId) &&
        excluded.every(user => selectionArtifact.value.ineligibleActors.includes(user)), "civic-selection");
      refs.assignmentId = id(assignment.id);
      refs.selection = id(selectionArtifact.hash);
      break;
    }
    case "ClearConflict": {
      const { assignment, disclosureArtifact } = await call("disclosure", `/juror-assignments/${id(refs.assignmentId)}/conflict-disclosure`, {
        jurorId: actor, hasConflict: false, disclosure: detail
      });
      check(assignment?.id === refs.assignmentId && assignment.jurorId === actor && assignment.status === "Selected" &&
        assignment.selectionHash === refs.selection && assignment.conflictStatus === "Clear" &&
        assignment.conflictDisclosureHash === disclosureArtifact?.hash, "civic-disclosure");
      refs.disclosure = id(disclosureArtifact.hash);
      break;
    }
    case "Upheld":
    case "Overturned": {
      const { appeal, resolutionArtifact } = await call("bonded-ruling", `/challenge-appeals/${id(refs.appealId)}/ruling`, {
        juror: actor, ruling: op, resolution: detail
      });
      const proof = resolutionArtifact?.value;
      const original = setup.users[spec.steps.find(s => s.op === "Sustained")!.actor];
      check(appeal?.id === refs.appealId && appeal.status === op && appeal.resolvedBy === actor &&
        actor !== original && proof?.originalJuror === original && proof.juror === actor &&
        proof.jurorAssignmentId === id(refs.assignmentId) && proof.conflictDisclosureHash === id(refs.disclosure),
        "civic-bonded-ruling");
      const { question: saved } = await call("appeal-outcome", question());
      check(saved?.id === refs.questionId && saved.status === (op === "Overturned" ? "Accepted" : "Rejected"), "civic-appeal-state");
      refs.ruling = id(resolutionArtifact.hash);
      break;
    }
    case "Settle": {
      const saved = await call("settle", challenge() + "/settle", { curator: actor });
      const sustained = spec.steps.some(s => s.op === "Sustained") !== spec.steps.some(s => s.op === "Overturned");
      refs.settledAt = Date.parse(saved.challenge?.settledAt);
      check(saved.challenge?.id === refs.challengeId && saved.challenge.finalRuling === (sustained ? "Sustained" : "Rejected") &&
        Date.parse(saved.challenge.appealClosesAt) === refs.appealClosesAt && refs.settledAt >= refs.appealClosesAt! &&
        refs.settledAt <= Date.now(), "civic-settlement");
      break;
    }
    case "Open": {
      const saved = await call("accept", question() + "/accept", { curator: actor });
      check(saved.question?.id === refs.questionId && saved.question.status === "Open" && saved.poll?.status === "Open", "civic-open");
      refs.openedAt = Date.parse(saved.question.opensAt);
      check(Number.isSafeInteger(refs.openedAt), "civic-open-time");
      break;
    }
  }
}

/** Strip IDs and verify the returned stakes belong to this case's parties.
 * A private review, including an editorial appeal, must create no bond. */
export function caseBonds(rows: any[], users: string[], refs: Records, steps: readonly CaseStep[]): Bond[] {
  const expected: [Bond["type"], number, number][] = [];
  if (refs.questionId) expected.push(["Proposal", steps[0].actor, rules.proposalBondPc]);
  if (refs.challengeId) expected.push(["Challenge", steps.find(s => s.op === "Challenge")!.actor, rules.challengeBondPc]);
  if (refs.appealId) expected.push(["Appeal", steps.find(s => s.op === "BondedAppeal")!.actor, rules.appealBondPc]);
  const scoped = rows.filter(b => b.questionId === refs.questionId);
  check(scoped.length === expected.length, "civic-bond-count");
  return expected.map(([type, account, stake]) => {
    const row = scoped.find(b => b.bondType === type);
    check(row?.owner === users[account] && row.amountPc === stake &&
      (type === "Proposal" || row.challengeId === refs.challengeId) &&
      (type !== "Appeal" || row.challengeAppealId === refs.appealId), "civic-bond");
    const { amountPc: amount, refundedPc: refunded, slashedPc: slashed, rewardPc: reward, treasuryPc: treasury } = row;
    check([refunded, slashed, reward, treasury].every(n => Number.isSafeInteger(n) && n >= 0) &&
      ((row.status === "Escrowed" && refunded + slashed === 0) ||
       (row.status === "Refunded" && refunded === amount && slashed === 0) ||
       (row.status === "Slashed" && slashed === amount && refunded === 0)), "civic-bond-state");
    return { account, type, amount, refunded, slashed, reward, treasury };
  });
}

export function checkLedger(totals: any, bonds: Bond[], users: string[], final: boolean) {
  const net = new Map<string, number>();
  let escrow = 0, refunded = 0, slashed = 0, reward = 0, treasury = 0;
  for (const b of bonds) {
    escrow += b.amount; refunded += b.refunded; slashed += b.slashed; reward += b.reward; treasury += b.treasury;
    const owner = users[b.account];
    net.set(owner, (net.get(owner) ?? 0) - b.amount + b.refunded + b.reward);
    check(b.treasury === (b.slashed ? rules.protocolFeePc : 0), "civic-fee");
  }
  const open = escrow - refunded - slashed;
  check(escrow > 0 && slashed === reward + treasury && open >= 0 && (!final || open === 0) &&
    totals?.escrowedPc === escrow && totals.refundedPc === refunded && totals.rewardedPc === reward &&
    totals.treasuryPc === treasury && totals.openEscrowPc === open && totals.participantNetPc &&
    Object.keys(totals.participantNetPc).length === net.size &&
    [...net].every(([owner, change]) => totals.participantNetPc[owner] === change), "civic-ledger");
}

export const schedule = cases.flatMap(({ steps }, caseId) => steps.map((event, step) => ({ caseId, step, event })))
  .sort((a, b) => a.event.at - b.event.at);

// Compare the read model from persisted public records to the spectator's
// projection. Only this worker sees the matching account and group IDs.
async function verifyProfileBadges(call: Request, setup: Setup, events: CivicEvent[]) {
  for (const [account, userId] of setup.users.entries()) {
    const { profile, badges } = await call("badges", "/profiles/resolve?userId=" + encodeURIComponent(userId));
    const expected = liveProfileBadges(events, account).map(badge => badge.group
      ? { ...badge, group: { ...badge.group, id: id(setup.groups.get(badge.group.name)) } }
      : badge);
    check(profile?.id === userId && isDeepStrictEqual(badges, expected), "civic-badges");
  }
}

export async function runCases(call: Request, credentialSchemaId: string, start: number, signal: AbortSignal,
  send: (notice: CivicNotice) => Promise<void>) {
  const setup = await prepare(call, credentialSchemaId);
  const refs = cases.map((): Records => ({}));
  const expected = cast.map(() => 0);
  const events: CivicEvent[] = [];
  await withFeedWallets(signal, async wallets => {
    for (const { caseId, step, event } of schedule) {
      await pause(Math.max(0, start + event.at * reviewIntervalMs - performance.now()), undefined, { signal });
      const record = refs[caseId], spec = cases[caseId];
      if (event.op === "Settle") {
        check(record.appealClosesAt, "civic-missing-deadline");
        while (Date.now() < record.appealClosesAt) {
          await pause(record.appealClosesAt - Date.now(), undefined, { signal });
        }
      }
      let reputation: number[] = [];
      const { bonds, wallet } = await wallets.step(caseId, step, async () => {
        await perform(call, setup, record, caseId, step);
        const [{ bonds: all }, { users }, { totals: scores }] = await Promise.all([
          call("bonds", "/registry/bonds"), call("profiles", "/users"), call("reputation", "/reputation/events")
        ]);
        const registered = new Set(refs.map(r => r.questionId).filter(Boolean));
        check(all.every((b: any) => !setup.users.includes(b.owner) || registered.has(b.questionId)), "civic-unpublished-bond");
        const bonds = caseBonds(all, setup.users, record, spec.steps);
        if (record.questionId) {
          const group = id(setup.groups.get(event.group ?? spec.group));
          const ledger = await call("ledger", `/communities/${group}/treasury/ledger?questionId=${record.questionId}`);
          check(ledger.communityId === group, "civic-ledger-scope");
          checkLedger(ledger.totals, bonds, setup.users, step === spec.steps.length - 1);
        }
        if (["Sustained", "Rejected", "Open", "Upheld", "Overturned"].includes(event.op)) expected[event.actor] += rules.jurorRewardWeight;
        if (event.op === "Settle") {
          const challenge = bonds.find(b => b.type === "Challenge")!;
          if (challenge.reward) expected[challenge.account] += rules.successfulChallengeReputation;
          const appeal = bonds.find(b => b.type === "Appeal");
          if (appeal?.refunded) expected[appeal.account] += rules.acceptedAmendmentReputation;
        } else if (record.appealClosesAt && !record.settledAt) {
          check(bonds.every(b => !b.refunded && !b.slashed && !b.reward && !b.treasury), "civic-early-payment");
        }
        reputation = setup.users.map((account, index) => {
          const profile = users.find((u: any) => u.id === account);
          check(profile?.displayName === cast[index].name && profile.reputation === expected[index] &&
            (scores[account] ?? 0) === profile.reputation, "civic-reputation");
          return profile.reputation;
        });
        return bonds;
      });
      const evidence = event.op === "SelectJuror" ? record.selection : event.op === "ClearConflict" ? record.disclosure :
        event.op === "Upheld" || event.op === "Overturned" ? record.ruling : undefined;
      const notice: CivicNotice = { kind: "civic", caseId, step, bonds, reputation, wallet,
        ...(["Sustained", "Rejected"].includes(event.op) && { appealClosesAt: record.appealClosesAt }),
        ...(event.op === "Settle" && { settledAt: record.settledAt }),
        ...(event.at === 0 && { directory: wallets.info }), ...(evidence && { evidence }) };
      // Poll author badges use the API opening instant, before network delivery.
      events.push({ ...notice, ts: record.openedAt ?? Date.now() });
      if (events.length === schedule.length) await verifyProfileBadges(call, setup, events);
      await send(notice);
    }
  });
}
