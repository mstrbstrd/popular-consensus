import test from "node:test";
import assert from "node:assert/strict";
import { newRound, comparePanels, panels } from "./simulate-delegation.mjs";

const expectedSeats = {
  assembly: ["ABCDEFGHI", "ABCDEFGHI", "ABCDEFGHI"],
  council: ["ABC", "ABC", "ABC"],
  rotation: ["ABC", "DEF", "GHI"]
};

function denied(state, attempt) {
  const before = state.snapshot();
  assert.equal(attempt(), false);
  assert.deepEqual(state.snapshot(), before);
}

test("each result is reproducible and covers all 36 pairs in each condition", () => {
  assert.deepEqual(panels, expectedSeats);
  const results = comparePanels();
  assert.deepEqual(results, comparePanels());
  const metrics = results.map(r => [
    r.mechanism, r.distinctMembers, r.approvalsRequired, r.trialsPerCondition,
    r.minorityApprovals, r.absencesBlocking, r.maxWinsPerPair, r.persistentPairs
  ]);
  assert.deepEqual(metrics, [
    ["assembly", 9, 5, 108, 0, 0, 0, 0],
    ["council", 3, 2, 108, 9, 9, 3, 3],
    ["rotation", 9, 2, 108, 9, 9, 1, 0]
  ]);
  for (const { mechanism, pairs } of results) {
    assert.equal(pairs.length, 36);
    assert.equal(new Set(pairs.map(p => p.pair)).size, 36);
    for (const { pair, approved, blocked } of pairs) {
      assert.match(pair, /^[A-I]{2}$/);
      assert.ok(pair[0] < pair[1]);
      // Independent oracle for this fixture. Only pairs seated together on
      // a three-person panel can determine a result without a third vote.
      const decisive = [];
      expectedSeats[mechanism].forEach((seats, i) => {
        if (seats.length === 3 && seats.includes(pair[0]) && seats.includes(pair[1])) decisive.push(i + 1);
      });
      assert.deepEqual(approved, decisive);
      assert.deepEqual(blocked, decisive);
    }
  }
});

test("editing a report, a caller's list or a snapshot cannot change the simulation", () => {
  const report = comparePanels();
  report[1].rounds[0] = "Z";
  assert.deepEqual(panels, expectedSeats);
  const state = newRound("council", 0);
  denied(state, () => state.grant(["Z"]));
  const approvals = ["A", "B"];
  assert.ok(state.grant(approvals));
  approvals.pop();
  state.snapshot().events[0].approvals.pop();
  assert.deepEqual(state.snapshot().events[0].approvals, ["A", "B"]);
});

test("when only A, B and C attend, appointments succeed in zero, three and one rounds", () => {
  const counts = Object.entries(expectedSeats).map(([mechanism, rounds]) => {
    return rounds.filter((seats, round) => {
      const attending = [...seats].filter(id => "ABC".includes(id));
      return newRound(mechanism, round).grant(attending);
    }).length;
  });
  assert.deepEqual(counts, [0, 3, 1]);
});

test("every seated coalition has the same threshold for appointment and removal", () => {
  for (const [mechanism, rounds] of Object.entries(expectedSeats)) {
    for (const [round, seats] of rounds.entries()) {
      for (let mask = 0; mask < 2 ** seats.length; mask++) {
        const approvals = [...seats].filter((_, i) => mask & (1 << i));
        const enough = approvals.length >= (mechanism === "assembly" ? 5 : 2);
        const vote = newRound(mechanism, round);
        const removal = newRound(mechanism, round);
        assert.ok(removal.grant([...seats]));
        assert.equal(vote.grant(approvals), enough);
        assert.equal(removal.revoke(approvals), enough);
      }
    }
  }
});

test("unsupported mechanisms and rounds cannot silently default", () => {
  for (const args of [["unknown", 0], [["assembly"], 0], ["toString", 0], ["rotation", -1], ["council", 3], ["assembly", 0.5]]) {
    assert.throws(() => newRound(...args), RangeError);
  }
});

for (const [mechanism, rounds] of Object.entries(expectedSeats)) {
  for (const [round, seats] of rounds.entries()) {
    const label = mechanism + " round " + (round + 1);
    const required = mechanism === "assembly" ? 5 : 2;
    const enough = [...seats].slice(0, required);
    const short = enough.slice(1);
    const open = () => {
      const state = newRound(mechanism, round);
      assert.ok(state.grant(enough));
      state.advance();
      return state;
    };
    const accept = (state, question = "Q1") => state.accept("delegate", "north", question);

    test(label + " requires distinct eligible supporters for appointment and removal", () => {
      const state = newRound(mechanism, round);
      denied(state, () => accept(state));
      const invalid = [
        [], short, short.concat(Array(1)), [...short, short[0]], [...short, "sponsor"], [...short, "delegate"],
        [...enough, "outsider"], [...short, 1000000], null
      ];
      for (const voters of invalid) denied(state, () => state.grant(voters));
      assert.ok(state.grant(enough));
      denied(state, () => state.grant(enough));
      for (const voters of invalid) denied(state, () => state.revoke(voters));
      assert.ok(state.revoke(enough));
      denied(state, () => state.revoke(enough));
    });

    test(label + " restricts actor, scope, duplicate effects and time window", () => {
      const state = newRound(mechanism, round);
      assert.ok(state.grant(enough));
      denied(state, () => accept(state));
      state.advance();
      denied(state, () => state.accept("sponsor", "north", "Q1"));
      denied(state, () => state.accept("delegate", "south", "Q1"));
      denied(state, () => accept(state, "Q3"));
      assert.ok(accept(state));
      denied(state, () => accept(state));
      state.advance();
      state.advance();
      assert.ok(accept(state, "Q2"));
      const expiry = open();
      for (let i = 0; i < 3; i++) expiry.advance();
      denied(expiry, () => accept(expiry));
      denied(expiry, () => expiry.grant(enough));
      denied(expiry, () => expiry.pause(enough));
    });

    test(label + " keeps prior history only when acceptance precedes revocation", () => {
      for (const first of [true, false]) {
        const state = open();
        if (first) assert.ok(accept(state));
        const history = state.snapshot().events;
        assert.ok(state.revoke(enough));
        denied(state, () => accept(state, first ? "Q2" : "Q1"));
        assert.deepEqual(state.snapshot().events.slice(0, -1), history);
        assert.equal(history.filter(e => e.type === "accept").length, Number(first));
      }
    });

    test(label + " pause ends after one tick and cannot be chained", () => {
      const state = open();
      denied(state, () => state.pause(short));
      assert.ok(state.pause(enough));
      denied(state, () => accept(state));
      state.advance();
      denied(state, () => state.pause(enough));
      assert.ok(accept(state));
      const revoked = open();
      assert.ok(revoked.pause(enough));
      assert.ok(revoked.revoke(enough));
      revoked.advance();
      denied(revoked, () => accept(revoked));
    });

    test(label + " appeal stays pending without a reviewer and never renews a grant", () => {
      for (const result of ["uphold", "reconsider"]) {
        const state = open();
        denied(state, () => state.fileAppeal("delegate"));
        assert.ok(state.revoke(enough));
        denied(state, () => state.fileAppeal("sponsor"));
        assert.ok(state.fileAppeal("delegate"));
        denied(state, () => state.fileAppeal("delegate"));
        denied(state, () => state.review(enough[0], result));
        denied(state, () => state.review("delegate", result));
        denied(state, () => state.review("reviewer", "reinstate"));
        state.advance();
        assert.equal(state.snapshot().appeal, "pending");
        denied(state, () => accept(state));
        assert.ok(state.review("reviewer", result));
        assert.equal(state.snapshot().appeal, result);
        denied(state, () => state.review("reviewer", result));
        denied(state, () => accept(state));
        denied(state, () => state.grant(enough));
      }
    });
  }
}
