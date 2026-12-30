# Popular Consensus MVP

Popular Consensus is a local town square for asking questions, trying a ballot and checking what happened afterward. Start with the [local demo](#local-run) or see [what still needs work](docs/decentralized-protocol-roadmap.md#current-focus).

**Practice only. Use fictional people and answers.** The demo operator can see votes. Anyone with access to the demo can switch roles, join a members-only group or reset its data. A count of one can reveal the answer. Keep the app on your computer.

## Protocol Replay Kit

The EF grant-facing protocol surface lives in `grant/ef-protocol-replay-kit`. It is intentionally narrower than the social platform: event and artifact schemas, replay verification, tamper detection, archive/export evidence, and protocol/platform dependency boundaries.

For a backend-only review path, run:

```bash
pnpm grant:check
```

This generates `artifacts/grant-demo/full-lifecycle-report.json`, verifies the clean replay path, confirms a tampered result produces `Mismatch`, checks that protocol packages do not depend on platform packages, and runs the replay package tests.

For a DB-backed API replay run against the public civic-record endpoints, start local Postgres and run:

```bash
pnpm grant:api-replay
```

For a local-chain replay proof, run:

```bash
pnpm grant:chain-replay
```

This starts an ephemeral Anvil RPC, deploys the protocol modules, drives the credential/question/ballot/tally/challenge/finalize/archive lifecycle, and verifies the emitted contract logs through `pc-replay verify-chain`. The current evidence mode is local, not a public-chain deployment or externally reviewed production cryptography implementation.

For the local cryptography evidence inventory, run:

```bash
pnpm grant:crypto-review
```

This writes current privacy/integrity checks plus explicit production non-claims to `artifacts/grant-demo/crypto-review-report.json`.

For threshold custody hardening evidence, run:

```bash
pnpm grant:threshold-custody
```

This writes `artifacts/grant-demo/threshold-custody-report.json` and checks malformed committee/share cases without claiming production distributed key generation.

For checked replay test vectors, run:

```bash
pnpm grant:replay-test-vectors
```

This writes clean and tampered fixtures under `packages/replay/test/fixtures/` and verifies their expected `Verified` or `Mismatch` status.

For contract access-control assumption evidence, run:

```bash
pnpm grant:contract-hardening
```

This checks grant-critical mutating contract methods for split-module coverage, steward guards, open-participant method assumptions, unauthorized-call tests, and production custody non-claims.

For reviewer handoff evidence, run:

```bash
pnpm grant:reviewer-handoff
```

This writes `artifacts/grant-demo/reviewer-handoff-report.json` and records which reviewer commands require no services, Postgres, an ephemeral local chain, or both.

For the machine-readable external review packet check, run:

```bash
pnpm grant:review-readiness
```

This writes `artifacts/grant-demo/review-readiness-report.json` and keeps `formalSubmissionReady` false until EF feedback and external cryptography review are incorporated.

For the repo strategy audit, run:

```bash
pnpm grant:repo-strategy-audit
```

This writes `artifacts/grant-demo/repo-strategy-audit-report.json` and maps the monorepo/protocol-boundary strategy to concrete evidence paths.

For the external review index, run:

```bash
pnpm grant:external-review-index
```

This writes `artifacts/grant-demo/external-review-index.json` and `artifacts/grant-demo/external-review-index.md` as the reviewer-facing table of contents for commands, statuses, hashes, source snapshot metadata, and blockers.

For grant packet linting, run:

```bash
pnpm grant:packet-lint
```

This checks packet length, reusable-builder sections, abstract scope hygiene, and quick/full reviewer command docs.

For a reviewer hash manifest, run:

```bash
pnpm grant:evidence-manifest
```

This writes `artifacts/grant-demo/evidence-manifest.json` with SHA-256 hashes for the grant docs, reports, transcripts, exports, replay source, and grant scripts.

For the broadest local evidence gate, start Postgres and run:

```bash
docker compose up -d postgres
pnpm db:migrate
pnpm grant:full-check
```

This runs typecheck, repo tests, contract build, DB-backed API replay, local-chain replay, and then the quick grant checks so the final evidence manifest covers the latest generated reports.

Licensing is scoped, not monorepo-wide. See `LICENSE-BOUNDARY.md` for the protocol, grant packet, artifact, and platform boundaries.

The mission lives in `docs/popular_consensus_mission.md`. Start there for the human purpose behind the product. `docs/mission-to-mvp-traceability.md` connects that mission to the features in this repo and calls out the gaps that still need real-world proof.

## Local Run

Use Node 22, pnpm 10.24.0, Docker Compose v2 and Foundry with Forge and Anvil. The first build needs Solidity 0.8.28. From the repository root run the following commands.

```bash
pnpm install --frozen-lockfile
pnpm demo:local
```

Wait for the API to report that it is listening. Open the [homepage](http://127.0.0.1:3000), [feed](http://127.0.0.1:3000/feed) or [testing hub](http://127.0.0.1:3000/testing). Three fictional examples cover a goose's picnic seat, picnic suggestions and staged roof-repair quotes. To rehearse the sample question without a wallet, use the account selector in the testing hub.

1. As **Demo Curator**, open voting.
2. As **Demo Resident**, get a voting pass and choose an answer. Acceptance does not mean the vote was counted.
3. Switch back to **Demo Curator**. Choose **Simulate deadline**. Verify that voting is closed and no result is available.
4. Review the small-group warning. **Count and post demo result** publishes the practice total if it passes the checks. Closing an empty poll leaves the result on hold.

If a submission reply is lost, use **Check my submission** or **Retry same submission** while its page state remains available. Both preserve the original request; local acceptance still does not prove that it counted. **Get help for free** prepares a separate private checking reference before filing a free local request. No independent reviewer is assigned. See [submission checks and local help](docs/submission-checks-and-help.md).

The launcher uses loopback ports 3000, 4000 and 8545. It starts PostgreSQL on 5432 with Docker Compose unless you supply a local PostgreSQL URL in `PC_DEMO_DATABASE_URL`. It always selects the separate `pc_local_demo` schema. It ignores an inherited `DATABASE_URL`. Ctrl+C stops the app and its temporary chain. PostgreSQL data persists. Run `docker compose stop postgres` to stop the bundled database. The chain starts fresh next time.

`pnpm db:migrate` applies an additive upgrade before Prisma synchronization. Existing ballots keep their original contents and receive no invented request reference. Conflicting non-null references stop the upgrade; preserve the data and investigate rather than forcing a reset.

The browser suite runs on 3001 and 4001 with its own `pc_e2e` schema. For a local PostgreSQL server outside Compose, set `PC_E2E_DATABASE_URL`. Install Chromium with `pnpm exec playwright install chromium` before running `pnpm e2e`. The standalone database tests and API replay reset their configured database. Point `DATABASE_URL` at a disposable local database for those commands.

See the [devnet runbook](docs/local-appchain-devnet-runbook.md) to start services individually.

### Moderate new questions

Open [Question review](http://127.0.0.1:3000/moderation) from Questions.
Group owners can set a rule and appoint reviewers. Moderators can publish,
decline with feedback or suggest a better group for the author to consider.
An author can appeal a decline once for free. A different group moderator
can uphold it or reopen the draft for a fresh decision.
For bonded appeals, owners can appoint primary and reserve jurors under
**Group settings** before a challenge. The original juror and parties
cannot decide the appeal. Without an eligible primary the API declines
the filing before taking a bond. The last primary withdrawal starts a
separate wait before the first eligible reserve can hear the case.
For public groups with an approved partner and three eligible delegates,
a second deadline lets an outside appeals council step in if reserves
withdraw or fail to rule. Two matching votes decide the case. A 1–1
split waits for the third vote. The first ruling opens a filing window
of one hour by default. Each new bonded appeal has 72 hours from filing
for a decision. After that, an [independent arbitrator](docs/question-review.md#final-arbitration)
from a different approved public group has 24 hours to rule. An unresolved
appeal expires and the server returns deposits without fees or rewards.
A timely verdict survives the deadline even if the curator is offline.
[Try all three roles](http://127.0.0.1:3000/moderation?practice=1) without an
account, or see [how group review works](docs/question-review.md).

An author can [resubmit an expired question](docs/question-review.md#resubmitting-an-expired-question)
once, seven days after a neutral refund. The new draft goes to a moderator
and links back to the original dispute.

### Notifications and private messages

Sign in and open [Inbox](http://127.0.0.1:3000/inbox) for comments, review
updates and chat invitations. Select **Settings** to choose alerts and
manage blocked members. **Live P2P** connects two online browsers directly.
For [offline messages](http://127.0.0.1:3000/inbox?tab=messages&mode=offline),
both people opt in and save their respective recovery codes. Each account
can link up to five browser profiles. A new device receives future messages
only. The shortest account or message timer applies, even if unread.
Read [the inbox guide](docs/inbox.md) before replacing a lost device or
resetting an older single-browser inbox.

In the [live feed](http://127.0.0.1:3000/feed?live=1&review=devices#live-reviews),
open **Messages → Devices & recovery**. Follow one note across two devices,
watch the one-time keys retire and see Tom recover his identity on a new
phone. **Disappearing messages** shows an unread expiry and a successful
delivery. Each panel has its own **Replay** button.

### Fund a poll

As the signed-in author of an open public poll, choose **Add a funding goal**
below the ballot. By default pledges transfer as soon as the goal is
met. On eligible Support / Oppose polls you can instead choose **Require
a passing vote before collection**. In that case reaching the goal
reserves the pledges. A published result must remain open to challenges
for at least **48 hours**. A correction restarts the review. A curator
can finalize after review and resolution of all disputes. More support
than opposition collects the funds. A loss or tie releases the pledges.
Seven days after voting closes, any unresolved pledges automatically
release, even when review is still underway. Late approval cannot trigger payment.
An unmet goal expires without a charge.
See [poll crowdfunding](docs/poll-funding.md) for eligibility and examples.

### Try hundreds of fictional participants

In [Questions](http://127.0.0.1:3000/feed?live=1), select **Start live feed**
to watch 400 fictional neighbours vote on four polls and post 72 comments.
Open **Funding** after the appeals. Follow the garden pizza oven from
publication to collection. A voter challenges the count at hour 24.
A curator rejects the challenge at hour 36. An early attempt to finalize
still fails at hour 47. The oven collects 120 PC at hour 48. Open
**Funding history** for the evidence. The repair café loses and releases
100 PC. The library collected at its goal. Follow River Friends through
day seven to see all 80 PC released before a late result. Only the
disposable simulation advances its clock.
In **Moderation**, 29 accounts across four groups
handle eight new questions. About a minute in, select **Appeals**. Watch the
eight-second reserve countdown, then the separate 12-second council clock.
Both park reserves withdraw and the festival reserve goes silent. Library
Circle decides two cases 2–1. Then watch [Final arbitration](http://127.0.0.1:3000/feed?live=1&review=arbitration#live-reviews).
The third council vote never arrives for the stage amplifiers. Noor Shah
takes the case and upholds the ruling. The wildflower case misses the
deadline. Pia recovers 105 PC and Tom 50 PC. The local trial shortens the
two intervals to 72 and 18 seconds. Follow [Pia’s revision](http://127.0.0.1:3000/feed?live=1&review=resubmission#live-reviews)
through an early refusal and a fresh review on day seven. Expand the
original dispute to compare the two questions. Inspect funds in **Wallets**, compare
totals in **PC ledger** or open **People**. Look for Eli’s reviewer milestone and
Inez’s appeal win. Each badge explains what happened and which public group
granted a role. **Save record** downloads local transaction references,
deadlines, badges and balance history. Each trial runs a separate Anvil chain
with funded test wallets. It never connects to a personal wallet.
Select the vote count to see participants or the comment count to read the
thread as new comments arrive. This [live exercise](docs/resilience.md#live-votes-and-comments)
uses PostgreSQL and Foundry. The local launcher builds the contracts.

Select **Watch simulations** on the homepage or **Simulations** in the
navigation. [Open the player](http://127.0.0.1:3000/simulations) to watch
seven recorded runs, pause or skip to the checked results. With the
[local prerequisites](docs/resilience.md#watch-in-the-app) installed,
`pnpm demo:local` enables **Run live**. Each live trial uses a separate
poll and database, including when it interrupts its own services.

With local PostgreSQL 17 tools installed, run `pnpm simulate:crowd` for 300
visits with reading time, voting, help and retries. Run
`pnpm simulate:crowd --profile rush --users 500` for simultaneous voting.
Each run starts a disposable database and API, checks the count and cleans up.
See the [crowd simulation guide](docs/crowd-simulation.md) for setup and results.

Run `pnpm simulate:sustained` for three minutes of new arrivals. Use
`pnpm simulate:network` for lost replies, `pnpm simulate:outage` for API
and database interruptions, and `pnpm simulate:recovery` for a crowd
reconnecting around closing time. With Playwright Chromium installed,
`pnpm simulate:browser` measures the voting screens with and without
background readers. See the [resilience checks](docs/resilience.md).

Helpful docs:

- `docs/community-fork-and-exit.md` explains how a community can leave with its records if the shared system stops serving it.
- `docs/account-abstraction-auth.md` explains passkey and wallet login.
- `docs/erc4337-account-execution.md` documents the local smart-account execution bridge.
- `docs/data-union-mvp.md` explains the opt-in rewards model for privacy-safe reports.
- `docs/public-copy-style-guide.md` keeps public UI and docs language clear for non-technical users.
- `docs/mvp-invariants.md` lists the product promises this MVP must keep.
- `docs/decentralized-protocol-roadmap.md` tracks the longer path from local demo to public infrastructure.

Public testnet coordination lives in the `docs/public-testnet-*` files. Start with `docs/public-testnet-maintainer-checklist.md`, `docs/public-testnet-operator-runbook.md`, and `docs/public-testnet-external-input-request.md`.

To check the current MVP completion state, run:

```bash
pnpm mvp:audit
```

Use `pnpm mvp:audit:strict` for a CI-style check that fails until every roadmap item and public-testnet gate is ready. The current audit is recorded in `docs/mvp-completion-audit.md`.

## What You Can Try

The first demo is a civic community app. It lets people create an account, join public or private communities, ask questions, review unclear wording, submit a practice vote, count votes, post a result for review, discuss the result, and save the final record.

Community answers are advisory by default: they show where people stand. A community can also turn on explicit next-step rules when a result should guide a real-world action or committed decision.

Playwright e2e tests run the web app on http://localhost:3001 so a development server can stay open on port 3000.

## Current Product Surface

- Create passkey-backed or wallet-backed accounts.
- Keep a local testing hub for demo account switching.
- Create, join, and follow public or private communities.
- Ask community-scoped questions from the UI.
- Browse a question feed by community, profile, following, or open vote.
- Flag unclear questions, clarify wording, clear or keep flags, and open voting.
- Get a voting pass, submit one vote per pass and poll, check local acceptance or retry the same request, close voting, then count results.
- Prepare a private checking reference and file a free local help request without an account or voting pass.
- Review aggregate results and the assumptions behind their publication.
- Flag result problems, clear result flags, save final results, and publish question records.
- Post public discussion notes on question pages.
- Rehearse opt-in consent and withdrawal, customer approval, historical payment accounting and earned reward claims. New report sharing and delivery of retained reports remain on hold.
- Create next-step rules that explain whether an answer is a community signal, a recognized guide for action, or a committed decision.
- Inspect public records, events and archive metadata through the API.
- Keep private community feeds visible only to active members.

## Trust Model

The demo accepts ordinary answers and encrypts them on the server before storage. The same operator holds the key. Passkeys and wallets can demonstrate sign-in, but demo routes also accept selected actor IDs. The server can associate a voting pass with a person.

New votes create no social participation post. Timing, an old export, a small count or other information may still reveal who participated or how they answered. Group membership and a personal vote confer no permission to speak for a group. A result is advisory unless explicit demo rules say otherwise. Nothing here authorizes a real decision, data sale or payment.

The app uses PostgreSQL. The local chain exercises contracts and account flows separately. Replaying one server’s records checks their consistency. It cannot show whether another provider received a missing vote.

New rounds freeze their announced terms and subgroup arrangement. This does not yet establish the exact set of eligible voting rights. New rewards reports, buyer grants and delivery of retained reports are on hold: the app cannot establish permission for every included contribution from separate respondent and opt-in counts. Consent, withdrawal and existing earned claims remain available under their current access rules. See the [protocol review](docs/mvp-protocol-review-2026-12-28.md), [follow-up evidence](docs/mvp-followup-2026-12-28.md) and [delivery review](docs/derived-report-delivery-review.md) for the evidence and remaining gaps.
