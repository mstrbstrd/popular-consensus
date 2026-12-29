# Crowdfunding on public polls

A signed-in author can attach one optional goal to a public poll once voting opens. Backers authorize a fixed amount of **demo PC**. Pledging never casts a ballot, changes voting rights or earns reputation.

## Choose when to collect

| Author’s setting | What happens at the goal | What happens when voting ends |
| --- | --- | --- |
| Goal only (default) | All pledged credits transfer to the author immediately. | The vote has no effect on the transfer. |
| Require a passing vote before collection | Pledges lock in the backers’ wallets. The author receives nothing yet. | Finalization transfers the reserved credits only if individual support exceeds opposition. A tie, an all-abstention result or more opposition releases every reservation. |

In both modes, missing the goal releases reservations when the deadline passes or voting closes early. The additional vote condition is available on **Support / Oppose** polls that count individuals, including polls displaying both individual and community signals. Abstentions and community signals are excluded from the majority calculation.

## Try it

1. In **Questions**, post a question with the audience set to **Everyone**. A different eligible curator opens voting. Open the published poll as its author and choose **Add a funding goal** below the ballot.
2. Describe the project and choose a whole number from 1 to 1,000,000 PC. For a conditional campaign, check **Require a passing vote before collection**. Select **Publish funding goal**. The purpose, recipient, goal, deadline and collection rule are now fixed. The author cannot back their own poll.
3. From another account, follow the pledge link on the feed card. Check the recipient, deadline, payment rule and available balance. Enter an amount, check the withdrawal authorization and confirm. The app rejects any amount above the remaining goal or the available balance.
4. Until the goal is met, **Cancel pledge** releases the reservation. The backer can choose another amount. The author can **Cancel campaign** to release every pledge. That ends the campaign permanently.
5. For a full conditional goal, watch **Awaiting final vote**. Closing and publishing leave the credits reserved. A curator must finalize the result. Open **Final result** to check the support and opposition counts and the result record hash.

In the [live feed](resilience.md#live-votes-and-comments), the library collects 60 PC at the goal. Both the pizza oven and the repair café require a passing vote. The oven reaches 120 PC and passes. The café reaches 100 PC and loses, releasing all 100 PC. The spectator sees aggregate progress. Test accounts and their balances disappear with the trial.

## Finalization and disputes

The server uses the stored result and its publication evidence. It checks the artifact hashes, published round, poll and question IDs, ballot schema, result mode, turnout, privacy report, count reference and tally publication checks. A correction wraps the earlier result. Each link must match its previous artifact and the registry’s correction history. The demo’s coordinator still controls tally publication.

A curator cannot finalize while a filed challenge, an appeal or required bond settlement is unresolved. The existing demo allows immediate finalization of an undisputed publication. There is no separate waiting period for a first challenge. A browser cannot supply the winning side or the counts. If verification fails, the transaction rolls back.

**There is no release deadline after a conditional goal is reached.** If a result is withheld, no curator is available or a dispute remains unresolved, the credits stay reserved. A count below the privacy threshold is unavailable, including a poll with zero ballots. A verified publication containing only abstentions has a different outcome. Its support and opposition totals are both zero and the reservations are released at finalization.

## How balances work

Each account starts with 150 test PC in the local funding ledger. This balance is separate from moderation bonds, treasury rewards and personal wallets. There is no payment provider, bank debit, blockchain transfer, cash value or exchange rate. The ordinary demo stores funding records in PostgreSQL across restarts. A demo data reset deletes those records.

For a conditional goal of 100 PC, a pledge of 40 leaves the backer with 150 PC total, 40 reserved and 110 available for other campaigns. When someone else pledges the last 60, both balances stay at 150 PC. A passing final vote leaves the first wallet with 110 PC, the second with 90 PC and the author with 250 PC. A failed vote leaves all three at 150 PC.

The ledger records each authorization in `PollPledge` and each goal in `PollFunding`. The API serializes competing operations on the same poll and simultaneous reservations across polls by one backer. The last pledge freezes all commitments at `goalReachedAt`. The funded timestamp posts every uncancelled debit and the matching credit together. Conditional funding decisions commit in the same transaction as result finalization. Cancelled, expired and failed reservations are excluded when balances are read. No background process or open browser tab is needed.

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

Funding responses include `campaign`, `wallet`, `canRequirePassingVote` and `canStart`. Campaign status is `Open`, `AwaitingVote`, `Funded`, `VoteFailed`, `Cancelled` or `Expired`. The historical `committedPc` excludes individually cancelled pledges. Only `collectedPc` measures completed transfers. After an interrupted request, read the wallet before retrying. A used pledge ID stays consumed after cancellation.

See `apps/api/src/poll-funding.integration.test.ts` for database and concurrency tests and `e2e/poll-funding.spec.ts` for browser journeys.
