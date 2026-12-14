# Reputation and matchmaking — feature #199

The agreed rules for this implementation replace the older two-pool/70-point rules in issues #199 and #212. Partner feedback tags and conduct history are in [reputation details](reputation-details.md). End-of-call reviews, misconduct reports, and suspensions run beside these pool rules. This document does not change their arithmetic. New accounts start at weight 75, in the neutral pool.

## Persistent state

PostgreSQL `profiles.weight` is the authoritative integer from 0–100. New accounts start at 75; migration `019_reputation_matchmaking.sql` preserves existing scores and changes the default only. The signup repository, in-memory repository and demo seed use the same initial value.

The existing `warning_gate_open`, `guidelines_version_accepted` and `guidelines_accepted_at` fields hold the warning and acceptance state. An atomic database trigger opens the gate when an update crosses from above 50 to 50 or below. This also covers the existing review repository's transactional updates. Accepting the guidelines clears the gate. Further reductions while still below 50 do not reopen an accepted warning; recovering above 50 and crossing down again does.

There are no new tables. Pool membership is derived, not stored. No automatic bans, ban expiry resets or misconduct counters are implemented here. Existing suspension flags remain enforced.

The warning trigger preserves an explicit ban action's warning state. The report repository returns the resulting warning flag after an atomic update; its existing punishment thresholds and rating arithmetic are unchanged.

## Queue rules

The queue remains in the single API process's memory. Leaving, disconnecting or restarting the server loses that queue entry and its waiting time; the persistent reputation remains in PostgreSQL.

| Pool | Weight | After both people have waited 30 seconds |
| --- | --- | --- |
| Good | 80–100 | May match neutral |
| Neutral | 65–79 | Prefer good, then bad |
| Bad | 0–64 | May match neutral |

Every matching pass reserves compatible same-pool pairs first, then good/neutral pairs, then neutral/bad pairs. Each stage keeps FIFO order among compatible candidates. Reciprocal language compatibility is always required. Existing bidirectional blocks are honored in every stage. Good and bad never match, regardless of elapsed time; fallback does not move a person into a new pool or widen again after another 30 seconds.

A server timer runs while users are waiting, checks the next 30-second deadline and refreshes eligibility at most once a second between deadlines. One batched database query reloads scores, pending warnings and existing suspensions before pairing. Matching passes are serialized; departures during a database read are checked before reservation. Timers are cancelled when the queue becomes empty or the server closes. A database read failure does not authorize a match; the timer retries.

`createReputationService(accounts, onChanged?)` is the internal integration point for future score adjustments. Existing reviews retain their own rating/tag arithmetic and transaction. Neither an ordinary profile edit nor a browser endpoint can set reputation. The queue also refreshes changes made by other server features while a person waits.

## Public API and UI

`GET /profile`, `GET /partners/:username/profile`, session responses and matched-partner socket data expose `reputation = Math.round(weight / 10) / 2`. The raw weight is excluded from those responses. A score of 75 displays as 4.0/5. The profile page, partner card dialog and matched-partner summary show that value.

`POST /queue` refuses a pending warning with `403 GUIDELINES_REQUIRED`. If a warning opens while waiting, the server removes that entry and sends `queue.restricted`; the dashboard routes to the existing guidelines page. The page explains the warning and `POST /guidelines/accept` records acceptance. Existing partner-profile access checks remain in place.

## Verification

Backend tests cover pool boundaries, score clamping, warning transitions, score privacy, FIFO and same-pool priority, upward preference, the full 30-second wait for both people, timer-only matching, requeue reset, score changes while waiting and concurrent reservations. Local PostgreSQL and browser checks exercise the actual migration, profile/card display and TOS flow.

Set `REPUTATION_TEST_DATABASE_URL` in the root `.env` to a local development database, then run `node --env-file=.env scripts/test-server.mjs`. The PostgreSQL test creates and removes its own isolated schema; without that variable it is skipped. Browser tests use `node --env-file=.env node_modules/@playwright/test/cli.js test e2e/reputation.spec.ts --workers=1` with the local API/client already running against that database. They create their own accounts and use real time for the 30-second fallback.

Verified locally on 2026-11-28 after merging current main: 214 backend tests passed (including PostgreSQL), with 24 existing opt-in integration tests skipped. All 7 client component tests and the 3 reputation browser scenarios passed. Server/client type checks, lint on the changed client files and the production build passed with main's Next.js 16.4.6 update.
