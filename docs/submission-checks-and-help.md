# Submission checks and local help

These additions rehearse protocol draft `44a2ea2`: local acceptance, uncertain replies and checks that change nothing. They do not establish independent counting, authoritative appeals or production privacy. Use fictional data.

## Checking a demo submission

| Route | Request and effect |
| --- | --- |
| `POST /polls/:pollId/vote` | A current pass, per-attempt UUID `requestId`, answer and voluntary subgroup choice. A valid first request can create one ballot. A safely confirmed exact retry returns its original acceptance without another ballot or acceptance event. |
| `POST /polls/:pollId/submission-status` | A current pass and the same `requestId`, with no answer. Returns `AcceptedHere` or `Unconfirmed`; `countInclusion` remains `Unconfirmed`. Checking casts no vote and does not update the authenticated session. |

Pass validity, applicable account permission and current question access are checked before submission history. Unavailable permission receives a neutral denial. A missing local record means unconfirmed, not proven failure. Exact retries can recover an earlier acceptance after closing; they cannot admit a new late vote. Reusing a reference for a different answer or subgroup is refused. An unverifiable comparison stays unconfirmed. A new reference cannot give the same voting right a second ballot. Concurrent valid exact retries converge on the original acceptance.

The browser prepares a request reference on the first attempt and locks the response controls. An uncertain attempt offers **Check my submission** and **Retry same submission**; retry retains the original answer and subgroup. Confirmed acceptance clears the retained answer. This is temporary page state, not durable request recovery after a reload, device loss or question-version change. Older ballots with no request reference are not retroactively assigned one. Requests without a reference retain the legacy duplicate-vote refusal.

### If the connection stops

Keep the ballot page open. A send or check has a ten-second wait limit.
If a send times out or its reply is incomplete, first use **Check my
submission**. The server may already have the vote. If the original
request is still unconfirmed when the service returns and voting is open,
**Retry same submission** resends the original details. There is no
automatic resend. A new request first reaching the server after closing
cannot be backdated to the attempted send.

The demo returns a limited 503 reply if storage fails and it cannot
establish the outcome. A write failure alone cannot establish a duplicate.
The ballot page requires an explicit local confirmation for this question
and poll. A successful HTTP code alone is insufficient. See the
[interruption and restart checks](resilience.md).

## A free local help filing

Preparing a help reference uses browser WebCrypto and sends nothing. The visitor can save it privately before filing. Help fetches omit credentials and referrers; the reference never belongs in a URL. No account, token, fee, private answer or voting pass is required.

| Step | Request and effect |
| --- | --- |
| `POST /demo/help-requests` | Requires the prepared `requestId`/capability pair, a listed reason and optional complete question reference/version/body-hash context. New filing: 201. Exact pair/details: 200 with original record/time. Changed meaning: 409. Concurrent exact filings create one row. |
| `POST /demo/help-requests/status` | Takes only `caseId` and capability in the body. Reads the original local filing status/time without filing again. Wrong and unknown references receive the same limited denial. |

Question context is filer-supplied and unverified: filing performs no question or participation lookup. Strict schemas reject extra identity, answer, credential and free-text fields. Storage contains a case-scoped capability hash, never the plaintext capability or a global filer identity. Responses use `no-store`; route logging is silent. No public event, activity, vote, result or deadline is created or changed.

After a lost reply, the UI retains the prepared pair and fixed details. The visitor can check or explicitly retry that same filing. Starting a separate request is labeled separately. The saved secret is the owner's checking authority; losing it has no recovery route.

Help requires local development and demo mode. A receipt says **Recorded locally**, using the operator's clock. No independent reviewer, review deadline, adjudication, independent timestamp or protected witness workflow exists. The operator sees the reason, attached context and connection/timing information. Constant-time capability comparison does not establish timing privacy. Operator-loss continuity, retention/deletion rules and sustainable abuse handling remain open. The voting coordinator can still link participants and answers.

## Upgrade and evidence

Select the intended local `DATABASE_URL` and schema, or use the existing local launcher, before running:

```bash
pnpm db:migrate
pnpm db:generate
```

`db:migrate` runs [the additive SQL upgrade](../scripts/sql/local-submission-upgrade.sql), then Prisma synchronization. It adds nullable `Ballot.clientRequestIdHash`, a unique `(pollId, clientRequestIdHash)` index, and `LocalHelpRequest` with versioned context. Old ballots and null references remain unchanged; Prisma initializes empty schemas. Conflicting non-null references stop index creation. Do not delete submissions to force success. No reset or invented historical reference is needed.

Evidence: vote [unit](../apps/api/src/vote-submission.test.ts)/[DB](../apps/api/src/vote-submission.db.test.ts), help [unit](../apps/api/src/help-requests.test.ts)/[DB](../apps/api/src/help-requests.integration.test.ts), and [community](../e2e/community-demo.spec.ts)/[help](../e2e/help-requests.spec.ts) browser tests. They cover concurrency, permission, unchanged effects, original time across restart and deliberately lost replies. Browser tests use an isolated rehearsal schema. Passing local tests do not prove independence or real privacy.
