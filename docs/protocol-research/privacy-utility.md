# How useful can a private recommendation be?

**Study 03 · Maple Co-op · synthetic calculations only · no release authorized**

Should North Transit spend time pricing a later Saturday bus? Suppose the
co-op would request a cost estimate if at least 12 people separately authorize
a yes reply. It can give planners useful advice without sending a vote total.
The hardest case is the difference between 11 and 12.

**At that boundary, requiring a firm answer costs accuracy.** If changing one
person's contribution can at most double the probability of each possible
recommendation, at least one of the two counts must get the wrong answer
at least one-third of the time. A third label can reduce wrong calls, but it
also leaves decisions open. This is an illustration for deliberation.
No setting here is approved for real members.

Start with the [member worksheet](bus-decision.md). The [earlier bus study](privacy-consent.md)
explains why simply requiring unanimous permission for a fixed report can
expose individual consent.

## A different question for a new study

This proposal starts with fresh recruitment and new permission. Never reuse
an earlier civic answer, change a frozen roster or treat the new study as a
way to get around a refusal. The public budget covers 20 possible places.
The reader gets no names, response count or count of commercial permissions.

Each person has at most one place, with no replacement. Only an affirmative
response with active, purpose-specific permission at handoff may add one.
An empty place, an unapproved answer, a withdrawal or an authorized no adds
nothing. None of those states counts as a vote against the bus. We measure
expressed, permitted support for investigating a cost, not public opinion,
expected ridership or a percentage of those who participated.

**Important limitation.** A signal based only on affirmative contributions
cannot describe opposition. It must not be shown as a poll result, mandate
or measure of consensus. A full civic report would need separate review of
method, response rate, dissent, minority concerns and disclosures under
[MTH-01 and PUR-01](../protocol-foundation/constitution.md).

The hypothetical delivery is a single scheduled handoff of the same label to
North Transit and Route Helper, its authorized AI processor. No fresh draw,
subgroup, second download, model training or forwarding is authorized. A
withdrawal before handoff excludes the contribution. A later withdrawal
stops future use but cannot recall the earlier copy. Ordinary participation
and earned fees are unaffected.

Community authorization, privacy review, recipient authority, individual
permission for each included expression and trustworthy ordering remain
necessary. The calculations assume those checks work and the scheduled
handoff is independently permissible. They do not implement these checks.
If authority or withdrawal order is uncertain, pause the operation. That
pause can itself reveal information and falls outside the numerical bound.

## How to read the comparison

“Correct” means the advice matches the fictional threshold. A wrong call
below 12 spends effort on an estimate. A wrong call at 12 or above misses
a potential opportunity. An explicit “inconclusive” reaches the reader on
schedule. Sending no report is a separate baseline with no decision.

The **limit** is the largest factor by which the probability of any one
visible label can change when one person's contribution changes, in either
direction. Smaller factors give less information about one person. A 2×
limit permits an outcome to become twice as likely. It is neither a 50%
chance of identification nor a guarantee that someone stays anonymous.

The first two tables compare the five rules. The next two check what else
a reader might see. Values are theoretical probabilities or enumerated cases.
They are not estimates from human participants.

<!-- utility-results:start -->
| Rule at 11 or 12 | Correct | Wrong | Inconclusive | No report | Wrong among decisions |
| --- | ---: | ---: | ---: | ---: | ---: |
| No report | 0.00% | 0.00% | 0.00% | 100.00% | N/A |
| Exact cutoff | 100.00% | 0.00% | 0.00% | 0.00% | 0.00% |
| Binary, 2× | 66.67% | 33.33% | 0.00% | 0.00% | 33.33% |
| Binary, 4× | 80.00% | 20.00% | 0.00% | 0.00% | 20.00% |
| Allow inconclusive, 2× | 16.67% | 8.33% | 75.00% | 0.00% | 33.33% |

| Rule | One shared result | Two independent results | Wrong at 9 or 14 | Correct at 9 or 14 |
| --- | ---: | ---: | ---: | ---: |
| No report | 1× | 1× | 0.00% | 0.00% |
| Exact cutoff | Unbounded | Unbounded | 0.00% | 100.00% |
| Binary, 2× | 2× | 4× | 8.33% | 91.67% |
| Binary, 4× | 4× | 16× | 1.25% | 98.75% |
| Allow inconclusive, 2× | 2× | 4× | 2.08% | 66.67% |

| Fact varied | Extra buyer field | With extra field | Decision alone | Internal view |
| --- | --- | --- | --- | --- |
| Answer | Exact yes count | Different | Same | Different |
| Participation | Reply count | Different | Same | Different |
| Permission | Opt-in count | Different | Same | Different |
| Withdrawal | Revision number | Different | Same | Different |
| Payment | Credits settled | Different | Same | Different |

| Information the reader sees | Cases where A's answer follows |
| --- | ---: |
| All three together | 2/8 |
| B and C together | 0/8 |
| Both totals | 8/8 |
| Same full total twice | 2/8 |
<!-- utility-results:end -->

### The difference between being wrong and staying silent

At 11 or 12, the 2× binary rule is right two times in three. Its 4×
alternative is right four times in five, at the cost of a larger possible
change in the probability of a label. At 9 or 14 the same 2× rule is right
11 times in 12. Members should judge the near-boundary cases separately
from easy cases. We have no evidence of how often any total occurs.

The three-label rule keeps the 2× limit. At the cutoff, it gives a firm
answer in one case out of four. Its unconditional error is 1 in 12, but
**among the calls it actually makes, one in three is still wrong**. Sending
nothing avoids every wrong call while offering no guidance. No weighted
score chooses an option for the co-op.

A planner who treats every inconclusive result as a rejection changes the
question. At exactly 12 that practice would miss the estimate five times
in six. Decide what the third label means in practice before adopting it.

### Five facts that the report can hide while another record reveals them

The five paired examples in the third table assume a reader already knows
that 19 other places contain 12 authorized yes and seven authorized no replies.
Those 19 people have received 38 test credits. Vary the last place. The
exact decision remains “request an estimate” throughout each pair.

For example, changing a permitted no to a permitted yes leaves the
recommendation unchanged, but changes an attached count. A revision number
can reveal a withdrawal. If the sponsor knows all other settlements, a total
of payments can show that the last person was paid. The member, collector,
consent service or payer can distinguish its own relevant fact even where
the buyer sees the same label. The paired examples show why those records
need separate controls. They do not prove that the label always hides a fact.

### The sixth risk comes from combining reports

Consider three fictional members A, B and C whose group membership is known.
Enumerate all eight yes/no patterns. A total of one yes across all three
leaves A's answer open. A subtotal of zero across B and C alone tells us
nothing about A. Together those observations establish that A said yes.
Across all eight patterns, combining both totals resolves six cases that
neither observation resolved alone. Repeating the identical full total
adds none. The cases are not assigned probabilities.

For randomized advice, copying one label gives one observation. Two
independent computations on the same records can multiply the probability
ratios. For example, the two recipients together can reach 4× under a
2× rule and 16× under a 4× rule. The experiment does not permit a second
computation. Access to a copy still requires authority. These facts support
reviewing disclosure across recipients, overlapping populations, corrections
and time, including the content of prior civic publications.

## Why there is a limit

Let the two possible recommendations be “estimate” and “hold”. If the maximum
error at 11 and 12 is at most *e*, the probability of recommending the
estimate must be at least 1 − *e* at 12 and at most *e* at 11. A limit of
*R* therefore requires

```math
1-e \leq P(\text{estimate}\mid12) \leq R\,P(\text{estimate}\mid11) \leq R e,
\qquad e \geq \frac{1}{R+1}.
```

A demand for 90% correct at both counts would require at least 9× under
this definition. Changing the AI that reads the advice cannot improve the
bound while retaining the same inputs, two outputs and privacy condition.
The argument does not apply unchanged to a third label.

**Zero support matters too.** The 2× example still suggests an estimate
with probability 1/6,144 when nobody contributes a permitted yes. For 4×
it is 1/20,971,520. If the co-op requires that probability to be exactly
zero, a finite probability ratio forces zero at one supporter, then two,
and eventually every count. A positive label can never certify minimum
turnout under these assumptions. Refuse this design if such a certificate
is necessary.

### Reproduce the arithmetic

The experiment considers every count from 0 through 20. For the randomized
rules, imagine adding a two-sided geometric integer error with mass at *k*
proportional to *R* raised to the power −|*k*|. The binary rule recommends
an estimate at a perturbed total of 12 or more. The three-label rule uses
the same noise at 2×, recommends an estimate at 14 or higher, holds at 9
or lower, and explicitly answers “inconclusive” at 10 through 13.

For any cut *h*, the chance of crossing it from a true count *c* below
the cut is 1 / ((R + 1) × R^(h − 1 − c)). At or above the cut the chance
of falling below is 1 / ((R + 1) × R^(c − h)). The [model](../../scripts/utility-model.mjs)
uses integer weights with a common denominator. It never samples noise or
processes actual replies. [Tests](../../scripts/simulate-utility.test.mjs)
separately sum the point masses, check every adjacent count in both directions
and compare every joint output using integer products. The [observer trials](../../scripts/observer-trials.mjs)
enumerate the extra fields and overlapping reports.

```sh
node scripts/simulate-utility.mjs
node scripts/simulate-utility.mjs --json
node scripts/simulate-utility.mjs --html > one-more-rider.html
node --test scripts/simulate-utility.test.mjs scripts/observer-trials.test.mjs
node scripts/check-protocol-research.mjs
```

The HTML is an offline teaching aid. The JSON contains all 105 conditional
distributions. For this idealized label alone and one bounded contribution
per person, a finite limit *R* corresponds to pure differential privacy with
ε = ln(*R*). That statement excludes the surrounding workflow, the data
collector and every extra signal. A policy that delivers only when somebody
opts in, pays a fee, or passes a private turnout threshold can violate the
limit through availability alone. Network timing, caches, internal logs,
identity, collusion, coercion, payment handling and actual random sampling
are outside the calculation.

## Disposition and next evidence

Keep [DEC-06 and DEC-08](../protocol-foundation/decisions.md) open. No
constitutional rule or production privacy parameter has been adopted.
We recommend against using an exact cutoff or a fresh result per reader for
this purpose. Where the buyer must never infer any participation or permission
fact, withhold this study pending a separately reviewed design.

Before any live proposal, co-op members should decide which errors they can
tolerate, whether an inconclusive answer would actually remain open, and
who can halt or appeal a decision. Rehearse failures with the full observer
matrix, including payments, backups and interrupted handoffs. Require a
verified permission and release history across all readers, an independent
implementation review, and a [member comprehension study](review.md). No
external review or member decision has taken place.

Method references include [NIST SP 800-226](https://csrc.nist.gov/pubs/sp/800/226/final)
on privacy units, composition and side channels, and [OpenDP's notes on
integer noise](https://docs.opendp.org/en/stable/api/user-guide/measurements/additive-noise-mechanisms.html).
The bus question, threshold, limits and trade-offs are fictional study choices.
