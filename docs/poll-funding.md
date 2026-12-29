# Crowdfunding on public polls

A signed-in author can attach one optional goal to a public poll once voting opens. Backers authorize a fixed amount of **demo PC**. Collection happens as soon as pledges reach the exact goal, even if the poll is still open. The vote outcome has no effect on funding. Backing a project never casts a ballot, changes voting rights or earns reputation.

## Try it

1. In **Questions**, post a question with the audience set to **Everyone**. A different eligible group curator must open voting. Open the published poll as its author and choose **Add a funding goal** below the ballot.
2. Describe the project, choose a whole number from 1 to 1,000,000 PC and select **Publish funding goal**. The author receives the funds. The purpose, recipient, goal and voting deadline are fixed. The author cannot back their own poll.
3. From another account, follow the **Pledge** link on the feed card. Check the recipient, deadline and available balance. Enter an amount, check the withdrawal authorization and confirm. Large pledges are rejected if they exceed the amount remaining or the available balance. The app never silently reduces a pledge.
4. Until the goal is met, **Cancel pledge** releases the reservation. A backer can then choose a new amount. The author can **Cancel campaign** to release all pledges. This ends the campaign permanently.
5. When the final pledge reaches the goal, each account sees its own receipt. If voting closes early or the deadline passes with the goal unmet, all reservations become available immediately. No manual refund is required.

In the [live feed](resilience.md#live-votes-and-comments), the fictional pizza oven receives four pledges totalling 120 PC. The repair café receives 70 of 100 PC before closing. The first campaign collects 120 PC and the second releases all 70 PC. The spectator sees aggregate progress. Test accounts and their balances disappear with the trial.

## How balances work

Each account starts with 150 test PC in the local funding ledger. This balance is separate from moderation bonds, treasury rewards and personal wallets. There is no payment provider, bank debit, blockchain transfer, cash value or exchange rate. The ordinary demo stores funding records in PostgreSQL across restarts. A demo data reset deletes those records.

For a goal of 100 PC, a pledge of 40 leaves the backer with 150 PC total, 40 reserved and 110 available for other campaigns. When someone else pledges the last 60, the first wallet has 110 PC total and zero reserved. The second wallet has 90 PC. The author has 250 PC. The three balances still add up to 450 PC.

The ledger records each authorization in `PollPledge` and each goal in `PollFunding`. The API serializes competing operations on the same poll and simultaneous reservations by one backer on different polls. A single database transaction records the final pledge and the campaign’s `fundedAt`. The funded timestamp posts every uncancelled debit and the matching credit together. Expired and cancelled reservations are excluded whenever a wallet is read. This does not depend on a background process or an open browser tab.

Only aggregate progress and the recipient are public. Private views show your own balance and contribution. The demo operator can inspect local records. Individual contributions may be inferable from changes to public totals. The funding service does not read ballot records or publish a list of backers.

## Local API

All endpoints are below `/polls/{pollId}/funding`. Ordinary funding actions and wallet reads require a matching active session, even in the local demo. The disposable simulation and isolated browser suite use the existing fictional actor mode.

| Method | Suffix | Input |
| --- | --- | --- |
| GET | None | Public progress only. Pass `?userId=…` for the signed-in account’s wallet. |
| POST | None | `actor`, `purpose` (5–240 characters), `goalPc` |
| POST | `/pledge` | `actor`, `amountPc`, `authorize: true`, a fresh UUID as `requestId` |
| POST | `/cancel` | Backers send `actor` and their current `wallet.pledgeId`. Authors send only `actor` to cancel the campaign. |

The response contains `campaign`, `wallet` and `canStart`. Campaign status is `Open`, `Funded`, `Cancelled` or `Expired`. The historical `committedPc` excludes individually cancelled pledges. Only `collectedPc` measures completed transfers. After an interrupted request, read the wallet before retrying. A used pledge ID stays consumed after cancellation.

The database tests in `apps/api/src/poll-funding.integration.test.ts` cover competing final contributions, concurrent reservations, expiry, cancellation, permissions, public visibility and balance conservation. The browser journey is in `e2e/poll-funding.spec.ts`.
