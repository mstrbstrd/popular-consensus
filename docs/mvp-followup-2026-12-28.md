# Protocol follow-up evidence · 28 December 2026

The application branch [`codex/mvp-review-homepage`](https://github.com/mstrbstrd/popular-consensus/tree/codex/mvp-review-homepage) continues from `8d95fba`, against protocol draft `44a2ea2`. The draft remains unratified. This batch improves a fictional local rehearsal; it does not establish production privacy or independent operation.

Three parallel work streams are integrated:

- A current voting pass can check local acceptance without casting a vote. Exact retries recover the original acceptance, including after close. Changed meaning and a second request cannot create another ballot. Independent count inclusion stays unconfirmed. Request recovery remains temporary page state.
- Anyone can prepare a separate private checking reference, save it and file a free local help request. Checks and exact retries preserve one case and its original filing time after a lost reply. The operator sees the filing and connection information; no independent reviewer or authoritative appeal is provided.
- Retained report bodies, nested exports and old grants cannot bypass the contribution-permission hold. Ordinary permitted public results and earned claims remain available. Consent summaries and question-linked ledgers now respect current access and label the limits of their visible records.

See [submission checks and local help](submission-checks-and-help.md), [retained report delivery](derived-report-delivery-review.md), and the [current roadmap](decentralized-protocol-roadmap.md#current-focus) for contracts and open gates.

## Verification

| Check | Result |
| --- | --- |
| API unit and isolated database suite | 92 passed; three optional local-chain tests skipped |
| Complete browser suite | 23 passed, including deliberately lost vote and help replies |
| Workspace type checks and protocol dependency boundary | Passed |
| Workspace tests | Passed, including 20 contract tests |
| Isolated API lifecycle replay | Verified, 10/10 checks |
| Additive schema upgrade | Existing and empty schemas passed; conflicting synthetic non-null references stopped the transaction with both rows preserved |

Database tests and replay used a disposable schema, and browser tests used `pc_e2e`. They did not reset the running `pc_local_demo` schema. Existing ballots receive no invented retry reference. The upgrade requires neither deleting submissions nor accepting blanket data loss.

The functional checks above ran on `68608fd`. A subsequent presentation-only correction keeps the help checkbox inline and spaces its controls. The production build passed, and the refreshed local page was visually checked on desktop and at 390px wide with no horizontal overflow. A backup preceded the live upgrade; the original question, ballot, credential and registry-event row counts were preserved.

## Remaining priorities

Independently controlled reception and confidential review are the next operational gate. A rehearsal must demonstrate recovery from a lost filing while an unrelated public question remains available. Local programs under one operator cannot supply independence.

Exact eligibility and recovery rights, participation confidentiality, per-contribution permission evidence, historical benefit entitlement and review across overlapping releases remain open. Reports stay held until the relevant evidence exists. The first-time-reader and independent-operator gates remain open. No change to the project's north star or promised rights is implied by this batch.
