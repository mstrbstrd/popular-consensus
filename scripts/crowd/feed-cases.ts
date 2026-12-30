// The feed is a spectator of a disposable local API. It never takes an actor,
// question, amount or ruling from a browser. Only local test wallets sign.
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  appealWindowSeconds, arbitrationDelaySeconds, arbitrationWindowSeconds, cases, cast, councilEscalationSeconds,
  reserveEscalationSeconds, resubmissionDelaySeconds, reviewGroups, reviewIntervalMs, reviewTerms as rules, type CaseStep
} from "../../apps/web/src/feed-cast.ts";
import type { CivicBond as Bond, CivicEvent } from "../../apps/web/src/feed-types.ts";
import { liveProfileBadges } from "../../apps/web/src/live-profile-badges.ts";
import { check } from "./metrics.ts";
import { withFeedWallets } from "./feed-wallets.ts";
import type { Request } from "./poll.ts";

export type CivicNotice = Omit<CivicEvent, "ts"> & { kind: "civic" };
type Seat = { account: number; assignment: string; selection: string; disclosure?: string };
type Records = {
  seats?: Seat[];
  votes?: { juror: string; ruling: "Upheld" | "Overturned"; ballotHash: string }[];
  councilBallot?: CivicEvent["councilBallot"];
  submissionId?: string; questionId?: string; challengeId?: string; appealId?: string;
  bodyHash?: string; pollId?: string; challengeHash?: string; originalRulingHash?: string; revisedSubmissionId?: string;
  resubmission?: CivicEvent["resubmission"];
  assignmentId?: string; selection?: string; disclosure?: string; ruling?: string;
  appealClosesAt?: number; settledAt?: number; openedAt?: number;
  escalatesAt?: number; escalatedAt?: number; selectedJuror?: number; challengedAt?: number;
  appealHash?: string; filedAt?: number; arbitrationAt?: number; refundAt?: number; arbitratorAssignedAt?: number; decidedAt?: number;
  councilAt?: number; councilAssignedAt?: number; timedOutJuror?: number;
  withdrawals?: { jurorId: string; selectionHash: string; conflictDisclosureHash: string }[];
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
  for (const [index, { name, owner, moderators, rule, primaryJurors, reserveJurors }] of reviewGroups.entries()) {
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
    for (const member of [...primaryJurors, ...reserveJurors]) members.add(member);
    const delegates = [...new Set(reviewGroups.filter(g => g.councilHome === name).flatMap(g => g.councilJurors))];
    const arbitrators = [...new Set(reviewGroups.flatMap(g => g.arbitrationHome === name && g.arbitrator !== null ? [g.arbitrator] : []))];
    for (const member of [...delegates, ...arbitrators]) members.add(member);
    // A council ruling is made by an outsider. Never auto-join a delegate
    // to the community whose case they will hear.
    const external = reviewGroups[index].councilJurors;
    for (const member of external) members.delete(member);
    const arbitrator = reviewGroups[index].arbitrator;
    if (arbitrator !== null) members.delete(arbitrator);
    members.delete(owner);
    for (const member of members) {
      const userId = users[member];
      const { membership } = await call("join", path + "/join", { userId });
      check(membership?.userId === userId && membership.communityId === communityId && membership.status === "Active", "civic-member");
      if (!moderators.includes(member)) continue;
      const grant = await call("moderator", path + "/question-moderators", { actor, userId, grant: true });
      check(grant.userId === userId && grant.moderator === true, "civic-moderator");
    }
    // Complete both rosters before the first question. The API selects within
    // each roster by appointment time, then by account ID.
    for (const [role, roster] of [["Primary", primaryJurors], ["Reserve", reserveJurors], ["Council", delegates], ["Arbitrator", arbitrators]] as const) {
      for (const juror of roster) {
        const userId = id(users[juror]);
        const appointed = await call("appoint", path + "/appeal-jurors", { actor, userId, grant: true, role });
        check(appointed.userId === userId && appointed.appealJuror === true && appointed.role === role, "civic-appointment");
      }
    }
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
  for (const { name, owner, councilHome, arbitrationHome } of reviewGroups) {
    for (const home of [councilHome, arbitrationHome]) {
      if (!home) continue;
      const homeCommunityId = id(groups.get(home));
      const link = await call("outside-partner", "/communities/" + id(groups.get(name)) + "/appeal-council", {
        actor: users[owner], homeCommunityId, grant: true
      });
      check(link?.grant === true && link.homeCommunityId === homeCommunityId, "civic-outside-partner");
    }
  }
  return { groups, users, credentialSchemaId };
}

async function perform(call: Request, setup: Setup, refs: Records, caseId: number, step: number, signal: AbortSignal) {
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
      refs.bodyHash = id(saved.question.bodyHash);
      refs.pollId = id(saved.question.poll?.id);
      break;
    }
    case "Challenge": {
      const saved = await call("challenge", question() + "/challenges", {
        challenger: actor, reasonCode: spec.challengeReason, evidence: detail
      });
      check(saved.challenge?.questionId === refs.questionId && saved.challenge.challenger === actor &&
        saved.challenge.ruling === "Pending", "civic-challenge");
      refs.challengeId = id(saved.challenge.id);
      refs.challengeHash = id(saved.challenge.evidenceHash);
      refs.challengedAt = Date.parse(saved.challenge.createdAt);
      break;
    }
    case "Sustained":
    case "Rejected": {
      const saved = await call("ruling", challenge() + "/ruling", { juror: actor, ruling: op, resolution: detail });
      check(saved.challenge?.id === refs.challengeId && saved.challenge.ruling === op && saved.question?.id === refs.questionId &&
        saved.question.status === (op === "Sustained" ? "Rejected" : "Accepted"), "civic-ruling");
      refs.appealClosesAt = Date.parse(saved.challenge.appealClosesAt);
      refs.originalRulingHash = id(saved.challenge.resolutionHash);
      check(refs.appealClosesAt - Date.parse(saved.challenge.ruledAt) === appealWindowSeconds * 1000 &&
        !saved.challenge.settledAt, "civic-deadline");
      break;
    }
    case "BondedAppeal": {
      const { appeal } = await call("bonded-appeal", challenge() + "/appeals", { appellantId: actor, appeal: detail });
      check(appeal?.questionId === refs.questionId && appeal.challengeId === refs.challengeId &&
        appeal.appellantId === actor && appeal.status === "Pending", "civic-bonded-appeal");
      refs.appealId = id(appeal.id);
      refs.appealHash = id(appeal.appealHash);
      refs.filedAt = Date.parse(appeal.createdAt);
      refs.arbitrationAt = Date.parse(appeal.arbitrationAt);
      refs.refundAt = Date.parse(appeal.refundAt);
      check(refs.filedAt < refs.appealClosesAt! && refs.filedAt <= Date.now() &&
        refs.arbitrationAt === refs.filedAt + arbitrationDelaySeconds * 1000 &&
        refs.refundAt === refs.arbitrationAt + arbitrationWindowSeconds * 1000, "civic-final-deadlines");
      break;
    }
    case "Arbitrate": {
      const specGroup = reviewGroups.find(g => g.name === group)!;
      const home = reviewGroups.find(g => g.name === specGroup.arbitrationHome);
      check(home && specGroup.arbitrator === account && home.name !== group && home.name !== specGroup.councilHome &&
        ![...specGroup.primaryJurors, ...specGroup.reserveJurors, ...specGroup.councilJurors, specGroup.owner].includes(account),
        "civic-arbitrator-role");
      const { assignment, selectionArtifact } = await call("arbitration", `/challenge-appeals/${id(refs.appealId)}/juror-selection`, {
        selectedBy: actor, jurorId: actor, selectionReason: detail
      });
      const proof = selectionArtifact?.value;
      const prior = refs.seats ?? [{ account: refs.selectedJuror!, selection: refs.selection!, disclosure: refs.disclosure }];
      check(assignment?.challengeAppealId === refs.appealId && assignment.jurorId === actor &&
        assignment.selectedBy === actor && assignment.status === "Selected" && assignment.conflictStatus === "PendingDisclosure" &&
        assignment.selectionHash === selectionArtifact?.hash && proof?.role === "Arbitrator" &&
        proof.jurorId === actor && proof.challengeAppealId === refs.appealId &&
        proof.homeCommunityId === assignment.councilHomeId && proof.homeCommunityId === setup.groups.get(home.name) &&
        proof.appointedBy === setup.users[home.owner] && proof.approvedBy === setup.users[specGroup.owner] &&
        Date.parse(proof.appointedAt) < refs.challengedAt! && Date.parse(proof.approvedAt) < refs.challengedAt! &&
        Date.parse(proof.arbitrationAt) === refs.arbitrationAt && Date.parse(proof.refundAt) === refs.refundAt &&
        proof.selectedAt === Date.parse(assignment.createdAt) && proof.selectedAt >= refs.arbitrationAt! &&
        proof.selectedAt < refs.refundAt! && proof.selectedAt <= Date.now(), "civic-arbitration-selection");
      check(prior.every(entry => proof.timedOut.some((old: any) => old.jurorId === setup.users[entry.account] &&
        old.selectionHash === entry.selection && (old.conflictDisclosureHash ?? undefined) === entry.disclosure)) &&
        (!refs.seats || (refs.councilBallot?.upheld === 1 && refs.councilBallot.overturned === 1)), "civic-arbitration-handoff");
      refs.arbitratorAssignedAt = proof.selectedAt;
      refs.seats = undefined;
      refs.selectedJuror = account;
      refs.assignmentId = id(assignment.id);
      refs.selection = id(selectionArtifact.hash);
      refs.disclosure = undefined;
      break;
    }
    case "SelectJuror":
    case "Escalate":
    case "Council": {
      const groupSpec = reviewGroups.find(g => g.name === group)!;
      const withdrawn = spec.steps.slice(0, step).filter(s => s.op === "WithdrawJuror").map(s => s.actor);
      const council = op === "Council", reserve = op === "Escalate", selected = spec.steps[step].juror;
      const role = council ? "Council" : reserve ? "Reserve" : "Primary";
      const local = [...groupSpec.primaryJurors, ...groupSpec.reserveJurors];
      check(selected !== undefined && selected === (council ? groupSpec.councilJurors[0] : local[withdrawn.length]) &&
        (role === "Primary") === (withdrawn.length < groupSpec.primaryJurors.length) &&
        withdrawn.every((account, i) => account === local[i]), "civic-jury-order");
      const jurorId = setup.users[selected];
      const { assignment, selectionArtifact, assignments, selectionArtifacts } = await call("assignment", `/challenge-appeals/${id(refs.appealId)}/juror-selection`, {
        selectedBy: actor, jurorId, selectionReason: detail
      });
      const excluded = spec.steps.slice(0, step)
        .filter(s => ["Submit", "Challenge", "Sustained", "Rejected", "BondedAppeal", "WithdrawJuror"].includes(s.op))
        .map(s => setup.users[s.actor]);
      const proof = selectionArtifact?.value;
      check(assignment?.challengeAppealId === refs.appealId && assignment.jurorId === jurorId &&
        assignment.selectedBy === actor && assignment.status === "Selected" && assignment.conflictStatus === "PendingDisclosure" &&
        assignment.selectionHash === selectionArtifact?.hash && !excluded.includes(jurorId) &&
        proof?.jurorId === jurorId && proof.challengeAppealId === refs.appealId && proof.role === role &&
        Date.parse(proof.appointedAt) < refs.challengedAt! && proof.selectedAt === Date.parse(assignment.createdAt) &&
        excluded.every(user => proof.ineligibleActors.includes(user)), "civic-selection");
      // Bind the replacement's selection to the exact earlier disclosures.
      check(isDeepStrictEqual(proof.withdrawals, refs.withdrawals ?? []), "civic-withdrawal-history");
      if (council) {
        const silent = refs.selectedJuror;
        check(refs.councilAt && Date.parse(proof.councilAt) === refs.councilAt &&
          proof.selectedAt >= refs.councilAt && proof.selectedAt <= Date.now() &&
          proof.homeCommunityId === setup.groups.get(id(groupSpec.councilHome)) &&
          proof.homeCommunityId === assignment.councilHomeId && proof.approvedBy === setup.users[groupSpec.owner] &&
          proof.appointedBy === setup.users[reviewGroups.find(g => g.name === groupSpec.councilHome)!.owner] &&
          Date.parse(proof.approvedAt) < refs.challengedAt! &&
          proof.selectionRule === "first-three-eligible-cross-community-delegates-after-deadline" &&
          proof.homeCommunityId !== communityId && !local.includes(selected), "civic-council-selection");
        if (silent !== undefined) {
          check(proof.timedOut?.length === 1 && proof.timedOut[0].jurorId === setup.users[silent] &&
            proof.timedOut[0].selectionHash === refs.selection &&
            !proof.timedOut[0].conflictDisclosureHash && proof.ineligibleActors.includes(setup.users[silent]), "civic-council-timeout");
          refs.timedOutJuror = silent;
        } else check(!proof.timedOut?.length && withdrawn.length === local.length, "civic-council-exhaustion");
        const panel = groupSpec.councilJurors.map(index => setup.users[index]);
        check(panel.length === 3 && new Set(panel).size === 3 && assignments?.length === 3 &&
          selectionArtifacts?.length === 3 && selectionArtifacts[0].hash === selectionArtifact.hash, "civic-panel-size");
        refs.seats = groupSpec.councilJurors.map((member, index) => {
          const row = assignments[index], record = selectionArtifacts[index], chosen = record?.value;
          check(row?.jurorId === panel[index] && row.selectedBy === actor && row.challengeAppealId === refs.appealId &&
            row.selectionHash === record?.hash && row.councilHomeId === proof.homeCommunityId && row.status === "Selected" &&
            row.conflictStatus === "PendingDisclosure" && chosen?.role === "Council" &&
            chosen.jurorId === row.jurorId && chosen.challengeAppealId === refs.appealId &&
            isDeepStrictEqual(chosen.panel, panel) && chosen.homeCommunityId === proof.homeCommunityId &&
            Date.parse(chosen.appointedAt) < refs.challengedAt! && chosen.appointedBy === proof.appointedBy &&
            chosen.councilAt === proof.councilAt && chosen.selectedAt >= refs.councilAt! &&
            isDeepStrictEqual(chosen.withdrawals, proof.withdrawals) && isDeepStrictEqual(chosen.timedOut, proof.timedOut) &&
            !local.includes(member) && !excluded.includes(row.jurorId), "civic-panel-member");
          return { account: member, assignment: id(row.id), selection: id(row.selectionHash) };
        });
        refs.councilAssignedAt = proof.selectedAt;
      } else if (reserve) {
        check(refs.escalatesAt && Date.parse(proof.escalationAt) === refs.escalatesAt &&
          proof.selectedAt >= refs.escalatesAt && proof.selectedAt <= Date.now() &&
          proof.selectionRule === "first-eligible-reserve-after-escalation", "civic-reserve-selection");
        const deadline = refs.councilAt ?? (proof.selectedAt + councilEscalationSeconds * 1000);
        check(Date.parse(proof.councilAt) === deadline && proof.selectedAt < deadline, "civic-council-clock");
        refs.councilAt = deadline;
        refs.escalatedAt = proof.selectedAt;
      } else check(proof.escalationAt === null, "civic-primary-selection");
      refs.selectedJuror = selected;
      refs.disclosure = undefined;
      refs.assignmentId = id(assignment.id);
      refs.selection = id(selectionArtifact.hash);
      break;
    }
    case "WithdrawJuror":
    case "ClearConflict": {
      const withdrawing = op === "WithdrawJuror";
      const seat = refs.seats?.find(seat => seat.account === account);
      if (seat) {
        check(!seat.disclosure && !withdrawing, "civic-panel-disclosure");
        refs.assignmentId = seat.assignment;
        refs.selection = seat.selection;
      } else check(!refs.seats && account === refs.selectedJuror, "civic-disclosure-actor");
      const { assignment, disclosureArtifact, escalationAt } = await call("disclosure", `/juror-assignments/${id(refs.assignmentId)}/conflict-disclosure`, {
        jurorId: actor, hasConflict: withdrawing, disclosure: detail
      });
      const proof = disclosureArtifact?.value;
      check(assignment?.id === refs.assignmentId && assignment.jurorId === actor &&
        assignment.status === (withdrawing ? "Withdrawn" : "Selected") && assignment.selectionHash === refs.selection &&
        assignment.conflictStatus === (withdrawing ? "ConflictDeclared" : "Clear") &&
        assignment.conflictDisclosureHash === disclosureArtifact?.hash && proof?.role === (refs.arbitratorAssignedAt ? "Arbitrator" : refs.councilAssignedAt ? "Council" : refs.escalatedAt ? "Reserve" : "Primary") &&
        proof.jurorId === actor && proof.hasConflict === withdrawing && proof.assignmentId === refs.assignmentId &&
        (!refs.councilAt || Date.parse(proof.councilAt) === refs.councilAt) &&
        proof.challengeAppealId === refs.appealId && proof.escalationAt === escalationAt, "civic-disclosure");
      refs.disclosure = id(disclosureArtifact.hash);
      if (seat) seat.disclosure = refs.disclosure;
      if (withdrawing) {
        const primary = reviewGroups.find(g => g.name === group)!.primaryJurors;
        if (account === primary.at(-1)) {
          check(Date.parse(escalationAt) - proof.disclosedAt === reserveEscalationSeconds * 1000, "civic-escalation-clock");
          refs.escalatesAt = Date.parse(escalationAt);
        } else check(escalationAt === (refs.escalatesAt ? new Date(refs.escalatesAt).toISOString() : null), "civic-premature-escalation");
        (refs.withdrawals ??= []).push({
          jurorId: actor, selectionHash: id(refs.selection), conflictDisclosureHash: refs.disclosure
        });
        refs.selectedJuror = undefined;
      } else check(escalationAt === (refs.escalatesAt ? new Date(refs.escalatesAt).toISOString() : null), "civic-escalation-record");
      break;
    }
    case "CouncilVote":
    case "Upheld":
    case "Overturned": {
      const vote = spec.steps[step].vote;
      const seat = refs.seats?.find(member => member.account === account);
      const panel = refs.seats?.map(member => setup.users[member.account]);
      const votes = refs.votes ??= [];
      check(vote && seat?.disclosure && panel?.length === 3 && !votes.some(v => v.juror === actor), "civic-panel-voter");
      const { appeal, ballotArtifact, resolutionArtifact, tally } = await call("council-vote", `/challenge-appeals/${id(refs.appealId)}/ruling`, {
        juror: actor, ruling: vote, resolution: detail
      });
      const ballot = ballotArtifact?.value;
      check(ballot?.role === "Council" && ballot.appealId === refs.appealId &&
        ballot.juror === actor && ballot.ruling === vote && ballot.resolution === detail &&
        ballot.jurorAssignmentId === seat.assignment && ballot.conflictDisclosureHash === seat.disclosure &&
        isDeepStrictEqual(ballot.panel, panel) && Date.parse(ballot.councilAt) === refs.councilAt, "civic-panel-ballot");
      const hash = id(ballotArtifact.hash);
      votes.push({ juror: actor, ruling: vote, ballotHash: hash });
      const upheld = votes.filter(v => v.ruling === "Upheld").length, overturned = votes.length - upheld;
      const verdict = upheld >= 2 ? "Upheld" : overturned >= 2 ? "Overturned" : "Pending";
      check(tally?.upheld === upheld && tally.overturned === overturned && appeal?.id === refs.appealId &&
        appeal.status === verdict && !appeal.resolvedBy, "civic-panel-tally");
      refs.councilBallot = { ruling: vote, hash, upheld, overturned };
      if (op === "CouncilVote") {
        check(verdict === "Pending" && !resolutionArtifact, "civic-premature-verdict");
        break;
      }
      const proof = resolutionArtifact?.value;
      const original = setup.users[spec.steps.find(s => s.op === "Sustained")!.actor];
      check(verdict === op && proof?.role === "Council" && proof.ruling === op && proof.originalJuror === original &&
        Date.parse(proof.escalationAt) === refs.escalatesAt && Date.parse(proof.councilAt) === refs.councilAt &&
        isDeepStrictEqual(proof.panel, panel) && proof.tally?.upheld === upheld && proof.tally.overturned === overturned &&
        proof.ballots?.length === votes.length && votes.every(v => proof.ballots.some((b: typeof v) =>
          b.juror === v.juror && b.ruling === v.ruling && b.ballotHash === v.ballotHash)), "civic-panel-resolution");
      const { question: saved } = await call("appeal-outcome", question());
      check(saved?.id === refs.questionId && saved.status === (op === "Overturned" ? "Accepted" : "Rejected"), "civic-appeal-state");
      refs.ruling = id(resolutionArtifact.hash);
      break;
    }
    case "ArbitratorUpheld":
    case "ArbitratorOverturned": {
      const ruling = op === "ArbitratorUpheld" ? "Upheld" : "Overturned";
      check(refs.arbitratorAssignedAt && refs.selectedJuror === account && refs.disclosure, "civic-final-disclosure");
      const { appeal, resolutionArtifact } = await call("arbitrator-ruling", `/challenge-appeals/${id(refs.appealId)}/ruling`, {
        juror: actor, ruling, resolution: detail
      });
      const proof = resolutionArtifact?.value;
      refs.decidedAt = Date.parse(appeal?.resolvedAt);
      check(appeal?.id === refs.appealId && appeal.status === ruling && appeal.resolvedBy === actor &&
        appeal.resolutionHash === resolutionArtifact?.hash && proof?.role === "Arbitrator" &&
        proof.appealId === refs.appealId && proof.questionId === refs.questionId && proof.challengeId === refs.challengeId &&
        proof.homeCommunityId === setup.groups.get(id(reviewGroups.find(g => g.name === group)?.arbitrationHome)) &&
        Date.parse(proof.arbitrationAt) === refs.arbitrationAt && Date.parse(proof.refundAt) === refs.refundAt &&
        proof.juror === actor && proof.jurorAssignmentId === refs.assignmentId &&
        proof.conflictDisclosureHash === refs.disclosure && proof.ruling === ruling && proof.resolution === detail &&
        refs.decidedAt >= refs.arbitratorAssignedAt && refs.decidedAt < refs.refundAt!, "civic-final-ruling");
      refs.ruling = id(resolutionArtifact.hash);
      break;
    }
    case "Refund": {
      // The local service submits the permissionless chain transaction. The
      // same request is a read of the receipt if the API sweep won the race.
      // Confirm that the server swept this case on its own, before asking
      // for the idempotent receipt. Never manufacture a refund from a timer.
      const waitUntil = Date.now() + 8000;
      for (;;) {
        const { bonds } = await call("watch-refund", "/registry/bonds");
        const affected = bonds.filter((b: any) => b.questionId === refs.questionId);
        if (affected.length === 3 && affected.every((b: any) => b.status === "Refunded")) break;
        check(Date.now() < waitUntil, "civic-refund-missing");
        await pause(250, undefined, { signal });
      }
      const { appeal, challenge: expired, bonds, resolutionArtifact } = await call("refund",
        `/challenge-appeals/${id(refs.appealId)}/refund`, { actor });
      const proof = resolutionArtifact?.value;
      refs.settledAt = Date.parse(expired?.settledAt);
      check(appeal?.id === refs.appealId && appeal.status === "Expired" && !appeal.resolvedBy &&
        appeal.resolutionHash === resolutionArtifact?.hash && proof?.appealId === refs.appealId &&
        proof.questionId === refs.questionId && proof.status === "Expired" && proof.targetType === "QuestionChallenge" &&
        proof.challengeId === refs.challengeId && proof.appealHash === refs.appealHash &&
        Date.parse(proof.refundAt) === refs.refundAt && Date.parse(proof.arbitrationAt) === refs.arbitrationAt &&
        refs.settledAt === refs.refundAt && Date.parse(appeal.resolvedAt) === refs.refundAt &&
        expired.id === refs.challengeId && expired.finalRuling === "Expired" && refs.settledAt <= Date.now() &&
        bonds?.length === 3 && bonds.every((b: any) => b.status === "Refunded" && b.amountPc === b.refundedPc &&
          b.rewardPc === 0 && b.treasuryPc === 0 && b.slashedPc === 0), "civic-refund");
      const { question: saved } = await call("expired-question", question());
      check(saved?.id === refs.questionId && saved.status === "Expired", "civic-refund-state");
      refs.ruling = id(resolutionArtifact.hash);
      const eligibleAt = Date.parse(saved.resubmission?.eligibleAt);
      check(Date.parse(saved.resubmission?.expiredAt) === refs.settledAt &&
        eligibleAt === refs.settledAt + resubmissionDelaySeconds * 1000, "civic-resubmission-window");
      refs.resubmission = { eligibleAt, expiryHash: refs.ruling };
      break;
    }
    case "EarlyResubmission":
    case "Resubmit": {
      const renewal = refs.resubmission;
      const body = spec.steps.find(s => s.op === "Resubmit")?.detail;
      check(renewal && spec.revisedTitle && body && spec.steps[0].actor === account && !refs.revisedSubmissionId,
        "civic-resubmission-author");
      const draft = { actor, title: spec.revisedTitle, body };
      if (op === "EarlyResubmission") {
        // Require the actual HTTP conflict, then check that the author has no
        // linked submission yet. A local countdown cannot prove either fact.
        const attemptedAt = Date.now();
        const refusal = await call("too-early", question() + "/resubmit", draft, true);
        const { submissions } = await call("check-early", "/question-reviews?userId=" + actor);
        check(attemptedAt < renewal.eligibleAt && Date.parse(refusal.eligibleAt) === renewal.eligibleAt &&
          !refusal.submission && !submissions.some((row: any) => row.originalQuestionId === refs.questionId),
          "civic-resubmission-early");
        refs.resubmission = { ...renewal, attemptedAt };
      } else {
        const { submission, expiredAt, eligibleAt } = await call("resubmit", question() + "/resubmit", draft);
        const submittedAt = Date.parse(submission?.createdAt);
        check(renewal.attemptedAt && Date.parse(expiredAt) === refs.settledAt && Date.parse(eligibleAt) === renewal.eligibleAt &&
          submittedAt >= renewal.eligibleAt && submittedAt <= Date.now() && submission.mine && submission.status === "Pending" &&
          submission.communityId === communityId && submission.originalQuestionId === refs.questionId &&
          submission.id !== refs.submissionId && !submission.questionId && submission.title === draft.title &&
          submission.body === draft.body, "civic-resubmission-draft");
        refs.revisedSubmissionId = id(submission.id);
        refs.resubmission = { ...renewal, submittedAt, submissionHash: id(submission.submissionHash) };
      }
      break;
    }
    case "CheckQueue": {
      const renewal = refs.resubmission;
      check(renewal?.submittedAt && renewal.submissionHash && refs.revisedSubmissionId, "civic-resubmission-missing");
      const asViewer = "?userId=" + actor;
      const [inbox, history, { appeals }, { question: original }] = await Promise.all([
        call("moderator-queue", "/question-reviews" + asViewer),
        call("original-history", question() + "/history" + asViewer),
        call("original-appeal", question() + "/challenge-appeals" + asViewer),
        call("original-question", question() + asViewer)
      ]);
      const pending = inbox.submissions.filter((row: any) => row.originalQuestionId === refs.questionId);
      const revised = pending[0];
      check(inbox.groups.some((g: any) => g.id === communityId && g.role === "Moderator") &&
        pending.length === 1 && !revised.mine && !revised.questionId && !revised.canRedirect &&
        revised.communityId === communityId && revised.status === "Pending" && revised.id === refs.revisedSubmissionId &&
        revised.title === spec.revisedTitle && revised.body === spec.steps.find(s => s.op === "Resubmit")?.detail &&
        revised.submissionHash === renewal.submissionHash && Date.parse(revised.createdAt) === renewal.submittedAt,
        "civic-resubmission-queue");
      const record = history.challenges.find((c: any) => c.id === refs.challengeId);
      const appeal = appeals.find((a: any) => a.id === refs.appealId);
      check(original?.id === refs.questionId && original.status === "Expired" && original.title === spec.title &&
        original.proposer === setup.users[spec.steps[0].actor] && original.bodyHash === refs.bodyHash &&
        original.poll?.id === refs.pollId && original.poll.status === "Configured" && !original.poll.result &&
        Date.parse(history.resubmission?.eligibleAt) === renewal.eligibleAt && !history.resubmission.successorQuestionId &&
        !history.resubmission.submissionId && !history.resubmission.submissionHash &&
        record?.questionId === refs.questionId && record.evidenceHash === refs.challengeHash &&
        record.resolutionHash === refs.originalRulingHash && record.finalRuling === "Expired" &&
        Date.parse(record.settledAt) === refs.settledAt && appeal?.challengeId === refs.challengeId &&
        appeal.status === "Expired" && appeal.appealHash === refs.appealHash && appeal.resolutionHash === renewal.expiryHash &&
        appeal.appeal === spec.steps.find(s => s.op === "BondedAppeal")?.detail, "civic-resubmission-history");
      refs.resubmission = { ...renewal, queueCheckedAt: Date.now() };
      break;
    }
    case "Settle": {
      const saved = await call("settle", challenge() + "/settle", { curator: actor });
      const sustained = spec.steps.some(s => s.op === "Sustained") !== spec.steps.some(s => s.op === "Overturned" || s.op === "ArbitratorOverturned");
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
      await pause(Math.max(0, start + event.tick * reviewIntervalMs - performance.now()), undefined, { signal });
      const record = refs[caseId], spec = cases[caseId];
      const deadlines = { Settle: record.appealClosesAt, Escalate: record.escalatesAt, Council: record.councilAt,
        Arbitrate: record.arbitrationAt, Refund: record.refundAt, Resubmit: record.resubmission?.eligibleAt };
      if (event.op in deadlines) {
        const deadline = deadlines[event.op as keyof typeof deadlines];
        check(deadline, "civic-missing-deadline");
        while (Date.now() < deadline) {
          await pause(deadline - Date.now(), undefined, { signal });
        }
      }
      let reputation: number[] = [];
      const { bonds, wallet } = await wallets.step(caseId, step, async () => {
        await perform(call, setup, record, caseId, step, signal);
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
        if (["Sustained", "Rejected", "Open", "ArbitratorUpheld", "ArbitratorOverturned"].includes(event.op)) expected[event.actor] += rules.jurorRewardWeight;
        if (event.op === "Upheld" || event.op === "Overturned") {
          for (const v of record.votes!) expected[setup.users.indexOf(v.juror)] += rules.jurorRewardWeight;
        }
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
      const evidence = ["SelectJuror", "Escalate", "Council", "Arbitrate"].includes(event.op) ? record.selection :
        event.op === "ClearConflict" || event.op === "WithdrawJuror" ? record.disclosure :
        event.op === "CouncilVote" ? record.councilBallot?.hash :
        ["Upheld", "Overturned", "ArbitratorUpheld", "ArbitratorOverturned", "Refund"].includes(event.op) ? record.ruling : undefined;
      const notice: CivicNotice = { kind: "civic", caseId, step, bonds, reputation, wallet,
        ...(["Sustained", "Rejected"].includes(event.op) && { appealClosesAt: record.appealClosesAt }),
        ...(event.op === "BondedAppeal" && { filedAt: record.filedAt, arbitrationAt: record.arbitrationAt, refundAt: record.refundAt }),
        ...(event.op === "Arbitrate" && { arbitratorAssignedAt: record.arbitratorAssignedAt }),
        ...(event.op.startsWith("Arbitrator") && { decidedAt: record.decidedAt }),
        ...((event.op === "Settle" || event.op === "Refund") && { settledAt: record.settledAt }),
        ...(record.resubmission && { resubmission: record.resubmission }),
        ...(event.op === "WithdrawJuror" && !record.escalatedAt && record.escalatesAt && { escalatesAt: record.escalatesAt }),
        ...(event.op === "Escalate" && { escalatedAt: record.escalatedAt, councilAt: record.councilAt }),
        ...(event.op === "Council" && { councilAssignedAt: record.councilAssignedAt, panelSelections: record.seats!.map(seat => seat.selection) }),
        ...(event.vote && { councilBallot: record.councilBallot }),
        ...(event.op === "Council" && record.timedOutJuror !== undefined && { timedOutJuror: record.timedOutJuror }),
        ...(event.at === 0 && { directory: wallets.info }), ...(evidence && { evidence }) };
      // Poll author badges use the API opening instant, before network delivery.
      events.push({ ...notice, ts: record.openedAt ?? Date.now() });
      if (events.length === schedule.length) await verifyProfileBadges(call, setup, events);
      await send(notice);
    }
  });
}
