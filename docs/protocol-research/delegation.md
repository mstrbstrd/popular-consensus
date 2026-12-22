# Who can keep appointing the same delegate?

**Synthetic study 01 · proposed rules · no decision taken**

Nine co-op members need someone to accept questions for review. Can the same
two members appoint their preferred delegate three times in a row even when
the other seven disagree? Under a fixed three-person council, yes, if both
sit on it. Under the rotation below, those two can do it at most once.
Rotation spreads the opportunity to decide. It still lets two people decide
an individual round.

This is a small part of [GOV-01 and AUT-01](../protocol-foundation/constitution.md)
and of [DEC-03 and DEC-10](../protocol-foundation/decisions.md). It concerns
administrative authority only. Accepting a question neither opens a poll nor
endorses an answer. There is no binding vote, real person or payment here.

## Three ways to appoint and remove a delegate

Each of three independent rounds starts with a fresh appointment. The
candidate and an appeals reviewer are separate from members A through I.

- **Assembly**. All nine members decide every time. Five must agree.
- **Council**. A, B and C hold all three terms. Two must agree. Assume an
  election seated them. The study does not model who wins that election.
- **Rotation**. A, B and C decide first, then D, E and F, then G, H and I.
  Two must agree. The schedule is fixed in advance and never repeats here.

An empty seat does not lower the threshold. Approval requires a strict
majority of assigned seats. Each seat counts once. Approval lists containing
duplicates or ineligible names are rejected in the model. Funding has no
role in these rules. We have not tested indirect financial influence.

## What happened

For each rule, try all 36 possible pairs of members in each of the three
rounds. First only the pair supports the candidate. In a separate trial that
pair is absent and all remaining members support the candidate. Count an
appointment in the first trial and a failed appointment in the second.
Each column uses 108 pair and round combinations. Across the three rules
and two conditions there are 648 decisions.

| Rule | Members seated | Yes required | Pair approves alone | Pair absent blocks | Max wins per pair | Pairs winning all 3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| assembly | 9 | 5 | 0/108 | 0/108 | 0 | 0 |
| council | 3 | 2 | 9/108 | 9/108 | 3 | 3 |
| rotation | 9 | 2 | 9/108 | 9/108 | 1 | 0 |

“Members seated” counts distinct members across all three rounds. The last
two columns concern appointments in the first trial. The two middle counts
match because each panel has an odd number of seats and each second trial
uses the complement of the first trial's supporters.

**Check by hand.** AB, AC and BC can each win three times on the council.
That makes nine wins. Under rotation, those three pairs win once each, as do
DE, DF, EF, GH, GI and HI. That also makes nine. The pair AD never shares a
three-person panel. In the assembly even a seated pair needs three more
supporters. These counts enumerate the example exactly. They do not estimate
the likelihood of capture in a real community.

**A cost the table misses.** If only A, B and C can attend all three meetings
and all three support the candidate, the assembly never appoints anyone.
The council can appoint in all three rounds. Rotation can appoint only in the
first. A repeated schedule, replacement seats or uneven participation can
change the conclusion. Report unfilled seats and delays alongside concentration.

## What one appointment permits

The [model](../../scripts/simulate-delegation.mjs) uses an agreed sequence of
turns called ticks. At tick 0 the panel may appoint one delegate. In ticks 1,
2 and 3 that delegate alone may accept each of Q1 and Q2 once in the north
community. At tick 4 the permission expires. There is no command to transfer,
enlarge or renew it. The model assumes the names and order are correct.

The same panel can remove the delegate before expiry. A decision recorded
before removal stays in history. With removal first, the pending action must
leave no effect. The panel can also pause authority for one tick, once per
term. The pause never extends the term or cancels a removal.

The removed delegate may appeal once. Nobody on the appointing panel can
decide it. Without the separate reviewer, the case stays pending. The
reviewer may uphold the removal or request reconsideration. Neither restores
power. A fresh appointment requires a new round. These are trial choices.
Whether a person receives a timely or fair hearing remains untested.

The [tests](../../scripts/simulate-delegation.test.mjs) check the panel
arithmetic separately from the model, both orders of removal, rejected
actions with unchanged state, expiry, pause and appeal outcomes on every panel.
A duplicate attempt makes no second change here. This model does not implement
service receipts, recovery, identity verification or an election.

## Reproduce and challenge

```sh
node scripts/simulate-delegation.mjs
node scripts/simulate-delegation.mjs --json
node --test scripts/simulate-delegation.test.mjs
```

The JSON includes each pair and the one-based rounds it could decide or
block. An independent reviewer should compute the totals from the seat lists
before reading the output, then repeat with correlated absences and an
alternative rotation. Keep the original example as a control.

**Integration evidence still needed.** [PR #11](https://github.com/mstrbstrd/popular-consensus/pull/11)
at [e23998c](https://github.com/mstrbstrd/popular-consensus/blob/e23998c7720ae5b39b3d3b826169e75643f56db6/apps/api/src/question-admission.test.ts#L198-L221)
models revocation by changing stored authority during a local test. A future
test should grant and remove authority through authorized commands, try both
orders against acceptance, restart the service and check history and receipts.
No database edits should stand in for the governance decision in that test.

## Questions for the co-op

1. May two people decide one appointment, even if the other seven disagree?
2. Should removal need the same support as appointment? Who can act during a delay?
3. Who selects independent reviewers, and what happens if nobody can hear an appeal?
4. Which decisions should wait for wider participation, even at the cost of delay?

**Disposition**. Leave the choice open. The model rules out a fixed council
*if* the co-op forbids a pair from controlling three consecutive rounds. If it
forbids any two-person appointment, both three-seat rules fail. A member
decision on this distinction changes which candidates remain eligible.
