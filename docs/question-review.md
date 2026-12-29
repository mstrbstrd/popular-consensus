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

In a signed-in group’s **Group settings**, owners can appoint active
direct members under **Standing appeal jurors**. Appoint more than one
so a second person can take over after a recusal. This role grants no
editorial powers. The browser’s practice queue covers free editorial
appeals. For a demonstration of the bonded flow, use the
[live feed](resilience.md#live-votes-and-comments) and choose **Appeals**.

For a question or result challenge, the API requires a standing appointment
that predates the challenge. It excludes the first juror, parties and
anyone who declared a conflict. A curator can request only the earliest
eligible appointment, with a user ID tie break. The assigned juror must
disclose conflicts before ruling. The server checks eligibility again when
the juror records the appeal decision. Revoking an appointment withdraws its pending assignments.

If no eligible juror exists, a new bonded filing fails with HTTP 409
before the API takes the bond. Later appointments cannot hear earlier
challenges. Existing appeals without a qualifying reviewer stay on hold,
including cases where the last eligible appointee withdraws. A fallback
or migration policy remains open. The local demonstration does not
establish separate real-world control of these identities.

The launcher uses a development API that supports fictional accounts without
credentials. Use fictional data. Registered accounts need a valid session
for review. The separate practice role selector does not grant account access.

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

Supply the curator’s account ID in the `curator` field. The API derives the
outcome and amounts. It rejects a second settlement, premature settlement
or a filing after the deadline. For a rejected question challenge the
author’s proposal deposit normally stays held until voting opens. If
the voting period expired before settlement, the principal returns then.
Juror service points are recorded on the decision. Outcome points and
financial rewards wait for settlement.

The ordinary app records ledger changes. Funded transfers run only on the
disposable simulation chain for question challenges. Previously paid
rulings have no appeal deadline and cannot be paid twice. For an appeal
already pending at upgrade, the old payout stands and the appeal verdict
settles only its own bond.

## Community badges

Open a public profile, your account, or **People** in the live feed. The
profile shows current appointments separately for each public group. A
person can be an admin in one group and an appeal juror in another. Role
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
