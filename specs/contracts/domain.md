# Domain Model: HolaThere

_Version: 0.1 | Status: Draft | Implements: specs/specs.md_

PostgreSQL is the system of record. Media bytes exist only on a misconduct retention row. There is no separate event bus.

## Entities

**User**
- `id` UUID
- `email` string, required for a new account, stored lowercase, unique. One email is one account.
- `username` string or null until a Google-created account saves one. 1 to 32 characters, letters, digits, and underscore, starting with a letter. Unique without regard to case.
- `password_hash` string or null. Null until a password exists. A Google-created account may have none.
- `google_subject` string or null, unique. Null when the account has not used Google sign-in.
- `display_name` string. Equal to `username` once that is set. Empty until a Google-created account saves a username. The Google account name is not copied here.
- `role` `learner` or `admin`. Default `learner`. Sign-up and Google sign-in create a learner and do not accept a role. An admin is not created by those paths. Google sign-in refuses an existing admin.
- `created_at` timestamp

**Profile** (one per user)
- `user_id` UUID
- `native_language` BCP 47 language tag, exactly one after the first successful profile save. Null on the profile shell created at first sign-in.
- `introduction` string, 0 to 500 characters
- `weight` integer, 0 to 100, initial value 70
- `consecutive_misconduct_reports` integer, initial 0
- `warning_gate_open` boolean
- `banned_until` timestamp or null
- `guidelines_version_accepted` integer or null

**ProficientLanguage**
- `id` UUID
- `user_id` UUID
- `language` BCP 47 tag
- `claimed_cefr` one of A1, A2, B1, B2, C1, C2
- `verified` boolean, default false
- `verified_cefr` CEFR or null
- A user may have many rows. The same language appears at most once.

**TargetLanguage**
- `user_id` UUID
- `language` BCP 47 tag
- Many rows. The user checks one or more saved targets for each queue attempt.

**CertificateSubmission**
- `id` UUID
- `proficient_language_id` UUID
- `exam` one of `ielts_overall`, `celpip_general`, `toefl_ibt_0_120`, `toefl_ibt_1_6`
- `scores` JSON, shape depends on the exam
- `file_object_key` string
- `module_result` JSON: proposed level, borderline flag, or unmapped
- `status` one of `pending`, `approved`, `rejected`
- `admin_cefr` CEFR or null
- `reviewed_by` UUID or null

**GuidelinesDocument**
- `version` integer, increases on each publish
- `body` text
- `published_at` timestamp
- The body must include the required topics in specs.md BR-014 before it can be published.

**QueueEntry**
- `user_id` UUID, at most one open entry
- `joined_at` timestamp
- `target_languages` nonempty checked subset of the user's saved targets
- `connection_id` owning socket id
- Matching remains mutual for the entire wait.
- `pool` `regular` or `lower_priority` (iteration 2; iteration 1 always `regular`)

**CallSession**
- `id` UUID
- `kind` `queue`, `friend`, or `group`
- `started_at` timestamp, set when the signaling socket for the session opens
- `ended_at` timestamp or null
- `path` `direct`, `relay`, or null
- `connected` boolean
- `early_dropoff` boolean, true when `ended_at - started_at` is under 5 seconds

**CallParticipant**
- `session_id` UUID
- `user_id` UUID
- `left_at` timestamp or null
- Unique on (`session_id`, `user_id`)

**Review** (iteration 2, one per reviewer per session)
- `id` UUID
- `session_id` UUID
- `reviewer_id` UUID
- `subject_id` UUID
- `rating` number in {0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5}
- `tags` subset of the base tag set
- Immutable after insert

**MisconductReport** (iteration 2)
- `id` UUID
- `session_id` UUID
- `reporter_id` UUID
- `subject_id` UUID
- `created_at` timestamp
- One report per reporter per session per subject
- This is the Report button. It is not a Review.

**RetainedMedia** (iteration 2, created only from a MisconductReport)
- `report_id` UUID, unique
- `video_object_key` string
- `transcript_text` string or null until TurboScribe returns
- `transcript_status` `pending`, `ready`, or `failed`
- Readable by admins only

**Block**
- `blocker_id` UUID
- `blocked_id` UUID
- Unique pair. Either direction makes the pair blocked.
- Only `blocker_id` may delete the row.

**Friendship**
- `requester_id`, `addressee_id`
- `status` `pending` or `accepted`
- May be created only when a CallSession exists that both users participated in and that session `connected` is true.

**SessionInvite** (re-request, friend call, or group invite)
- `id` UUID
- `kind` `rerequest`, `friend`, or `group`
- `sender_id` UUID
- `receiver_id` UUID
- `session_id` UUID or null until accepted
- `state` `pending`, `accepted`, `no_response`
- `expires_at` = created_at + 30 seconds

## Invariants

- A user has exactly one native language.
- `verified` is true only when a CertificateSubmission for that row is `approved`.
- `weight` is always an integer from 0 through 100.
- A user with `banned_until` in the future cannot join the queue, send an invite, or accept an invite.
- Two users with a Block in either direction are never placed in the same CallSession by the queue, and an invite between them does not open media.
- A queue CallSession has exactly two participants.
- A group CallSession has at most 5 participants.
- A RetainedMedia row exists only when a MisconductReport exists for that call. If the call ends with no MisconductReport, no video and no transcript are stored.
- A user cannot read another user's RetainedMedia, certificate file, or reviews they did not author, except an admin reading misconduct files and session metadata.

## Weight events

Weight changes are applied under a row lock on Profile, then clamped to 0–100.

| Cause | Change |
|-------|--------|
| Account created | set 70 |
| End-of-call rating `r` | add `-10 + 4r` |
| Positive tag | add +5 per tag |
| Negative tag | add −10 per tag |
| Good finished session | add +4, once, reversible |
| Admin removes a tag | reverse that tag's delta |
| Good-session reversal | subtract 4 if the +4 was applied |
| Abusive-reporter action | set to `min(current, 20)` |
| Ban lifts | add +1 |

A good finished session is a call whose socket duration is greater than 5 seconds, where the subject has no MisconductReport and no negative tag on that call. If a report or negative tag arrives after the +4, subtract 4 once.

## Matching sets

- Offer set = {native language} ∪ {proficient languages}, verified or not.
- Want set = target languages checked for the current queue attempt.
- Mutual: some language in A's offer is in B's want, and some language in B's offer is in A's want. The two languages may be the same.
- One-way pairs are never eligible, regardless of waiting time.
