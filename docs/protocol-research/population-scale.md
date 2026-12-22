# Can a million members still give misleading advice?

**Study 04 · Maple Co-op · synthetic research · no release authorized**

Yes. In this invented community, 54% of members want a cost estimate
for a later Saturday bus. At 10,000 members, the advice goes against that
majority less than 0.01% of the time when everyone has an equal chance of
being included. When one group is only a quarter as likely to be included,
the advice goes against the majority **99.98% of the time**. Both use the
same limit on what one person's contribution can reveal through the advice.

**Recommendation for Popular Consensus.** Keep a clear distinction between
what contributors authorized us to say and what the whole community thinks.
Never turn a large opt-in sample into a claim of public consensus on size
alone. Give the planner a way to decline an unsupported claim and give
members a way to challenge the method.

Try the [member worksheet](scale-worksheet.md) first. The offline explorer
below lets you change the population without sending data anywhere.

## Why the answer reverses

For every 100 eligible members we invent the following views. We can score
the advice against missing members' views only because we made them up.

| Group | Members | Would say yes | Would say no | Yes minus no |
| --- | ---: | ---: | ---: | ---: |
| A | 80 | 36 | 44 | −8 |
| B | 20 | 18 | 2 | +16 |
| All | 100 | 54 | 46 | +8 |

Everyone gets a fresh invitation. Assume independent participation, with
the same chances for yes and no within each group. Giving permission means
that it is still valid at handoff. A refusal or timely withdrawal makes
the contribution unavailable for this use. No real groups are classified.

| Case | Chance of finishing, A / B | Permission among finishers, A / B | Chance of inclusion, A / B |
| --- | --- | --- | --- |
| Equal chances | 50% / 50% | 80% / 80% | 40% / 40% |
| Access gap | 50% / 12.5% | 80% / 80% | 40% / 10% |
| Permission gap | 50% / 50% | 80% / 20% | 40% / 10% |
| Limited replies | Both use the smaller of 50% and 500 divided by membership | 80% / 80% | Both equal, at most 400 expected replies in total |

With A's inclusion chance at 40%, A contributes −3.2 on average per 100
members. B must contribute more than +3.2 to keep the expected direction
positive. That requires more than **20% of B** to be included. At exactly
20%, the expected margin is zero, regardless of population size. This is
a property of the example. It must never become a target for obtaining
commercial permission.

At either gap, B makes up 1/17 of the expected included replies. Each
100 members yield 16.2 yes and 17.8 no on average. The ratio of those
expected counts gives 47.65% yes. At a million members, even 20,000
included replies from B leave the same imbalance.

**The two gaps have identical distributions of permitted replies.** A
buyer cannot diagnose the cause from the advice. Improve access through
optional, accessible channels and independent feedback. Respect refusals
without profiling people, paying for consent or insisting on an explanation.
At 10,000 members the permission case still owes 750 more completion fees
on average than the access case.

## Which question is being scored?

This tests a new rule. [Study 03](privacy-utility.md) counted affirmative
expressions against an absolute target. Here, an authorized yes adds one,
an authorized no subtracts one, and every other place adds zero. An empty
place never becomes a no. Let **M** be the difference between included yes
and no counts. For the internal baseline, seek an estimate when M is
positive. For the proposed advice, add a random integer once and seek an
estimate only if the adjusted margin is positive. A tie means hold off.

- **Wrong direction** means disagreement with the original 54% majority.
  It measures the risk of treating advice as a population estimate.
  It cannot tell us whether a bus would actually help people. The target
  stays fixed throughout the stress tests.
- **Noise changes advice** compares the adjusted direction with the exact
  included direction in the same case. A change can fix or cause a mistake.
  At 100 members with equal chances, 29.10% disagree before adjustment.
  The adjustment corrects 6.45% of all cases and spoils 10.22%, giving
  32.87% disagreement overall. The raw counts stay inside this analysis.
- **Mean yes** averages each nonempty sample's yes fraction. **RMS error**
  is the square root of its mean squared distance from 54%, in percentage
  points. It captures both spread and systematic error. A ratio of expected
  counts can differ from the mean fraction. Only these two measures exclude
  empty samples. Every decision measure includes them.
- **No B replies used** has probability (1 − B's inclusion chance) raised
  to the number of eligible B members. Seeing at least one person from a
  group says little about its influence or the range of views within it.

### What changes in the other comparisons?

**Limited replies.** Above 1,000 members, hold expected included replies
at 400 while continuing to invite everyone. With greater membership, those
replies cover a smaller fraction of all members. A million members still
yield a 6.12% disagreement rate here. This case controls expected uptake.
It provides no savings on the promise to pay anyone who finishes.

**Coordinated changes.** Start again from equal chances each time. Test a
worst case where up to five included yes answers change to no, or up to 5%
of all included replies do so, rounded down. Cap changes at the available
yes count. Every switch moves the margin by two. These are valid places
with no added identities. A fixed five lose influence with scale. A share
that grows with the group can move support from about 54% to about 49%.
These calculations say nothing about how likely coordination is. Shared
beliefs and organized dissent alone are no evidence of misconduct.

**Funding.** The invented CAD 25,000 budget covers a fixed 1,000, plus
0.10 per invitation, plus a 2.00 fee and 0.40 processing for each completed
reply. Assume all costs must be covered without a sale. Reserve for every
invitee finishing. The last column spreads expected spend over expected
completions, rounded up to cents. It shows a cost, with no assumption that
a buyer will pay it. The permission gap and equal cases
have identical expected spend. All cases have the same reserve
and shortfall at a given size.

## Calculated results

All tables are synthetic diagnostics. None may be sent as buyer fields.
Values near 0% and 100% are rounded with inequality signs. A tiny modeled
chance is never a guarantee.

<!-- scale-results:start -->
### When does the advice disagree with the eligible majority?

| Members | Equal chances | Either gap | Limited replies | Noise changes advice, equal | Noise changes advice, gap |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 32.87% | 64.15% | 32.87% | 16.67% | 18.04% |
| 1,000 | 2.46% | 86.38% | 2.46% | 1.02% | 4.10% |
| 10,000 | <0.01% | 99.98% | 5.76% | <0.01% | <0.01% |
| 100,000 | <0.01% | >99.99% | 6.08% | <0.01% | <0.01% |
| 1,000,000 | <0.01% | >99.99% | 6.12% | <0.01% | <0.01% |

### What was already wrong before adding privacy noise?

| Members | Chances | Expected replies used | Expected B replies used | No B replies used | Mean yes | RMS error (points) | Wrong direction |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | Equal | 40 | 8 | <0.01% | 54.00% | 6.21 | 29.10% |
| 100 | Either gap | 34 | 2 | 12.16% | 47.63% | 9.38 | 67.70% |
| 1,000 | Equal | 400 | 80 | <0.01% | 54.00% | 1.93 | 2.10% |
| 1,000 | Either gap | 340 | 20 | <0.01% | 47.64% | 6.70 | 87.26% |
| 10,000 | Equal | 4,000 | 800 | <0.01% | 54.00% | 0.61 | <0.01% |
| 10,000 | Either gap | 3,400 | 200 | <0.01% | 47.65% | 6.39 | 99.98% |
| 100,000 | Equal | 40,000 | 8,000 | <0.01% | 54.00% | 0.19 | <0.01% |
| 100,000 | Either gap | 34,000 | 2,000 | <0.01% | 47.65% | 6.36 | >99.99% |
| 1,000,000 | Equal | 400,000 | 80,000 | <0.01% | 54.00% | 0.06 | <0.01% |
| 1,000,000 | Either gap | 340,000 | 20,000 | <0.01% | 47.65% | 6.35 | >99.99% |

### How often does the advice disagree after coordinated changes?

| Members | Unchanged | Up to five switches | Up to 5% of included replies |
| ---: | ---: | ---: | ---: |
| 100 | 32.87% | 88.12% | 52.39% |
| 1,000 | 2.46% | 8.95% | 68.18% |
| 10,000 | <0.01% | <0.01% | 94.77% |
| 100,000 | <0.01% | <0.01% | >99.99% |
| 1,000,000 | <0.01% | <0.01% | >99.99% |

### What funding would be needed in Canadian dollars?

| Members | Expected spend, equal or permission gap | Expected spend, access gap | Needed upfront | Shortfall | Cost per expected completion, equal |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 1,130 | 1,112 | 1,250 | 0 | 22.60 |
| 1,000 | 2,300 | 2,120 | 3,500 | 0 | 4.60 |
| 10,000 | 14,000 | 12,200 | 26,000 | 1,000 | 2.80 |
| 100,000 | 131,000 | 113,000 | 251,000 | 226,000 | 2.62 |
| 1,000,000 | 1,301,000 | 1,121,000 | 2,501,000 | 2,476,000 | 2.61 |
<!-- scale-results:end -->

**Funding stops the full invitation plan at 10,000 in this series.** The
example envelope covers at most 9,600 invitations. Although 14,000 in
expected spend looks affordable, a 10,000-person invitation requires
26,000 upfront. The larger rows model what would happen with more funding.
Reducing invitations would require a fresh selection design and a new
accuracy calculation. No funding, sale, settlement or market demand has
been verified. The model omits variable infrastructure costs, disputes,
fraud losses, accessibility support and long-term maintenance.

## Exactly what remains private in the calculation?

There is one scheduled piece of advice. North Transit and its approved
AI processor, Route Helper, see the same label together once, for pricing
this service only. They get no count, group split, payment detail, change
history, training permission, fresh query or second draw. This hypothetical
handoff requires separate community authorization, a valid privacy policy
and fresh purpose-specific permission for every included reply. Earlier
polls and refusals stay untouched.

A withdrawal received before handoff removes that contribution. Uncertain
ordering or authority stops delivery pending review. A later withdrawal
ends future optional use, with no promise to recall existing copies. A
cancellation that an observer can distinguish can itself disclose a fact.
The calculation assumes one independently permissible scheduled label
and covers only that label.

### Why the same privacy limit needs a different adjustment

One person has one fixed place with no substitution. Moving between
−1, 0 and +1 changes M by at most two. A yes becoming a no is the largest
change. Set q = 1/√2 and use an ideal independent integer Z with mass
(1 − q) q^|z| / (1 + q) at z. The chance of seeking an estimate is

- q^(1 − M) / (1 + q) when M ≤ 0
- 1 − q^M / (1 + q) when M ≥ 1.

Shifting the margin by at most two changes the probability of each
perturbed integer by a factor of at most q^(−2) = 2 in either direction.
Summing those probabilities over either label preserves the bound. It
is tight for the positive label at M = −2 and M = 0. Reusing the earlier
one-step calibration q = 1/2 would allow a factor of four. The chosen
factor is fixed for all five sizes. Growth does not increase it or prove
that any individual is anonymous.

For this one ideal output and this definition of a person, the bound
corresponds to pure differential privacy with ε = ln(2). At M = 0 the
advice can still suggest seeking an estimate about **41.42%** of the time,
even with no contributions. With just one more yes than no, the chance
of holding off is also 41.42%, even in a million-person community.
**Reject this rule if a positive recommendation must establish turnout.**
An observable private minimum, suppression or inconclusive outcome needs
its own analysis. A second independent draw could raise the combined
bound to 4×. The [observer tests](privacy-utility.md) illustrate why a
shared label and multiple releases differ.

This is a mathematical calculation, with no noise sampler or real privacy
enforcement. It excludes the collector's view, identity and credential
systems, retries, timing, AI logs, forwarding, backups, payment metadata,
other studies, collusion and coercion. None of the diagnostic files is a
release mechanism. Do not expose them for real responses.

## Review record and next evidence

Study 04, revision 1, follows Study 03 at `82908b4eaa06f7a3914da601198220146aa413c0`.
The responsible community body is unassigned. No human trial, ratification
or independent external review has taken place. Keep [DEC-06, DEC-07 and
DEC-08](../protocol-foundation/decisions.md) open. The [constitution](../protocol-foundation/constitution.md)
and [threat exercises](threat-model.md) still apply.

| Claim and decision | Evidence that would change it |
| --- | --- |
| MTH-01 / PUR-01. Reject using membership or sample size alone to claim a mandate. | Show a defensible sampling method, uncertainty, dissent and accessible review. Include a case where permission depends on the answer within each group. Test a community with a no majority as well. |
| PRV-01. Only the ideal label has the stated bound. | Inventory all observations across readers, including failed deliveries and fees. Review the combined history and implementation independently. Stop on a distinguishable unauthorized disclosure. |
| USE-01 / USE-02. No permission or delivery system was tested. | Demonstrate fresh approval, withdrawal ordering, downstream limits, challenge and recovery without blanket consent. A missing decision must block the use. |
| ECO-01 / ECO-02 / ECO-03. No paid invitations authorized. | Secure the full declared amount, protect completion fees regardless of results or permission, demonstrate dispute handling and reconcile claims without revealing answers. |

The advice cannot authorize a route, spend community funds or appoint
anyone. Binding decisions and delegation remain outside the experiment.
Before any live proposal, [test comprehension](review.md) with members
who may be missed. Define accessible objections, a responsible reviewer
and an appeal deadline first. Preserve disagreements about the cost of
an unnecessary estimate versus a missed opportunity. A member should
be able to challenge a claim without revealing how they answered.

## Reproduce the model

Run from the repository root with Node and no dependencies.

```sh
node scripts/simulate-scale.mjs
node scripts/simulate-scale.mjs --json
node scripts/simulate-scale.mjs --html > population-scale.html
node --test scripts/simulate-scale.test.mjs scripts/scale-*.test.mjs
node scripts/check-protocol-research.mjs
```

The [model](../../scripts/scale-model.mjs) builds a binomial distribution
for each group's yes and no counts, combining independent counts for each
answer. For each possible pair of included totals it weights the outcomes
by their joint probability and sums the two geometric tails analytically.
There is no random seed or Monte Carlo sampling error. The two gap cases
share a calculation only after their inclusion chances match. Their
[funding](../../scripts/scale-funding.mjs) is computed separately.

The sums use floating point. From each binomial mode, stop before a term
with relative mass below 10^−21 in either tail, then normalize. Even a
million omitted terms contribute less than 10^−15 per distribution before
roundoff. During summation, smaller geometric tails at distances of 128 or
more are below 4 × 10^−20 and treated as zero. The tests check extreme
margins in log space. Never use the rounded JSON endpoints to infer a zero
risk or compute a privacy ratio. The [independent checks](../../scripts/scale-model.test.mjs)
also build the 100-person example one person at a time, directly sum
integer noise masses and compare larger cases with separate calculations.

For background, see [Statistics Canada on nonresponse](https://www.statcan.gc.ca/en/statistical-programs/document/5311_D4_V1),
[NIST SP 800-226](https://csrc.nist.gov/pubs/sp/800/226/final) and
[OpenDP on additive noise](https://docs.opendp.org/en/stable/api/user-guide/measurements/additive-noise-mechanisms.html).
All preferences, participation rates, costs and thresholds here are invented.
