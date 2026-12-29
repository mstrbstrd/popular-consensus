# Crowdfunding on public polls

A signed-in author can attach one optional goal to a public poll once voting opens. Backers authorize a fixed amount of **demo PC**. Pledging never casts a ballot, changes voting rights or earns reputation.

## Choose when to collect

| Author’s setting | What happens at the goal | What happens when voting ends |
| --- | --- | --- |
| Goal only (default) | All pledged credits transfer to the author immediately. | The vote has no effect on the transfer. |
| Require a passing vote before collection | Pledges lock in the backers’ wallets. The author receives nothing yet. | After at least 48 hours for challenges, a verified final majority in favor transfers the credits. A tie, a loss or seven days without a verified final result releases every reservation. |

In both modes, missing the goal releases reservations when the deadline passes or voting closes early. The additional vote condition is available on **Support / Oppose** polls that count individuals, including polls displaying both individual and community signals. Abstentions and community signals are excluded from the majority calculation.

## Try it

1. In **Questions**, post a question with the audience set to **Everyone**. A different eligible curator opens voting. Open the published poll as its author and choose **Add a funding goal** below the ballot.
2. Describe the project and choose a whole number from 1 to 1,000,000 PC. For a conditional campaign, check **Require a passing vote before collection**. Select **Publish funding goal**. The purpose, recipient, goal, deadline and collection rule are now fixed. The author cannot back their own poll.
3. From another account, follow the pledge link on the feed card. Check the recipient, deadline, payment rule and available balance. Enter an amount, check the withdrawal authorization and confirm. The app rejects any amount above the remaining goal or the available balance.
4. Until the goal is met, **Cancel pledge** releases the reservation. The backer can choose another amount. The author can **Cancel campaign** to release every pledge. That ends the campaign permanently.
5. For a full conditional goal, watch **Awaiting final vote** and the release deadline. Once the tally is published, **Under review** shows the earliest finalization time. Closing, publishing and filing challenges leave the credits reserved. If a curator finalizes in time, open **Final result** to check the vote counts and result record hash. Otherwise, **Pledges released** shows when the backers regained access to their credits.

In the [live feed](resilience.md#live-votes-and-comments), the library collects 60 PC at the goal. A backer challenges the pizza oven tally at hour 24. A juror rejects the challenge at hour 36. Even with the bonds settled at hour 47, the server blocks payment. At hour 48, the oven passes and collects 120 PC. The repair café loses its vote, releasing 100 PC. The footbridge reaches 80 PC, then misses its deadline. On day seven all 80 PC become available again. A later passing result leaves the transfer at zero. The simulation advances its own clock. Spectators see aggregate progress. Test accounts and their balances disappear with the trial.

## Finalization and disputes

The server uses the stored result and its publication evidence. It checks the artifact hashes, published round, poll and question IDs, ballot schema, result mode, turnout, privacy report, count reference and tally publication checks. A correction wraps the earlier result. Each link must match its previous artifact and the registry’s correction history. The demo’s coordinator still controls tally publication.

**A full conditional campaign guarantees at least 48 hours for challenges before collection.** The clock starts when the server publishes the result. A longer active community review period applies from publication, and the server preserves any later deadline already on the poll. Publishing a correction or restoring an earlier result on appeal restarts review. Rejecting a challenge without changing the result leaves the original deadline in place. Polls without funding, goal-only campaigns and campaigns that missed their goal keep the ordinary finalization rules.

At the end of the review period a curator may finalize if there are no pending challenges, appeals or unsettled bonds. The result remains challengeable until finalization, with one unresolved challenge at a time. Review and finalization use the same question lock. An early attempt returns HTTP 409 and records no finalization or transfer. A browser cannot supply the publication time, winning side or counts. Missing publication evidence or failed verification blocks collection.

If [final arbitration](question-review.md#final-arbitration) ends without a verdict, the review deposits return to the original payers. The disputed result expires and cannot authorize a transfer. A campaign reservation remains separate from those deposits and releases on its existing seven-day schedule.

**Full conditional pledges expire exactly seven days after voting closes.** The server uses the earlier of the recorded `PollClosed` event and the scheduled close saved with the campaign. Early closure moves the release deadline forward. Missing or delayed curator action cannot extend it. If voting closes Monday at 18:00 UTC, a verified decision must occur before 18:00 UTC the following Monday. At that instant all unresolved reservations release, including those awaiting publication, verification, a privacy threshold or a dispute decision. A previously verified decision stands. A later result can still finalize the poll but can never charge the backers.

The seven-day deadline takes priority even if the challenge period ends at the exact same instant. For example, a result published five days after close cannot collect because the earliest possible finalization is already at the release deadline. After release, the funding hold no longer blocks finalization. Pending disputes and bond settlement still matter for the poll itself.

A poll with zero ballots has no count available for verification and follows the seven-day rule. A verified count containing only abstentions has zero support and zero opposition. That tie releases the credits at finalization after review.

## How balances work

Each account starts with 150 test PC in the local funding ledger. This balance is separate from moderation bonds, treasury rewards and personal wallets. There is no payment provider, bank debit, blockchain transfer, cash value or exchange rate. The ordinary demo stores funding records in PostgreSQL across restarts. A demo data reset deletes those records.

For a conditional goal of 100 PC, a pledge of 40 leaves the backer with 150 PC total, 40 reserved and 110 available for other campaigns. When someone else pledges the last 60, both balances stay at 150 PC. A passing final vote leaves the first wallet with 110 PC, the second with 90 PC and the author with 250 PC. A failed vote leaves all three at 150 PC.

The ledger records each authorization in `PollPledge` and each goal in `PollFunding`. The API serializes competing operations on the same poll and simultaneous reservations across polls by one backer. The last pledge freezes all commitments at `goalReachedAt`. The funded timestamp posts every uncancelled debit and the matching credit together. Conditional funding decisions commit in the same transaction as result finalization. The server checks the deadline again after verifying the result and locking the backers’ accounts. It excludes cancelled, expired, failed and automatically released reservations whenever it reads a balance or checks a new pledge. Credits can be spent on another poll immediately upon release, even after downtime. No background process or open browser tab is needed.

Only aggregate progress, the recipient and final decision evidence are public. Private views show your own balance and contribution. The demo operator can inspect local records. Individual contributions may be inferable from changes to public totals. The funding service does not read ballot records or publish a list of backers.

## Local API

All endpoints below are relative to `/polls/{pollId}`. Ordinary funding actions and wallet reads require a matching active session, even in the local demo. The disposable simulation and isolated browser suite use the existing fictional actor mode.

| Method | Path | Input |
| --- | --- | --- |
| GET | `/funding` | Public progress only. Pass `?userId=…` for the signed-in account’s wallet. |
| POST | `/funding` | `actor`, `purpose` (5–240 characters), `goalPc`, optional `requirePassingVote` (defaults to false) |
| POST | `/funding/pledge` | `actor`, `amountPc`, `authorize: true`, matching `requirePassingVote` and a fresh UUID as `requestId` |
| POST | `/funding/cancel` | Backers send `actor` and their current `wallet.pledgeId`. Authors send only `actor` to cancel the campaign. |
| POST | `/finalize` | `curator` with a matching session for a full conditional goal. The API reads the verified result. |

Funding responses include `campaign`, `wallet`, `canRequirePassingVote`, `canStart`, `challengeWindowSeconds` (at least 172800) and `releaseDelaySeconds` (604800). Campaign status is `Open`, `AwaitingVote`, `Funded`, `VoteFailed`, `Cancelled`, `Expired` (unmet goal) or `Released` (full goal with no timely decision). The historical `committedPc` excludes individually cancelled pledges. Only `collectedPc` measures completed transfers. After an interrupted request, read the wallet before retrying. A used pledge ID stays consumed after cancellation.

| Campaign field | Meaning |
| --- | --- |
| `closesAt` | Scheduled close in UTC, fixed when funding starts. |
| `closedAt` | Effective close in UTC, null until then. |
| `publishedAt` | Time in UTC of the current publication, correction or restoration. Null without a matching publication record. |
| `revised` | True when the current publication was corrected or restored. |
| `challengeWindowSeconds` | The community review period with the 48-hour minimum. Before publication this is a preview. |
| `challengeEndsAt` | Earliest possible funding decision in UTC. Null until publication. Collection also requires a decision strictly before `releaseAt`. |
| `challengeOpen` | True while the minimum review period keeps a full conditional campaign on hold. |
| `challengeBlockedBy` | `Challenge`, `Appeal` or `Settlement` while unresolved, `Expired` after a missed final ruling, otherwise null. |
| `releaseAt` | Deadline in UTC for a conditional campaign. Shown before voting closes and adjusted for early closure. Null for goal-only campaigns. |
| `releasedAt` | Equals `releaseAt` only for `Released` campaigns, regardless of when the next request arrives. |

The public feed also carries review and release details for conditional campaigns. A `Released` campaign keeps `collectedPc` at zero and `decidedAt`, `fundedAt`, `resultArtifactHash`, `finalSupport` and `finalOppose` null, even if a later result appears on the poll.

See `apps/api/src/poll-funding.integration.test.ts` for database and concurrency tests and `e2e/poll-funding.spec.ts` for browser journeys.
