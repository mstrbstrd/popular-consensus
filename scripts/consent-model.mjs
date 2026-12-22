// Research fixtures only. No personal data, ballot processing or network.
// The harness supplies identities, reviewed evidence, time and serialized order.
// Never take a fixture, observer role or authorization record from an API caller.
import { isDeepStrictEqual } from "node:util";

export const opens = Date.parse("2027-06-08T00:00:00Z");
export const closes = Date.parse("2027-07-01T00:00:00Z");
export const members = Object.freeze(Array.from({ length: 20 }, (_, i) => "member-" + (i + 1)));
export const buyer = "North Transit";
export const assistant = "Route Helper";
export const request = Object.freeze({ reportId: "bus-1", purpose: "route-planning" });

const terms = Object.freeze({
  ...request, community: "Maple", study: "saturday-bus", cohort: "fixed-20",
  questionVersion: 1, policyVersion: 1, noticeVersion: 1, privacyVersion: 1,
  recipient: buyer, agent: assistant, from: opens, until: closes,
  format: "three-bands-v1", training: false, onwardSharing: false,
  permissionVisibility: "ObservableInThisExperiment"
});

export function band(yes) {
  if (!Number.isInteger(yes) || yes < 0 || yes > 20) throw new RangeError("Invalid synthetic count");
  return yes <= 8 ? "0 to 8" : yes <= 11 ? "9 to 11" : "12 to 20";
}

// Invented, pre-reviewed publication candidate. Deliberately no submissions,
// member keys or entitlement records in the report or its calculation path.
const report = Object.freeze({
  ...request, community: "Maple", sponsor: buyer, authority: "Advisory",
  question: "Would you use a later Saturday bus?", dates: "1–7 June 2027",
  method: "Voluntary replies from 20 of 100 eligible members",
  finding: band(13) + " of the 20 replies were yes.",
  limitation: "The views of the other 80 members are unknown.",
  concern: "Some members raised the cost of evening fares."
});
const unavailable = Object.freeze({ status: "Unavailable" });

function approval(issuer, permissionVisibility = terms.permissionVisibility) {
  return { issuer, approved: true, terms: { ...terms, permissionVisibility } };
}

// Positive control, valid only in the deliberately relaxed comparison.
// Consent records, collective decision and review are independently mutable
// before construction so a test can remove or mis-scope any one of them.
export function comparisonFixture(privacy = "ObservableInThisExperiment") {
  return {
    mode: "ExplicitOptIn", privacy,
    consents: members.map(id => approval(id, privacy)),
    community: approval("Maple assembly", privacy),
    review: approval("release reviewer", privacy),
    access: approval(buyer, privacy),
    delegation: approval(assistant, privacy),
    previousReleases: []
  };
}

function completeConsent(records) {
  if (!Array.isArray(records) || records.length !== members.length) return false;
  const seen = new Set();
  for (const record of records) {
    const id = record?.issuer;
    if (!members.includes(id) || seen.has(id) || !isDeepStrictEqual(record, approval(id))) return false;
    seen.add(id);
  }
  return true;
}

export function newStudy(fixture = {}) {
  const state = structuredClone(fixture ?? {});
  // Closed set of fixture inputs. In particular, a checkpoint or a second
  // source of policy/withdrawal state may never be treated as a fresh grant.
  const fields = ["mode", "privacy", "consents", "community", "review", "access", "delegation", "previousReleases"];
  const validShape = Object.keys(state).every(key => fields.includes(key));
  let now = opens - 1;
  const withdrawals = new Map();
  const stopped = new Set();
  let recovering = false;
  // The experimental authority retains the canonical state during a restore.
  // This is a test oracle, not an implementation of durable recovery.
  const checkpoint = () => structuredClone({
    ...state, now, withdrawals: [...withdrawals], stopped: [...stopped]
  });

  function deliver(reader, intent) {
    if (!validShape || recovering || now < opens || now >= closes || !isDeepStrictEqual(intent, request)) return unavailable;
    if (reader !== buyer && reader !== assistant) return unavailable;

    // With a known roster, success reveals unanimous permission. No candidate
    // here protects that fact. Missing or stricter policies stay closed.
    if (state.mode !== "ExplicitOptIn" || state.privacy !== "ObservableInThisExperiment") return unavailable;
    if (!isDeepStrictEqual(state.access, approval(buyer)) || stopped.has("buyer")) return unavailable;
    if (reader === assistant && (stopped.has("agent") ||
        !isDeepStrictEqual(state.delegation, approval(assistant)))) return unavailable;
    if (withdrawals.size || !completeConsent(state.consents)) return unavailable;
    if (stopped.has("community") || !isDeepStrictEqual(state.community, approval("Maple assembly"))) return unavailable;
    if (stopped.has("review") || !isDeepStrictEqual(state.review, approval("release reviewer"))) return unavailable;

    // One history for this underlying study, regardless of recipient. A
    // conflicting or uncertain history blocks even a first read.
    if (isDeepStrictEqual(state.previousReleases, [])) {
      state.previousReleases.push({ terms: { ...terms }, report: { ...report } });
    } else if (!isDeepStrictEqual(state.previousReleases, [{ terms, report }])) {
      return unavailable;
    }
    return { status: "Released", report: { ...report } };
  }

  return {
    advance(tick) {
      if (!Number.isSafeInteger(tick) || tick < now) throw new RangeError("Clock must be monotonic");
      now = tick;
    },
    // Being queued conveys no right to read. Every handoff uses current state.
    queue(reader, intent) {
      const frozenRequest = structuredClone(intent);
      return () => deliver(reader, frozenRequest);
    },
    read: deliver,
    withdraw(member) {
      if (!members.includes(member)) return false;
      if (!withdrawals.has(member)) withdrawals.set(member, now);
      return { effectiveAt: withdrawals.get(member), scope: "FutureOptionalUse", recallGuaranteed: false };
    },
    // Trusted fixture events. Who has authority to issue these is out of scope.
    stop(role) {
      if (!["community", "review", "buyer", "agent"].includes(role)) throw new RangeError("Unknown role");
      stopped.add(role);
    },
    // Every fixture member already completed the civic activity. No permission
    // or answer is an input to earning credits. No settlement is implemented.
    memberView(member) {
      if (!members.includes(member)) return unavailable;
      return { mayParticipate: true, earnedCredits: 2, withdrawn: withdrawals.has(member) };
    },
    // Private test harness only. Never return these controls or their data to readers.
    checkpoint,
    startRecovery() { recovering = true; },
    reconcile(candidate) {
      if (!recovering || !isDeepStrictEqual(candidate, checkpoint())) return false;
      recovering = false;
      return true;
    }
  };
}
