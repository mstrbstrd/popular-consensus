# What could someone learn from the bus report?

In the [fictional member notice](member-notice.md), Maple Co-op has 100
eligible members and 20 volunteers who answered a bus survey.
North Transit wants one report for route planning. Route Helper,
its AI assistant, would get the same report. Assume the 20 responses are
fixed and the buyer needs permission from every contributor.

**Receiving the report reveals a fact about consent.** If the buyer already
knows that someone contributed, successful delivery tells the buyer that
person opted in. A generic refusal cannot hide what a success means. If
Maple promises to keep that choice secret from the buyer, this design fails
under that assumption. Stop the release and revisit the design with members.

This is a proposed review for [PRV-01, PRV-02, USE-01 and USE-02](../protocol-foundation/constitution.md).
The simulation assumes a trusted operator. The [draft schemas](../../packages/shared/src/foundation.ts)
describe intent. Neither establishes that an operator, reader or service
provider actually respects these boundaries.

## Who sees what?

For each row, ask separately whether someone can learn membership, participation,
an answer, a commercial choice or a payment. Include facts already known outside
the study. These are proposed limits to verify before using real data.

| Observer | What their task needs | Remaining exposure to examine |
| --- | --- | --- |
| Membership issuer | Roster and eligibility | Issuance records may suggest interest. Avoid sending the roster to the buyer. |
| Member and device | Their own answer, choice, dates and private confirmation | A shared device, notifications or someone watching can expose a choice before submission. |
| Consent service | Applicable permission, scope, version and withdrawal history | A consent record can identify someone. Keep it separate from answers and buyer receipts. |
| Collector and tally operator | Evidence of eligibility and inputs needed for the approved calculation | A trusted operator may see sensitive inputs. Record precisely which operators can read them or connect them to an identity. |
| Community and privacy reviewers | Proposed use, audience, disclosure history and restricted evidence of coverage | A detailed refusal reason could identify a dissenter. Separate conflict review from sponsor influence. |
| North Transit and Route Helper | The same reviewed finding, context and limitations | Copies, transcripts and downstream tools can persist or reach new audiences. |
| Payment service | Evidence of an earned amount and the destination needed to settle it | Payment can reveal participation. No answer, commercial choice or shared response identifier belongs in the payment record. |
| Support, hosting and recovery staff | Minimum operational status and restricted incident records | Request metadata, traces, caches, exports and restored copies can reveal facts missing from a report. |
| Public or unrelated customer | Only information separately approved for public disclosure | Even a study name, status or correction could expose a private group. |

Repeat the review with combined access. An issuer and collector may share
administrators. A payer may also operate analytics. A buyer may control
several agents. Map actual ownership, subcontractors and backup access.
If combined access breaks a promise, separate those duties or stop the
affected operation. Hiding answers alone does not establish that participation
is hidden.

## When should the service stop?

1. **Before collection**, disclose the exact study, purposes, readers, expiry,
   retention, withdrawal route and limits on recall. Keep optional permission
   off until the member actively agrees. A refusal must leave ordinary civic
   access and earned compensation intact. Resolve missing retention or
   appeal terms before recruitment.
2. **Before any optional processing**, verify that all 20 contributors have
   current permission for that use, that Maple authorized it and that a
   privacy review covers it. Verify the evidence behind each reference.
   A missing, expired, disputed or mismatched record blocks that use.
   Never silently change the group to make the report available.
3. **Before delivery**, check the actual output against the approved version
   and prior disclosures. Verify the requester independently of the request.
   Route Helper needs its own delegation from North Transit, limited to the
   same report, purpose and time window. It loses access if either its
   delegation or the buyer's authority ends.
   A new provider, training use, forwarding destination or advertising purpose
   requires a separate decision. Funding grants no additional access.
4. **At each handoff**, order withdrawal and delivery against current authority.
   Include queued work, retries and cached reads. Withdrawal first blocks
   delivery. Delivery first leaves an earlier copy outside the operator's
   control. Stop further deliveries after withdrawal, including repeat reads
   of the same report. If order or delivery is uncertain, pause and treat
   disclosure as possible until resolved.
5. **After delivery**, prohibit onward sharing and training under the proposed
   terms. Check recipient practices, tool destinations, retention settings and
   deletion evidence. A request to erase a copy does not prove every copy
   disappeared. Preserve a safe route to report misuse.

## Review all releases together

Keep a restricted record of the population, purpose, approved report version,
recipient scope and prior disclosure decisions. Review overlapping populations
across buyers, studies, corrections, exports and agents, including any civic
publication. A new account cannot reset this history. If overlap is unknown
or the record cannot be trusted, withhold further releases. Restrict the
record itself so it cannot become a directory of respondents.

A figure about 20 volunteers describes those respondents. It cannot establish
what all 100 members want. A group size of 20 supplies no general assurance of
privacy. Evaluate subgroup requests, complementary totals, unusual answers,
free text, outside knowledge and previously released versions together.
No additional breakdown, fresh calculation or replacement sample is authorized
in this exercise.

Evaluate what observers learn from refusal as well. A rule that withholds
only unanimous results would disclose unanimity. A previously available report
going offline may prompt speculation about withdrawal. Keep sensitive reasons
out of buyer responses and public logs. Compare response content, timing,
size, notifications and history across refusal cases. If the distinction
itself is unsafe, changing the message is insufficient.

## Evidence required beyond the model

| Exercise with synthetic records | Stop condition |
| --- | --- |
| Trace each role through collection, processing, analytics, support, payment and export. Compare separate and combined views. | A protected fact leaves its permitted audience, or a payment can be linked to a choice. |
| Repeat a withdrawal around delivery across workers, caches and retries. Inspect every outbound destination, including AI tools. | A new disclosure occurs after withdrawal, or the team cannot account for an outbound copy. |
| Assign each data class an owner, purpose, permitted readers, deletion deadline and backup expiry. Restore an older backup in isolation. | Old grants revive, withdrawals or release history disappear, or data due for deletion becomes available. |
| Rehearse a disputed withdrawal and a missed payment during an outage. | A member must reveal an answer to appeal, loses an earned fee or has no independent remedy. |

During recovery, keep readers disconnected until the latest permissions,
withdrawals, release history and deletion decisions have been reconciled.
Preserve only the restricted evidence needed to investigate. Provide a
private case receipt and a safe notice to affected people. Record who can
pause disclosure, resolve a dispute and authorize reopening. If no independent
reviewer is available, keep release paused and preserve earned claims.

These are outstanding checks under [DEC-06 and DEC-08](../protocol-foundation/decisions.md).
Use the [review record](review.md) to document failures, unresolved assumptions
and decisions that require community agreement. Relevant guidance includes
the [Canadian privacy commissioners' consent guidelines](https://www.priv.gc.ca/en/privacy-topics/collecting-personal-information/consent/gl_omc_201805/)
and [NIST's review of disclosure risks across the data life cycle](https://csrc.nist.gov/pubs/sp/800/188/final).
