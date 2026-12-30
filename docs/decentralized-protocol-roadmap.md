# Roadmap To Shared Public Trust

This tracker turns the mission in `docs/popular_consensus_mission.md` into implementation slices we can mark off as we go. The mission-to-MVP evidence map is tracked in `docs/mission-to-mvp-traceability.md`.

North star: Popular Consensus becomes shared civic infrastructure for clear questions, private votes, public result receipts, and community-led decisions. The app should create one dependable public record without putting all power in one company or institution.

The owner has clarified that people must be able to choose public or private
participation. Attendance visibility is separate from answer privacy. An
optional own-attendance statement must preserve a private ballot and equal
voting rights; private is the protective default and grants no permission over
anyone else's privacy. This direction does not claim a live MVP selector or
ratified rules.

## Status Legend

- `[ ]` Not started
- `[~]` In progress
- `[x]` Done for the current milestone

## Tracking Command

Run `pnpm mvp:audit` for the live MVP completion report. It reads this checklist, runs the public testnet evidence verifier in pending-safe mode, and prints the remaining gates. Use `pnpm mvp:audit:strict` when a non-zero exit is useful until the final gate is genuinely complete. The prompt-to-artifact completion audit is tracked in `docs/mvp-completion-audit.md`.

## Easiest To Hardest

### 1. Checkable Public Records

Goal: Every public civic record can be reproduced, checked, and exported.

- `[x]` Define predictable record lists for archives.
- `[x]` Add labels and versions for results, archives, discussion, voting passes, and next-step rules.
- `[x]` Add verification helpers that recompute hashes and validate record references.
- `[x]` Add export bundle format for community fork/replication.
- `[x]` Add optional storage adapter boundary for IPFS, Arweave, or equivalent content-addressed storage.

### 2. Public API As A Reader Layer

Goal: The API presents public protocol facts, not hidden server authority.

- `[x]` Add public civic-record endpoint for questions, events, results, archive metadata, and privacy-safe aggregates.
- `[x]` Normalize public responses around ids, hashes, statuses, and next-step metadata.
- `[x]` Add pagination/filtering for public events, archives, communities, and result receipts.
- `[x]` Add response contracts for public API v0.
- `[x]` Add replay/rebuild checks from events plus public records.

### 3. Public Audit Promises

Goal: Critical lifecycle commitments are anchored outside the application database.

- `[x]` Define minimum public promises: question versions, stakes, flags, review decisions, result receipts, next-step rules, archives, and rewards records.
- `[x]` Wire local API lifecycle actions to local contract calls or explicit devnet commit records.
- `[x]` Add indexer path from contract events into API views.
- `[x]` Add tests proving API state matches emitted commitments.
- `[x]` Add deployment/runbook for local appchain devnet.

### 4. Community Fork And Alternate Frontend Support

Goal: Communities can leave or mirror the system with their records, rules, and presentation intact.

- `[x]` Add community export bundle that includes metadata, rules, questions, events, archives, and record lists.
- `[x]` Add fork metadata and fork event type.
- `[x]` Add community frontend config record.
- `[x]` Add import/read-only replay path for exported communities.
- `[x]` Document fork and exit expectations.

### 5. Federated Social Layer

Goal: Discussion, membership, reputation, and moderation can move across clients and community forks.

- `[x]` Add basic public discussion posts on questions.
- `[x]` Add source, pro, con, clarifying-question, and moderator-note views.
- `[x]` Add moderation log and appeal records.
- `[x]` Add portable profile identifiers.
- `[x]` Add follow/topic/community discovery data.
- `[x]` Add reputation export and replay rules.

### 6. Community Rules And Legitimacy

Goal: Communities can govern process rules without handing unlimited power to the platform.

- `[x]` Add community next-step rules with community-signal, recognized, and committed-decision levels.
- `[x]` Add formal challenge appeal flow.
- `[x]` Add juror selection and conflict-disclosure rules.
- `[x]` Add governance parameters for bonds, privacy thresholds, tally windows, and reputation decay.
- `[x]` Add treasury/reward accounting beyond local demo ledgers.
- `[x]` Add transparent community-guide powers and emergency pause rules.

### 7. Portable Voting Passes

Goal: Eligibility is private, portable, revocable, and issuer-diverse.

- `[x]` Add local voting-pass types and issuer list.
- `[x]` Add issuer suspension effects and public annotations for affected questions.
- `[x]` Add revocation root and expiry enforcement.
- `[x]` Add wallet-held voting-pass import/export boundary.
- `[x]` Add ZK membership/nullifier proof integration.
- `[x]` Add multiple issuer trust policies per community.

### 8. Private Vote Counting

Goal: The single coordinator is replaced by multi-party counting with verifiable result publication.

- `[x]` Define counting-team metadata and lifecycle.
- `[x]` Add threshold public key setup.
- `[x]` Add decryption share submission.
- `[x]` Add proof/reference validation for result publication.
- `[x]` Add committee failure and replacement flow.
- `[x]` Remove single-coordinator trust from non-demo mode.

### 9. Full Protocol/Appchain As Source Of Truth

Goal: Contracts or appchain modules become canonical; API and UI become readers of public state.

- `[x]` Choose appchain/module boundary and canonical state machines.
- `[x]` Implement canonical registry, stake, challenge, poll, tally, adoption, and archive modules.
- `[x]` Move protocol-owned database writes behind event ingestion or protocol transaction results.
- `[x]` Add independent client/indexer replay.
- `[x]` Add upgrade/governance safety model.
- `[ ]` Run public testnet with independent operators.

### 10. Community Rewards MVP

Goal: Communities can govern opt-in privacy-safe reports without exposing individual responses.

- `[x]` Add rewards-rule proposal and activation records.
- `[x]` Add member opt-in consent and future-use revocation records.
- `[x]` Add minimum-group-size report publication from public result receipts.
- `[x]` Add customer access grants with purpose and license hashes.
- `[x]` Add shared-value routing into community funds, member rewards, and operator rewards.
- `[x]` Add public API, protocol transaction records, community export references, and focused DB-backed lifecycle tests.
- `[x]` Document rewards MVP boundaries and privacy guardrails.

## Current Focus

### 30 December · Linked devices, key recovery and forward secrecy

- [x] Let members [link up to five browsers](inbox.md#link-or-recover-devices) under one messaging identity. Allow individual revocation and complete device replacement. Preserve unexpired single-browser history until an explicit reset.
- [x] Generate a recovery code on the client and store only the wrapped account signing key at the service. Restore the messaging identity for future messages. Keep prior message keys and local history out of the backup.
- [x] Implement [forward secrecy for offline delivery](inbox.md#forward-secrecy-for-offline-delivery) using signed, single-use receiving keys and fresh ephemeral keys per device. Retire delivery keys after decryption, bound local history by expiry and pause sending on pool exhaustion.
- [x] In the [live feed](resilience.md#encrypted-delivery-in-the-live-feed), verify separate copies, key retirement, revocation, an incorrect code, recovery without historical delivery and a new message. Keep the disappearing-message replay and live P2P chat.

### 30 December · Encrypted offline messages and disappearing history

- [x] Keep live WebRTC chat as the default. Offer [offline delivery](inbox.md#try-offline-messages) when both members register a browser. Encrypt messages locally and warn when a contact’s key changes.
- [x] Give each member a retention limit and each sender a timer. Apply the shortest limit from acceptance. Support early deletion, clearing history, blocking and revocation. Remove expired envelopes while inboxes are idle.
- [x] Show a missed delivery, a shorter recipient limit, successful decryption and both empty inboxes in the [live feed](resilience.md#encrypted-delivery-in-the-live-feed). Replay the observed stages without publishing private content.
- [x] Exercise signed-in delivery across a reload, a disconnected browser, a missing key and replacement-key approval. Keep direct chat available without offline enrollment.

### 30 December · Resubmission, notifications and private chat

- [x] Let the original author [resubmit a question](question-review.md#resubmitting-an-expired-question) seven days after a dispute expires without a verdict. Link one revised draft to the original, keep its audience and require a fresh moderator decision. Preserve the old case, refunds and dispute history. Publication creates a separate question and poll.
- [x] In the [live feed](resilience.md#live-votes-and-comments), show Pia’s early refusal, revised planting plan and Robin’s check of the original dispute in the moderation queue. Preserve the refund receipt and prove the new draft changes no balance.
- [x] Provide a [personal inbox](inbox.md) for signed-in accounts. Let members choose alerts for comments, editorial decisions and resubmission eligibility, and private chat requests. Limit notifications to current permissions and track unread items across visits.
- [x] Add invitation-only one-to-one text chat over a direct WebRTC data channel. Separate notification preferences from permission to receive invitations. Verify acceptance, delivery, blocking, logout and session expiry. Keep text out of the API, public activity and exports.

### 29 December · Final arbitration and automatic refunds

- [x] Give every new bonded question or result appeal a fixed handoff 72 hours after filing and an automatic refund deadline 24 hours later. End earlier authority at handoff even if the primary is silent, the council has fewer than three seats or no majority, or the curator disappears. Store the deadlines and never restart them on reassignment.
- [x] Let a [preappointed independent arbitrator](question-review.md#final-arbitration) from a separate public group accept an eligible case without the curator, disclose conflicts and rule before the deadline. Preserve partial council votes. Keep restricted material inside the group.
- [x] Sweep overdue appeals at startup and while the API runs. Preserve a timely verdict. Otherwise record expiry without a verdict, return the original deposits without a fee or reward and block publication or collection on the expired case. Keep separate filing rights on a remand.
- [x] In the [live simulation](resilience.md#live-votes-and-comments), compare a final ruling after a 1–1 council split with a silent jury and missed final deadline. Verify each refund against the API ledger and test-chain transfers. Include the clocks, disclosures, ruling or expiry receipt, and wallet changes in the download.

### 29 December · Mandatory challenge period for conditional pledges

- [x] Require at least [48 hours after publication](poll-funding.md#finalization-and-disputes) to challenge the result of a fully pledged vote-dependent campaign. Start from the server’s publication record. Honor longer community periods. Restart review for a corrected or restored result. A rejection that leaves the count unchanged does not shorten or restart review.
- [x] Show the publication time, earliest finalization and seven-day release deadline to authors, curators and backers. Keep dispute and appeal checks in force after hour 48. If review ends at or beyond the release deadline, return the credits. A late result cannot collect them.
- [x] In the [live feed](resilience.md#live-votes-and-comments), file an oven tally challenge at hour 24 and reject it at hour 36. Verify that both the oven and the uncontested café block finalization at publication and hour 47. Finalize at hour 48. Save the review times, evidence, rulings and outcomes in the trial record.

### 29 December · Seven-day release for conditional pledges

- [x] Return all reserved credits to backers [seven days after voting closes](poll-funding.md#finalization-and-disputes) if a full conditional campaign has no verified final result. The earlier of actual closure and the announced close starts the 168-hour period. A pending dispute, missing tally or absent curator cannot extend it.
- [x] Show the rule before authorization, update the deadline when a poll closes early and confirm release from the server. Free credits can back another project even after an outage. A delayed result can finalize the poll without reactivating pledges.
- [x] Demonstrate [four campaigns in the live feed](resilience.md#live-votes-and-comments) with 400 fictional voters and 72 comments. Follow River Friends through a simulated week. Verify the three wallet reservations on each day, all 80 PC available again on day seven and zero collected after late approval. Export the deadline and the late result separately.

### 29 December · Three council votes and optional poll approval

- [x] Refer an eligible public appeal to three distinct [outside delegates](question-review.md#standing-appeal-jurors). Check conflicts and membership for each ballot. Record each vote, including dissent. Two matching votes decide the case. A 1–1 split keeps the appeal open and every deposit in escrow.
- [x] Enforce the same majority on the simulation chain. Reject duplicate and late votes. Let people inspect each member’s choice, running tally, conflict disclosure and receipt in [Appeals](resilience.md#live-votes-and-comments). Award service to actual voters. Settlement still requires a separate action.
- [x] Let authors [require a passing vote](poll-funding.md) on eligible public polls before taking pledges. Confirm the rule with each backer. A full goal stays reserved until the server verifies the final individual tally or the seven-day deadline arrives. More support than opposition collects the pledges. A tie or loss releases them. Abstentions do not affect the comparison.
- [x] Show both 2–1 rulings and three funding outcomes beside live voting. The library collects at the goal. The oven collects after approval. The repair café reaches its goal and releases every pledge after losing. Save council ballots, funding rules, final counts and evidence references in the trial record.

### 29 December · Initial cross-community council and poll crowdfunding

- [x] Allow public groups with different owners to agree on outside review. The partner nominates delegates and the referring group accepts that partner before a challenge. A delegate must be independent of the referring group and the dispute. Verify eligibility again before ruling.
- [x] Start a separate council deadline at the first reserve assignment. If no local reserves qualify, measure the delay from reserve eligibility. Keep the same deadline through further withdrawals. Distinguish signed withdrawals, lost eligibility and silence in the evidence. Keep deposits locked until settlement.
- [x] Show [both council referrals](resilience.md#live-votes-and-comments) alongside voting. The park reserves withdraw. The festival reserve times out. The initial single-delegate trial upheld one ruling and overturned the other. The new trial uses three delegates. The two case histories, clocks, receipts and public badges survive a page reload.
- [x] Let a signed-in author add [one optional goal](poll-funding.md) to an open public poll. Reserve each authorized pledge against the backer’s available demo balance. Collect once for the author when the goal is reached. Release reservations on cancellation or an unmet deadline. Keep the vote independent.
- [x] In the initial trial, verify a 120 PC funded oven and a repair café closing at 70 of 100 PC. Include aggregate funding history in the saved trial record. Keep these demo balances separate from the test chain for moderation bonds.

### 29 December · Reserve jury after the last withdrawal

- [x] Let a group owner appoint primary and reserve jurors before a challenge. Separate the roles in group settings, public profiles and exported review records. Require a qualified primary before charging a bond.
- [x] Start one persistent escalation deadline when the last eligible primary steps aside. After the deadline, require the earliest eligible reserve to clear conflicts before deciding. Keep the same appeal, evidence and deposits.
- [x] Rehearse [two jurors withdrawing](resilience.md#live-votes-and-comments) with signed actions and a live countdown. Verify the 155 PC hold through the handoff and verdict. A reserve who never rules receives no service points.

### 29 December · Escrow through appeal and community badges

- [x] Hold disputed bonds and outcome rewards through the appeal window and every timely appeal. Record the terms at the first ruling and settle the final outcome once. Apply the rule to the API’s question and result challenges and to the live simulation’s funded question escrows.
- [x] Show [three settlement paths](resilience.md#live-votes-and-comments) beside live voting. The quiet hour goes unappealed. The water station waits for a late verdict. The original costume swap trial demonstrated an early reversal. The council trial now exercises a later reversal after a silent reserve. Include deadlines, settlement times, receipts and earned badges in the run record.
- [x] Show public group roles and [evidence for badges](question-review.md#community-badges) on profiles. Record achievements as cases settle, expire group conduct findings after 90 days and exclude private participation, unresolved claims and reversed findings.
- [x] Let a curator request settlement in the app. Block early opening or finalization. Keep already paid legacy challenges closed and preserve the original terms for new rulings.

### 29 December · Funded wallets and appeal jurors

- [x] Fund 14 fresh test wallets with 150 PC each. Move bonds through two group escrows and verify the signer, receipt, token movement and balances against the registry before announcing the action.
- [x] Support standing appeal appointments in group settings. Require appointment before the challenge, exclude the parties and first juror, and require a separate conflict disclosure. Block a filing with no eligible appeal juror before taking a bond.
- [x] Show an upheld appeal and an overturned appeal in [the live feed](resilience.md#live-votes-and-comments). Let observers inspect both rulings, track the corresponding transfers and save the local record.

### 29 December · Live moderation, curation and reputation

- [x] Run six scripted cases through the local API beside the 300-person feed. Show consent to redirect, both outcomes of a free editorial appeal and separate bonded challenge appeals.
- [x] Let authors appeal a decline once in the group queue. Exclude the author and the original reviewer from the ruling and any reopened publication decision.
- [x] Show the two groups’ registry entries, per-account PC changes and reputation from stored records. Match the bond ledger with the treasury, verify point changes and reject inconsistent snapshots.
- [x] Show aggregate reputation on public profiles, in the account view and beside the feed. Preserve equal voting weight.

**Next decisions for a pilot**

- [ ] Agree on a recovery policy for legacy appeals filed without deadlines. Review how to handle another revision after an author withdraws the single linked draft.
- [ ] Before a pilot, independently review the messaging protocol, client distribution, key verification, metadata and abuse limits. Evaluate encrypted device-to-device history transfer, key changes after compromise, recovery code rotation and relays for live chat. The current recovery flow intentionally excludes historical messages.
- [ ] Before real payments, agree on recipients, dispute and refund rules and custody. All current campaigns use demo credits.
- [ ] Review badge thresholds, correction requests and conduct expiry with pilot groups. Evaluate whether two completed appeals are enough evidence for the reviewer milestone.
- [ ] Establish separately controlled jurors and custody. Define a fallback for an unavailable reviewer of a free editorial appeal.
- [ ] Validate other governance settings and design recovery from partial API and chain failures. Funded transfers currently run only on the disposable simulation chain. A mismatch stops the trial and discards its state.
- [ ] Review consent for private participation rewards across account totals, public events, exports and protocol records. A receipt holder can currently nominate an account without that account opting into public attribution. The live trial creates no participation receipts.

### 29 December · Group moderation before posting

- [x] Let owners opt in to [question review](question-review.md), set a public rule and appoint direct members without granting wider poll powers.
- [x] Keep unpublished drafts out of the feed. Require feedback on declines and suggestions. Exclude authors from decisions on their own questions.
- [x] Move a public draft only with author consent and a fresh destination review. Keep restricted submissions in their group and existing polls unchanged.
- [x] Provide a practice queue for all three roles, plus database and browser checks for consent, group boundaries and duplicate decisions.

**Before a pilot** agree on how long to keep private drafts and feedback,
how long an appeal can wait, and when later edits need a new review. The
current queue covers initial publication. Voting and tally review are separate.

### 29 December · Live participation in Questions

- [x] Show simulated polls alongside saved questions in the [live feed](resilience.md#live-votes-and-comments). Display named votes and comments only after successful API actions in a disposable local database.
- [x] Let observers follow three conversations, expand a thread or participant list, reconnect to a running trial and hide or stop the simulation.
- [x] Check the original 300 votes and 54 comments, expanded to 400 votes and 72 comments in the four-poll trial. Withhold breakdowns until every tally matches the stored records.

**Still open.** The fictional cast demonstrates visible participation.
Keep real participants' choice of public or private participation independent
of ballot secrecy. No real account activity enters this stream.

### 28 December · Simulations in the app

- [x] Link [Simulations](resilience.md#watch-in-the-app) from the home page, navigation and testing hub. Show seven recorded trials with playback controls and a phone layout.
- [x] Start and stop a fresh trial in the local demo, rejoin after a refresh and surface progress without adding test traffic to saved polls.
- [x] Check the final tally against planned votes and acceptance records before displaying the breakdown. Distinguish recorded playback from a live local trial.

**Still open.** The timeline shows what the local test observed. It cannot
establish independent inclusion, guarantee service through a deadline or
demonstrate private voting. Keep the choice of public or private
participation separate from answer visibility.

### 28 December · Voting through interruptions

Starting from `6594af1`, [five local checks](resilience.md) now cover
sustained arrivals, a disconnected client, API and database loss, a crowd
returning after restart, and Chromium on desktop and phone-sized screens.

- Repeat 10,500 visits over five minutes of arrivals. Both runs reconciled 7,875 intended votes against the exact acceptance history and published practice totals. The vote p95 was 130 ms during development and 11 ms without parallel builds. Inspect each 15-second interval separately.
- Stop a send before delivery, drop a committed reply and hold another until timeout. Keep the answer in the open page for checking or explicit retry. Require positive confirmation before showing acceptance.
- Restart the API and PostgreSQL separately. Keep storage failures distinct from a duplicate. In a 300-person recovery trial, preserve 60 previous votes, accept 140 new votes on retry before close and refuse all 100 first deliveries after close.
- Exercise the closing race with a real database transaction. Compare browser journeys with and without eight concurrent feed readers. Loaded confirmation times varied from 145 to 474 ms across two six-visit runs. Preserve the distinction between local acceptance and independently verified counting.

**Still open.** The demo has one receiving service. It cannot accept a
new vote during complete downtime. Test independent receiving routes,
continuous coverage through closing, protection for people excluded by an
outage and time to seek review. Repeat with real sign-in, measured mobile
networks and physical devices. No new rule grants an extension or makes
the device clock authoritative. Public or private participation remains
the intended choice, separate from ballot privacy.

### 28 December · Concurrent visitors and repeat submissions

The [crowd simulation](crowd-simulation.md) starts from MVP `e8d9634`.
A disposable PostgreSQL cluster and local HTTP API let hundreds of fictional
visitors share a poll without touching saved demo records. The mixed profile
includes reading time, voting passes, discussion, help, checks and late
submissions. The rush profile isolates a simultaneous wave of votes.

- Run 300 and 500 mixed visits, then 500 and 600 simultaneous voters. Compare the original answer totals, returned acceptances, poll history, stored ballot count and saved result. Track active sessions separately from peak API requests.
- Fix a timing window exposed by rapid retries. Eleven of 240 closely spaced repeats initially received a misleading refusal. After the fix all 240 returned their original acceptance with one ballot per pass. The regression test also checks permission before looking up submission history.
- The next local checks above extend this baseline. One host and demo credentials cannot establish production capacity or private participation. The two-right proof experiment below remains separate.

### 28 December · Private-proof relation, backend and artifact pins

The [protocol proof follow-up](https://github.com/mstrbstrd/popular-consensus-protocol/blob/codex/reception-review-rehearsal/conformance/private-proof-results.md)
continues from `c87a6e9`; this MVP documentation starts at `49901c1`. Parallel
owners supplied the fixed two-right/three-option relation and encoder, trusted
artifact loader and twenty frozen independent stories. The coordinator owns
the genuine backend rehearsal, verification records and integration.

- `[x]` Define and exercise scoped-right/instruction/choice/arithmetic constraints with four independently expected salted SHA-256 anchors. Accepted rows bind actual right labels, preventing a same-size registry substitution.
- `[x]` Pin the optional Circom/snarkjs/circomlib toolchain outside the dependency-free protocol core. Validate bounded artifact metadata, exact byte digests and separate expected statements; refuse sender-selected keys, manifests and success flags.
- `[x]` Verify 277 protocol tests plus structural and document/Python conformance. Compiled-WASM checks cover three valid witnesses and re-anchored invalid application inputs. Prior frozen expectations and readiness remain unchanged.
- `[x]` Verify the published prepared-parameter hash/transcript and local circuit-specific key against the corrected R1CS/setup. Generate and verify genuine proofs for two, one and zero accepted instructions; separately replay retained proof records with the pinned key and expected statements. Keep the result SyntheticRelationVerified with full private-tally reliance held.
- `[x]` Freeze reviewed source/R1CS/WASM expectations before proof generation. Build in fresh staging and give the prover verified byte snapshots; package permitted verification artifacts without witnesses, salts, rosters, ballot rows or raw histograms.
- `[ ]` Establish real eligibility/source/intent, complete reception/history, independent setup/control/reproduction, operational privacy, qualified review and safe disclosure before any real private collection or expanded full-tally claim.

The proof experiment preserves the public/private participation direction and
Private ballot setting; it adds no live MVP selector. It leaves full RTV09,
count reliance and publication held. The MVP imports no proof dependency or
runtime behavior. No new north-star decision is required for this bounded
engineering work.

### 28 December · Scoped rights, private-tally boundary and visibility choice

The separate [protocol follow-up](https://github.com/mstrbstrd/popular-consensus-protocol/blob/codex/reception-review-rehearsal/conformance/rights-tally-visibility-results.md)
continues from `be4d814`. Three parallel owners delivered the scoped-right
ledger, reference arithmetic/separate Python check, and independently frozen
expectations plus participation-choice boundary. The coordinator integrated
and reviewed the handoffs. No protocol experiment enters the MVP runtime.

- `[x]` Exercise one accepted instruction per supplied round right, duplicate-pass retries, same-right recovery without history access, effective issuer recall and exact-set substitution holds in the fictional protocol custodian.
- `[x]` Exercise restricted reference arithmetic, malformed/wrong/missing inputs, exact period binding and legitimate zero participation. Keep full private verification Unsupported, count reliance Hold and publication unauthorized.
- `[x]` Record selectable Private/PublicParticipation in the north star and exercise a limited own-attendance statement with current consent, queued-change and caller-mutation checks. Preserve the Private ballot setting and voting right.
- `[x]` Verify 244 protocol tests plus structural/document/Python checks; freeze 22 new internal stories without changing the earlier 33 or readiness record.
- `[ ]` Establish real eligibility/private right association, independent source/control evidence, a reviewed private-proof relation/backend and pinned verification artifacts. A backend-readiness note identifies the integration prerequisites; no backend or real private collection is enabled.
- `[ ]` Verify actual consent/direct-receipt association, combined disclosures and equal usability before adding a participation-mode selector to the product. Full-private RTV09 and proxy-prior-filing RTV08 remain open.

The [experiment boundary](https://github.com/mstrbstrd/popular-consensus-protocol/blob/codex/reception-review-rehearsal/experiments/rights-tally/README.md)
explains the trusted fixture premises. Reference arithmetic is not a private
proof or a count of independently established people. This update changes the
MVP mission/roadmap only; earlier app checks remain 92 API and 23 browser cases,
with three optional chain cases skipped. Independent operators, readers,
security review and production privacy remain open gates.

### 28 December · Submission checks, free filing and report delivery

This follow-up starts from `8d95fba` on `codex/mvp-review-homepage`, checked against protocol draft `44a2ea2`. Three owners implemented separate local slices, integrated and verified together by the coordinator. The protocol draft remains unratified.

- `[x]` Provide a local demo submission-status check that cannot cast another vote. Check current pass validity and question access before protected history, return only local acceptance or an unconfirmed local outcome, and keep independent count inclusion unconfirmed. Exact retries preserve the original effect even after close; a changed answer/affiliation or a new reference cannot add another vote for the same demo voting pass. The anonymous/production branch gains no status or recovery capability from this demo.
- `[x]` Provide a free local help filing with a separate random checking reference prepared before the first network request, optional versioned context and no account/vote identity or answer. Exact retries preserve one case and its original filing time; changed details conflict. A local receipt assigns no independent reviewer and changes no vote, result or deadline.
- `[x]` Apply the contribution-permission hold at creation, legacy report delivery and export boundaries. Known hashes, old grants and nested report bodies cannot bypass the hold. Preserve ordinary permitted public result receipts and earned accounting/claim rights; never rewrite an immutable composite under its old hash to conceal withheld fields.
- `[x]` Limit consent summaries to the owner or a current community curator and scope question-linked ledger entries to the current reader's permitted questions. Keep a separate accounting view when report bodies are withheld. A filtered total or empty visible collection cannot establish a complete history or absence of an obligation.
- `[x]` Verify the combined changes: 92 API tests passed with three optional chain cases skipped, all 23 browser cases passed, workspace type checks passed, and the isolated API lifecycle replay verified all 10 checks. Workspace tests, including 20 contract tests, also passed. The additive upgrade passed on existing and empty schemas and stopped on conflicting synthetic references without deleting either row. See the [follow-up evidence](mvp-followup-2026-12-28.md).

Exact voting-right eligibility, credential recovery, genuinely independent reception/review, joint disclosure review and contribution-specific permission evidence remain open. No completion claim for these gates follows from the local slices above.

The focused evidence is in [submission checks and retries](../apps/api/src/vote-submission.db.test.ts), [idempotent local help filing](../apps/api/src/help-requests.integration.test.ts), [retained report delivery](../apps/api/src/derived-report-delivery.integration.test.ts), [scoped consent and ledger views](../apps/api/src/disclosure-views.integration.test.ts), and the [community](../e2e/community-demo.spec.ts) and [help](../e2e/help-requests.spec.ts) browser exercises. The [delivery review](derived-report-delivery-review.md) records the inspected boundaries and remaining limits. None supplies independent-operator or real-reader evidence.

### 28 December · Protocol and first-visit review

The [current review](mvp-protocol-review-2026-12-28.md) compares the MVP baseline `43ff134` with protocol draft `44a2ea2` on `spec/first-principles`. The draft remains unratified. This batch implements local safeguards and a clearer first visit; it does not adopt a decision mechanism or establish independent privacy.

- `[x]` Simplify the homepage to one main action and three fictional example polls. Keep the full community directory and advanced discovery available on demand.
- `[x]` Replace the transit starter with goose, picnic and staged-repair examples. Supersede only an untouched legacy fixture, preserve its records, and leave any used history unchanged.
- `[x]` Replay the preserved and replacement seed records, recognize the bounded local fixture event, and reject unsupported sources and unknown retirement events.
- `[x]` Freeze each newly opened round's question version, sponsorship, audience, effect, deadline, privacy threshold and subgroup arrangement. Hold changed/unverifiable terms; do not invent snapshots for legacy open rounds.
- `[x]` Prevent a stale amendment or second acceptance from reopening a round and carrying earlier answers onto changed terms. Recheck the round when admitting a ballot and publishing its count.
- `[x]` Restrict ballot subgroup choices to the announced arrangement and current membership. Directory changes cannot rewrite an already cast subgroup signal.
- `[x]` Hold new derived reports and buyer grants until permission for every included contribution can be established. Matching turnout and opt-in counts cannot grant permission. Withdrawal leaves existing earned claims available.
- `[ ]` Establish the exact eligible voting-right set and replacement/revocation rules for a round, without exposing a roster or creating a cross-context identity index.
- `[x]` Add authorized local demo submission checks and exact request retries, distinguishing local acceptance from independently verified inclusion.
- `[ ]` Establish protected submission checks, exact retries and credential recovery for anonymous/production participation under a reviewed current right-to-know design.
- `[ ]` Provide a free, confidential review route with independently assigned reviewers and preserved filing times.
- `[ ]` Establish independent reception coverage, outage recovery and continued operation across separately controlled providers.
- `[ ]` Establish contribution-specific use authorization and joint disclosure review before enabling report sharing. Historical benefit entitlement, retention, migration and overlapping releases remain separate gates; the inspected legacy delivery paths stay on hold meanwhile.

The independent-operator and first-time-reader gates remain open. No north-star change is needed for these local corrections. Any proposal to weaken a promised right, charge for appeal or turn a sample into a mandate must return to the project owner.

### Earlier milestone and remaining evidence

The checklist above records the earlier local milestone. Its checkmarks cover demonstrations. They do not establish that people can safely make a consequential decision here. Before recruiting participants, rehearse with fictional data using the [local launcher](../README.md#local-run).

| Promise | What the local app now exercises | What remains open |
| --- | --- | --- |
| People choose where they belong | Joining a subgroup grants no parent membership. A person explicitly selects at most one announced eligible subgroup per ballot. The round's terms and subgroup arrangement are fixed at opening. | Establish exact voting-right eligibility and recovery, model revocable delegation and settle conflicting instructions with a fair appeal window. |
| An answer and the fact of answering have different audiences | New votes stay off social feeds. Question, consent and question-linked ledger reads apply their current audience rules. Replies omit counting keys and internal retry references. | The demo operator can still link people to answers. Audit retained copies, logs, metadata, enrollment and unreviewed read paths. These local filters do not establish private participation. |
| A vote has a deadline | The API includes the closing instant. A guide can simulate time passing in the demo. Closing ends admission and leaves totals unavailable. | Establish independent evidence for on-time delivery, missing returns, clock disagreement and outages. |
| Receiving, counting and publishing are different events | A read-only check can confirm this demo server's acceptance without casting a vote or claiming that it counted. Exact retries return the original local acceptance. A separate action posts a practice count; incomplete, undersized or unsafe subgroup counts stay on hold. | Establish anonymous recovery, independent reception and inclusion evidence, independent review, a separate release decision for each audience and checks across overlapping releases. A threshold of one is only for fictional rehearsals. |
| A result has limits | A free account-independent local help filing preserves its first filing time across exact retries. Optional question-version context is unverified and asserts no participation. Group proposals use exact thresholds and a tie has no winner. | Assign genuinely independent reviewers, protect confidential appeals beyond the demo operator, preserve authoritative appeal windows and provide remedies. A recorded local request is not an authoritative appeal; legacy stakes and immediate proposal decisions remain insufficient. |
| Communities can check the record | A local reader can replay published events. Access filters can leave some records out of a view. | Independent operators must show a common history or clearly report disagreement. A filtered view cannot certify completeness. |
| People can ask ordinary questions and opt out of reuse | A simpler homepage and feed introduce three fictional polls. Consent and withdrawal remain separate. Creation, access and export of held derived reports stay unavailable, including retained report bodies. Owner/curator consent views and scoped ledger views preserve permitted accounting; withdrawal does not cancel already created earned claims. | Test comprehension with first-time readers. Establish permission for every included contribution, community authority, joint disclosure review and historical benefit entitlement before considering paid access. |

### Next milestone · A lost filing and a working square

Follow the current protocol draft's lost-filing exercise: a fictional contribution was accepted, its reply or later copy disappears, and the member can seek a protected status check and review without filing again. Preserve the original filing time and obligations. Hold reliance on an unresolved count while an unrelated public question remains usable through a provider handover.

The bounded preparation now lives in the separate protocol branch [codex/reception-review-rehearsal](https://github.com/mstrbstrd/popular-consensus-protocol/tree/codex/reception-review-rehearsal), starting from `44a2ea2`. See its [results](https://github.com/mstrbstrd/popular-consensus-protocol/blob/codex/reception-review-rehearsal/conformance/reception-review-results.md): separate local receiving/observing/review/public processes, preserved review clocks, current access checks and 13 frozen internal stories. All 143 protocol tests and the runnable rehearsal passed. The three stories requiring separate inclusion evidence remain incomplete. This creates no application runtime dependency and changes no claim about the MVP's demo operator.

The [transport/inclusion follow-up](https://github.com/mstrbstrd/popular-consensus-protocol/blob/codex/reception-review-rehearsal/conformance/transport-inclusion-results.md) adds verified local mutual TLS, current service grants, a full policy/target-bound checking secret and a separate Python comparison of original receiving records against closed-ledger occurrences. All 187 protocol tests pass. Twenty new stories were frozen; full operational TI/RR stories remain open. `IncludedOnce` applies only to fictional opaque instruction labels under `NoChanges`, with no claim about unique people/rights, replacements, choice arithmetic, actual source control or a full tally. The MVP imports neither experiment.

| Local preparation delivered | Evidence that remains external |
| --- | --- |
| Four receiving/observing processes write their own journals; a separate review process handles a free scoped case and a public-post control keeps working. Lost replies, missing records, shared-control failures, restart and local handover have runnable checks. | Actual independently controlled operators must establish reception coverage, authority and recovery across those boundaries, including shared administrative dependencies. Several processes on our host cannot establish this separation. |
| Scoped owner/reviewer views, class-wide reviewer exclusions, immutable filing/deadline, stale access rejection and overdue escalation have local checks. OP1 to OP7 record the evidence real operators must supply. | Independent reviewers must demonstrate a confidential, timely remedy; first-time readers must test whether the prompts explain acceptance, inclusion, uncertainty and help without coaching. Internal tests cannot supply either result. |

Keep the independent-operator, reader and production-participation gates open. The coordinator can continue this engineering preparation with fictional data. Owner input is needed for a choice that changes the purpose, people's rights or the communities served; the shipped local fixes identified no such tradeoff.

### Evidence for the next review

Run `pnpm typecheck`, `pnpm test` and `pnpm e2e`. In an isolated database, also run `pnpm test:api:db` and `pnpm grant:api-replay`. The local account test uses `pnpm test:aa:local-chain` after deployment. `pnpm grant:chain-replay` uses an ephemeral chain.

Keep [public testnet sign-off](public-testnet-maintainer-checklist.md) open until independent operators publish their own evidence. A successful local run cannot supply it.
