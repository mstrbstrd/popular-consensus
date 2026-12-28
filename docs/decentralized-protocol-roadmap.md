# Roadmap To Shared Public Trust

This tracker turns the mission in `docs/popular_consensus_mission.md` into implementation slices we can mark off as we go. The mission-to-MVP evidence map is tracked in `docs/mission-to-mvp-traceability.md`.

North star: Popular Consensus becomes shared civic infrastructure for clear questions, private votes, public result receipts, and community-led decisions. The app should create one dependable public record without putting all power in one company or institution.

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

### 28 December · Submission checks, free filing and report delivery

This follow-up starts from `8d95fba` on `codex/mvp-review-homepage`, checked against protocol draft `44a2ea2`. The reviewed branch is now on GitHub. Three owners are implementing separate slices while the coordinator integrates schema changes and verifies the combined behavior.

- `[~]` Provide a local demo submission-status check that cannot cast another vote. Recheck current access before protected history, report only local acceptance, and keep independent inclusion unconfirmed. Exact retries must preserve the original effect; changed meaning or a second request cannot add another vote.
- `[~]` Provide a free local help filing with a separate random checking reference, versioned optional context and no account/vote identity or answer. Keep the original filing time. This is a rehearsal filing step, not an assigned independent appeal or a promise that a decision/deadline changes.
- `[~]` Apply the contribution-permission hold at legacy report delivery and export boundaries. Known hashes, old grants and old exports must not bypass it. Preserve ordinary public result receipts and earned accounting/claim rights.
- `[ ]` Verify the combined changes with isolated database, browser and replay checks, then publish the tested commit and update these entries with the evidence.

Exact voting-right eligibility, credential recovery, genuinely independent reception/review, joint disclosure review and contribution-specific permission evidence remain open. No completion claim for these gates follows from the local slices above.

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
- `[ ]` Add authorized read-only submission checks and request-scoped retries, distinguishing local acceptance from independently verified inclusion.
- `[ ]` Provide a free, confidential review route with independently assigned reviewers and preserved filing times.
- `[ ]` Establish independent reception coverage, outage recovery and continued operation across separately controlled providers.
- `[ ]` Establish contribution-specific use authorization and joint disclosure review before enabling report sharing. Review legacy delivery paths, benefit entitlement, retention and overlapping releases separately.

The independent-operator and first-time-reader gates remain open. No north-star change is needed for these local corrections. Any proposal to weaken a promised right, charge for appeal or turn a sample into a mandate must return to the project owner.

### Earlier milestone and remaining evidence

The checklist above records the earlier local milestone. Its checkmarks cover demonstrations. They do not establish that people can safely make a consequential decision here. Before recruiting participants, rehearse with fictional data using the [local launcher](../README.md#local-run).

| Promise | What the local app now exercises | What remains open |
| --- | --- | --- |
| People choose where they belong | Joining a subgroup grants no parent membership. A person explicitly selects at most one announced eligible subgroup per ballot. The round's terms and subgroup arrangement are fixed at opening. | Establish exact voting-right eligibility and recovery, model revocable delegation and settle conflicting instructions with a fair appeal window. |
| An answer and the fact of answering have different audiences | New votes stay off social feeds. The server restricts question records and strips counting keys from replies. | The server can still link people to answers. Audit old exports, logs, metadata, enrollment and all alternative read paths. |
| A vote has a deadline | The API includes the closing instant. A guide can simulate time passing in the demo. Closing ends admission and leaves totals unavailable. | Establish independent evidence for on-time delivery, missing returns, clock disagreement and outages. |
| Receiving, counting and publishing are different events | A second action posts a practice count. An incomplete or undersized count stays on hold. A group breakdown is suppressed if subtraction would isolate too few answers. | The same operator still counts and posts. Require independent review, a separate release decision for each audience and checks across overlapping releases. A threshold of one is only for fictional rehearsals. |
| A result has limits | An advisory result can be challenged. Group proposals use exact thresholds and a tie has no winner. | Provide a free, private way to challenge exclusion or mistakes. Legacy demo stakes and immediate proposal decisions do not meet that bar. |
| Communities can check the record | A local reader can replay published events. Access filters can leave some records out of a view. | Independent operators must show a common history or clearly report disagreement. A filtered view cannot certify completeness. |
| People can ask ordinary questions and opt out of reuse | A simpler homepage and feed introduce three fictional polls. Consent and withdrawal remain separate. New report sharing is held; withdrawal does not cancel already created earned claims. | Test comprehension with first-time readers. Establish permission coverage, separate disclosure review and historical benefit entitlement before considering paid access. |

### Evidence for the next review

Run `pnpm typecheck`, `pnpm test` and `pnpm e2e`. In an isolated database, also run `pnpm test:api:db` and `pnpm grant:api-replay`. The local account test uses `pnpm test:aa:local-chain` after deployment. `pnpm grant:chain-replay` uses an ephemeral chain.

Keep [public testnet sign-off](public-testnet-maintainer-checklist.md) open until independent operators publish their own evidence. A successful local run cannot supply it.
