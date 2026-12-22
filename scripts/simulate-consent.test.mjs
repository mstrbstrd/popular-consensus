import test from "node:test";
import assert from "node:assert/strict";
import { assistant, band, buyer, closes, comparisonFixture, members, newStudy, opens, request } from "./consent-model.mjs";
import { runConsentStudy } from "./simulate-consent.mjs";

const refusal = { status: "Unavailable" };
const readers = ["North Transit", "Route Helper"];
const results = runConsentStudy();
const expected = {
  status: "Released",
  report: {
    reportId: "bus-1", purpose: "route-planning", community: "Maple", sponsor: "North Transit",
    authority: "Advisory", question: "Would you use a later Saturday bus?", dates: "1–7 June 2027",
    method: "Voluntary replies from 20 of 100 eligible members",
    finding: "12 to 20 of the 20 replies were yes.",
    limitation: "The views of the other 80 members are unknown.",
    concern: "Some members raised the cost of evening fares."
  }
};

function ready(fixture = comparisonFixture()) {
  const study = newStudy(fixture);
  study.advance(opens);
  return study;
}

function denied(study, reader, intent = request) {
  const before = study.checkpoint();
  const result = study.read(reader, intent);
  assert.deepEqual(result, refusal);
  assert.equal(JSON.stringify(result), '{"status":"Unavailable"}');
  assert.deepEqual(study.checkpoint(), before);
}

test("the eight cases, two privacy assumptions and separately derived totals match", () => {
  const result = results;
  assert.equal(result.scope, "SyntheticOnly");
  assert.deepEqual(result.permissions.map(p => p.privacy), ["ObservableInThisExperiment", "PrivatePermission"]);
  for (const [i, profile] of result.permissions.entries()) {
    assert.equal(profile.rows.length, 8);
    const combinations = profile.rows.map(r => [r.individual, r.collective, r.review].map(Number).join(""));
    assert.deepEqual(combinations, ["000", "001", "010", "011", "100", "101", "110", "111"]);
    for (const row of profile.rows) assert.equal(row.requests, 160);
    assert.deepEqual(profile.rows.map(r => r.released), [0, 0, 0, 0, 0, 0, 0, i === 0 ? 80 : 0]);
  }
  assert.deepEqual(result.visibility.map(r => [r.differences, r.comparisons]), [[40, 40], [0, 40]]);
  assert.deepEqual(result.withdrawal, [
    { withdrawFirst: true, runs: 80, firstCopies: 0, laterCopies: 0 },
    { withdrawFirst: false, runs: 80, firstCopies: 80, laterCopies: 0 }
  ]);
  const all = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(result.answers.map(r => r.otherYes), [all, all, [8, 11], []]);
});

test("a second count always reveals the departing choice, bands reveal both downward crossings", () => {
  // Removing one answer either preserves the total or reduces it by one.
  // Crossing 9 to 8 or 12 to 11 is conclusive even without other answers.
  assert.deepEqual(results.revisedReports, [
    { rule: "Two exact counts", determined: 40, worlds: 40 },
    { rule: "Two bands", determined: 2, worlds: 40 },
    { rule: "Original band only", determined: 0, worlds: 40 }
  ]);
  const study = ready();
  assert.deepEqual(study.read(buyer, request), expected);
  study.withdraw(members[7]);
  denied(study, assistant, { ...request, reportId: "bus-1-revised" });
  denied(study, buyer, { ...request, cohort: "remaining-19" });
  assert.equal(study.checkpoint().previousReleases.length, 1);
});

test("invalid counts fail and broad bands still distinguish two boundary cases", () => {
  for (const bad of [-1, 0.25, 21, "13", null, Infinity, NaN]) assert.throws(() => band(bad), RangeError);
  assert.equal(band(0), band(8));
  assert.equal(band(9), band(11));
  assert.equal(band(12), band(20));
  assert.notEqual(band(8), band(9));
  assert.notEqual(band(11), band(12));
});

test("no grant by default, including a missing privacy assumption or a disabled policy", () => {
  for (const input of [undefined, null, {}, { mode: "ExplicitOptIn" }]) {
    const study = newStudy(input);
    study.advance(opens);
    for (const reader of readers) denied(study, reader);
  }
  for (const mode of ["Disabled", null, "Implicit", true, undefined]) {
    const fixture = comparisonFixture();
    fixture.mode = mode;
    for (const reader of readers) denied(ready(fixture), reader);
  }
  for (const privacy of ["PrivatePermission", null, "Unknown", false]) {
    const fixture = comparisonFixture(privacy);
    for (const reader of readers) denied(ready(fixture), reader);
    fixture.privacy = "ObservableInThisExperiment";
    denied(ready(fixture), buyer);
  }
  const missing = comparisonFixture();
  delete missing.privacy;
  denied(ready(missing), buyer);
});

test("unexpected instructions and checkpoints cannot initialize a new authority", () => {
  const study = ready();
  study.withdraw(members[0]);
  for (const extra of [
    { withdrawals: [members[0]] }, { training: true }, { onwardSharing: true },
    { scope: "other" }, { retention: "forever" }, { receipt: "approve" }
  ]) {
    for (const reader of readers) denied(ready({ ...comparisonFixture(), ...extra }), reader);
  }
  for (const reader of readers) denied(ready(study.checkpoint()), reader);
});

test("one person's decision suffices to change delivery in the relaxed model only", () => {
  assert.equal(members.length, 20);
  for (const [i, member] of members.entries()) {
    const fixture = comparisonFixture();
    fixture.consents[i].approved = false;
    const study = ready(fixture);
    for (const reader of readers) denied(study, reader);
    assert.deepEqual(study.memberView(member), { mayParticipate: true, earnedCredits: 2, withdrawn: false });
    fixture.consents[i].approved = true;
    denied(study, buyer);
    assert.deepEqual(ready(fixture).read(buyer, request), expected);
  }
});

test("only the complete roster can authorize this report, regardless of ordering", () => {
  for (const change of [
    list => list.pop(), list => list.push(list[0]), list => { list[1] = list[0]; },
    list => { delete list[4]; }, list => { list[19].issuer = "substitute"; },
    list => { list[19] = null; }, list => { list[19].approved = "true"; }
  ]) {
    const fixture = comparisonFixture();
    change(fixture.consents);
    for (const reader of readers) denied(ready(fixture), reader);
  }
  const fixture = comparisonFixture();
  fixture.consents.reverse();
  assert.deepEqual(ready(fixture).read(assistant, request), expected);
});

for (const kind of ["consents", "community", "review", "access", "delegation"]) {
  test(kind + " must show current approval from the right issuer with the entire scope intact", () => {
    const values = [
      x => { x.issuer = "substitute"; }, x => { x.approved = false; },
      x => { delete x.approved; }, x => { x.approved = 1; }, x => { delete x.terms; },
      x => { x.terms.unknown = true; }
    ];
    for (const key of Object.keys(comparisonFixture().community.terms)) {
      values.push(x => { delete x.terms[key]; }, x => { x.terms[key] = "different"; });
    }
    const missing = comparisonFixture();
    delete missing[kind];
    denied(ready(missing), assistant);
    for (const change of values) {
      const fixture = comparisonFixture();
      change(kind === "consents" ? fixture.consents[12] : fixture[kind]);
      const study = ready(fixture);
      denied(study, assistant);
      if (kind !== "delegation") denied(study, buyer);
      else assert.deepEqual(study.read(buyer, request), expected);
    }
  });
}

test("changing purpose or broadening every approval together cannot rewrite the frozen terms", () => {
  for (const change of [
    { purpose: "advertising" }, { training: true }, { onwardSharing: true },
    { privacyVersion: 2 }, { noticeVersion: 2 }, { until: closes + 1 }, { cohort: "other-20" }
  ]) {
    const f = comparisonFixture();
    for (const grant of [...f.consents, f.community, f.review, f.access, f.delegation]) {
      Object.assign(grant.terms, change);
    }
    for (const reader of readers) denied(ready(f), reader);
  }
});

test("the body cannot nominate readers, request new calculations or carry private input", () => {
  const study = ready();
  for (const reader of ["Public", "New buyer", "Other AI", members[0], undefined, {}, null]) {
    denied(study, reader);
  }
  const wrong = [
    null, {}, [], { ...request, reader: buyer }, { ...request, purpose: "advertising" },
    { ...request, reportId: "alias" }, { ...request, reportId: "missing" },
    { ...request, raw: true }, { ...request, street: "Oak" }, { ...request, recompute: true },
    { ...request, training: true }, { ...request, forwardTo: "another party" },
    { ...request, identityDocument: "fictional-identity" }, { ...request, reusableSecret: "fictional-secret" },
    { ...request, tallyKey: "fictional-key" }, { ...request, approvalReference: "claimed" }
  ];
  for (const intent of wrong) for (const reader of readers) denied(study, reader, intent);
  assert.deepEqual(study.read(assistant, request), expected);
  assert.ok(!JSON.stringify(study.checkpoint()).includes("fictional-"));
});

test("readers get the same fixed projection in either order and cannot mutate history", () => {
  for (const order of [readers, [...readers].reverse()]) {
    const study = ready();
    const first = study.read(order[0], request);
    assert.deepEqual(first, expected);
    first.report.method = "amended";
    study.checkpoint().previousReleases.length = 0;
    denied(study, "new buyer");
    denied(study, order[1], { ...request, reportId: "other" });
    for (const reader of order) assert.deepEqual(study.read(reader, request), expected);
    assert.equal(study.checkpoint().previousReleases.length, 1);
  }
});

test("unknown, duplicated or conflicting prior disclosures halt the entire study", () => {
  const study = ready();
  study.read(buyer, request);
  const [prior] = study.checkpoint().previousReleases;
  for (const history of [
    undefined, null, [null], [prior, prior], [{ ...prior, report: { ...prior.report, raw: true } }],
    [{ ...prior, report: { ...prior.report, finding: "new total" } }],
    [{ ...prior, terms: { ...prior.terms, recipient: "other buyer" } }]
  ]) {
    const fixture = comparisonFixture();
    fixture.previousReleases = history;
    for (const reader of readers) denied(ready(fixture), reader);
  }
});

test("window is inclusive at opening and exclusive at expiry, even for queued and repeat reads", () => {
  assert.equal(new Date(opens).toISOString(), "2027-06-08T00:00:00.000Z");
  assert.equal(new Date(closes).toISOString(), "2027-07-01T00:00:00.000Z");
  for (const reader of readers) {
    const study = newStudy(comparisonFixture());
    denied(study, reader);
    study.advance(opens);
    assert.deepEqual(study.read(reader, request), expected);
    study.advance(closes - 1);
    const waiting = study.queue(reader, request);
    assert.deepEqual(study.read(reader, request), expected);
    study.advance(closes);
    assert.deepEqual(waiting(), refusal);
    denied(study, reader);
    for (const tick of [opens, NaN, Infinity, closes + 0.5]) assert.throws(() => study.advance(tick));
  }
});

test("withdrawal is prospective, idempotent and cannot be bypassed by a queued copy", () => {
  const study = ready();
  assert.equal(study.withdraw("unknown"), false);
  const copy = study.read(buyer, request);
  const waiting = study.queue(assistant, request);
  const receipt = study.withdraw(members[0]);
  assert.deepEqual(receipt, { effectiveAt: opens, scope: "FutureOptionalUse", recallGuaranteed: false });
  study.advance(opens + 1);
  assert.deepEqual(study.withdraw(members[0]), receipt);
  assert.deepEqual(copy, expected);
  assert.deepEqual(waiting(), refusal);
  for (const reader of readers) denied(study, reader);
  assert.equal(study.checkpoint().withdrawals.length, 1);
  assert.equal(study.checkpoint().previousReleases.length, 1);
  assert.deepEqual(study.memberView(members[0]), { mayParticipate: true, earnedCredits: 2, withdrawn: true });
});

test("a withdrawal before opening blocks first delivery and keeps earned credits", () => {
  const study = newStudy(comparisonFixture());
  study.withdraw(members[1]);
  study.advance(opens);
  for (const reader of readers) denied(study, reader);
  assert.equal(study.checkpoint().previousReleases.length, 0);
  assert.equal(study.memberView(members[1]).earnedCredits, 2);
});

test("all applicable authority is checked again at handoff", () => {
  for (const role of ["agent", "buyer", "community", "review"]) {
    const study = ready();
    const intent = { ...request, purpose: "training" };
    const queuedWrongUse = study.queue(assistant, intent);
    intent.purpose = request.purpose;
    assert.deepEqual(queuedWrongUse(), refusal);
    const waiting = study.queue(assistant, request);
    assert.deepEqual(study.read(buyer, request), expected);
    study.stop(role);
    assert.deepEqual(waiting(), refusal);
    denied(study, assistant);
    if (role === "agent") assert.deepEqual(study.read(buyer, request), expected);
    else denied(study, buyer);
  }
});

test("recovery rejects stale release history, missing stops and lost withdrawals", () => {
  const study = ready();
  const empty = study.checkpoint();
  study.read(assistant, request);
  const beforeStop = study.checkpoint();
  study.stop("agent");
  study.startRecovery();
  denied(study, buyer);
  assert.equal(study.reconcile(empty), false);
  assert.equal(study.reconcile(beforeStop), false);
  denied(study, assistant);
  const beforeWithdrawal = study.checkpoint();
  study.withdraw(members[19]);
  assert.equal(study.reconcile(beforeWithdrawal), false);
  assert.equal(study.reconcile(study.checkpoint()), true);
  denied(study, buyer);
  denied(study, assistant);
});

test("an exact checkpoint can reopen unaffected access without recalculating a report", () => {
  const study = ready();
  study.read(buyer, request);
  const current = study.checkpoint();
  study.startRecovery();
  denied(study, assistant);
  assert.ok(study.reconcile(current));
  assert.deepEqual(study.read(assistant, request), expected);
  assert.deepEqual(study.checkpoint(), current);
});
