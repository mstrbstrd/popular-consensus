# Simulate a crowd on one local poll

Use the app's HTTP API and a fresh PostgreSQL database to find out what happens
when people vote, retry a submission or look for help at the same time. No
running demo, chain or wallet is needed. Use fictional data only.

For continuous new arrivals, dropped connections, browser timings and
service recovery, see the [resilience checks](resilience.md). The two
short profiles below remain available.

## Run it

From the MVP checkout with Node 22, pnpm 10.24 and PostgreSQL 17 tools installed,
prepare the workspace once with `pnpm install --frozen-lockfile` and
`pnpm db:generate`. The launcher defaults to Homebrew's
`/opt/homebrew/opt/postgresql@17/bin`. Set `CROWD_PG_BIN` to another absolute
directory containing `initdb`, `postgres` and `createdb` if needed. Run as a
regular user with permission to listen on loopback. Try the following runs.

```bash
pnpm test:crowd
RUN_CROWD_SANDBOX_TESTS=true pnpm test:crowd
pnpm simulate:crowd --users 20 --profile rush
pnpm simulate:crowd --users 300 --profile mixed
pnpm simulate:crowd --users 500 --profile rush
pnpm --silent simulate:crowd --users 500 --profile rush --seed 73 > crowd.json
```

The terminal shows a summary. Redirect stdout with `pnpm --silent` to save
aggregate JSON. Progress goes to stderr. The default is 300 users, mixed
traffic and seed 42. Mixed and rush accept 20–600 users. The seed is an unsigned
32-bit integer. Reusing it reproduces choices, arrival times and pauses.
Each run creates fresh accounts, voting passes and request references. The
command takes no target URL. It starts an owned PostgreSQL cluster and API
on temporary loopback ports with temporary artifact storage. It ignores the
configured demo database. On completion, a handled interruption or a callback
failure it stops its own services and removes that run's temporary data.
The opt-in tests above exercise startup, errors and interruption.

## What people do

- **Mixed** models a busy public question. People arrive across eight seconds,
  open the global feed, spend one to six seconds reading, then open the poll.
  In each group of 20, fifteen vote after a further 1.5–9 seconds, three only
  read the discussion, one files and checks a free help request, and one
  checks their status and tries voting after the simulated deadline. The last
  group fills in that order. Browsers and help seekers need no account.
  About half the people who need voting passes arrive with one already issued.
  The others create a demo account and obtain a pass during their visit.
- **Rush** gives everyone a distinct account and voting pass in advance. All
  participants start their vote requests together. This models one popular
  poll under a sudden wave of submissions. It isolates the write path from
  account creation and reading time.
- In both profiles, one voter per 20 people submits twice in quick succession, two
  retry the same submission later, and one tries to change the answer under the
  same reference. The second delivery starts 1–6 ms later in mixed runs
  and immediately in rush runs. All voters check their own local status after a pause of
  0.3–2.1 seconds. The retry group also checks again after the count. Around a
  quarter of the crowd returns to read the result. A retry models uncertainty
  at the client. It does not inject a real network failure.

## What counts as a pass

The plan fixes the expected answer totals **before** the API receives anything.
The coordinator opens a public practice poll with a separate proposer, a demo
pass issuer, no proposal fee and a minimum turnout of one. After all first
visits settle, the coordinator simulates the deadline and posts the demo count.

1. Every scheduled first visit must finish. All intended voters need distinct
   passes and voting identifiers. A successful reply must refer to this poll.
   A status check must still say independent inclusion is unconfirmed.
2. Both deliveries of the same command must return the same ballot, with one
   new acceptance. The changed command and a first vote after closing must
   receive their specific refusals. Any other refusal, timeout or failed check
   fails the run. There is no automatic retry of failed users.
3. Each answer total from the count and the saved result must match the
   intended totals. The acceptance records in the question history must match
   the returned ballot commitments exactly, without duplicates. These checks
   cannot detect a pair of answers swapped while preserving all totals. Counts of
   stored ballots and acceptance events must equal the expected turnout
   before and after closure and retry checks. This demo path issues zero
   participation reward receipts.
4. At least two requests must overlap at the API. The run must also reach
   two thirds of the requested crowd, rounded up and capped at 200, measured
   as active visits for mixed traffic or overlapping vote requests at the API
   for rush traffic.

Exit code 1 indicates a failed run or a sandbox problem. Code 2 indicates
invalid arguments. `correct` and `overlapReached` report separate outcomes.

## How to read the measurements

Setup, participant activity and verification are timed separately. Setup includes
the poll and returning accounts. Verification includes closing, counting,
revisits and final checks. Database startup and measurement probes sit outside
the participant window. The JSON includes the following measurements.

| Field | Interpretation |
| --- | --- |
| `peakSessions` | Most simultaneous first visits, including people who were thinking. |
| `server.peakRequests`, `server.peakVotes` | Most overlapping HTTP requests or vote requests observed inside the API during visits. A double submission can add two requests for one person. |
| `phases.participants.clientPeakRequests` | Most outstanding calls from the load generator. Includes local connection waits. |
| `arrivalLagMs`, `sessionMs` | How far actual starts fell behind the schedule and how long visits took, including pauses. |
| `operations` | Attempts, HTTP status counts and nearest-rank median, p95, p99 and maximum round trip in milliseconds, through reading the response body. |
| `requestsPerSecond`, `startsPerSecond` | Whole-phase average including pauses, plus request starts per one-second interval. |
| `slow` | Participant operations above provisional local review thresholds. Read p95 over 1 s, write p95 over 2 s or any p99 over 5 s. These are diagnostics. Requests time out after 10 s. |

One computer runs the generator, server and database. These are local HTTP
sessions using demo credentials. They omit browser rendering, passkeys,
mobile networks, independent operators and real people. The demo operator
can read votes. This test gives no evidence of production capacity, private
participation, independent inclusion or a larger private-proof relation.

## Recorded local runs · 28 December 2026

One Apple M2 Mac ran each scenario separately with Node 22.23.4 and PostgreSQL
17.11. The API used a Prisma connection limit of 32, a 30-second pool timeout
and a 100-connection database limit. The client timed out at ten seconds.
These are single runs after the retry fix. Host load and scheduling affect
the measurements.

| Profile and seed | Sessions | Active peak | API request peak | Vote request peak | Ballots | Vote median | Vote p95 | Vote p99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mixed 42 | 300 | 249 | 5 | 3 | 225 | 10 ms | 15 ms | 22 ms |
| Mixed 73 | 500 | 419 | 36 | 5 | 375 | 8 ms | 17 ms | 49 ms |
| Rush 42 | 500 | 500 | 525 | 525 | 500 | 896 ms | 1,037 ms | 1,065 ms |
| Rush 73 | 600 | 600 | 630 | 630 | 600 | 1,011 ms | 1,161 ms | 1,192 ms |

The vote columns time the first delivery from each voter. A p95 of 1,161 ms
means 95% of those requests returned within about 1.16 seconds. The busiest
rush included 30 deliberate double submissions. All 600 ballots and 600
acceptance events survived the checks. The posted support, oppose and abstain
totals were 322, 214 and 64, exactly as planned.

Across four polls, 1,900 visits completed and 1,700 ballots matched the
planned counts. All 475 extra identical deliveries, including retries after
closing, preserved one acceptance each. The API refused all 95 attempts to
change a submission and all 40 late first votes. There were zero unexpected
HTTP failures or timeouts among 10,063 measured calls across all phases.

### What the timing test caught

Simultaneous delivery alone missed a problem. A separate exercise issued a
second copy 1–6 ms after the first for 240 different passes. The first
submission could finish between the server's checks for a reference and a
used pass. Eleven repeats received an incorrect refusal even though each
ballot was stored once. The demo server now rechecks authorization and the
original reference before replying. All 240 pairs then returned matching
acceptances. The [database regression test](../apps/api/src/vote-submission.db.test.ts)
reproduces that order without depending on timing.
