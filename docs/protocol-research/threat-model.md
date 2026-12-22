# Who could be harmed, and what would stop the study?

Consider a fictional co-op asking whether to extend Saturday hours. Its board
promises to respond. A member can disagree, abstain, decline commercial use or
challenge the wording. A sponsor can fund the work. None of those actions gives
the sponsor a right to learn who answered.

This is a design review for the [draft constitution](../protocol-foundation/constitution.md).
The examples use invented people, clocks, communities and balances. The
[local demo](../mvp-invariants.md) still trusts its coordinator and local accounts.
No exercise here establishes production privacy, binding authority or permission
to run a live study.

## Start with the promises to members

Write down the exact audience for each fact before choosing a mechanism.

- **Choice.** Can someone learn my answer, link two of my answers or demand
  proof of how I answered?
- **Participation.** Can someone learn that I belong, responded, abstained,
  challenged a question or received money? A payment provider might know I was
  paid even if it never learns my answer.
- **Integrity.** Which question did I answer, under which rules? Who could
  omit my response, change the finding or misstate whom it represents?
- **Availability.** If a service fails, can I still respond, appeal, obtain
  earned compensation or take my community's permitted records elsewhere?

For this exercise the board can see only a reviewed finding, its limits and
its public history. The study organizer knows the eligible roster. Treat
whether anyone else can see participation as an open decision. If revealing
participation could endanger someone, a design that hides only choices is
unsuitable. A compromised device or coercion in the room can expose a choice
before submission. A successful tally cannot establish safety in either case.

## Trace the boundaries

| Handoff | Permitted purpose in this exercise | Evidence to examine |
| --- | --- | --- |
| Members to curators | Approve specific duties for a fixed term, with a separate appeal route | Grant, scope, expiry, conflict ruling and revocation order |
| Issuer to participation service | Establish eligibility for this round without passing an identity dossier or reusable secret | Synthetic issuance, recovery and duplicate handling records |
| Member to collection and tally | Count one eligible response under frozen wording and rules | Checks on admission, missing inputs and calculation, recorded separately |
| Community to reader | Deliver the approved version with sponsor, dates, limitations, dissent and correction history | Same permitted finding across interfaces, including an AI reader |
| Contributor to payment service | Settle an earned entitlement independently of the choice | Separate journal and settlement references with no answer link |
| Operators to successor | Reconstruct authorized history and disclose remaining dependencies | Export inventory, fresh replay and restrictions on private transfers |

One organization can perform several roles. Group these roles together,
including subcontractors with shared administrators, hosting, logs or recovery
access. Record who can change code, read backups, halt work
or override policy. Two servers under one owner count as one operator.

## Failure exercises

Start each case with a valid run. Vary one condition, then repeat with the
named parties acting together. Outcomes below are requirements to test.
Where evidence is missing, leave the affected claim open.

### Delegation and agenda control · AUT-01, GOV-01, CIV-01

A sponsor, a moderator and a juror share a financial interest. A delegate
can accept questions in one co-op until Friday. Compare an independent ruling
with a conflicted one. Include a member unable to afford a challenge. Record
who can still submit, appeal and remove the delegate. A valid appointment
alone cannot establish impartiality.

Require a recorded conflict decision, an accessible alternative and an
independent appeal. Reject any attempt by the delegate to extend their own term.
If revocation takes effect first, a pending acceptance has no effect. If
acceptance takes effect first, retain its history. Once revoked, the grant
cannot authorize a new action.
If nobody independent remains, pause the contested decision and report the
delay. Keep private complainant details out of public reasons.

### Enrollment and collection · AUT-01, PRV-01, PRV-02

Compare valid recovery with a participant and issuer obtaining two eligible
places for the same person. Check the invented roster against admitted places.
An issuer controlling the only roster may defeat a uniqueness claim even if
each credential is accepted once. Suspend that claim until independently
resolved. Preserve a route to contest mistaken exclusion.

Combine what an operator running both enrollment and collection can see.
Repeat the exercise with a compromised client. Document any exposed identity,
timing or choice. Stop collection if the promised separation fails. Do not
require someone to reveal their choice to recover access.

### Time, ordering and calculation · TIM-01, REC-01, PRV-02

A relay delays a submission near closing. A shared ordering service becomes
unavailable, or two indexers disagree about which event took effect first.
Compare the declared time rule with both histories and an independent
checkpoint. A second relay using the same ordering service may still leave
everyone unable to submit. Hold off on declaring a final result. Keep the
original deadline and evidence for appeal.

Separately model absent or cooperating tally guardians and a mistaken counter.
Compare against the known synthetic total. Record the minimum independent
operators assumed for confidentiality, correct calculation and progress,
separately. If the design leaves these unknown, say so. Withhold an unsupported
result even if doing so delays the board. Never quietly switch to a less
private counting method.

### Reports and reuse · PUR-01, MTH-01, PRV-01, USE-01, USE-02

The sponsor and two report customers request a neighborhood breakdown through
different assistants. Review the full history of overlapping reports for the
underlying population, including counts, timing and withholding messages.
A rule that hides only unanimous results can itself disclose unanimity.
For this exercise serve one fixed approved finding to authorized readers.
Treat new breakdowns as new proposals. Pause release if even the public
status could expose a protected fact.

Check individual permission, community approval and release policy separately
for each optional commercial use. After withdrawal, prevent future use within its scope.
Disclose where prior copies are beyond recall. Compare the published sentence
against the actual responding population. A voluntary sample cannot establish
a mandate for the entire co-op. Preserve minority concerns without identifying
the people who raised them. Record a correction if a reader misquotes the
finding. The protocol cannot control every downstream publication.

### Funding, access and disputes · ECO-01, ECO-02, ECO-03

A sponsor dislikes the finding and the payment provider goes offline. Run the
same work with opposite choices, a withheld report and a repeated settlement
request. Compare earned amounts, outstanding liabilities and paid balances per
asset. Require funding before soliciting paid work. Preserve earned claims and
an appeal route during interruption. Reconcile before retrying uncertain
payments. Record adjustments separately.

Measure review costs, waiting time, data usage and who drops out under a slow
connection or high fee. A balanced journal alone says nothing about exclusion.
If the provider and collector share records, reassess participation privacy
before promising anonymous compensation.

### Storage, software updates and exit · EXT-01, PUB-01, REC-01

Remove the founder, main domain and primary storage from a rehearsal. Assume
release maintainers and a storage provider can supply an outdated copy.
A separate operator should compare versions with independently retained
evidence, reconstruct permitted history and report missing functions. A
consistent old copy alone cannot establish freshness. Suspend new decisions
when the current rules or history are uncertain.

Keep the original version and trust labels on imports. Inspect the successor's
inventory for private profiles, consents, memberships and debts. Each needs
its own authority or settlement process. Record who can still answer appeals
and honor outstanding payments when a community leaves.

## Evidence and recovery

For each [scenario](scenarios.json), retain the synthetic inputs, policy
version, event order, expected and observed outcomes, remaining assumptions,
and smallest reproducible failure. Record each observer's view before and
after combining roles. Check errors, analytics, queues, logs, exports, support
records and restored backups as well as the member screen. Verify retention
limits after restoration, including withdrawals and earlier release decisions.

Publish only reviewed, nonidentifying evidence. Keep restricted review material
separate with named access roles, purpose and deletion date. Never include
real credentials, ballots, contact details or payment records in fixtures,
issue reports or AI prompts.

For a failed promise, identify the affected operation, pause it, preserve
minimal evidence and route the finding to an independent reviewer. Plan a safe
notice and remedy for affected people. A correction can repair a record while
an earlier disclosure may be irreversible. Reopen only under recorded authority
after reproducing the failure, checking the repair and documenting remaining
risk. Record unresolved dissent.

Before any pilot, community members must decide who grants and removes powers,
which facts may be disclosed, who pays for interruption and appeals, and who
can pause and restart work. Use the [decision register](../protocol-foundation/decisions.md)
to document alternatives, conflicts, expiry and review. A simulation score
cannot authorize those choices.
