# What happens if a vote is interrupted?

**Keep the ballot page open and check the original request first.** A lost
reply can follow a successful write. The check sends the pass and request
reference without the answer. It never votes. If acceptance remains
unconfirmed, a person can explicitly retry the original submission. This
works with the current page state. Reloading or changing devices can lose it.

A stopped coordinator cannot take a new vote. A retry received while the poll
is open can succeed. After closing, the coordinator can confirm an exact
earlier acceptance, but cannot turn a first delivery into a timely vote.
Local acceptance still leaves independent inclusion unconfirmed.

## Watch in the app

Choose **Watch simulations** on the homepage or open
[Simulations](http://127.0.0.1:3000/simulations). The first replay follows
300 visitors. Pause, change speed, drag the timeline or select **Results**.
With reduced motion turned on, the player starts at the final count.
On a phone, use the scenario menu above the player.

The seven replays use aggregate progress captured from completed local
trials. Everyday traffic and Voting rush used 300 and 500 visitors with
seed 42. Sustained traffic used the five-minute command below. Its replay
samples each second and keeps phase changes. Icons summarize visitor states
at each sample. Each icon represents 25 visits in the sustained trial and
one visit in the other two crowds. The numbers show exact counts. The other
four trials show a timeline of interruptions, recovery or browser steps.
The player shows the answer breakdown only after the count is checked.

For **Run live**, follow the [crowd setup](crowd-simulation.md) and launch
the [local demo](../README.md) with `pnpm demo:local`. The browser scenario
also requires Chromium. The launcher sets `PC_SIMULATION_ROOT` to the
checkout for its loopback web server. Leave it unset on shared deployments.
Only one preset runs at a time. Refresh to rejoin it, or select **Stop run**
and wait for cleanup. The latest completed result is available until a new
run or server restart. Filing, voting and service interruptions in these
trials use disposable services separate from your saved polls.

### Live votes and comments

Open [Questions](http://127.0.0.1:3000/feed?live=1) in the local demo.
**Start live feed** opens four polls for Library Friends, Orchard Garden,
Makers Club and River Friends. Allow about four minutes for the full trial.
In the first two minutes, four groups of 100 fictional people open their
community feeds and vote. Eighteen people per poll also post a scripted
comment. Each run shuffles the participants and the order of their answers.
To demonstrate both outcomes reliably, the worker assigns one side
52–64 votes and 5–13 abstentions per poll. Support leads on the library, garden and
footbridge polls. Opposition leads at the repair café. These are synthetic
ballots submitted to the API. Only the actual tally can trigger payment.

For the return to review, open [Question resubmission](http://127.0.0.1:3000/feed?live=1&review=resubmission#live-reviews).
In **Appeals**, watch the wildflower refund about three minutes in.
After the seven-day wait, expand **Original dispute** to compare Pia’s
revision with the original challenge. For a completed run, **Last run**
reopens the record until the local server restarts or another trial starts.

**Funding** shows [four campaigns](poll-funding.md) on separate demo
balances. All four reach their goals. Pledging does not cast a vote.
The view shows aggregate changes and keeps individual choices private.

| Project | Rule | Result |
| --- | --- | --- |
| River footbridge | Goal and vote | Three backers pledge 20, 35 and 25 PC. All 80 PC become available again seven days after voting closes. Approval comes too late to charge them. |
| Library evening desk | Goal only | Two pledges total 60 PC. The author receives the credits immediately. |
| Garden pizza oven | Goal and vote | Four pledges total 120 PC. After finalization, support exceeds opposition and the author receives 120 PC. |
| Repair café | Goal and vote | Four pledges total 100 PC. Opposition wins and all 100 PC become available to backers again. |

The worker checks available balances, reservations, debits and credits
at each step. All three conditional campaigns hold the credits until a
verified final result or the release deadline. The worker compares each
published count against the accepted ballots. Reloading cannot trigger a
second collection.

**Watch the 48-hour challenge period.** Open **Funding** after Robin checks
the revised planting plan. The pizza oven and repair café results are published
one simulated hour after the footbridge poll closes. Each row below takes
about three seconds in the rehearsal. The API records a real publication,
challenge, ruling and settlement for the fictional participants.

| Time since publication | What the worker checks |
| --- | --- |
| Hour 0 | The API refuses early finalization for both polls. The author of each receives zero. |
| Hour 12 | The oven’s 120 PC and the café’s 100 PC remain reserved. |
| Hour 24 | A backer challenges the oven count. The café has no challenge. |
| Hour 36 | The curator rejects the challenge after the count matches the accepted ballots. The result has not changed. |
| Hour 47 | The time for appeal has elapsed. The curator settles the challenge. Another attempt to finalize either poll still fails. |
| Hour 48 | The API verifies each result. The oven author receives 120 PC. The café loses and the backers regain access to all 100 PC. |

Open **Funding history** to inspect the filing, ruling and decision.
**Wallets → Save record** includes simulated UTC deadlines, early
refusals, evidence hashes and the first successful finalization time.
Observation times record the updates on the spectator’s clock. Only
the isolated API clock advances. A correction would restart the minimum
review, leaving the original release deadline in place.

**Watch the seven-day release.** Follow River Friends in **Funding**.
Voting closes with no published tally. The first two days elapse during
the other campaigns’ review. After that, each day takes about 1.65
seconds. The voting close and the release deadline stay fixed. Day six
still shows 80 PC reserved. On day seven all three backers regain their
available credits. One simulated hour later, the tally is published and
the vote passes. The author receives zero. Open **Funding history** for
the sequence or **Wallets → Save record** for the timestamps and late
result reference.

The same 168-hour rule runs on ordinary public polls. Only the sandbox
API child changes its clock. The server computes spendable balances
from the stored close and campaign records even if no one is online.
Outstanding disputes can block finalization but cannot extend a pledge.

### Encrypted delivery in the live feed

Open [Messages → Devices & recovery](http://127.0.0.1:3000/feed?live=1&review=devices#live-reviews).
Use **Start live feed** for a new trial or **Replay** in either panel
to watch its recorded milestones at double speed. Both trials take place
during the first minute of votes and comments.

| Device trial | Check before publication |
| --- | --- |
| Enroll and link | Pia and Tom create separate identities. Tom uses his saved code on a phone in a new wallet session. The service returns two linked devices for his account. |
| Send one note | The worker verifies three different ciphertexts, ephemeral keys and one-time key IDs. Two copies go to Tom, one to Pia. |
| Open and retire | All three devices decrypt the note, and each private delivery key is absent from its key store afterward. |
| Remove a device | Tom revokes the laptop. Its next mailbox request is refused. The phone keeps its own copy. |
| Recover | A wrong code fails locally. Tom’s code certifies a replacement phone under the same identity. The former phone loses access. The replacement has no previous delivery key and cannot open the recorded copy. |
| Send again | A new delivery targets Pia and the replacement only. Both can open it. |

Next open [Disappearing messages](http://127.0.0.1:3000/feed?live=1&review=messages#live-reviews).
The worker clears these fictional members’ shared history and uses their surviving devices.

| What to watch | What the worker checks |
| --- | --- |
| Both members opt in | Both accounts are still enrolled with seven-day limits. |
| Tom goes offline | He lowers his retention from seven days to 24 hours. His client makes no more inbox reads until it reconnects. |
| Pia sends twice | One hour on the first message. Her stale contact list requests seven days on the second. The API caps that at 24 hours. |
| One expires unread | The first envelope leaves the sender’s mailbox after eight demo seconds. |
| Tom returns | His inbox contains exactly one envelope. His device decrypts the expected second message with the same code as the web app. |
| Both messages disappear | After 20 demo seconds from the second send, neither mailbox returns an envelope. |

The simulation worker controls these fictional clients. It reports eight
device checks and seven timer checks as fixed names and timestamps to
the feed and **Wallets → Save record**. The device and timer checks have
separate replays. No recovery code, account ID, key or message is exported.
The supervisor checks their order and timing before showing final tallies.
The app never publishes real mailbox activity here. A separate browser test
turns off networking while a decrypted message is open. A further test links
a browser, revokes another and recovers into a fresh browser profile.
See [Inbox](inbox.md#try-offline-messages) for real timer lengths and privacy limits.

### Live moderation, appeals and resubmission

Alongside the voters, 29 accounts handle eight original questions in Park Council
and Festival Crew, including a redirect and one revised submission.
Library Circle and the Mediation Guild provide outside review in this trial.
The worker creates the accounts, memberships, moderator
appointments and rules through the API. A script sets the order and content
of the decisions. The browser only receives an update after the server
has processed the action and the worker has checked the stored records.

| Question | What to watch |
| --- | --- |
| Pond bench | Approval, a proposal bond and a refund when the poll opens |
| Dinosaur parade | Suggested redirect, author consent and a new group’s review |
| Dog treats | A sales pitch, a decline and a free appeal that fails |
| Quiet hour | Ana reopens Sana’s draft on a free editorial appeal. Nell later challenges the published question and loses. No bonded appeal arrives. Sana earns 45 PC after the deadline. |
| Water station | Both primary jurors withdraw. Both reserves also withdraw. The council upholds the ruling 2–1. The full 155 PC stays held until settlement, when Dion earns 95 PC. |
| Costume swap | The only reserve times out. The council overturns a duplicate claim 2–1. All 155 PC stay held through the deadline. Inez recovers 5 PC and earns 45 PC, then gets her 100 PC back when voting opens. |
| Stage amplifiers | The third council vote never arrives. An independent arbitrator upholds the misleading wording challenge. June recovers 50 PC and earns 95 PC. |
| Wildflower strip | The primary does not reply. The final arbitrator misses the deadline. Pia recovers 105 PC and Tom recovers 50 PC. After seven simulated days, Pia revises the location and Robin checks the original dispute. |

**Moderation** follows the latest action. Use **Follow this question** or
the question selector to keep one history open. Click **Follow live** to
resume. **Reviews** in the activity list filters out votes and comments.
The four reviewed proposals that open are separate from the four polls
used to check the 400 votes. Unpublished drafts in this view are fictional.
The group queue limits access to authors and eligible reviewers.

**Appeals** shows each first ruling, the countdown and the reason funds are
still held. The isolated API and test contracts use a 15-second filing window.
The worker waits for both clocks. A decision alone does not move the funds.
If an appeal expires, the worker observes the API’s automatic refund before
submitting the contract transaction that pays the original depositors.

**Watch the water station appeal** about a minute into the trial. A
status strip stays visible in **Moderation** while other questions move
forward. Select the strip to open the appeal. In **Why jurors withdrew**
you can see each conflict. Select a juror's name to see their group roles.

The action numbers match the live counter. Several cases progress at once.

| Action | What happens |
| --- | --- |
| 1–12 | Ada’s bench opens for voting. Toby’s sales pitch loses its free appeal. Felix accepts the festival redirect and Ivy approves the parade. |
| 13–25 | Ana reopens the quiet hour and approves it. Dion challenges the water station’s sponsorship disclosure. Nell flags the costume swap and the quiet hour. |
| 26–28 | Cal submits the stage question. Rex appeals the water station ruling and Ivy publishes Cal’s question. |
| 29–34 | Jo refers the water station case to Theo. He withdraws. Leah is the next primary juror. |
| 35–39 | Pia submits the wildflower question. Cal and Inez post appeal bonds in separate Festival Crew cases. |
| 40 | Leah discloses her conflict. The eight-second escalation countdown starts. |
| 41 | Robin approves Pia’s original question. |
| 42–44 | Mira steps aside on the costume swap. Its reserve wait runs independently. |
| 45–47 | Tom flags a duplicate planting day. Jo settles the quiet hour and sustains Tom’s challenge. |
| 48–49 | Mira takes the water station appeal, then discloses a conflict. Her assignment starts the 12-second council clock. |
| 50–54 | Pia appeals. Nia discloses a conflict on the water station without restarting the council clock. Jo assigns Theo to Pia’s appeal. He does not reply. |
| 55 | Nia is the only Festival Crew reserve on the costume swap. She does not reply. |
| 56 | The quiet hour opens for voting. Sana gets her proposal bond back. |
| 57–60 | Jo refers the water station to three Library Circle delegates. All clear conflicts. |
| 61 | Sam refers the unanswered costume swap to the outside panel. |
| 62–66 | Eli and Bea split. Sol upholds the ruling. Jo settles. Dion recovers 50 PC and earns 95 PC. The treasury receives 10 PC. Sam refers the amplifier case to Library Circle. |
| 67–77 | The panel checks conflicts on the festival cases. The costume swap reaches a 1–1 split. Sol votes to overturn. The curator settles and opens voting. |
| 78–79 | Eli and Bea split again on the amplifier claim. No third vote arrives. |
| 80–83 | Noor Shah accepts the case, clears conflicts and rules. Settlement follows separately. |
| 84–86 | Noor accepts the planting case after the primary goes silent but misses the decision deadline. A refund clears escrow. |
| 87 | Pia tries to resubmit early. The server refuses and the moderation queue stays unchanged. |
| 88 | On day seven Pia submits a revised question specifying the west bank. It enters the original group’s queue. |
| 89 | Robin checks the new draft and its link to the original dispute. The revised question awaits a fresh moderator decision. |

**[Watch final arbitration](http://127.0.0.1:3000/feed?live=1&review=arbitration#live-reviews).**
The link opens **Appeals** with the two arbitration clocks first. Both public groups approved
Library Circle and the Mediation Guild before any challenge. A council can
decide with two matching ballots. At 72 seconds from filing the remaining
authority passes to the first eligible outside arbitrator. The arbitrator
has 18 seconds. A new assignment cannot reset these deadlines. [Ordinary
appeals](question-review.md#final-arbitration) use 72 hours and 24 hours.

The browser countdown reports time remaining. Only a verified event can
show a ruling or refund. Inspect the transaction in either card for the
signer, recipient balances and treasury changes. The automated account
can only trigger the contract’s fixed transfers. The API checks outside
membership and disclosures. The contract enforces the roster, signer
and deadlines. One local operator controls every fictional identity.

**[Watch Pia resubmit](http://127.0.0.1:3000/feed?live=1&review=resubmission#live-reviews).**
The seven-day clock starts at the effective expiry of the original dispute.
The disposable review API gives each day two seconds. Ordinary cases wait
168 hours. The funding clock runs separately, starting at voting close for
the footbridge pledges. No pledge or vote moves when Pia resubmits.

1. In **Appeals**, look for **Question resubmission**. This card also appears
   in **Moderation** while following live actions. **Too early** means
   that the API returned HTTP 409 and the author’s queue still had no
   revised draft. The progress bar shows elapsed days.
2. At day seven, only the original author can submit a revision. The display
   changes to **Submitted for review** after the API accepts the draft
   with HTTP 202. The old question stays expired.
3. **Pending moderator review** appears after Robin West’s queue shows the
   same draft and the worker verifies the old question, challenge, appeal
   and expiry receipt. The simulation stops short of approving the draft.
   The earlier refund stands and nobody posts a new bond or earns points.
4. Expand **Original dispute** for Tom’s duplicate flag, Jo’s ruling,
   Pia’s appeal and the automatic refund. Expand **Confirmed** inside it
   for the transaction and balances. Use **Moderation** and the question
   selector to see the full history, including both attempts.

**Wallets** shows a fresh local Anvil chain. Each of the 29 wallets receives
150 PC through a transfer from the initial 4,350 PC supply. The worker
deploys one PCToken and four LiveReviewEscrow contracts. Each deposit requires
the payer's balance and an exact allowance. The worker takes the deposit
before submitting the bonded action to the API. Payouts follow the checked
API decision. At each step it checks the signer, escrow stage, transfer
events, wallet balances, treasury and escrow holdings against the registry.
The completed trial has 53 signed escrow transactions, including eight
council votes. The 29 wallets end with 4,320 PC, the treasury holds 30 PC
and no deposits remain in escrow.

**Save record** downloads the current trial's public wallet addresses,
transaction references, signer indexes, balance snapshots, appeal deadlines,
primary, reserve, council and arbitrator rosters, handoff and refund deadlines, timed-out
assignments, settlement times, profile badges, each delegate’s appointment and ballot,
majority decisions, aggregate funding history and final poll counts as JSON.
The roster and assignment indexes refer to the same actors as the wallets.
The actors array gives the order for the balance
and reputation arrays, signer indexes and bond owners. Each event's bonds
describe that question only. The final three actions repeat the original
refunded bond positions. Count each bond once, using its latest position.

The JSON records `resubmissionDays` (7) and `resubmissionDelaySeconds` (14).
In `events`, the following actions add fields to `resubmission`. Times use
ISO 8601 UTC. The shared `expiryHash` points to the original refund artifact.

| Action | Fields and checks |
| --- | --- |
| `Refund` | `expiryHash` equals the event’s `artifact`. `eligibleAt` is 14 seconds after `settledAt`. |
| `EarlyResubmission` | `attemptedAt` is before `eligibleAt` and `earlyBlocked` is true. No submission hash exists yet. |
| `Resubmit` | `submittedAt` is at or after `eligibleAt`. The new `submissionHash`, `revisedTitle` and `status` identify a pending draft. The event’s `question` still names the original. |
| `CheckQueue` | `queueCheckedAt` is at or after `submittedAt`. The draft and expiry hashes match the preceding records. |

Approval and initial funding transactions
are checked during setup or deposit and omitted from this record. Private
keys stay in the worker. The chain disappears on cleanup. The record
cannot independently reconstruct its blocks. API and contract updates
are separate operations. Any mismatch stops the run. This exercise leaves
the ordinary application ledger, personal wallets and shared development
chain untouched.

**PC ledger** reads the latest position on each bond. The two referring groups
set a 100 PC proposal bond, 50 PC challenge bond and 5 PC appeal bond.
For this trial each losing bond sends 5 PC to the treasury. A successful
challenger receives 95 PC, a proposer facing a failed challenge receives
45 PC and a failed bonded appeal pays only the fee. These terms leave
the app’s defaults unchanged. At the first ruling, the proposal and
challenge deposits stay locked. A juror verdict moves no funds. Only
the final outcome pays. Nell loses both challenges and receives no reward.

| Posted | Returned | Slashed | Rewards from slashes | Treasury from slashes | Still held |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 970 PC | 660 PC | 310 PC | 280 PC | 30 PC | 0 PC |

**People** shows the 29 profiles. Reputation starts at zero. The worker
compares stored totals to reputation events. Dion earns 5 points at settlement.
Jo earns 10 and Sam earns 8. Eli, Bea and Sol each earn 4 for the two council decisions. Noor earns 2 for the final ruling. The expired case earns no outcome points. Inez
earns 2 for winning hers. Open Eli’s profile after both cases settle for
**Trusted reviewer** and the Library Circle council badge. Compare Rex’s dated
disclosure finding with Inez’s successful appeal. [Community badges](question-review.md#community-badges)
and points have no effect on voting weight.

For the focused tests, install Foundry and the local PostgreSQL tools used
by the crowd setup. Run from the repository root.

```sh
pnpm contracts:build
RUN_CROWD_SANDBOX_TESTS=true node --import tsx --test scripts/crowd/feed*.test.ts
```

The cards above the saved questions show the latest voter and comment.
Select the vote count for the full list of fictional participants, or the
comment count for the conversation. In **Happening now**, choose **Comments**
to follow all four conversations. **Hide simulation** leaves the run going.
**Stop feed** ends the trial without publishing results. Reload to rejoin
an active run or select **Last run** to reopen the latest trial until the
server restarts or a new trial replaces it.

Each update corresponds to a checked local API response, including the
expected refusal of an early submission. The server sends
indices into the fictional cast and script, timestamps, checked bond
amounts, test-chain receipts, artifact references and reputation totals. The client
requests changes roughly twice per second while the feed is visible and
recovers missed events on return. Individual answers and voting credentials
stay off this stream. After closing, the worker compares each poll's tally
and acceptance history with the submitted votes and checks the published
comments against their authors and text. Each review position must agree
with the question’s treasury ledger. A complete run has **400 votes,
72 comments, 89 review actions, 38 funding updates, eight device checks and seven delivery checks**. All four results appear together
after the checks and cleanup succeed. The demo operator can still read votes.
Fictional public participation leaves the visibility rules for real users
unchanged.

## Reproduce the trials

Follow the [crowd setup](crowd-simulation.md) for Node, pnpm, Prisma and
PostgreSQL. The browser trial also needs `pnpm exec playwright install chromium`.
Run each command separately from this checkout. Each creates one fictional
poll on its own temporary database and loopback API. There is no target URL.
A failed check exits nonzero. Redirect stdout for aggregate results.

```bash
pnpm --silent simulate:sustained --seconds 300 --rate 35 --seed 73 > sustained.json
pnpm --silent simulate:network > network.json
pnpm --silent simulate:outage > outage.json
pnpm --silent simulate:recovery > recovery.json
pnpm --silent simulate:browser > browser.json
```

For a short trial use `pnpm simulate:sustained --seconds 15 --rate 10` or
`pnpm simulate:browser --smoke`. The browser smoke trial covers one desktop
visit. To verify service startup, teardown, interruptions and the recovery
burst alongside the fast checks, run the following.

```bash
RUN_CROWD_SANDBOX_TESTS=true RUN_CROWD_NETWORK_TESTS=true RUN_CROWD_RECOVERY_TESTS=true pnpm test:crowd
```

## Sustained visits

The default schedule spreads 30 new visits per second over 180 seconds.
Choose 5–40 per second for 15–300 seconds in 15-second steps. Use an
unsigned 32-bit seed to reproduce the mixed roles, answers and pauses.
Returning visitors obtain their passes in setup. The generator schedules
each arrival independently of previous response times. A delay of at least
one second or 600 unfinished visits causes a skipped arrival and fails the run.

The report divides actual starts into 15-second intervals. Each interval
must contain at least 95% of its scheduled volume, a first vote and no
unexpected errors. All planned visits must still finish. Calls starting
after the schedule ends appear separately under `traffic.drain`. The peak
session count in each interval is sampled at arrivals. A zero in the last
drain can coexist with requests finishing there. The trial also needs at
least two overlapping server requests and a peak of at least five times the
arrival rate in active visits, capped at 200. Participants can be reading
or thinking during that time. Verification limits the final return visits
to groups of 40.

### Local measurements · 28 December 2026

Two runs used the same five-minute schedule on one Apple M2 Mac with
Node 22.23.4 and PostgreSQL 17.11. Each planned 7,875 voters, 1,575
discussion readers, 525 help seekers and 525 first submissions after closing.
Trials include a reading and decision period, so visits finish after the
five minutes. The p95 column shows the time within which 95% of first
vote requests completed, including the response body.

| Host activity | Visits | Peak visits | Peak API calls | Vote median | Vote p95 | Vote p99 | Slowest interval p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development and builds | 10,500 | 335 | 75 | 9 ms | 130 ms | 581 ms | 864 ms |
| Launcher without parallel builds | 10,500 | 324 | 29 | 8 ms | 11 ms | 19 ms | 12 ms |

Both runs finished all 20 intervals and all 64,519 measured calls without
an unexpected failure. Of these, 50,380 calls were participant activity.
The first run preceded the update to storage failure handling. The repeat
included that change. Neither sustained run deliberately stopped storage.

The expected support, oppose and abstain totals were 4,098, 2,994 and 783.
Each run requires exactly that distribution, one distinct stored ballot
and matching acceptance event per voter, and no reward receipts. This mix
adds 525 quick duplicate sends, 1,050 exact retries while open, 1,050 after
closing and 525 attempts to change the original choice. The three kinds of
repeat must preserve the original vote. Changed and late first submissions
must be refused. The [measurement guide](crowd-simulation.md#how-to-read-the-measurements)
describes the other metrics. Host work, process scheduling and fixture
startup vary. These runs cannot isolate causation or establish capacity.

## Interrupted connections

A one-use loopback listener handles one exact prepared submission to its own
API. It can cut the connection before delivery, cut it after a separate
status read confirms the commit, or withhold the reply until the client's
three-second deadline. The normal API client and UI wait up to ten seconds.
The interrupted traffic is recorded in `cases` separately from the ordinary
setup and verification calls.

| Interruption | Status before retry | Exact retry |
| --- | --- | --- |
| Before delivery | Unconfirmed | Created one ballot |
| Lost reply after commit | Accepted here | Returned the original |
| Timeout after commit | Accepted here | Returned the original |

The three choices each appeared once. All three exact repeats after closing
preserved acceptance. The browser test suite separately stalls a send for the
full UI timeout, interrupts the first status check, and verifies that only a
deliberate retry sends the same request again.

## Service loss and return

The lifecycle controls are private to the test process. They signal the
children created for that run. The API returns on the same address and
PostgreSQL uses the same temporary data directory. No restart route is
installed on the application.

- **One service at a time.** An API outage interrupted delivery. With the
  database down, a new vote and an earlier voter's check both returned
  503 with caching disabled. After recovery, old receipts matched, the
  two interrupted votes each entered once on retry, and a new late vote
  was refused. Four ballots and four acceptance events gave 2, 1 and 1.
- **A crowd reconnects.** Of 300 pass holders, 60 had voted before the API
  stopped. The other 240 tried while it was unavailable. All 300 checked
  after restart. Only the 60 earlier acceptances were present. Releasing
  200 explicit retries together preserved those 60 and added 140. The last
  100 first deliveries reached the server after closing and were refused.
  All 200 accepted votes could still be checked and replayed after closing.
  The exact totals were 67, 67 and 66. The report separates outstanding
  client requests from `recoveryPeakVotes` measured inside the API.
  Both peaks reached 200 in the launcher run. The p95 for these requests
  was 433 ms, including both original receipts and new acceptances.
- **Closing during recovery.** A [database test](../apps/api/src/vote-submission.db.test.ts)
  lets a real close transaction finish after an open-poll read but before
  the write. The delayed vote gets a conflict and adds no ballot or event.

## Browser measurements

The browser run builds an isolated production copy of the web app and
opens fresh Chromium contexts at 1440 × 900 and 390 × 844. It measures the
homepage, the global feed, opening the poll in the testing view, getting a
pass, voting and checking the submission. A test account and the fixture
issuer are created through the API. Playwright maps only the temporary
frontend's API calls to the disposable service. The API allows that one
frontend origin. There is no production identity flow.

| View and condition | Home | Feed | Ballot page | Pass | Vote reply or warning | Check |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop · baseline | 264 ms | 558 ms | 664 ms | 179 ms | 150 ms | 101 ms |
| Phone width · baseline | 145 ms | 488 ms | 920 ms | 166 ms | 158 ms | 89 ms |
| Desktop · readers | 328 ms | 1858 ms | 2131 ms | 216 ms | 345 ms | 364 ms |
| Phone width · readers | 268 ms | 649 ms | 1173 ms | 224 ms | 186 ms | 290 ms |
| Desktop · readers · lost reply | 437 ms | 1207 ms | 1466 ms | 237 ms | 439 ms | 137 ms |
| Phone width · readers · incomplete reply | 203 ms | 772 ms | 1283 ms | 200 ms | 181 ms | 162 ms |

Eight background readers completed 4,316 global feed calls with zero
unexpected failures across the four loaded visits. A database test suite
was running on the same host. A separate repeat with no other test suite
running completed 6,652 feed calls. Individual times varied in both directions.

| Repeat with eight readers | Feed | Ballot page | Vote reply or warning | Check |
| --- | ---: | ---: | ---: | ---: |
| Desktop | 199 ms | 504 ms | 145 ms | 71 ms |
| Phone width | 209 ms | 437 ms | 474 ms | 74 ms |
| Desktop · lost reply | 277 ms | 508 ms | 147 ms | 74 ms |
| Phone width · incomplete reply | 193 ms | 451 ms | 149 ms | 83 ms |

The two interrupted visits deliberately lose the reply or return incomplete
JSON **after** the real API accepts the vote. The vote time in these rows
ends at the uncertain message. Each check must then recover local acceptance
without another vote request. Six receipts must match six distinct acceptance
events and a practice result of 3, 3 and 0. Horizontal overflow, a failed
background reader or a runtime error fails the run. Measurements include
browser automation and local routing overhead. Timing values are individual
observations, with no pass threshold. The phone uses an emulated viewport
on the same computer.

## Remaining limits

The exercises use demo credentials, readable fictional answers, one host,
orderly stops and retained storage. Neither power loss during a write nor
failover to a separately governed operator has been demonstrated. Local
tally checks cannot prove independent inclusion or private participation.
An interrupted visitor has no automatic offline queue or extra time.
Establishing reception across multiple operators requires its own evidence
through the inclusive cutoff, plus a way to seek review if records are missing.
