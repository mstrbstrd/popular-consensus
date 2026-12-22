# When can a private study speak for the community?

**Study 05 · Maple Co-op · synthetic research · no release authorized**

A planner has 400 replies from a community of 1,000. Of those replies,
216 favour getting a price for a later Saturday bus. Two groups appear
in exactly the right proportions. Can the planner say most members agree?

**No. The very same replies fit a community with 540 in favour and one
with 460 in favour.** More detail about who replied cannot by itself
tell us how the other 600 would answer. Try the [member exercise](representation-worksheet.md)
before reading the calculations.

For Popular Consensus, we recommend **requiring evidence for the exact
claim a human or AI wants to make**. Preserve an explicit unresolved
answer. Never fill gaps by treating silence as opposition, requesting a
second draw or pressuring members to allow more uses.

| What someone wants to say | Evidence this would require |
| --- | --- |
| “Most included replies favoured an estimate.” | A valid count for that group and purpose. An exact result can still violate privacy. No such count is released here. |
| “The evidence favours a particular community majority.” | A separately justified method, a chance of being wrong that members accept, and a way to leave the question open. We test one candidate below. |
| “The sample represents everyone's views.” | No such conclusion follows from our test. Even a correct direction can hide missing perspectives and deep disagreement. |
| “The community authorized the route.” | A legitimate decision under the community's own rules. No statistical finding supplies that authority. |

## What even perfectly balanced replies can miss

[Study 04](population-scale.md) found that unequal inclusion can reverse
the direction of advice. A tempting repair is to reweight the included
answers so each group gets its share of the population. Here is a case
where that repair works in one community and fails in another.

| Group | Members | Included yes / no, unequal | Included yes / no, balanced | Yes share within included replies |
| --- | ---: | ---: | ---: | ---: |
| A | 800 | 144 / 176 | 144 / 176 | 45% |
| B | 200 | 18 / 2 | 72 / 8 | 90% |

Weighting either example gives 0.8 × 45% + 0.2 × 90% = 54%. In A, 216
of 480 missing members favour an estimate in both stories. In the
balanced example, B has 120 missing members. Change their imagined yes
count from 108 to 28 and the overall majority flips. In the unequal
example, 162 versus 82 of B's 180 missing members do the same. Everything
visible about the included replies stays fixed. These groups exist only
in the invented examples. The proposed invitation rule has no group input.

No analysis of those identical observations can distinguish the two
stories without additional evidence or assumptions. For example, if a
rule must always pick a side and gives the same inputs a yes probability
of *p*, its error in the two stories is 1 − *p* and *p*. At least one
is 50% or higher. Even a perfect anonymous eligibility check cannot
resolve that ambiguity.

For **N** members, **Y** authorized yes replies and **B** authorized no
replies, the possible total in favour runs from **Y to N − B**. Every
integer between those extremes is achievable by changing only missing
views. A strict majority is forced only if one side already exceeds half
of N. Equal counts force a tie only if everyone is accounted for. These
are logical bounds under fixed truthful binary views. They make no guess
about a missing person's view. The bounds themselves disclose actual
counts and stay inside the synthetic analysis.

## A narrower experiment without group labels

Suppose Maple chooses an invitation plan **before** seeing replies. This
creates evidence about the selection process. It cannot turn a volunteer
sample into a lottery after the fact.

1. Fix the question, eligibility time and complete list of 1,000 distinct
   members. Treat the size as known independently of anyone's reply.
   Choose 400, 800 or all 1,000 invitations. Every subset of the chosen size
   must be equally likely. No substitutions, extensions until enough people
   agree, or second chances for a buyer.
2. Count at most one truthful answer per invitee with active permission
   for this exact use at handoff. Leave all other places empty. A missing
   reply, a refusal or a timely withdrawal adds zero to both sides.
   The original invitation count stays fixed. The rule needs no reason
   for an omission.
3. Add an independent random integer to each of the two counts once.
   Apply the same preselected cutoff to both adjusted counts. If exactly
   one side reaches the cutoff, say **evidence favours yes** or **evidence
   favours no**. When both or neither qualify, say **unresolved**.
4. Under valid authority and a separately approved privacy policy, give
   North Transit and its AI assistant Route Helper the **same one message**
   together for this inquiry. The fixed method and caveats can be explained
   in advance. No counts, graphs, group breakdown, independent second
   result, training, forwarding or new use are authorized.

**Unresolved** is an answer on schedule. **No delivery** is a different
event. Missing authority, uncertain withdrawal order or a compromised
lottery must pause the use. An observer who can see such a pause may learn
something. The numerical privacy calculation excludes this event. If even
an independently authorized message when no one contributes is unacceptable,
reject this design. Do not quietly introduce an observable turnout check.

### The cost of leaving room for missing views

Take 800 invitations when 540 of the 1,000 members favour the estimate.
If all replies can be included, the lottery selects 432 yes supporters
on average. With a 95% independent chance of inclusion, the expected
authorized yes count falls to 410.4. The cutoff stays at 421. The chance
of a message favouring yes falls from **93.90% to 11.59%**.

This is a limitation of this candidate. Do not turn high inclusion into a
consent target. At 40% inclusion the rule almost always leaves this close
question open. A service that must provide a firm recommendation in every
case should decline this assignment. A separately authorized study limited
to the views of its contributors could answer a different question.

## Calculated results

All rows are invented internal comparisons, including the counts and costs.
The first table assumes no verified draw. The later tables test separate
invitation plans. None of these tables would be a buyer output.

The cutoff table shows the chance that one specified side reaches the
cutoff at an exact population tie and full inclusion, including when the
other side reaches it too. The next column tries one lower cutoff. The
“either claim” column counts only runs that actually name a side. The
reserve uses [Study 04's example costs](../../scripts/scale-funding.mjs) and
covers every invitee completing the study. It is a funding requirement,
with no money secured.

The comparison at 54% gives every invitee the same independent chance
of finishing with current permission. The last table changes the true
majority, the selection method or the missing replies. The two rows with
216 yes and 184 no hold the included counts fixed and vary only the
original plan. The final row deliberately violates the lottery rule.

<!-- representation-results:start -->
### What do the included replies establish?

| Coverage | Yes / no | Included yes share | Weighted yes share | Possible yes totals | Two compatible totals |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unequal coverage | 162 / 178 | 47.65% | 54.00% | 162 to 822 | 540 or 460 |
| Balanced coverage | 216 / 184 | 54.00% | 54.00% | 216 to 816 | 540 or 460 |

### Where is the cutoff for each invitation plan?

| Invited | Cutoff | One side at cutoff | At one less | Either claim at a tie, full inclusion | Reserve (CAD) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 400 | 224 | 0.4219% | 0.5702% | 0.8439% | 2000 |
| 800 | 421 | 0.4218% | 0.5850% | 0.8436% | 3000 |
| 1000 | 514 | 0.4576% | 0.6472% | 0.9111% | 3500 |

### How often does the evidence favour yes when 54% support the estimate?

| Invited | 40% inclusion | 80% inclusion | 95% inclusion | 100% inclusion | Unresolved at 100% inclusion |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 400 | <0.01% | <0.01% | 2.10% | 19.23% | 80.77% |
| 800 | <0.01% | <0.01% | 11.59% | 93.90% | 6.10% |
| 1000 | <0.01% | <0.01% | 47.47% | >99.99% | <0.01% |

### What happens when assumptions change?

| Case | Favours yes | Favours no | Unresolved |
| --- | ---: | ---: | ---: |
| 46% yes, 800 invited, all included | <0.0001% | 93.9035% | 6.0965% |
| 65% yes, 800 invited, 80% inclusion | 34.2852% | <0.0001% | 65.7148% |
| 216 yes and 184 no from 400 invited | 3.6612% | <0.0001% | 96.3388% |
| 216 yes and 184 no from 1000 invited | <0.0001% | <0.0001% | >99.9999% |
| 54% yes, 400 invited, only no included | <0.0001% | 0.0020% | 99.9980% |
| 400 invited, no contributions | <0.0001% | <0.0001% | >99.9999% |
| Invalid selection, 46% yes, 300 yes and 100 no chosen | >99.9999% | <0.0001% | <0.0001% |
<!-- representation-results:end -->

### Why a low error rate can still mislead a buyer

The illustrative goal is **at most one false majority claim per 100
scheduled studies on average**, counting every unresolved run in the
denominator. It supplies no 99% guarantee for the message someone sees.

- At a real tie, every message that picks a side is wrong. With 800
  invitations and full inclusion, this happens in about 0.84% of runs.
- Even with a genuine 54% yes majority, suppose only opponents allow
  use. At 400 invitations the rule says no about 0.002% of the time.
  A yes message has probability about 1.13 × 10^−34. Almost every
  directional message in this case would be wrong. A marketplace that
  retains only decisive findings would conceal the overwhelming number
  of unresolved studies.
- A handpicked set of 300 yes and 100 no among 400 invitees can produce
  a near-certain yes message even when 540 of the 1,000 members say no.
  The privacy adjustment cannot repair a manipulated selection process.

**Stop if the customer wants a guaranteed majority, proof of turnout or
a reliability promise conditional on getting an answer.** Never retry a
study to filter out unresolved results. A public summary, another buyer
or an AI agent choosing among many studies requires a new review of both
statistical selection and combined disclosure.

## Why the proposed limits hold in the model

### Limiting a false claim despite selective refusal

Let *K* be the number who favour yes among the 1,000 and *n* the invitation
count. The number *X* of invited yes supporters has probability

```text
P(X = x) = choose(K, x) × choose(1000 − K, n − x) / choose(1000, n)
```

This counts equally likely sets of invitees drawn without replacement.
Assume fixed, truthful, binary answers. Authorized yes replies can never
exceed X, even if everyone decides whether to participate or grant
permission based on their view. Compare both counts using the same
independent noise Z. If the smaller count reaches a cutoff, X + Z also
reaches it. This bounds one side crossing, including double crossings.

For any *K* at most 500, that crossing is most likely at 500. To see why,
hold the draw fixed and change one eligible no to a yes. The invited yes
count can only rise or stay the same. Apply the same argument to no.
The candidate chooses the smallest integer cutoff *h* for which
P(X + Z ≥ h) at K = 500 is at most 0.005. A false label requires a false
side to cross its cutoff. Adding the two upper limits gives at most 0.01
per planned study, including a tie where either direction is false.

The bound allows arbitrary omissions of truthful replies before the
adjustment. It does not cover changed or fabricated answers, a biased
roster, adaptive invitations, choosing an outcome after seeing the noise
or selective reporting. A single label can get more likely if opposite
replies disappear. The single-side crossing bound still applies.

### Limiting what one shared message reveals

One fixed place can contribute (1, 0), (0, 1) or (0, 0) to the two
authorized counts. All other places and the plan stay fixed. For each
count use independent integer noise with probability at *z* equal to
(1 − q) × q^|z| / (1 + q), with q = 1/√2. Shifting a count one step can
multiply the probability of an adjusted value by at most √2 in either
direction. A change from yes to no moves both counts one step, so the
factor for their joint output is at most 2. Summing over all outputs
that give the same message preserves the bound.

This is the same ideal single-message privacy limit as [Study 04](population-scale.md),
equivalent here to pure differential privacy with ε = ln(2). Inclusion
or removal alone has the tighter √2 limit. The test checks all three
messages in both directions for **2,703,300** one-place changes across
the three plans. Even with zero included replies a directional message
has positive probability. Neither an exact count nor a proof that a
minimum number contributed can be attached under this calculation.

**This does not establish anonymity.** It assumes the roster, selection
and schedule stay fixed when one contribution changes. It says nothing
about who learns membership, invitation, contact, withdrawal or payment
outside the message. There is no live sampler, identity service, release
control or privacy guarantee for a deployment.

## What a privacy review must still establish

| Boundary | Required evidence before considering real use | Stop condition |
| --- | --- | --- |
| Eligibility and invitations | An independent review can check the frozen list, equal selection chances, accessibility and one place per member without publishing invitees. | Duplicate places, excluded members, sponsor-chosen invitations or replacing refusals. |
| Answers and permission | The tally can check one applicable place and current purpose-specific approval without receiving identity or group labels. A trusted ordering resolves withdrawals. | Unknown scope, expired authority, reused credentials, a link to a member's answer or uncertainty about which event came first. |
| Compensation | Secure the reserve before contact. Every completion earns the same fee, including when permission is declined or a message is withheld. Demonstrate dispute resolution and separation of payment records. | The payer can reconstruct a vote or commercial choice, or a fee depends on a message. |
| Review and handoff | Reviewers can challenge coverage, uncertainty, dissent and barriers using restricted evidence. The buyer and AI see one shared message. Review all prior releases and failures together. | Exact turnout, group reports, a fresh draw, repeated attempts, a revealing pause or logs that connect otherwise separate records. |

As a concrete test, suppose invitation, response and payment systems all
copy the same receipt number. A combined export can connect a name to an
answer even if no individual screen shows both. Removing names from the
planner's message would leave this link intact. Check timing and shared
administrators as well as explicit identifiers. See the [observer review](privacy-boundaries.md).
A group-free calculation does not excuse ignoring barriers or minority
concerns. A separately governed accessibility review should allow members
to challenge exclusion without revealing an answer or explaining a refusal.

Approval starts off for every new purpose. Never reuse earlier answers,
permissions or sample lists. A withdrawal received before handoff excludes
the contribution. Later withdrawal stops future optional use, with no
promise to recall copies. Commercial choices leave ordinary civic rights
and earned fees unchanged.

## Reproduce and review

```sh
node scripts/simulate-representation.mjs
node scripts/simulate-representation.mjs --json
node scripts/simulate-representation.mjs --html > representation.html
node --test scripts/simulate-representation.test.mjs scripts/representation-*.test.mjs
node scripts/check-protocol-research.mjs
```

The [bounds](../../scripts/representation-bounds.mjs) and [lottery model](../../scripts/representation-model.mjs)
use invented inputs only. The model counts invitation sets with integer
arithmetic before dividing, then sums probabilities in floating point.
At fixed X it averages each noise tail over the possible included counts
on that side. For the usefulness examples, each invitation independently
contributes at the stated rate. The two adjusted counts are independent
conditional on X in those examples. The [tests](../../scripts/representation-model.test.mjs)
compare independent reference calculations and check tiny tails directly.
Values may round to 0 or 1. No Monte Carlo draws or seed are needed.

**Review record.** Study 05, revision 1, follows Study 04 at
`e48d0939d0cdc7aca391937634c8598fb2cf7e03`. Responsible community
body unassigned. Reject treating demographic balance as sufficient
evidence of a mandate. Keep the lottery as a research candidate only.
[DEC-03 through DEC-08](../protocol-foundation/decisions.md) remain open.
The evidence bears on PUR-01, MTH-01, AUT-01, PRV-01/02, USE-01/02 and
ECO-01/02 under the [draft constitution](../protocol-foundation/constitution.md).
No change to voting, delegation, accounting or any readiness status follows.

Before recruitment, settle retention, accessible challenges and appeals,
have members assess the cost of unresolved questions and false claims,
and [test comprehension](review.md). In particular, ask whether a reader
would confuse an error rate over all studies with trust in one result.
No member review, external audit or ratification has occurred.

Method references include [Statistics Canada on nonresponse](https://www.statcan.gc.ca/en/statistical-programs/document/5311_D4_V1),
[the hypergeometric distribution](https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html),
[OpenDP on integer noise](https://docs.opendp.org/en/stable/api/user-guide/measurements/additive-noise-mechanisms.html)
and [NIST SP 800-226](https://csrc.nist.gov/pubs/sp/800/226/final).
The examples, cutoffs, error targets and commercial terms are illustrative.
