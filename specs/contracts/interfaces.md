# Public Interfaces: HolaThere

_Version: 0.1 | Status: Draft | Implements: specs/specs.md_

The browser calls HTTP for records and a WebSocket for the queue, invites, and WebRTC signaling. Schemas below are the contract. Prose in `specs/specs.md` wins if a schema and a requirement disagree; the schema must then be corrected.

Session cookie: `holathere_session`, httpOnly, SameSite=Lax, cleared on logout, expired 24 hours after issue. That duration is a draft default (decision D-007). Sign-up, login, and Google sign-in set the same cookie. The signed payload is `{ userId, googleSubject, issuedAt }`. `googleSubject` is null for a password session and the Google `sub` for a Google session. The raw Google ID token is never stored in the cookie, the database, or a response body. On every authenticated request, a non-null `googleSubject` must match that user's `google_subject`; otherwise the response is 401 and the other account is not loaded. Logout invalidates the presented cookie value. The response user never includes `password_hash`.

## Web API

**Implemented mutual matchmaking:** the single-process in-memory queue accepts `POST /queue` with `{ "target_languages": ["fr", "es"], "connection_id": "socket-id" }`. `GET /queue` and private `queue.state` events return idle, waiting, or matched state. A waiting entry contains `id`, `user_id`, `target_languages`, `joined_at`, and `connection_id`. Matched state contains `entry: null` and `match` with `id`, `connection_id`, `target_language`, and the partner public profile. `DELETE /queue` cancels waiting; `DELETE /match` ends an active match. Both require the owning `connection_id` and return 204. Socket.IO uses `/socket.io` without a trailing slash (browser proxy `/api/socket.io`). See `../matchmaking.md`.

Common error body:

```json
{ "error_code": "STRING", "message": "string", "request_id": "string" }
```

| Status | When |
|--------|------|
| 401 | No usable session |
| 403 | Signed in, action refused (guidelines, ban, not a participant, not a matched partner, not an admin), or Google sign-in for an admin account |
| 404 | The named resource does not exist |
| 409 | Conflict with current state |
| 422 | Body failed validation |
| 502 | TurboScribe failed after the file was already kept |

A block never uses 403 with an error code that says blocked. Invites involving a block complete as `invite.no_response`.

### POST /session/signup

**Purpose:** Create an account and sign that person in.
**Auth:** none.
**Implements:** FR-001.

| Field | Type | Required |
|-------|------|----------|
| `email` | string | Yes. Stored lowercase. One email is one account. |
| `username` | string | Yes. 1 to 32 characters, letters, digits, and underscore, must start with a letter. Unique ignoring case. Becomes `display_name`. |
| `password` | string | Yes. At least 12 characters, with a digit, an uppercase letter, a lowercase letter, and a character that is not a letter or digit. |

| Status | Condition |
|--------|-----------|
| 200 | Session cookie set. One learner and a profile shell with `weight` 70, misconduct count 0, and `native_language` null. `display_name` is the username. A `role` field in the body is ignored. This route cannot create an admin. |
| 409 | That email or username is already used. |
| 422 | Email, username, or password failed validation. No user is created. |

### POST /session/login

**Purpose:** Sign in with an email or a username, plus the password.
**Auth:** none.
**Implements:** FR-001.

| Field | Type | Required |
|-------|------|----------|
| `identifier` | string | Yes. An email or a username. |
| `password` | string | Yes |

| Status | Condition |
|--------|-----------|
| 200 | Session cookie set. Body is the User and Profile. |
| 401 | Unknown account or wrong password. Both failures use the same `error_code` and the same `message`. |

### POST /session/google

**Purpose:** Sign in with a Google ID token. Identity is the Gmail address on the token (`email`), not the Google account name.
**Auth:** none.
**Implements:** FR-001.

| Field | Type | Required |
|-------|------|----------|
| `credential` | string | Yes, Google ID token |

| Status | Condition |
|--------|-----------|
| 200 | Session cookie set, bound to this token's `sub`. The raw ID token is not stored. If the email is new, one learner is created with that email and `google_subject`, no password, and an empty username. The profile shell has `weight` 70 and `native_language` null. If the email already belongs to a learner and its Google subject is free or already this `sub`, that same user is signed in and the subject is attached when it is free. A second user is not created. |
| 401 | Token rejected, email missing, or `email_verified` is false. No row is created. |
| 403 | The email belongs to an admin. `error_code` is `ADMIN_GOOGLE_FORBIDDEN`. No session cookie is set. `google_subject` is not attached or replaced. |
| 409 | This email is already linked to a different Google subject, or this subject is already linked to another account. The stored subject is not replaced, and the other account is not signed in. An admin email does not use this status. |

### POST /session/username

**Purpose:** Save the username for the signed-in user who does not have one yet. Sets `display_name` to that username.
**Auth:** session.
**Implements:** FR-001.

| Field | Type | Required |
|-------|------|----------|
| `username` | string | Yes. Same shape as sign-up. |

| Status | Condition |
|--------|-----------|
| 200 | Username and `display_name` saved. Body is the User and Profile. |
| 401 | Missing or expired session. |
| 409 | Username is taken, or this user already has one. |
| 422 | Username shape is invalid. |

### POST /session/logout

Clears the cookie and invalidates that cookie value, including when the session was already missing or expired. **204**. When this browser session signed in with Google, the browser disables automatic sign-in (`google.accounts.id.disableAutoSelect()`) and revokes that credential (`google.accounts.id.revoke`). A password session does not load the Google script. **Implements:** FR-001.

### GET /profile

**Auth:** session. **Implements:** FR-002.

Returns the signed-in caller's profile using the same fields as `PUT /profile`, plus read-only `display_name`, `username`, and on each proficient language an `id` and `verified`. `id` is that proficient language row's id. `display_name` is the username. `username` is null until a Google-created account saves one. `verified` stays false until a later certificate approval. There is no public profile-by-id route. A matched partner, or someone the user finished a call with, may see that partner's card from `GET /partners/{username}/profile`. The partner card does not include proficient row ids.

| Status | Condition |
|--------|-----------|
| 200 | Profile. Before the first save, `native_language` is null and the language lists are empty. |
| 401 | Missing or expired session |

### PUT /profile

**Auth:** session. **Implements:** FR-002.

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `native_language` | string | Yes | One BCP 47 tag |
| `introduction` | string | No | 0–500 characters |
| `proficient` | array | Yes | Each item: `language`, `claimed_cefr` in A1–C2. At least one row is required. |
| `targets` | array of language tags | Yes | May be empty. Duplicates rejected. |

Language tags in this demo slice are `en`, `es`, and `fr`. A `verified` value sent by the client is ignored. Saving again keeps `verified` and `verified_cefr` for a language this user already has, so an approved language stays approved. A language that is not already stored is unverified.

| Status | Condition |
|--------|-----------|
| 200 | Profile saved. Body matches `GET /profile`. A new proficient language is unverified. A language the user already had keeps its stored `verified` and `verified_cefr`. |
| 422 | Missing native language, no proficient language, more than one native language, unknown CEFR, duplicate language, tag outside `en`/`es`/`fr`, or introduction too long. The stored profile is unchanged. |

### GET /partners/{username}/profile

**Purpose:** Return the partner card for a popup. This is not a public profile page, and there is no `/profile/{id}` route.
**Auth:** session. The caller must be in an active match with the user named by `username`, or share an ended call session with them. Lookup uses the existing username lookup and ignores case. Anyone else, including the caller looking up themselves, is rejected. No HTTP route creates a match.
**Implements:** FR-006, FR-009 (opened from a call history entry).

The shared in-memory active-match registry authorizes this route during a match. After the match ends, access continues only through an ended call session both users took part in (`call_sessions` and `call_participants`). A call still in progress does not grant access. History entries open the card with the partner's `display_name`, which is their username. There is no match table.

| Field | Type | Notes |
|-------|------|-------|
| `display_name` | string | The partner's display name. |
| `native_language` | string or null | `en`, `es`, or `fr` when set. |
| `proficient` | array | Each item has `language`, `claimed_cefr`, and `verified`. |
| `targets` | array of language tags | May be empty. Tags are `en`, `es`, or `fr`. |

The body does not include email, password hash, Google subject, weight, misconduct, ban fields, introduction, username, or `verified_cefr`.

| Status | Condition |
|--------|-----------|
| 200 | The caller is in an active match with that user, or they share an ended call. Public fields only. |
| 401 | Missing or expired session. |
| 403 | Signed in, but neither in an active match nor sharing an ended call with that user. `error_code` is `NOT_A_MATCH`. The message does not include the other profile. The body is the common error body. |
| 404 | That username does not exist. `error_code` is `USER_NOT_FOUND`. The message is generic and the body does not include a profile. |

### POST /proficient-languages/{id}/certificates

**Auth:** session, and the language row belongs to the caller. **Implements:** FR-013.

Multipart: `exam` (an exam id from `GET /exams`: today `ielts_overall`, `celpip_general`, `toefl_ibt_0_120`, `toefl_ibt_1_6`), `scores` JSON with one entry per score input that exam lists, and a `file`. Scores are checked against the exam's test template. The checkmark stays false until an admin approves.

| Status | Condition |
|--------|-----------|
| 201 | Submission `pending`, body includes `module_result` |
| 422 | Score outside the exam's scale |

`module_result` is one of:

```json
{ "outcome": "proposed", "cefr": "B2", "source": "https://www.celpip.ca/test-format-scoring/" }
```

```json
{ "outcome": "borderline", "choices": ["B2", "C1"], "source": "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr" }
```

```json
{ "outcome": "unmapped", "source": "string" }
```

### GET /exams

**Auth:** session. **Implements:** FR-013.

Query: optional `language` (`en`, `es`, or `fr`). Returns `{ "exams": [...] }`: the exams a learner can upload a certificate for, built from the CEFR module's test templates. Without `language`, every exam is listed. A language with no templates returns an empty list.

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | The `exam` value to send when uploading |
| `label` | string | Display name, e.g. `IELTS overall` |
| `language` | string | Language tag the exam certifies |
| `source` | string | The official chart the mapping follows |
| `scores` | array | One input per score. Each item has `name` (the key in `scores` JSON), `label`, `min`, `max`, `step`, and `not_assessed` (true when `"NA"` is allowed). |

| Status | Condition |
|--------|-----------|
| 200 | Exams returned. `exams` may be empty. |
| 401 | Missing or expired session. |
| 422 | `language` is not `en`, `es`, or `fr`. Error code `VALIDATION_ERROR`. |

### POST /guidelines/accept

**Auth:** session. Body: `{ "version": number }`. **Implements:** FR-003, FR-020.

| Status | Condition |
|--------|-----------|
| 204 | Accepted version is the current published version. Clears `warning_gate_open` when the warning gate was the reason. |
| 409 | `version` is not the current version |

### POST /queue

**Auth:** session, current guidelines accepted, not banned, profile has a native language. **Implements:** FR-004, FR-005.

| Status | Condition |
|--------|-----------|
| 204 | Queue entry created or immediately paired with a compatible waiting user |
| 403 | Guidelines missing, or ban in force. Error code `GUIDELINES_REQUIRED` or `BANNED`. |
| 409 | Already in a queue, active match, or call. Error code `BUSY`. |

### DELETE /queue

**Auth:** session. Leaves the queue. **Implements:** FR-004.

### DELETE /match

**Auth:** session. Body: `{ "connection_id": "owning-socket-id" }`. Ends the caller's active match and returns both users to idle. Returns 204, including when already idle; a different owning connection returns 403 `MATCH_OWNER_REQUIRED`. Neither user automatically rejoins.

### POST /calls/{sessionId}/report

**Auth:** session, caller is a participant, iteration 2. **Implements:** FR-010.

Body: `{ "subject_id": "uuid" }`. Subject must be another participant. One report per reporter per subject per session.

| Status | Condition |
|--------|-----------|
| 201 | MisconductReport stored, last-minute file retained, TurboScribe job queued |
| 409 | Duplicate report |

### POST /calls/{sessionId}/reviews

**Auth:** session, caller is a participant, iteration 2. **Implements:** FR-014.

| Field | Type | Required |
|-------|------|----------|
| `subject_id` | UUID | Yes |
| `rating` | number | Yes, step 0.5, range 0–5 |
| `tags` | string array | No. Each item once, from `no-show`, `inappropriate-behavior`, `good-partner`, `mvp`, `conversation-starter` |

No note field. A second review by the same reviewer for the same subject returns 409.

### POST /blocks

**Auth:** session. Body: `{ "user_id": "uuid" }`. The target must share a past connected call with the caller. **Implements:** FR-017.

### DELETE /blocks/{userId}

**Auth:** session. Only the user who created the block. **Implements:** FR-017.

### POST /friend-requests

**Auth:** session. Body: `{ "user_id": "uuid" }`. **Implements:** FR-018.

| Status | Condition |
|--------|-----------|
| 201 | Pending friendship |
| 403 | No shared connected call, or a block exists. The block case still returns 403 to the requester only when they have no shared call; if a block exists, respond as if the user cannot be added, error code `UNAVAILABLE`, without the word block. |
| 409 | Request already pending or accepted |

### POST /friend-requests/{id}/accept

**Auth:** the addressee. **Implements:** FR-018.

### POST /invites

**Auth:** session, guidelines accepted, not banned. **Implements:** FR-016, FR-018, FR-019.

| Field | Type | Required |
|-------|------|----------|
| `kind` | `rerequest`, `friend`, `group` | Yes |
| `user_id` | UUID | Yes |

| Status | Condition |
|--------|-----------|
| 201 | Invite pending, 30 second expiry |
| 429 | `kind` is `rerequest` and this sender invited this receiver less than 5 minutes ago |
| 403 | Not friends (`friend`, `group`), or no shared history (`rerequest`), or sender banned |

The receiver of a blocked pair is not told. The sender receives `invite.no_response` and HTTP 201 so the response is the same shape as a normal invite that nobody answers. The 5 minute re-request cooldown still applies so the sender cannot probe by timing.

### POST /invites/{id}/accept

**Auth:** the receiver, within 30 seconds. **Implements:** FR-016.

### GET /sessions


**Auth:** session. The caller's session history: partner display name, languages, start, duration, path, connected flag. No media. **Implements:** FR-009, FR-016.

Returns `{ "sessions": [...] }`: the caller's ended calls, newest first, at most 50. A call that never connected is included with `connected` false. A call still in progress is not listed. Another user's calls are never listed.

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | Call session id |
| `kind` | string | `queue`, `friend`, or `group` |
| `started_at` | string | ISO time |
| `ended_at` | string | ISO time |
| `duration_seconds` | number | `ended_at - started_at`, rounded |
| `connected` | boolean | Media connected during the call |
| `path` | string or null | `direct` or `relay`. Null when the call never connected. |
| `partners` | array | Everyone else in the call. Each item has `display_name`, `native_language`, `proficient` (language tags only), and `targets`. |

The body does not include wait time, leave times, early drop-off, email, username, CEFR levels, or the verified checkmark. Those stay with admin session metadata and the partner card.

| Status | Condition |
|--------|-----------|
| 200 | History returned. `sessions` may be empty. |
| 401 | Missing or expired session. |

### Admin routes

**Auth:** session and admin role.

| Method and path | Purpose | Iteration |
|-----------------|---------|-----------|
| `GET /admin/certificates?status=pending` | List submissions | 1 |
| `POST /admin/certificates/{id}/approve` | Body `{ "cefr": "B2" }`. Sets verified and `verified_cefr`. | 1 |
| `POST /admin/certificates/{id}/reject` | Checkmark stays false | 1 |
| `PUT /admin/guidelines` | Body `{ "body": "string" }`. Publishes version + 1. | 1 |
| `GET /admin/sessions` | Session metadata for all calls. No media bytes. | 1 |
| `GET /admin/reports` | Misconduct reports, reporter history, the retained clip, and the transcript when ready | 2 |
| `GET /admin/reports/{id}` | One report, that reporter's history, the clip, and the transcript | 2 |
| `GET /admin/reports/{id}/video` | A short-lived URL for the retained file. Learners receive 403 `NOT_ADMIN` and no file URL | 2 |
| `POST /admin/reports/{id}/transcript` | Retry a failed transcript. Success stores the text. Failure is 502 `TRANSCRIPT_FAILED` and the clip stays | 2 |
| `POST /admin/reports/{id}/confirm` | Records that the admin accepts the filing consequence. Does not change the reported person's weight or misconduct count again | 2 |
| `POST /admin/reports/{id}/dismiss` | Closes the report and reverses the weight and misconduct-count changes from filing. Optional `{ "remove_tag_ids": [] }` reverses each chosen tag's weight change. The clip stays. | 2 |
| `POST /admin/reports/{id}/abusive` | Sets reporter weight to `min(current, 20)` and opens the bullying warning | 2 |

Non-admins receive 403 `NOT_ADMIN`.

## Code interfaces

### IMatchmaker

**Purpose:** Choose at most one partner for a queue entry.
**Implements:** FR-005, FR-015.

| Method | Behaviour |
|--------|-----------|
| `tick()` | Pairs FIFO on queue joins. Only mutual language fits are eligible, regardless of wait length. Iteration 2 applies the lower-priority pool rules. Never pairs a blocked pair. Never pairs a user who is already in a call. |

### IWeightService

**Purpose:** Apply the weight table in `domain.md` under a row lock and evaluate warning and ban rules.
**Implements:** FR-015, FR-020.

### ICefrModule

**Purpose:** Map an exam payload to a proposed CEFR result. Each exam is a test template in the module: its score inputs and scale, score ranges with their CEFR levels, and its source. One mapper reads every template, and certificate validation checks scores against the same template. Adding an exam is adding a template. Callers do not change.
**Implements:** FR-013.

```typescript
interface ICefrModule {
  translate(exam: ExamId, scores: unknown): ModuleResult;
}

type ModuleResult =
  | { outcome: "proposed"; cefr: Cefr; source: string }
  | { outcome: "borderline"; choices: Cefr[]; source: string }
  | { outcome: "unmapped"; source: string };
```

### IMediaBuffer

**Purpose:** Keep the latest 60 seconds of the call's recording for that session, drop older bytes, and either delete the buffer at call end or hand the latest 60 seconds to retention.
**Implements:** FR-010.

### ITranscription

**Purpose:** Send one retained video file to TurboScribe and store the returned text.
**Implements:** FR-010.

## External integration contracts

### Google Sign-In

| Property | Value |
|----------|-------|
| Use | Verify the ID token on `POST /session/google`. The app session is then bound to that token's `sub`, not to the raw token. |
| Failure | Invalid token: 401, no session |
| Data kept | Google subject id (`sub`) and the Gmail address. The raw ID token is not stored. The Google account name is not stored as the display name. |
| Sign-out | Logout clears the httpOnly session cookie and rejects that cookie value. When this browser session signed in with Google, the browser calls `disableAutoSelect()` and `revoke` for that account, so the next person is not silently signed in as the previous Google account. A password session does not load the Google script. |

### TURN

| Property | Value |
|----------|-------|
| Use | Relay only when a direct path does not connect |
| Credentials | Short-lived, minted by the server for the participants of that session |
| Fallback | If both direct and relay fail, `connected` stays false and the call ends with `call.ended` |
| Cost | Relay usage is counted for the team's hosting budget |

### TurboScribe

| Property | Value |
|----------|-------|
| Use | Transcribe one pre-recorded video file after a misconduct Report has already retained that file |
| Not used for | Live calls, ratings, or calls with no Report |
| Failure | File stays retained. `transcript_status` becomes `failed`. An admin can retry. The browser is not given the file. |
| Disclosure | The current guidelines say that a kept recording is sent to a transcription service |

### CEFR source tables (first three exams)

The module cites these sources. An admin still sets the stored level.

**IELTS overall band** ([IELTS and the CEFR](https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr)):

| Overall band | Module result |
|--------------|---------------|
| 8.5, 9.0 | proposed C2 |
| 8.0 | borderline C1 or C2 |
| 7.0, 7.5 | proposed C1 |
| 6.5 | borderline B2 or C1 |
| any other band | unmapped |

IELTS states that band scores are not a one-to-one CEFR scale. Bands it does not state in prose are unmapped so an admin chooses.

**CELPIP component level** ([CELPIP scoring chart](https://www.celpip.ca/test-format-scoring/)):

| Level | CEFR |
|-------|------|
| 12 | C2 |
| 10, 11 | C1 |
| 7, 8, 9 | B2 |
| 5, 6 | B1 |
| 3, 4 | A2 |
| 2 | A1 |
| 0, 1, NA | unmapped |

The user enters Listening, Reading, Writing, and Speaking. The module maps each component. It does not collapse them. The admin sets the one CEFR stored on the profile.

**TOEFL iBT 1–6** (ETS band scale, January 2026):

| Band | CEFR |
|------|------|
| 6 | C2 |
| 5, 5.5 | C1 |
| 4, 4.5 | B2 |
| 3, 3.5 | B1 |
| 2, 2.5 | A2 |
| 1, 1.5 | A1 |

**TOEFL iBT 0–120 overall** ([ETS comparison](https://www.eu.ets.org/toefl/institutions/ibt/compare-scores.html)):

| Total | CEFR |
|-------|------|
| 114–120 | C2 |
| 95–113 | C1 |
| 72–94 | B2 |
| 42–71 | B1 |
| 0–41 | unmapped |

ETS does not publish an A2 total on the 0–120 comparison table used here, so those totals are unmapped.


### GET /presence/:userId

**Auth:** session. **Implements:** #205, #248.

Returns the activity status of an accepted friend or previous partner.

Response (200):

```json
{
  "user_id": "<uuid>",
  "status": "online"
}
```

Activity states:

- `online`: The user has an active presence connection.
- `busy`: The user has an active presence connection and is in a connected call.
- `offline`: The user has no active presence connection.

Privacy and implementation rules:

- Blocked users appear offline in either direction.
- Unrelated users and self-lookups return offline.
- Unauthenticated requests return 401.
- Invalid user IDs return 422.
- Responses must not be cached.
- Activity indicators must not appear on invitation screens.
- Multiple browser tabs are supported.
- Presence is tracked through the authenticated `/presence` Socket.IO namespace.
- The client refreshes visible activity indicators every 15 seconds.
- Presence is currently stored in memory and assumes a single backend instance.

### GET /presence/session/:sessionId

**Auth:** session. **Implements:** #248.

Returns the activity status of the other participant in an ended
two-participant call belonging to the authenticated caller.

Response (200):

```json
{
  "session_id": "<uuid>",
  "status": "online"
}
```

Privacy and implementation rules:

- Uses the same activity states and authorization rules as GET /presence/:userId.
- Resolves the previous partner on the server without exposing their private user ID.
- Blocked partners appear offline in either direction.
- Unknown, unfinished, unauthorized, or ambiguous group sessions return offline.
- Unauthenticated requests return 401.
- Invalid session IDs return 422.
- Responses use Cache-Control: no-store.
- The original GET /sessions response contract remains unchanged.
- Activity indicators are not displayed on invitation screens.
- Call history activity indicators support one-to-one sessions.
