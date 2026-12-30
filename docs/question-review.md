# Question review

A group can ask a person to review new questions before they appear in its
feed. Groups start with this setting off. A library might limit posts to
decisions about its services, while a picnic club welcomes playful polls.

## Try it locally

Open [the practice queue](http://127.0.0.1:3000/moderation?practice=1).
Choose **Suggest another group** for the ducks' library cards, select
**Picnic Club** and explain why it fits. Switch **Practice role** to
**Author**, then choose **Send for review**. Switch back to **Moderator**
and open **Picnic Club** to publish or decline. Choose **Owner** to change
the rule and manage reviewers. Reset restores the examples. Practice uses
this tab's session storage and sends no decisions to the server.

To try an appeal, decline the library question as **Moderator**. Choose
**Author**, open **Appeal this decision** and explain why it fits the rule.
Choose **Owner** to uphold the decline or reopen the draft for a new review.
To watch these actions go through the local API, open the
[live feed](http://127.0.0.1:3000/feed?live=1) and select **Start live feed**.

## Use it in your group

1. Sign in and choose **Question review** from [Questions](http://127.0.0.1:3000/feed).
   Owners can also open this from their account's communities.
2. Under **Group settings**, enable review and write a public rule. Authors
   see the rule when composing. Each queued draft retains the rule it was
   submitted under. Disabling review changes future submissions only.
3. Appoint or remove an active direct member as a question moderator. The
   appointment applies only in this group. It grants no power to open a poll,
   change governance or manage other moderators. Existing group owners and
   moderators can review, too. An author always needs another reviewer.
4. To decline or suggest a different group, select a reason and give the
   author a specific explanation. They can follow up in **My questions**.
   Authors can withdraw pending questions or decline a move by withdrawing.
   A withdrawal removes the draft from reviewers' lists.
5. Only public submissions in public groups can move. The author decides
   whether to send the draft to another active public group. The destination
   must have a reviewer other than that author. It receives a new submission
   under its own rule, even if its usual screening is off. Feedback from the
   first group stays behind. The new group must approve before posting.
6. An author may appeal a decline once, at no cost, in **My questions**.
   A different eligible reviewer must explain why the original decision
   stands or why the draft should return to the queue. The original reviewer
   and author cannot decide the appeal or approve the reopened draft. The
   appeal reviewer may make the subsequent publication decision. An author
   can withdraw a pending appeal.

## What changes when a moderator publishes

A pending submission is separate from questions, polls, comments, votes,
protocol events and bonds. An approval creates the ordinary submitted
question in the author's name with the destination's applicable settings.
The same transaction records the decision, preventing duplicate publication.
The normal challenge, amendment and poll-opening rules still apply. A
moderator cannot use this queue to move an open poll or change a result.

The local database stores draft text, reviewer, timestamps, reasons and
handoff references. The author can see their submissions. Current reviewers
see eligible work in their group. After an appeal, the original reviewer
loses access to the case. If no other reviewer is eligible, the appeal
waits until the owner appoints one. No external service handles these
decisions. A challenge against a published entry follows the separate
bonded registry process. Discuss retention, reviewer availability and review
of later edits before a real pilot.

## Standing appeal jurors

Open **Question review → Group settings → Standing appeal jurors** as
the group owner. Choose **Appoint primary** or **Appoint reserve** for
each eligible direct member. Each member can hold one jury role per
group. A member can serve in a different role in another group. This
appointment alone grants no editorial powers. The browser's practice
queue covers free editorial appeals. To see a bonded appeal play out,
open [the live feed](resilience.md#live-votes-and-comments) and select
**Appeals**.

The group sets both lists before the challenge. For each question or
result appeal, the API excludes the first juror, the parties, anyone who
already withdrew and anyone who joined the roster too late. It checks
direct active membership, then takes the earliest eligible appointment
with a user ID tie break. One primary or reserve juror serves at a time.
If the case reaches an outside council, three delegates hear it together.

1. Filing requires an eligible primary juror. A missing primary stops
   the filing before the API charges an appeal bond.
2. An assigned juror declares conflicts before ruling. Declaring a
   conflict withdraws them from the case while preserving their role
   for other cases. Removing an appointment ends pending assignments.
3. As long as another eligible primary remains, that person is next.
   When the last eligible primary withdraws, the API records a single
   escalation deadline for that appeal. It uses the challenge interval
   frozen at the first ruling, one hour by default. The live simulation
   uses eight seconds. Later changes cannot restart the clock.
4. At or after that deadline the curator can request the first eligible
   reserve through the same juror-selection endpoint. The reserve must
   complete the same conflict check. If that person withdraws, the next
   eligible reserve can take over without a new wait. The original appeal
   and all deposits remain in place throughout.
5. If the group arranged outside review before the challenge, an unresolved
   public appeal can go to its partner council after a second deadline.
   A verdict pays out after the original filing window closes. Unanswered
   appeals follow the [expiry rule](#final-arbitration).

## Cross-community appeals council

In the [live feed](http://127.0.0.1:3000/feed?live=1), choose **Appeals**.
Library Circle’s three delegates each check for conflicts and explain
their vote. Two cases reach a deciding ballot. The amplifier case stays split.

| Appeal | Why it goes outside | Eli Tran | Bea Ellis | Sol Kim | Result |
| --- | --- | --- | --- | --- | --- |
| Water station | Both Park Council reserves withdraw | Uphold | Overturn | Uphold | Sponsorship finding upheld 2–1 |
| Costume swap | Festival Crew’s reserve misses the deadline | Overturn | Uphold | Overturn | Duplicate finding overturned 2–1 |
| Stage amplifiers | The reserve is silent | Uphold | Overturn | No vote | The independent arbitrator upholds the challenge |

Each group settles separately. Its 155 test PC stay in escrow through the
handoff, split and verdict. A separate settlement follows the verdict.

### Set up a partnership

1. The owner of a public group opens **Question review → Group settings →
   Standing appeal jurors** and chooses **Nominate delegate** for an active
   direct member. This person can serve other groups. Their public profile
   shows **Appeals council** alongside the nominating group’s name.
2. The owner of a different public group opens **Cross-community appeals
   council** in **Group settings**, chooses the nominating group and selects
   **Add partner**. Both owners must act before the challenge. Removing a
   partner or revoking a nomination ends its pending assignments. Reinstating
   it cannot make it eligible for an earlier challenge.
3. For each public question or result appeal, the server checks that the
   groups have different owners. It excludes a partner controlled by a
   party to the case and excludes local members, parties, the original
   juror and prior withdrawn or timed-out jurors. Delegates must still
   hold active direct membership and their original nomination.
4. At least three distinct delegates must qualify across the approved
   partners for the council clock to start. A delegate nominated by
   multiple groups can hold one seat. The server assigns the first three
   eligible delegates together, ordered by appointment time, then user ID
   and home group ID. The curator cannot skip ahead. Extra nominations
   provide substitutes if a delegate has a conflict.

### How the panel decides

All three seats must be filled. Each delegate clears their own conflict
check before voting. The first two matching votes decide the appeal. A
2–0 decision closes voting immediately. A 1–1 split requires the third
vote. Each delegate has one ballot, including when several requests
arrive at the same time. The server keeps the appeal pending and blocks
settlement, poll opening and result finalization while the majority is pending. At the hard deadline the council loses authority.

If a delegate withdraws or loses eligibility before a decision, their
ballot remains in the audit trail and stops counting. The other eligible
delegates keep their seats and ballots. The curator fills vacancies in
order from the original nominees without restarting either deadline.
Each replacement needs a fresh conflict disclosure. With fewer than three
eligible delegates, the panel cannot vote. The final arbitration clock continues.

Everyone whose ballot counted, including a dissenter, earns service points
when the majority decides. The **Jury service** or **Trusted reviewer**
achievement counts the case after settlement. A silent third delegate in
a 2–0 decision receives neither credit.

### Deadlines and evidence

| Clock | Starts when | Live trial | Ordinary default |
| --- | --- | --- | --- |
| Appeal filing | The initial ruling is recorded | 15 seconds | 1 hour |
| Reserve eligibility | The final eligible primary steps aside | 8 seconds | 1 hour |
| Council eligibility | The first reserve is assigned, or reserves become eligible if no reserve is available | 12 seconds | 1 hour |

Each of these three intervals uses the group’s `challengeWindowHours` fixed at
the original ruling. Reserve withdrawals and replacements never restart
the council clock. Even if all reserves withdraw early, the curator must
wait until the council deadline. At that instant a reserve loses authority
to rule, even if they already cleared their conflict check. The curator
can then request a referral. The live trial performs that step automatically.

| API call | Request or evidence |
| --- | --- |
| `POST /communities/:id/appeal-jurors` | Send `actor`, `userId`, `grant` and `role`. Choose `Primary` (default), `Reserve`, `Council` or `Arbitrator`. Revoke with the same role and `grant: false`. |
| `POST /communities/:id/appeal-council` | The referring owner sends `actor`, `homeCommunityId` and `grant`. The owner’s `GET /question-reviews` lists `councilPartners`. |
| `POST /challenge-appeals/:appealId/juror-selection` | The curator sends `selectedBy`, the first eligible unseated `jurorId` and `selectionReason`. Council referrals return `assignments` and `selectionArtifacts` for all newly filled seats. Each selection records the panel, home group, approval, deadlines and prior withdrawals. |
| `POST /juror-assignments/:assignmentId/conflict-disclosure` | The assigned person supplies `jurorId`, `hasConflict` and `disclosure`. A declared conflict records a withdrawal. |
| `POST /challenge-appeals/:appealId/ruling` | A cleared juror sends `juror`, `ruling` and `resolution`. For the council this casts one ballot. The response includes `ballotArtifact` and `tally`. The `resolutionArtifact` stays null until two votes match. |

Council ballots are public review records. Each links the delegate’s
assignment, conflict disclosure, vote and rationale. The majority
resolution includes the three-person `panel`, counted `ballots`, their
hashes and the final `tally`. The appeal’s `resolvedBy` is null for this
collective verdict. The community export includes the individual records.

The question view reports pending deadlines as `escalationAt` and
`councilAt`. The appeal record and community export retain these times
after resolution. Referral records distinguish `withdrawals` from
`timedOut`. An unanswered reserve assignment becomes `TimedOut` on
referral. If a delegate joins the referring group, the curator can refer
the case to the next eligible delegate. The earlier assignment becomes
`Ineligible` and the withdrawal record says `CouncilEligibilityLost`.
Both events retain the original disclosures and earn no service points.

## Final arbitration

Every new bonded question or result appeal gets two fixed deadlines at filing.
Juror withdrawals, replacing a council member, changing the group settings
and server outages cannot move them.

| Period | Ordinary app | [Live feed](http://127.0.0.1:3000/feed?live=1&review=arbitration#live-reviews) |
| --- | --- | --- |
| Primary, reserve and council review | First 72 hours after filing | First 72 seconds |
| Independent final ruling | Starting at hour 72, strictly before hour 96 | Starting at second 72, strictly before second 90 |
| Automatic refund if undecided | At hour 96 | At second 90 |

1. Before the challenge, a separate public group’s owner chooses **Nominate arbitrator** in **Group settings**. The referring owner uses **Add partner** to approve that group. Use different owners and a different group from the council. The arbitrator cannot be a party, the original juror, a member of the referring group, a member of the assigned council’s group or a participant in an earlier hearing.
2. A party eligible to appeal opens the ruling on its question, supplies a reason and confirms the displayed bond. The server freezes `arbitrationAt` and `refundAt` when it accepts the appeal. A primary who never responds, an absent curator and a split or incomplete council all lead to the same deadline.
3. At handoff the first eligible arbitrator can **Accept final arbitration** without a curator. The server checks preappointment and independence. The reviewer must disclose conflicts before giving a reasoned ruling. A timely decision stands even if another person never requests settlement. Earlier ballots remain visible. A split without a decision earns no council service points.
4. If nobody rules in time, the appeal expires without a verdict. Each original depositor recovers their principal. Expiry creates no reward, fee, successful appeal or conduct finding. The disputed item cannot proceed to voting or finalization. [Conditional pledges](poll-funding.md#finalization-and-disputes) are separate from review bonds and keep their seven-day release deadline.

The API checks on startup and every 15 seconds while running (every second
in the simulation). Overdue cases are processed on recovery. Expiry uses the
stored deadline even if recording the refund happens later. A group emergency
pause blocks payment of a verdict but cannot block a neutral refund. For
a remand where both parties may appeal, an expiring appeal's own bond
can return while the other party still has time to file or obtain a decision.
Shared deposits wait for the filing window and pending appeals to finish.
If either appeal expires, the overall outcome is neutral and all remaining
deposits return, even when the other appeal received a ruling.

Restricted material never goes to an outside reviewer. If no eligible public
arbitrator can serve, expiry still applies. Legacy appeals with no fixed
deadlines keep their original terms. Free editorial appeals are unaffected.

| API call | Purpose |
| --- | --- |
| `GET /challenge-appeals/:appealId/arbitration?userId=…` | Check eligibility and retrieve evidence for an eligible outside reviewer. |
| `POST /challenge-appeals/:appealId/juror-selection` | The eligible arbitrator sends their own ID for both `selectedBy` and `jurorId` and a nonempty `selectionReason`. The same conflict disclosure and ruling endpoints apply. |
| `POST /challenge-appeals/:appealId/refund` | An authorized reader can request an idempotent check after the deadline with `actor`. The server derives all recipients and amounts. |

The live feed uses fictional groups controlled by one operator. Its automated
account submits the permissionless contract refund after observing the API
return all three deposits. A contract transfer requires a transaction.

The launcher uses a development API that supports fictional accounts without
credentials. Use fictional data. Registered accounts need a valid session
for review. The separate practice role selector does not grant account access.

## Resubmitting an expired question

The original author gets one opportunity to submit a revision **seven days
after the effective neutral settlement**. If two parties appeal a remand,
the clock starts when the shared deposits return. A missed ballot deadline
alone does not qualify. Both question and result disputes can lead to a
neutral expiry.

1. Open the expired question for the exact date. With **Question review**
   enabled in [Inbox settings](inbox.md), the author also sees a notification
   when the waiting period ends.
2. Choose **Resubmit question**, edit the title and write a new description
   addressing the earlier concern. **Send for fresh review** creates a draft.
   It retains the group, audience, voting method, eligibility requirements
   and sponsor disclosure. The new draft has no votes, pledges or bond.
3. A different person reviews the new draft, even if ordinary posts go
   straight to the feed. **View original dispute** links to the old question.
   A moderator can publish or decline but cannot redirect the revision.
   A decline follows the ordinary free appeal process. Withdrawing does
   not release the one-submission limit.
4. Publication creates a new question and poll. A reader with access can
   follow the link in either direction. The original question stays closed.
   **Original dispute history** shows flags, appeals, decisions, evidence
   references and settlement dates.

The server accepts `POST /questions/:questionId/resubmit` with the signed-in
author’s `actor`, a `title` of 1–240 characters and a `body` of 1–10,000.
An early request receives HTTP 409 with `eligibleAt`. A successful request
returns HTTP 202 with the private review receipt. The original ID is unique
in the review queue. A concurrent retry cannot create another submission.
Question detail and history share a `resubmission` summary. Only the author
sees unpublished submission status in that summary. Reviewers use their
own authorized queue.

The [wildflower trial](http://127.0.0.1:3000/feed?live=1&review=resubmission#live-reviews)
spends two seconds per simulated day. It stops with the revision awaiting
a decision. The ordinary server uses the full seven days.

## When a challenge pays

For a new question or result challenge, the first ruling records the
governance terms, ruling time and appeal deadline together. The group’s
`challengeWindowHours` sets this interval, one hour by default. The
`resultChallengeWindowHours` setting covers the earlier period for filing
a result challenge. The live feed demonstration uses a separate 15-second
appeal window. An appeal must reach the server **before** the deadline.

A timely appeal can extend a hold past the deadline. A fast verdict cannot
shorten it. Once the deadline has passed and every appeal is resolved,
a curator can open **Actions** and choose **Settle question bonds** or
**Settle result bonds**. In **Try demo** the controls appear alongside
the flag actions. A recorded ruling can change the displayed question
status while payout is still blocked. Opening the vote or finalizing a
result requires settlement first.

| Request | Effect |
| --- | --- |
| `POST /questions/:questionId/challenges/:challengeId/settle` | Settle a question challenge and all its appeal deposits |
| `POST /polls/:pollId/results/challenges/:challengeId/settle` | Settle a result challenge and all its appeal deposits |

Supply the curator’s account ID in the `curator` field. The deciding arbitrator may also settle using their own ID. The API derives the
outcome and amounts. It rejects a second settlement, premature settlement
or a filing after the deadline. For a rejected question challenge the
author’s proposal deposit normally stays held until voting opens. If
the voting period expired before settlement, the principal returns then.
Juror service points are recorded on the decision. Outcome points and
financial rewards wait for settlement.

The ordinary app records ledger changes. Funded transfers run only on the
disposable simulation chain for question challenges. Previously paid
rulings have no appeal deadline and cannot be paid twice. For an appeal
that predates deferred settlement, the old payout stands and the appeal verdict settles only its own bond.

## Community badges

Open a public profile, your account, or **People** in the live feed. The
profile shows current appointments separately for each public group. A
person can be a primary juror in one group and a reserve juror in another. Role
badges reflect direct active memberships. Revoking a role removes its badge.

| Badge | Evidence |
| --- | --- |
| Poll author / Regular author | One / three public questions opened for voting |
| Challenge won / Appeal won | A successful settlement in a public case |
| Jury service / Trusted reviewer | One / two settled appeals decided as an independent juror |
| Disclosure challenge upheld / Proposal challenge upheld | A final finding against the author’s public proposal in that group within 90 days |
| Repeated findings | At least two such findings in the same group within 90 days |

A badge describes a record of activity. It cannot grant permissions or
change voting power. Each conduct finding expires independently. The count
falls as findings age out. Pending and overturned findings, free editorial
decisions, private groups, restricted questions and ballot activity are
excluded. Profile badges are calculated from the current public record.
The demonstration’s record captures badges as of the last recorded action.
