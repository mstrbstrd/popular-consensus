# Can a buyer learn who said yes to commercial use?

**Study 02 · fictional data · research only · no release authorized**

A buyer knows that Lee answered Maple Co-op's bus survey. The buyer also
knows that every contributor must agree before it can receive a report.
**Receiving the report tells the buyer that Lee agreed.** It never had to
ask for Lee's name or see an individual answer.

This conflicts with a promise to keep that permission secret. We would stop
this release wherever the promise applies. Even if permission can be disclosed,
the finding itself needs a separate privacy review. No candidate in this study
qualifies for real use.

Read the [member explanation and seven questions](member-notice.md) first.
The [observer and recovery review](privacy-boundaries.md) describes the wider
system that would have to protect these choices.

## What was tested

Maple invites 100 eligible members. Twenty volunteers answer “Would you use a
later Saturday bus?” during 1–7 June 2027. North Transit requests a single
advisory report for route planning. Its named AI assistant, Route Helper, may
read the same approved report under a separate delegation. Its access is
bounded by the buyer's authority. The other 80 members' views remain unknown.

This study focuses on [USE-01, USE-02 and PRV-01](../protocol-foundation/constitution.md).
It also exercises limited examples for AUT-01, PRV-02, TIM-01, MTH-01, ECO-01
and ECO-02. The model assumes all 20 have completed the civic activity and
earned two fictional credits each. No answers, identities, money or consent
are collected. Civic access and credit amounts are stipulated controls.
They cannot demonstrate fair settlement or eligibility in the application.

**Working rule for this experiment.** The fixed report includes all 20.
An individual refusal blocks this specific optional use. It cannot cancel
an ordinary civic action, take away a fee, or trigger a new calculation on a
smaller group. Unanimity here concerns permission from people whose contributions
would be used. It concerns neither agreement about the bus nor the vote required
for the co-op's own approval. The protocol has not ratified this rule.

### Conditions checked at delivery

1. Commercial use must be explicitly enabled. Each of the 20 contributors
   must have exactly one matching affirmative permission. Silence, a duplicate,
   a substitute, an outdated version or a missing record cannot supply it.
2. Maple and the privacy reviewer must separately approve the same terms.
   Those terms fix the community, study, cohort, question version, notice,
   purpose, audience, report format, privacy assumption and time window.
   The example excludes training and onward sharing.
3. The approved recipient must still have authority. The AI also needs its
   own valid delegation. The body can request only the named report and
   purpose. A name supplied in the body cannot make someone a reader.
4. The agreed clock must be at or after 8 June 2027 00:00 UTC and strictly
   before 1 July 2027 00:00 UTC. A queued request grants nothing. Recheck
   every handoff, including a retry or repeat download.
5. The service must have a consistent history of this report. It can record
   the first approved version once and serve identical copies. A conflicting
   version, unknown history, extra filter or request for a fresh calculation
   blocks release. A withdrawal recorded before handoff always wins.

The positive control **deliberately permits observable permission** with
synthetic inputs. The comparison requiring private permission withholds
the report by design because this candidate cannot meet that promise. With
no fixture configured, access is closed. The less restrictive setting is
never selected as a fallback.

## Results

The first table counts successful reads out of attempted reads. Keep 19
members opted in, vary the remaining member and move that position through
all 20 seats. Independently vary collective approval and privacy review.
For each combination, test two readers one millisecond before opening, at
opening, one millisecond before expiry and at expiry. Every trial starts
fresh. All-yes controls repeat by design.

<!-- consent-results:start -->
| Individual | Community | Review | Observable permission | Private permission |
| --- | --- | --- | ---: | ---: |
| No | No | No | 0/160 | 0/160 |
| No | No | Yes | 0/160 | 0/160 |
| No | Yes | No | 0/160 | 0/160 |
| No | Yes | Yes | 0/160 | 0/160 |
| Yes | No | No | 0/160 | 0/160 |
| Yes | No | Yes | 0/160 | 0/160 |
| Yes | Yes | No | 0/160 | 0/160 |
| Yes | Yes | Yes | 80/160 | 0/160 |

| Permission assumption | Different responses when one person changes permission |
| --- | ---: |
| Observable | 40/40 |
| Private | 0/40 |

| First event | First requests delivered | Later requests delivered |
| --- | ---: | ---: |
| Withdrawal | 0/80 | 0/80 |
| Delivery | 80/80 | 0/80 |

| Result rule | Different responses when one answer changes |
| --- | ---: |
| Exact count | 20/20 |
| Hide unanimous counts | 20/20 |
| Three bands | 2/20 |
| No result | 0/20 |

| Hypothetical disclosure | Cases revealing the departing person's answer |
| --- | ---: |
| Two exact counts | 40/40 |
| Two bands | 2/40 |
| Original band only | 0/40 |
<!-- consent-results:end -->

### How to read the counts

- **Permission checks.** Each row has 20 positions × 2 readers × 4 times.
  Each policy has 1,280 requests. Of 2,560 requests, 80 deliver a copy, all
  in the relaxed control at the two valid times with all approvals. Each
  single missing permission, decision or review is enough to block a read.
- **Visible permission.** At opening, change one person's permission alone
  and compare both reader responses. In the relaxed model all 40 comparisons
  differ. The private setting produces identical responses by withholding
  everything. That costs all report utility. A single refusal in ordinary
  use cannot identify which check failed without additional information.
- **Withdrawal.** Try each member, each first reader and each later reader
  in both orders. Across 160 histories no later download succeeds. A first
  copy delivered before withdrawal survives. The model orders events even
  when the clock reads the same time. Uncertain order in a real system is
  grounds to pause, not evidence of which event came first.
- **Answers.** A separate calculation holds 19 binary replies fixed and
  changes the last one. There are 20 possible counts of yes among the other
  19 people. The table counts how many of those counts produce different
  outputs. These are counterexamples, not probabilities or privacy scores.

### Why we don't replace the report after withdrawal

Imagine a different rule that lets a buyer see a new count after Lee leaves.
The buyer knows Lee is the only person removed and everyone else's answers
are unchanged. With 13 yes replies in the original and 12 in the revision,
Lee's choice is clear. If both totals were 13, the opposite choice is clear.
The buyer needs no knowledge of the other individual answers.

The last table checks 20 possible totals among those remaining, each paired
with both possible answers from Lee. For each visible output we ask whether
the opposite choice could have produced the same observation. Two exact
counts settle the question in every case. Two bands with the same cut points
settle it when the total falls from 9 to 8 or 12 to 11. The original band
alone is compatible with either answer in every case **under this narrower
assumption about what the buyer knows**. Losing access can still disclose a
change in permission. The hypothetical second report is never issued by the
delivery model.

### Why reducing precision isn't enough

The banded example reports 0 to 8, 9 to 11, or 12 to 20 yes replies. If a
reader knows that 11 other volunteers answered yes, the last answer moves
the total from 11 to 12 or leaves it at 11. The band identifies that last
answer. The same happens with eight other yes replies. Conversely, seeing
the same band in two cases proves nothing about other possibilities.

Hiding only unanimous counts also fails this comparison. With 19 known yes
replies, a withheld result and a count of 19 mean different things. Even a
person who knows only their own answer can infer the entire group's choice
if they know that only unanimous results are withheld. This finding depends
on the rule being known and on there being no other reason for withholding.

The delivery fixture uses one prewritten report with an invented total of
13, sponsor, dates, voluntary method, denominator, limits and a concern about
fares. The separate calculation does not vary the text, measure timing or
account for prior releases. Minority comments and free text need their own
review. A count threshold, a broad band or a generic error cannot by itself
justify a claim of privacy.

## How to reproduce the study

Run these commands at the repository root. The code uses built-in Node modules.

```sh
node scripts/simulate-consent.mjs
node scripts/simulate-consent.mjs --json
node --test scripts/simulate-consent.test.mjs
node scripts/check-protocol-research.mjs
```

The [model](../../scripts/consent-model.mjs) defines the fictional permissions
and one approved report. The [experiments](../../scripts/simulate-consent.mjs)
enumerate the cases. The [tests](../../scripts/simulate-consent.test.mjs)
also check changed and missing evidence fields, incorrect purposes, AI authority
loss, stale checkpoints, report substitution, duplicate permissions, private
input markers and retries. JSON output is restricted to synthetic study metrics.
For an independent check, derive the expected counts from the schedules before
comparing them with the generated tables.

## Where the evidence stops

- **State and identity.** This is a single in-memory authority. Names, the
  roster, the clock, the scope, the report, delegation and evidence issuers
  are trusted fixtures. A matching record tests the proposed rule. It cannot
  authenticate a person, prove their understanding or verify a computation.
  The [foundation schemas](../../packages/shared/src/foundation.ts) remain
  unchanged. References in an aggregate-use request would still need to
  resolve to verified, current evidence.
- **Recovery.** During a simulated outage all deliveries stop. An older
  checkpoint cannot reopen a study when compared with the retained authority.
  The harness can still record a withdrawal. This assumes that authority
  survived and can establish freshness. Starting a fresh fixture creates
  a separate world. Nothing here provides durable recovery or controls
  simultaneous workers, stale replicas, logs, caches or external copies.
- **Disclosure.** The model checks one assumed complete history for one
  fixed cohort. It cannot discover overlapping populations across separately
  created studies. The reader sees one generic refusal body. Network timing,
  inference across releases, consent records, provider retention and payment
  correlation remain outside the experiment. It implements no cryptographic
  assurance, anonymity or differential privacy.
- **People.** No members have been recruited. No independent institutional
  review, community approval or real-world comprehension result is claimed.

## What people still have to decide

Keep [DEC-06 and DEC-08](../protocol-foundation/decisions.md) open. Decisions
on authority, time and compensation also depend on DEC-03, DEC-07 and DEC-10.
An implementation team cannot silently weaken any of these promises.

1. **Which facts must stay private from each reader?** Decide separately
   for membership, participation, answers, permission and payment. A buyer
   who knows the contributors is a concrete reason to reject this release
   when consent itself is sensitive.
2. **What is the least revealing useful answer?** Compare declining the
   request with a separately recruited, voluntary research panel under new
   terms. Do not derive that panel by repeatedly removing dissenters. Its
   findings would describe a different population and would still need an
   independent disclosure review.
3. **What happens after withdrawal?** The trial treats each new download
   as a new use. Agree on the effective time, disputes, earlier copies,
   recipient obligations, expiry and deletion deadlines before real use.
4. **What evidence would change the decision?** Require a reviewed threat
   model for the actual audience, a complete disclosure history, verified
   authority and recovery, safe participant notice and an independent
   reproduction. Preserve failed examples under the [review process](review.md).

For design context see the [Canadian privacy commissioners' consent guidance](https://www.priv.gc.ca/en/privacy-topics/collecting-personal-information/consent/gl_omc_201805/),
[NIST SP 800-188 on disclosure review](https://csrc.nist.gov/pubs/sp/800/188/final)
and [NIST SP 800-226 on evaluating differential privacy guarantees](https://csrc.nist.gov/pubs/sp/800/226/final).
These sources do not prescribe the fictional thresholds or authorize a deployment.
