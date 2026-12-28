# Popular Consensus MVP Invariants

This document lists the promises the runnable MVP must keep. These are not feature ideas. They are guardrails: if a change violates one, the MVP is no longer expressing the Popular Consensus mission in `docs/popular_consensus_mission.md`. For mission-level evidence and gaps, see `docs/mission-to-mvp-traceability.md`.

## 1. Civic purpose

The application must remain a civic question, deliberation, and polling system.

- No answer-side financial positions.
- No market pricing signals or outcome speculation mechanics.
- No reward for choosing the side that later receives more support.
- PC utility is limited to local gas-adjacent demo balances, proposal staking, challenge staking, juror/tally rewards, and governance-adjacent utility.

Covered by:
- `pnpm lint:terms`
- contract tests for proposal/challenge stake behavior

## 2. Community Signal by Default

Every question, community, result, and next-step surface must default to a community signal.

- A committed decision must never be implied by question creation.
- "Guides a real next step" or "Committed decision" labels require an explicit active community rule.
- Next-step rule proposals have no effect until activated by a community lead or guide account.
- Committed-decision rules require explicit legal or community handoff metadata before activation.
- Paused rules must stop elevating future matching questions.
- Unpublished questions tied to a paused rule must return to community-signal status.
- Result receipts must include the authority level.
- Result receipts should include the next-step rule reference when a rule determined the authority level.

Covered by:
- API integration tests for `authorityLevel`
- DB-backed API tests for adoption proposal, activation, and suspension
- e2e assertions for `Advisory`
- contract adoption default test

## 3. Signed-In Actions

Actions that change the civic record must be attached to a local account in the MVP.

- Question proposals require an existing local proposer account.
- Challenges require an existing local challenger account.
- Amendments require an existing local proposer account.
- Communities require an existing local creator account.
- Question acceptance and flag decisions require an active community lead or guide account.
- Proposers cannot challenge or accept their own question.
- Proposers and challengers cannot rule on their own challenge dispute.
- Free local help filing is separate from these public civic-record actions. It requires no account and grants no power to vote, resolve an appeal or change a deadline.

Covered by:
- DB-backed API tests
- e2e account creation flow

## 4. Community Boundary Integrity

Communities are first-class scopes for civic discourse.

- Public communities are visible to everyone.
- Private communities can be discovered in local demo mode, but their question feeds are member-gated.
- Non-members cannot propose into private communities.
- Non-members cannot challenge or amend questions in private communities.
- Joining a community must update the active user's visible feed.
- Joining a child grants no membership or authority in a parent. Historical inherited rows alone cannot grant access.
- Choosing a subgroup is deliberate. A tie produces no group winner. A percentage just below a threshold cannot pass through rounding.

Covered by:
- DB-backed API invariant tests
- e2e private community join test

## 5. Private Content Access Control

Private community content must not leak through alternate API routes.

- Private questions must not appear in unauthenticated/global feeds.
- Private questions must not appear in non-member global feeds.
- Direct question lookup must reject non-members.
- Question history lookup must reject non-members.
- Poll result lookup must reject non-members.
- Consent summaries expose no rows to anonymous readers, only an owner's rows to an ordinary member, and community rows to a current authorized curator. Former curator status grants no continuing access.
- Question-linked bond and report-source ledger entries follow the current reader's question access, including global and account-filtered views. An explicit unreadable question is denied before its bond history is fetched.
- Summary counts and ledger totals describe only the permitted visible set. They must not reveal hidden rows or claim a complete history.

Covered by:
- DB-backed API invariant tests

## 6. Ballot Secrecy

The goal is private choice and private participation by default. A demo operator can read submissions and holds the counting key. Use fictional answers only.

- New ballot events use a common voter label. Voting creates no public activity badge. Old immutable records may still identify a voter.
- A known hash or registry subject cannot substitute for permission to read a members-only question.
- Never include coordinator private keys in a reply, including nested replies.

- Ballots are encrypted before storage.
- API vote responses must not expose raw encrypted payload JSON.
- Result APIs must return combined counts and proof/record references, not individual choices.
- Result receipts must not include voting-pass secrets or private identity evidence.
- Rewards reports must reference published combined result receipts only; they must not include raw ballots, encrypted payloads, voting-pass secrets, or identifiable responses.
- Matching turnout and opt-in counts cannot establish permission for the contributions in a particular report. Report creation, new buyer grants and retained report delivery stay on hold while contribution-specific permission and disclosure evidence are unavailable.
- An old grant, known report hash, archive or composite export cannot bypass that hold. Hold the affected immutable body or composite instead of editing it and reusing its old hash.
- Ordinary permitted public result receipts remain separate from optional research reports. Withholding report bodies must preserve the permitted settlement/accounting view and already earned claims, including after withdrawal.

Covered by:
- privacy package tests
- DB-backed API tests
- e2e aggregate result assertions

## 7. Eligibility and Duplicate Participation

A respondent must prove local demo eligibility before voting, and each vote must reject duplicate participation.

- Invalid voting passes must fail.
- Voting-pass type mismatch must fail.
- Demo voting-pass issuance must allow only one active pass per holder, type, and issuer.
- Private community votes require the voting-pass holder alias to be an active member.
- A vote-specific duplicate blocker must prevent a second valid ballot from the same voting pass.
- New rounds retain their announced terms and subgroup arrangement. New subgroups cannot join the advertised arrangement mid-round; reorganizing the directory cannot change an earlier subgroup signal. This is not an exact snapshot of eligible people or voting rights.
- A local demo request reference is limited to its poll. The same reference and normalized response/affiliation return the original acceptance without another ballot, event or receipt. Changed meaning conflicts; a new reference cannot create a second vote for the same demo voting pass.
- Exact retry and status support do not establish replacement voting-right uniqueness, anonymous recovery or an anonymous current right to know. Those designs remain open.

Covered by:
- privacy package tests
- DB-backed API tests
- e2e duplicate vote test

## 8. Voting Flow Controls

The UI and API must respect each voting step.

- New questions start in review with a prepared vote, not an open vote.
- Voting may open only after the question is accepted and all pending flags are resolved.
- Rejected questions must not open for voting.
- A complete request reaching the local handler at the exact closing time is on time. Later votes fail even while the stored status still says open.
- Committing a ballot cannot race past closing. Restarting the demo cannot reopen a closed question.
- Only a local guide or lead can simulate the deadline. The UI closes voting and posts a count in separate steps.
- Hold missing, invalid or undersized counts. Omit an entire subgroup breakdown if subtraction would isolate a remainder below the configured minimum.
- Closed or result-published votes must disable new-response controls. An exact retry of an already accepted local demo request may still report that earlier acceptance, without reopening the round or applying it again.
- Result loading is available only once a result exists.
- The UI must show clear voting state labels.
- A changed, unsupported or missing round snapshot holds new ballot collection and result publication. A legacy round must not acquire invented opening terms.
- A round with earlier answers cannot be reopened through a stale amendment or repeated acceptance.

Covered by:
- e2e poll lifecycle tests
- API vote status checks

## 9. Civic TCR Bond Settlement

Proposal and challenge economics must protect registry quality without creating answer-side markets.

- Proposals create proposal bond ledger entries with owner, amount, status, and settlement fields.
- Challenges create challenge bond ledger entries with owner, amount, status, and settlement fields.
- Sustained challenges slash proposal bonds and refund/reward challengers according to governance parameters.
- Rejected challenges slash challenge bonds and preserve the path for question acceptance.
- Amendments that resolve pending challenges refund challenge bonds.
- Accepted questions refund proposal bonds when the poll opens.
- Reputation events are non-transferable service records for curation work.

Covered by:
- DB-backed API bond settlement tests
- contract tests for proposal/challenge stake behavior

## 10. Public Archive and Auditability

Every civic action that changes public state should leave a durable public trace.

- Question submission emits a public event.
- Flag opening emits a public event.
- Edits emit a public event.
- Review decisions and stake payments emit public events.
- Question acceptance and voting opening emit public events.
- Voting close and result publication emit public events.
- Question bodies, sponsor disclosures, evidence, and result receipts use content-addressed storage.
- A submission-status check creates no ballot, event, receipt, artifact or session update. A local help filing uses its separate private checking record rather than a public civic event or an account-linked participation record.

Covered by:
- artifact package tests
- DB-backed API history tests

## 11. Sponsor and Methodology Disclosure

Question context must not be detached from disclosure.

- Every proposed question requires sponsor disclosure input.
- Every question stores a sponsor disclosure record hash.
- Every question includes a methodology label.

Covered by:
- shared schema validation
- DB-backed API tests
- e2e question proposal test

## 12. Local Demo Trust Honesty

The MVP may use local shortcuts, but it must label them honestly.

- Local accounts are not production authentication.
- In the demo, anyone can join a members-only community. Membership checks cannot guarantee confidentiality.
- The vote-counting coordinator is a demo trust assumption until a multi-party counting committee is implemented.
- A local submission check confirms only this coordinator's acceptance. An empty local search is an unconfirmed outcome, not evidence of global absence or failure; independently verified count inclusion remains unconfirmed.
- The demo operator can see local help reasons, optional question-version context and timing. A private checking reference limits receipt retrieval but does not create an independent reviewer or hide the filing from that operator.
- Anonymous/production submission recovery, independent reception/review and contribution-specific report permission remain open. No local success can mark those gates complete.

Covered by:
- README trust model
- result receipt privacy report

## 13. User-Facing Error Recovery

Expected product errors must be shown inline rather than crashing the app.

- Duplicate local account creation shows a useful UI message.
- Duplicate community slug creation shows a useful UI message.
- Duplicate ballot submission shows a useful UI message.
- Private feed denial shows a useful UI message and allows joining.
- After a lost voting reply, checking and retrying are distinct actions. The UI retains the same randomized request reference and frozen response for an exact retry, disables a new response, and clears the attempt when the active account or voting pass changes.
- Submission checks revalidate current pass validity and question access before protected ballot history. Denied checks use a neutral reply; permitted checks disclose no choice or raw ballot payload. Vote/check replies are not cacheable.
- A known local acceptance is labeled `AcceptedHere`; otherwise the check reports `Unconfirmed`. Both keep independent count inclusion `Unconfirmed`. Checking cannot silently cast, retry, count or publish.
- A free local help request begins by preparing a separate random private checking reference before any network filing. Same-reference, same-details retries preserve one case and the original filing time. Changed details conflict; an unknown reference is not a reason to silently file another case.
- Alongside its random checking reference, help filing accepts a listed process reason and an optional complete question identifier/version/body-hash reference. It accepts no answer or account/vote identity. A supplied question reference is unverified context and cannot assert that someone participated.
- Filing and checking help remain available without reading a question or signing in. The checking secret stays separate from the selected demo account. A recorded request assigns no independent reviewer and changes no vote, result or deadline.

Covered by:
- e2e account/community conflict tests
- e2e duplicate vote test
- e2e private join test
- submission helper/unit and isolated DB tests in `apps/api/src/vote-submission*.test.ts`
- local help unit/integration tests in `apps/api/src/help-requests*.test.ts`
- browser submission recovery and local-help exercises

## 14. Plain-Language Public Copy

The public UI must explain actions in everyday words before exposing protocol terms.

- Primary actions should use words like ask, vote, review, count, share, save, and claim.
- Technical terms such as registry, artifact, nullifier, quorum, steward, and tally should not appear in primary user-facing labels unless they are paired with a plain explanation.
- Public proof should be introduced as a receipt or record everyone can check.
- Reward flows should describe people, reports, approved customers, payments, and claims before data-union internals.

Covered by:
- UI copy review
- README mission and trust-model review
