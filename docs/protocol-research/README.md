# Popular Consensus research and verification

**Can the same replies fit two opposite majorities?** Try the
[400-reply exercise](representation-worksheet.md). The
[representation study](representation.md) tests what a lottery for
invitations can establish without asking for group labels, and how often
the evidence leaves a question open.

**Can a million members still give a misleading answer?** Compare five
community sizes in the [population study](population-scale.md). Try the
[member worksheet](scale-worksheet.md) to see why fewer people having
access and fewer people giving permission can look identical to a buyer.

**How much guidance can a private report give?** Compare an exact recommendation
with randomized advice, an inconclusive option and sending nothing. See the
[privacy and usefulness study](privacy-utility.md) or try the
[member worksheet](bus-decision.md).

**Can a buyer tell who agreed to commercial use?** If the buyer knows who
contributed, receiving a report that requires unanimous permission reveals
that choice. Read the [privacy and consent study](privacy-consent.md) or
start with the [member explanation](member-notice.md).

**Can two people keep choosing who reviews a community's questions?**
Start with [the nine-member example](delegation.md). Two rules produce the
same number of approvals by a pair. Only one lets the same two members decide
all three appointments. The community still has to decide whether even one
such appointment is acceptable.

This directory turns the [draft constitution](../protocol-foundation/constitution.md)
into questions people can answer and requirements engineers can test.
It is a research companion to the [v0.2 foundation](../protocol-foundation/README.md).
It changes no permissions, ballot handling, application behaviour or readiness
status. The current [trust assumptions](../trust-assumption-register.md) still apply.

## Where to start

| I want to… | Start here |
| --- | --- |
| See what the proposal means for members | [A delegate's powers and limits](delegation.md#what-one-appointment-permits) |
| Understand who could be harmed and what to stop | [Threat model and recovery exercises](threat-model.md) |
| Compare what different parties can learn | [Privacy boundaries and evidence still needed](privacy-boundaries.md) |
| Specify a case to test | [16 proposed scenarios](scenarios.json), one per [foundation commitment](../protocol-foundation/invariants.json) |
| Compare mechanisms and record disagreement | [Review process and study record](review.md) |
| Check the numbers | [Simulation](../../scripts/simulate-delegation.mjs) and [independent expectations](../../scripts/simulate-delegation.test.mjs) |
| Decide what still needs a human choice | [11 open decisions](../protocol-foundation/decisions.md) |

## Run locally

From the repository root with the Node version in [the project settings](../../.nvmrc).
These checks use built-in modules only. They need no network, packages,
credentials, database or running services.

```sh
node scripts/check-protocol-foundation.mjs
node scripts/check-protocol-research.mjs
node --test scripts/check-protocol-foundation.test.mjs scripts/check-protocol-research.test.mjs scripts/simulate-delegation.test.mjs scripts/simulate-consent.test.mjs scripts/simulate-utility.test.mjs scripts/observer-trials.test.mjs scripts/simulate-scale.test.mjs scripts/scale-*.test.mjs
node --test scripts/simulate-representation.test.mjs scripts/representation-*.test.mjs
```

Generate an assignment, discussion cards without the answer key, or the full
synthetic results. Replace `GOV-01` with any listed invariant ID.

```sh
node scripts/check-protocol-research.mjs --brief GOV-01
node scripts/check-protocol-research.mjs --questions
node scripts/simulate-delegation.mjs --json
node scripts/simulate-consent.mjs --json
node scripts/simulate-utility.mjs --json
node scripts/simulate-utility.mjs --html > one-more-rider.html
node scripts/simulate-scale.mjs --json
node scripts/simulate-scale.mjs --html > population-scale.html
node scripts/simulate-representation.mjs --json
node scripts/simulate-representation.mjs --html > representation.html
```

The brief gives a person or an AI assistant a specific question, acceptance
criteria, a failure case and the evidence to collect. It never contacts an AI
service. Use the cards alongside a proposed member explanation. A facilitator
can compare predictions with the `answer` in each case privately.

## What can we claim today?

| Evidence | What it establishes | What remains open |
| --- | --- | --- |
| Catalogue checks | Every commitment has a scenario and a threat exercise reference. Every open decision appears in the scenarios. | Whether the examples cover enough situations and the proposed protections hold. |
| Executed model | An exhaustive count for two-person groups under three fixed schedules. Selected appointment, expiry, pause, removal and appeal rules are tested in memory. | Real authorization, conflicts, database ordering, identity, recovery, fair representation and behaviour outside these assumptions. |
| Consent model | One fixed synthetic report, two readers, three independent approvals, withdrawal order and disclosure counterexamples. | Verified consent, protection from inference, combined release history, durable deletion, independent appeals and downstream use. |
| Decision model | Five rules at 21 possible support totals, five observer comparisons and one overlapping-report example. | Real-world usefulness, enforcement across services, disclosure across all readers and acceptable error rates. |
| Population model | Four participation patterns at five sizes, one shared advice label, two coordinated changes and an illustrative budget. | Actual response patterns, legitimate population estimates, real costs, funded places, human review and privacy of the whole process. |
| Representation model | Two pairs of indistinguishable communities, all possible completions of small examples and three invitation plans with an unresolved option. | Private and fair selection, real eligibility, truthful responses, acceptable error, enforceable consent and anonymity across services. |
| Application and community evidence | None added by this study. | Integration, external review, accessible human trials, legitimate adoption and all existing [delivery gates](../protocol-foundation/model-migration.md). |

The catalogue describes **expected** outcomes. A passing check does not mean
16 safeguards have been implemented. A test may disprove a broad claim with
one example. Passing that example only supports the case actually exercised.

## Start another study

1. Select an invariant and its related decisions. Generate a brief. Describe
   the member's choice, who may observe it and what would constitute harm.
2. Agree on the rule for the experiment, shared fixtures and stopping conditions.
   Leave unresolved governance choices explicit. Use invented data throughout.
3. Compare a simple baseline and alternatives against the same examples.
   Keep failed and inconclusive cases. Never trade a failed right for speed,
   revenue or popularity.
4. Add a reproducible check for the claim being made. Keep model results
   separate from service tests and participant evidence. Ask a different
   reviewer to derive the expected outcome independently.
5. Complete the [review record](review.md). Make trade-offs and dissent
   understandable to members. Only a properly authorized decision can
   change the protocol.

For a worked example, generate a brief for `USE-01`, then compare it with
the [eight permission combinations](privacy-consent.md#results).
A valid permission rule can still reveal a fact that a member expected to
remain private. Record that conflict even when every software test passes.
