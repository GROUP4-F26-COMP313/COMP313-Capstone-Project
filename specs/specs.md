# HolaThere Spec

_Version: 0.1 | Owner: HolaThere team | Status: Draft | Last Updated: 2026-10-17_

This draft covers both iterations in one spec. Coding waits until a person moves Status to Accepted. Decisions marked **draft default** were not stated in the proposal or in the intake answers. They exist so the requirements are testable, and they are the first items to confirm or replace.

Source documents: `docs/Project_Proposal.md` and `docs/COMP313 Project Proposal - detailed.md`. Where those documents disagree with the intake recorded in §3, the intake wins.

## 1. Problem Statement

**Business problem:** Language learners can study alone in an app, but a live two-person practice conversation still depends on finding, messaging, and scheduling another person, or on paying a tutor.

**Target users:** Adult language learners, from CEFR A1 through C2, who already study and want a live conversation. Beginners (A1–B1) and advanced learners (B2–C2) are both in scope. They use a phone or desktop browser. An admin on the student team reviews certificates and, in iteration 2, misconduct reports. Use is occasional and session-based: open the app, practice, leave.

**Current state / pain:** Tutor marketplaces require a booking and a fee. Exchange apps require search and messages. Neither is the product this prototype is measuring.

**Desired outcome:** A learner who has a profile and has accepted the guidelines can reach one live conversation from Find Partner, and the team can measure that loop.

**Success criteria (measurable):**

| Metric | Baseline | Target | Measurement method |
|--------|----------|--------|--------------------|
| Unaided completion of the core loop | No product | ≥ 90% of test participants | Scripted user tests, same tasks for each person |
| Automated tests | None | 100% of the suite passes in CI | CI on every pull request |
| Call setup time | None | < 5 seconds | Staging log: match or accepted invite → socket open |
| Call setup failure rate | None | < 1% of setups | Staging: setups that never set `connected` |
| Video latency, ordinary distance | None | < 300 ms | Client sample during the call |
| Video latency, long distance | None | ≤ 500 ms | Client sample, pairs marked long-distance in the test plan |
| Time for a first-time user to call a known contact | None | < 30 seconds | Usability task, iteration 2, friend call |
| Non-recoverable user errors | None | < 10% of participants | Usability test: accidental hang-up, failure to mute |
| Match wait, controlled setup only | None | ≤ 20 seconds | Lab: subject is first in queue and a complementary user is already waiting |
| Connect after match, controlled setup only | None | ≤ 5 seconds | Lab: similar geography, direct path |
| Media latency, controlled setup only | None | ≤ 150 ms | Lab: similar geography, direct path |
| Early drop-off | None | Measured, no pass/fail target | Share of calls with socket duration < 5 seconds |

The 20-second, 5-second, and 150 ms rows apply only in a controlled, near-ideal lab. They are not field SLOs. Fluency gain is not a success metric.

## 2. Scope & Non-Goals

### Iteration 1

- Account sign-up and login with email or username and a password, Google as an added sign-in, logout, and an app session.
- Profile: one native language, many proficient languages with a self-claimed CEFR level, many target languages, short introduction.
- Certificate upload for IELTS, CELPIP, and TOEFL, a CEFR translation module, and admin approval before a verified checkmark.
- Community guidelines, including CEFR descriptions and the recording disclosure, accepted before the first match and again when a new version is published.
- Find Partner queue. Unlimited wait. Mutual language matching for the entire wait. Multiple checked target languages. FIFO. No estimated wait.
- One-to-one video, direct path or TURN relay, a notice of which path is in use, mute, and hang-up.
- Session metadata without media.
- A one-minute rolling recording buffer that is deleted when the call ends.
- Admin UI: certificate decisions, guideline editing, session metadata.

### Iteration 2

- End-of-call rating (0–5 in steps of 0.5) and the base tags. No written note.
- Match weight from 0 to 100, lower-priority queue, warnings, and a 24-hour ban.
- Misconduct Report button. That action keeps the latest minute of video, sends that file to TurboScribe, and shows the file only to admins.
- Negative tags visible on the partner card and to admins.
- Blocks, session history, re-request of a previous partner.
- Friends, mutual, only after a shared connected call. A friend call skips the queue and waits for accept.
- Group calls of at most 5, by inviting friends, direct browser-to-browser media.
- Optional conversation prompts from a stored catalog.
- Admin review of behaviour and sessions: dismiss, remove a wrongful tag, mark a report abusive.

### Out of scope (non-goals)

- Payments, subscriptions, credits, wallets, and rewards.
- Lessons, drills, streaks, points, and leaderboards.
- Native iOS and Android store apps. The client is a web app, including mobile browsers.
- A public directory of people, off-call messages, and a social feed.
- Live moderation. No person watches a call in progress.
- Group matching through the queue. Groups are friend invites only.
- Estimated wait time.
- Time zone collection and scheduled availability. A user is free because they tapped Find Partner or accepted an invite.
- A written note on a review.
- ACTFL as a second scale.
- Transcription or retention of a call that has no misconduct Report.
- TurboScribe on the live media path.
- Email or mobile push. Notifications are in-app.
- An automatic permanent ban. The longest automatic lockout is 24 hours.
- Fluency measurement, recording of a whole call, and keeping more than the latest 60 seconds.

## 3. Stakeholders & Decision Log

| Role | Name / Team | Responsibilities |
|------|-------------|------------------|
| Product and spec owner | HolaThere team | Scope, intake answers, accepting this draft |
| Architecture | Kiana, as named on the proposal architecture | Stack and contracts |
| Admin / moderation | Student-team admins | Certificates, guidelines, and iteration 2 reports |
| Instructor | Luiz Paulo Parente Ferraz Do Amaral | Course supervision. Not an in-product role. |

| Date | Decision | Rationale | Decided by |
|------|----------|-----------|------------|
| 2026-10-17 | One spec for both iterations, with each requirement marked | The team asked for a single spec that lists the iterations cleanly | Intake |
| 2026-10-17 | Section 3 of the proposal wins over the feature-priority table, except where intake moved an item | Video is iteration 1. Blocking, ratings, and reputation are iteration 2. Friends and group calls are iteration 2. | Intake |
| 2026-10-17 | Post-call rating is iteration 2. The misconduct Report button is iteration 2. | Ratings were explicitly moved. The Report button is the retention trigger and ships with admin review. | Intake |
| 2026-10-17 | A misconduct Report keeps the latest 60 seconds of video and a transcript. Any other ending deletes them. A rating, including one with tags, does not keep media. | The recording exists as evidence about a bad actor. Admins alone can open it. | Intake |
| 2026-10-17 | TurboScribe receives a retained file and returns text. It is not in the live call. | TurboScribe transcribes pre-recorded files. | Intake |
| 2026-10-17 | Match weight is 0–100, start 70. Rating 0 is −10 and rating 5 is +10, in steps of 0.5, linear. Positive base tags are +5. Negative base tags are −10. A good finished session is +4 and stacks with tags and the rating. | Intake formula. The +14 example is stacking, not a change of MVP from +5 to +10. | Intake, and D-001 |
| 2026-10-17 | Weight under 45 uses the lower-priority queue. Warning at weight ≤ 20 or 2 misconduct reports. Ban at weight ≤ 5 or 3 misconduct reports, for 24 hours, then weight + 1. | Intake thresholds | Intake |
| 2026-10-17 | "Report" in the warning and ban rules means the misconduct Report button, not the end-of-call rating. A positive review resets the consecutive count. | The word was used for both and then clarified | Intake |
| 2026-10-17 | D-001. MVP stays +5. | The base set was locked at +5. The sentence "if MVP gives +10, the session is +14" demonstrates stacking. | Draft default |
| 2026-10-17 | D-002. Rating delta = −10 + (4 × rating). | This is the straight line through the two endpoints they named, on a 0.5 grid. | Draft default |
| 2026-10-17 | D-003. The score shown to people is round(weight / 10) / 2, clamped to 0–5. The raw weight is never shown. | They asked for a simpler scale on screen and a 0–100 scale for calculation. 70 becomes 3.5. | Draft default |
| 2026-10-17 | D-004. A positive review is a submitted review with at least one positive tag, no negative tag, and no misconduct Report against that user on that call. It sets the consecutive count to 0. | "Positive review" was not defined as a star threshold. | Draft default |
| 2026-10-17 | D-005. The consecutive count also resets to 0 when a large warning is issued or a ban starts. Threshold checks run when weight decreases or a misconduct report is stored. They do not run on the +1 applied when a ban lifts. | Otherwise a user at ≤ 5, or with 3 reports still on the counter, is banned again the moment the 24 hours end. | Draft default |
| 2026-10-17 | D-006. An abusive-reporter action sets weight to min(current, 20). It does not raise a weight that is already under 20. | "Tank to 20" is a ceiling, not a floor. | Draft default |
| 2026-10-17 | D-007. The app session cookie expires 24 hours after issue, and on logout. | No duration was given. Google token rejection also ends the session. | Draft default |
| 2026-10-17 | D-008. Introduction maximum is 500 characters. Display name is the Google account name and is not edited in the app. | No length or display-name source was given. | Draft default |
| 2026-10-17 | D-009. Prompts are a catalog stored by the team, with a translation per language the team has written. Each participant sees the prompt in the target language that formed their side of the match. A missing translation shows the catalog source text. There is no live translation API. | "Translated into the shared language" named no vendor. | Draft default |
| 2026-10-17 | D-010. The 5-minute cooldown applies only to re-request of a previous partner, per receiver. Friend and group invites use the 30-second accept window and do not use that cooldown. | The cooldown was specified on re-request. | Draft default |
| 2026-10-17 | D-011. Language fit still applies when a lone lower-priority user is paired with the lowest-weight regular user. If that person is not a language fit, the server tries the next-lowest weight. | A lowest-weight rule that ignores languages would break the match definition. | Draft default |
| 2026-10-17 | D-012. HTTP 401, 403, 404, 409, 422, and 502 are the status codes in the interface contract. A block is never named in a client-visible error. | Status codes were not in the intake. They are fixed here so tests have a target. | Draft default |

## 4. User Stories

- When a new learner signs up, or finishes Google Sign-In for a new email, the system shall create a profile shell with weight 70.
- When a learner saves one native language, one or more proficient languages, and any number of target languages, the system shall store that profile.
- When a learner has not accepted the current guidelines, the system shall refuse Find Partner.
- When a learner taps Find Partner, the system shall treat them as free and place them in the queue.
- While a learner waits, the system shall offer only a mutual language match using the target languages checked for that queue attempt.
- When several people fit, the system shall choose the one who has been waiting longest.
- When a queue match is made, the system shall show the partner card and start connecting the call without a second accept or reject step.
- When a direct path fails, the system shall relay the call and tell both people which path is in use.
- When either person hangs up, the system shall tell the other person and end the call.
- When a call ends with no misconduct Report, the system shall delete the recording buffer and store no transcript.
- When a participant presses Report on another participant, the system shall keep the latest 60 seconds, transcribe that file, and show it only to admins.
- When a call qualifies as a good finished session, the system shall add 4 to that participant's weight, stacked with any rating and tags.
- When weight is under 45, the system shall place that user in the lower-priority queue.
- When weight is ≤ 20, or 2 misconduct reports have accumulated, the system shall show a warning and require the current guidelines to be accepted again before the next queue join or invite.
- When weight is ≤ 5, or 3 misconduct reports have accumulated, the system shall ban the account for 24 hours and then add 1 to the weight.
- When a learner requests a previous partner, a friend, or a group invite, the system shall wait up to 30 seconds for accept and otherwise tell the sender "no response".
- When an admin approves a certificate, the system shall set that proficient language's verified checkmark and the CEFR the admin saved.

## 5. Functional Requirements

### Iteration 1

**FR-001: Account session**
- **Inputs:** Sign-up sends email, username, and password. Login sends an email or a username, plus a password. Google sends an ID token. Logout sends the session cookie.
- **Preconditions:** None.
- **Behavior:** A person signs up with an email, a username, and a password, and the system signs them in as a learner. A role in the sign-up body is ignored and cannot create an admin. Login accepts that email or that username with the password. Google Sign-In is an added way in and uses the Gmail address on the ID token (`email`). If that email already belongs to a learner, the system attaches the Google subject when it is free and signs in to that same account. If that email is already linked to a different Google subject, the stored subject is not replaced and that sign-in does not open the account. If that email belongs to an admin, Google sign-in stops: the response is 403 `ADMIN_GOOGLE_FORBIDDEN`, no session cookie is set, and `google_subject` is not attached or replaced. If that email is new, the system creates a learner without a password and requires a username before the rest of the app is available. Saving the username sets the display name. The Google account name is not the display name. On first account creation the system creates a profile with weight 70 and consecutive misconduct count 0. The raw Google ID token is not stored in the cookie, the database, or a response body. A Google session is bound to that token's `sub`. A password session has no Google subject. A later request whose cookie carries a Google subject is accepted only when that subject still matches the user's `google_subject`; otherwise the response is 401 and the other account is not loaded. When the user logs out, or the session is older than 24 hours, the system shall end the session. Logout clears the cookie even when the session is already invalid, returns 204, and leaves that cookie value unusable. When this browser session signed in with Google, the browser disables automatic sign-in and revokes that Google credential. A password session does not.
- **Outputs / side effects:** `holathere_session` httpOnly cookie, SameSite=Lax, 24 hours. Signed payload `{ userId, googleSubject, issuedAt }`, with `googleSubject` null for a password session and the Google `sub` for a Google session. User and Profile rows on first account creation. The raw ID token is not one of those stored values.
- **Error cases:**
  - If the password is shorter than 12 characters or lacks a digit, an uppercase letter, a lowercase letter, or a character that is not a letter or digit: 422, no user.
  - If the email is already used, or the username is already used ignoring case: 409.
  - If the account is unknown or the password is wrong: the same 401 and the same message.
  - If a Google token has no email, `email_verified` is false, or Google rejects the token: 401, no row created.
  - If the email is already linked to a different Google subject, or this Google subject is already linked to another account: 409. The stored subject is not replaced.
  - If the email belongs to an admin: 403 `ADMIN_GOOGLE_FORBIDDEN`. No session cookie. `google_subject` is unchanged. Sign-up cannot create that admin.
  - If a session cookie carries a Google subject that does not match the user's `google_subject`: 401. The other account is not loaded.
  - If `POST /session/username` has no session: 401. If the username shape is invalid: 422. If the username is taken: 409.
- **Priority:** Must
- **Linked AC:** AC-001
- **Notes:** D-007. Email is stored lowercase and is unique. Username is 1 to 32 characters, letters, digits, and underscore, must start with a letter, and is unique case-insensitively. A user role is `learner` or `admin`, default `learner`. See `docs/proposal-deviations.md` (2026-10-20 accounts, 2026-10-21 Google session binding, and 2026-10-21 admin Google sign-in).

**FR-002: Profile**
- **Inputs:** Exactly one `native_language`. One or more proficient rows, each with a language and a claimed CEFR of A1, A2, B1, B2, C1, or C2. Zero or more target languages. Optional introduction of at most 500 characters.
- **Preconditions:** Signed in.
- **Behavior:** The system shall save the profile. A proficient language's `verified` flag shall stay false until FR-013 approval. The native language shall not require a certificate. Saved target languages shall be available to check for each queue attempt. At least one must be checked. The display name shall be the username.
- **Outputs / side effects:** Profile, ProficientLanguage, and TargetLanguage rows replaced by the submitted set.
- **Error cases:**
  - If the native language is missing, no proficient language is sent, more than one native language is sent, a CEFR value is unknown, or the introduction exceeds 500 characters: 422. The previous profile is left unchanged.
- **Priority:** Must
- **Linked AC:** AC-002
- **Notes:** D-008 sets the 500-character introduction limit. The display name is the username (`docs/proposal-deviations.md`, 2026-10-20). Time zone is not a field.

**FR-003: Guidelines gate**
- **Inputs:** `version` integer.
- **Preconditions:** Signed in. A guidelines document is published.
- **Behavior:** The system shall record acceptance only when `version` equals the current published version. Find Partner, friend calls, and group invites shall require that acceptance. Publishing a new version shall require acceptance again. The published body shall include the topics in BR-014.
- **Outputs / side effects:** `guidelines_version_accepted` updated.
- **Error cases:**
  - If the version is stale: 409.
  - If the user enters the queue without acceptance: 403 `GUIDELINES_REQUIRED`.
- **Priority:** Must
- **Linked AC:** AC-003

**FR-004: Join and leave the queue**
- **Inputs:** Join or leave.
- **Preconditions:** Signed in, current guidelines accepted, native language saved, not banned, not already in a call.
- **Behavior:** When the user joins, the system shall create one queue entry at the current time and shall not ask for a time window. When the user leaves, the system shall delete that entry. Wait length shall have no maximum.
- **Outputs / side effects:** QueueEntry created or removed. `queue.joined` sent.
- **Error cases:**
  - If already in the queue or a call: 409 `BUSY`.
  - If banned: 403 `BANNED`.
- **Priority:** Must
- **Linked AC:** AC-004

**FR-005: Mutual matchmaking, FIFO**
- **Inputs:** Open queue entries.
- **Preconditions:** Iteration 1 ignores weight. Language rules in `domain.md` apply.
- **Behavior:** The system shall pair users only when each offers at least one target language checked by the other for this attempt. This rule shall never relax with waiting time. Among legal candidates the system shall choose the one waiting longest. A user shall be in at most one open match. The pair shall not get an accept or reject step. See `matchmaking.md` for the agreed prototype scope.
- **Outputs / side effects:** One in-memory active match with two participants. `match.ready` to both owning sockets, without `displayed_score` and without `negative_tags`. Durable CallSession records belong to FR-007 and FR-009.
- **Error cases:**
  - If no candidate exists: the entry stays open.
- **Priority:** Must
- **Linked AC:** AC-005, AC-006

**FR-006: Partner card**
- **Inputs:** The match from FR-005.
- **Preconditions:** Match exists.
- **Behavior:** The system shall show both users the partner's display name, native language, proficient languages with claimed or verified CEFR, the verified checkmark per language, and target languages. In iteration 1 it shall not show weight, the 0–5 display score, or tags.
- **Outputs / side effects:** Card rendered from `match.ready`.
- **Error cases:**
  - If the partner row cannot be loaded: end the match, return both users to the queue, log the failure.
- **Priority:** Must
- **Linked AC:** AC-006

**FR-007: One-to-one call**
- **Inputs:** SDP offer, answer, and ICE candidates for the two participants.
- **Preconditions:** A two-person CallSession exists. Neither direction has a Block (iteration 2).
- **Behavior:** The system shall forward signaling only between those two users. It shall use a direct path when that path connects, and a TURN relay when it does not. It shall tell both users which path is in use. It shall provide mute and hang-up. A third user shall not be added to this session. No teammate shall be given a live view of the media.
- **Outputs / side effects:** `signal.sdp`, `signal.ice`, `call.path`. Session `path` and `connected` updated.
- **Error cases:**
  - If direct and relay both fail: `connected` stays false, `call.ended` is sent, metadata records the failure.
  - If a non-participant sends signaling: ignore it and do not forward.
- **Priority:** Must
- **Linked AC:** AC-007, AC-008

**FR-008: Hang up**
- **Inputs:** Hang-up from either participant, or loss of their socket.
- **Preconditions:** Call in progress.
- **Behavior:** The system shall end the session, notify the other participant, and set `early_dropoff` when the socket duration is under 5 seconds.
- **Outputs / side effects:** `call.ended`. Metadata row completed.
- **Error cases:**
  - If the second socket is already gone: still finalize metadata.
- **Priority:** Must
- **Linked AC:** AC-009

**FR-009: Session metadata**
- **Inputs:** Queue join time, socket open time, path, connected flag, end time, per-participant leave time.
- **Preconditions:** A session was created.
- **Behavior:** The system shall store wait time, whether the call connected, whether the path was direct or relayed, duration, and whether each person stayed until the end. The metadata record shall not contain audio, video, or transcript text.
- **Outputs / side effects:** CallSession and CallParticipant rows.
- **Error cases:**
  - If the user never matched: store the wait and a null session, or delete the queue entry without a call row. A cancelled wait is not a call.
- **Priority:** Must
- **Linked AC:** AC-010

**FR-010: One-minute buffer, deleted unless a misconduct Report exists**
- **Inputs:** Media of the current call. Report action from FR-021 in iteration 2.
- **Preconditions:** A call is in progress.
- **Behavior:** The system shall keep only the latest 60 seconds of that call's recording and discard older media continuously. In iteration 1 the system shall delete the buffer when the call ends. In iteration 2 the system shall keep that 60-second file and send the file to TurboScribe only when a MisconductReport is stored for the call. The buffer shall still exist on the post-call screen long enough for Report to be pressed, and shall be deleted when that screen is left with no Report. A Review shall not retain media.
- **Outputs / side effects:** Either no media row, or one RetainedMedia row plus a transcript job.
- **Error cases:**
  - If TurboScribe fails: keep the video, set transcript status `failed`, allow an admin retry.
  - If the browser closes on the post-call screen without Report: delete the buffer.
- **Priority:** Must
- **Linked AC:** AC-011, AC-012

**FR-011: Call controls on a small screen**
- **Inputs:** Mute toggle, hang-up.
- **Preconditions:** The user is in a call.
- **Behavior:** The system shall keep mute and hang-up reachable on a mobile browser. Mute shall stop outbound audio until turned off. Hang-up shall run FR-008.
- **Outputs / side effects:** Local audio track enabled or disabled. Call ended on hang-up.
- **Error cases:**
  - If the browser denies the microphone: the call can still proceed with video only, and metadata stays accurate. The UI shall say the microphone is unavailable.
- **Priority:** Must
- **Linked AC:** AC-008

**FR-012: Admin, iteration 1**
- **Inputs:** Admin session. Certificate decision and optional CEFR edit. Guidelines body. Session-metadata query.
- **Preconditions:** Caller has the admin role.
- **Behavior:** The system shall let an admin list pending certificates, approve one with a CEFR level they set, or reject it. Approve shall set `verified` true and `verified_cefr` to the admin's value, including when that value differs from the module or from the user's claim. Reject shall leave `verified` false. The admin shall publish a new guidelines body, which increments the version. The admin shall read session metadata for all calls and shall not receive media bytes from this screen.
- **Outputs / side effects:** CertificateSubmission status. GuidelinesDocument version. No change to another user's weight.
- **Error cases:**
  - If the caller is not an admin: 403 `NOT_ADMIN`.
  - If the CEFR value is not A1–C2: 422.
- **Priority:** Must
- **Linked AC:** AC-013

**FR-013: CEFR translation module**
- **Inputs:** Exam id and scores, plus an uploaded certificate file, for a proficient language the caller owns. Exams in this version are the CEFR module's test templates: `ielts_overall`, `celpip_general`, `toefl_ibt_0_120`, `toefl_ibt_1_6`. `GET /exams` lists them for a language. Tables are in `specs/contracts/interfaces.md`.
- **Preconditions:** Signed in.
- **Behavior:** The system shall store the file and scores, run the mapper registered for that exam id, and return `proposed`, `borderline`, or `unmapped`. The checkmark shall remain false until FR-012 approval. Adding a later exam shall be a new mapper behind the same interface. CELPIP's four component results shall be shown to the admin separately. The module shall not pick a single CELPIP level by itself.
- **Outputs / side effects:** CertificateSubmission `pending`.
- **Error cases:**
  - If the score is outside that exam's scale: 422 and no file kept.
- **Priority:** Must
- **Linked AC:** AC-014

### Iteration 2

**FR-014: End-of-call review**
- **Inputs:** Subject id, rating on the 0.5 grid from 0 through 5, and zero or more base tags. No note.
- **Preconditions:** Caller participated in the session. Iteration 2 is enabled.
- **Behavior:** The system shall store one immutable review per reviewer per subject per session. It shall apply the rating delta and each tag delta in `domain.md` to the subject's weight. Positive tags are `good-partner`, `mvp`, and `conversation-starter` at +5. Negative tags are `no-show` and `inappropriate-behavior` at −10. This review shall not retain video and shall not increment the misconduct count.
- **Outputs / side effects:** Review row. Weight updated and clamped.
- **Error cases:**
  - If a second review is submitted: 409.
  - If a tag is unknown or repeated: 422.
  - If the subject was not in the call: 403.
- **Priority:** Must
- **Linked AC:** AC-015

**FR-015: Weight, queues, and a good session**
- **Inputs:** Reviews, misconduct reports, completed calls, admin tag removal, abusive-reporter action, ban lift.
- **Preconditions:** Profile exists.
- **Behavior:** The system shall keep weight as an integer from 0 through 100, starting at 70. It shall apply the change table in `domain.md` under a row lock, then clamp. A good finished session shall add 4, stacked with tags and the rating. Example: +4 and an MVP tag is +9 at the base MVP value of +5. If a misconduct report or a negative tag for that call is stored after the +4, the system shall subtract 4 once. In iteration 2, weight under 45 shall use the lower-priority pool. The system shall match inside that pool FIFO. If a lower-priority user is alone in that pool, the system shall pair them with the regular-queue user of lowest weight who is also a language fit, trying the next-lowest weight when the lowest is not a fit. The displayed score shall be round(weight / 10) / 2. Users shall not be removed from matching only because their weight is low.
- **Outputs / side effects:** Profile.weight. Queue pool. Partner card fields in iteration 2.
- **Error cases:**
  - If two updates arrive together: the row lock serializes them. Neither update is dropped.
- **Priority:** Must
- **Linked AC:** AC-016, AC-017
- **Notes:** D-001, D-002, D-003, D-011.

**FR-016: Re-request a previous partner**
- **Inputs:** Target user id, kind `rerequest`.
- **Preconditions:** The two users share a past connected call. Current guidelines accepted. Sender not banned. No block in either direction.
- **Behavior:** The system shall notify the receiver in the app. If they accept within 30 seconds, the system shall open a one-to-one call that does not use the queue. If they do not answer, the system shall show the sender "no response". The same screen shall be used when the receiver is offline, in a call, or blocked. The sender shall wait 5 minutes before inviting that same receiver again.
- **Outputs / side effects:** SessionInvite. On accept, a CallSession of kind `friend` is not required; kind is `queue`'s sibling `friend` only for friend calls. Re-request uses kind recorded on the invite. Call media uses FR-007.
- **Error cases:**
  - If the cooldown has not elapsed: 429.
  - If there is no shared history: 403.
- **Priority:** Must
- **Linked AC:** AC-018
- **Notes:** D-010.

**FR-017: Block**
- **Inputs:** Target user id.
- **Preconditions:** The caller shares a past connected call with the target.
- **Behavior:** The system shall store a block. A blocked pair shall not be queue-matched. Signaling between them shall not be forwarded and no media path shall be established. The blocked person shall not be able to tell a block from a person who is offline. Only the user who created the block shall remove it.
- **Outputs / side effects:** Block row.
- **Error cases:**
  - If no shared call exists: 403.
  - If someone else calls delete: 403.
- **Priority:** Must
- **Linked AC:** AC-019

**FR-018: Friends**
- **Inputs:** Friend request, or accept.
- **Preconditions:** A shared connected call exists. No block, reported to the requester as unavailable.
- **Behavior:** The system shall create a pending request and shall require the other person to accept. After acceptance, either friend shall be able to invite a direct call that skips the queue. That invite shall use the 30-second accept window and shall not use the 5-minute cooldown.
- **Outputs / side effects:** Friendship row. Invite of kind `friend`.
- **Error cases:**
  - If the receiver does not answer in 30 seconds: sender sees "no response".
- **Priority:** Must
- **Linked AC:** AC-020

**FR-019: Group call**
- **Inputs:** One to four friend user ids.
- **Preconditions:** Each target is an accepted friend. Sender not banned.
- **Behavior:** The system shall invite each friend. A person who accepts within 30 seconds joins. The call shall start when the inviter and at least one friend have accepted. Total participants shall be at most 5, including the inviter. Media shall be sent directly between browsers, with TURN only for a pair whose direct path fails. There shall be no queue for groups.
- **Outputs / side effects:** Invites. CallSession of kind `group`.
- **Error cases:**
  - If nobody accepts: no call, each expired invite shows "no response".
  - If a sixth person is invited: 422.
- **Priority:** Must
- **Linked AC:** AC-021

**FR-020: Warning and ban**
- **Inputs:** A weight decrease, or a new misconduct report.
- **Preconditions:** Iteration 2.
- **Behavior:** When weight becomes ≤ 20, or the consecutive misconduct count reaches 2, the system shall open a warning gate. The user shall see a warning about ill behaviour and shall accept the current guidelines again before joining the queue or sending an invite. They shall still be allowed to match, in the lower-priority pool when weight is under 45. When weight becomes ≤ 5, or the consecutive count reaches 3, the system shall set `banned_until` to 24 hours later. During the ban the system shall refuse the queue, invites, and invite acceptance. When the ban ends, the system shall add 1 to the weight and shall not immediately re-evaluate the ban because of that +1. Issuing a warning or starting a ban shall set the consecutive count to 0. A positive review, as defined in D-004, shall also set that count to 0.
- **Outputs / side effects:** `warning_gate_open`, `banned_until`, `account.warning`, `account.banned`.
- **Error cases:**
  - If a banned user calls POST /queue: 403 `BANNED`.
- **Priority:** Must
- **Linked AC:** AC-022, AC-023
- **Notes:** D-004, D-005. Confirm those two before acceptance.

**FR-021: Misconduct Report**
- **Inputs:** Subject id on a call the caller is in, from the in-call control or the post-call screen.
- **Preconditions:** Iteration 2. Subject is another participant.
- **Behavior:** The system shall store one MisconductReport per reporter per subject per session, increment the subject's consecutive count unless a reset rule in FR-020 fires on this same action, retain the latest 60 seconds, and queue that file to TurboScribe. The report shall tie to both user ids, not only to the session id, so a reconnect that creates a new session id still refers to the same people. The reporter shall not need to stay online.
- **Outputs / side effects:** MisconductReport, RetainedMedia, weight rules via FR-015 and FR-020.
- **Error cases:**
  - If the subject was not in the call: 403.
  - If this reporter already reported that subject for that call: 409.
- **Priority:** Must
- **Linked AC:** AC-012, AC-024

**FR-022: What the next person sees**
- **Inputs:** Iteration 2 match.
- **Preconditions:** Partner card is shown.
- **Behavior:** The system shall show the partner's displayed 0–5 score and the negative tags that are still on their record, to the next partner and to admins. Positive tags are not required on the card. The raw weight shall not be shown.
- **Outputs / side effects:** Fields on `match.ready`.
- **Error cases:**
  - If a tag was removed by an admin: it shall not appear.
- **Priority:** Must
- **Linked AC:** AC-025

**FR-023: Admin behaviour review**
- **Inputs:** Admin actions on a report: dismiss, remove tags, or mark abusive.
- **Preconditions:** Admin role. Iteration 2.
- **Behavior:** The system shall show the report, the reporter's report history, the transcript when it is ready, and the video only on the admin video route. Filing the report already applied the weight change and the misconduct count, and that same filing opens a warning or a 24-hour ban when the thresholds are met. Confirming the report keeps those values and shall not apply them a second time. Dismiss closes the report without treating it as proved. It reverses the weight and misconduct-count changes that filing applied, and it reverses the weight change of each tag removal chosen with that dismiss. The video remains available to admins. Marking a report abusive shall set the reporter's weight to min(current, 20), open a bullying warning, and require the guidelines accept step in FR-020. It shall not raise a weight that is already under 20, and it shall not change the reported person's weight or misconduct count. The reporter shall receive an in-app outcome, queued if they are offline. Outcomes are dismissed, warned, or banned.
- **Outputs / side effects:** Tag removal, weight change, queued notification.
- **Error cases:**
  - If a non-admin requests the video: 403.
  - If the transcript job failed: the screen shows the failure and a retry control. The video remains.
- **Priority:** Must
- **Linked AC:** AC-026, AC-027

**FR-024: Conversation prompts**
- **Inputs:** A connected session and the catalog entry selected for that session, optional for the participants.
- **Preconditions:** Iteration 2. Catalog rows exist for the prompt id.
- **Behavior:** The system shall show a prompt each participant can dismiss. The text for a participant shall be the catalog translation in the target language that was used for their side of the match. If that translation is missing, the system shall show the source text stored on the catalog row. The system shall not call an external translation service.
- **Outputs / side effects:** Prompt payload on the call screen. No effect on weight.
- **Error cases:**
  - If the catalog is empty: the call continues with no prompt.
- **Priority:** Should
- **Linked AC:** AC-028
- **Notes:** D-009. The team supplies the sentences. This spec does not invent them.

## 6. Non-Functional Requirements

| ID | Category | Requirement | Measurement method | Threshold | SLO / target |
|----|----------|-------------|-------------------|-----------|--------------|
| NFR-001 | Usability | Participants finish the core loop with no assistance | Scripted user test | ≥ 90% | Each test round |
| NFR-002 | Reliability | Automated suite | CI | 100% passing | Every pull request |
| NFR-003 | Latency | Call setup | Staging timestamp, match or accept → socket open | < 5 seconds | Test sessions |
| NFR-004 | Reliability | Call setup failure | Share of setups with `connected` false | < 1% | Test sessions |
| NFR-005 | Latency | Video, ordinary distance | Client RTT sample | < 300 ms | Test sessions |
| NFR-006 | Latency | Video, long distance | Client RTT sample on pairs marked long-distance | ≤ 500 ms | Test sessions |
| NFR-007 | Usability | First friend call by a new user | Task timer | < 30 seconds | Iteration 2 usability test |
| NFR-008 | Usability | Non-recoverable mistakes (accidental hang-up, failure to mute) | Observation count | < 10% of participants | Usability test |
| NFR-009 | Latency | Queue match in the controlled lab | Lab log, complement already waiting, subject first | ≤ 20 seconds | Lab only |
| NFR-010 | Latency | Connect after match in the controlled lab | Lab log, similar geography, direct path | ≤ 5 seconds | Lab only |
| NFR-011 | Latency | Media in the controlled lab | Lab sample, similar geography, direct path | ≤ 150 ms | Lab only |
| NFR-012 | Privacy | No media stored without a misconduct Report | Database and object-storage audit after a call with no Report | 0 media objects | Always |
| NFR-013 | Security | A user reads only their own profile, reviews, blocks, and history | API tests with two users | 0 cross-user reads | Always |
| NFR-014 | Compatibility | Core loop on desktop and mobile browsers | Playwright or Cypress on both | Loop completes | Release candidate |
| NFR-015 | Cost | Relay usage is counted | Counter of calls with path `relay` | Reported | Each test report |

No uptime percentage was given. None is invented here.

## 7. Business Rules & Edge Cases

| ID | Rule | Source |
|----|------|--------|
| BR-001 | Offer set = native language plus every proficient language, verified or not. Want set = target languages checked for the current queue attempt. | Intake |
| BR-002 | Mutual match for the entire wait; no one-way fallback. | Owner decision, `matchmaking.md` |
| BR-003 | FIFO among legal candidates. | Intake |
| BR-004 | Weight starts at 70. Clamp 0–100 after every change. | Intake |
| BR-005 | Rating delta = −10 + 4 × rating. Grid: 0 → −10, 0.5 → −8, 1 → −6, 1.5 → −4, 2 → −2, 2.5 → 0, 3 → +2, 3.5 → +4, 4 → +6, 4.5 → +8, 5 → +10. | D-002 |
| BR-006 | Base tags: negative −10, positive +5. They stack with the rating and with +4. | Intake, D-001 |
| BR-007 | +4 applies to a participant when socket duration is greater than 5 seconds and that participant has no misconduct Report and no negative tag on that call. Reverse the +4 once if a report or negative tag arrives later. | Intake |
| BR-008 | Lower-priority pool when weight < 45. Lone member matches the lowest-weight regular user who also fits the language rule. | Intake, D-011 |
| BR-009 | Warning gate when weight ≤ 20 or consecutive misconduct reports reach 2. Ban for 24 hours when weight ≤ 5 or the count reaches 3. Lift adds +1 and does not re-trigger the ban by itself. | Intake, D-005 |
| BR-010 | Consecutive count counts misconduct Reports by other users. It resets on a positive review, on a warning, and when a ban starts. | Intake, D-004, D-005 |
| BR-011 | Re-request cooldown is 5 minutes per receiver. Invite silence is 30 seconds, then "no response". | Intake |
| BR-012 | Group size ≤ 5 including the inviter. Direct media between browsers. | Intake |
| BR-013 | Early drop-off means socket duration under 5 seconds. | Intake |
| BR-014 | The guidelines body must explain CEFR A1 through C2 in plain language, state that the latest minute of a call is buffered, state that the buffer is deleted when the call ends unless a misconduct Report is filed, state that admins can view a kept file and transcript, and state that a kept file is sent to a transcription service. | Intake |
| BR-015 | Abusive-reporter action: weight = min(current, 20), bullying warning, guidelines accept again. | Intake, D-006 |

| Case | Expected behavior |
|------|-------------------|
| Queue has nobody else | Entry stays. No timeout. No estimated wait. |
| Mutual candidate appears at 59 seconds | Mutual match. Mode does not need to change. |
| Only a one-way candidate exists at any wait length | No match; keep waiting. |
| Both people hang up in the same second | One session end. Metadata has one duration. |
| Reconnect creates a new session id | A later Report stores both user ids. Admin can see those users across session ids. |
| Review is stars and positive tags only | Weight changes. Buffer deleted. Misconduct count unchanged. |
| Report and a negative tag on the same call | Media kept. Tag delta applied. +4 withheld or reversed. Count increments. |
| User at weight 5 is banned and the ban ends | Weight becomes 6. They are not banned again until a later decrease or a new report. |
| User at weight 3 is banned and the ban ends | Weight becomes 4. The +1 itself does not start another ban. They are in the lower-priority pool. |
| Two reports arrive from one call by two people | Count increases by 2, which opens the warning, which resets the count to 0. |
| Partner never opens the review screen | No tag and no report from them. +4 still depends on duration and on reports from anyone in the call. |
| Certificate module and the user's claim disagree | Admin sees both and saves the level they choose. |
| IELTS 8.0 or 6.5 | Module returns borderline. Admin must pick. |
| CELPIP | Admin sees four component levels and saves one CEFR. |
| Blocked user sends signaling | Nothing is forwarded. No media path. Client shows the same unavailable state as no answer. |
| User tries to infer a block from the status code | Invite HTTP result matches an unanswered invite. Event is `invite.no_response` with no reason. |
| Group invite of 4 friends, 1 accepts | Call of 2 people. The other three show "no response" to the sender. |
| Warning while weight is 60 because of 2 reports | Warning and guidelines re-accept. Pool stays regular because weight is not under 45. |
| Admin removes one negative tag | That −10 is reversed. The tag leaves the partner card. The video stays for admins. |

## 8. Acceptance Criteria & Scenario Catalog

**AC-001** | Links to: FR-001 | Priority: P0

- **Given** a Google account that has never signed in
- **When** the ID token is accepted
- **Then** a user and a profile with weight 70 exist
- **And** a session cookie is set

**AC-002** | Links to: FR-002 | Priority: P0

- **Given** a signed-in user
- **When** they save one native language, two proficient languages, and two targets
- **Then** all of those rows are stored and both targets are available to check for a queue attempt
- **And** both proficient languages have `verified` false

**AC-003** | Links to: FR-003 | Priority: P0

- **Given** a user who has not accepted the current guidelines
- **When** they call POST /queue
- **Then** the response is 403 `GUIDELINES_REQUIRED`

**AC-004** | Links to: FR-004 | Priority: P0

- **Given** an eligible user
- **When** they join and no partner exists
- **Then** the entry remains with no maximum wait

**AC-005** | Links to: FR-005 | Priority: P0

- **Given** user A wants a language B offers, and B wants a language A offers, and a third user who only satisfies one direction has been waiting longer
- **When** A has been in the queue for 20 seconds
- **Then** A is paired with B
- **And** after 60 seconds or longer, a one-way candidate remains ineligible

**AC-006** | Links to: FR-005, FR-006 | Priority: P0

- **Given** a queue match
- **When** `match.ready` is delivered
- **Then** both clients show the partner card and start connecting
- **And** neither client is asked to accept or reject the partner

**AC-007** | Links to: FR-007 | Priority: P0

- **Given** two matched browsers
- **When** the direct path connects
- **Then** both are told the path is direct
- **And** when the direct path is blocked in the test network, both are told the path is relay

**AC-008** | Links to: FR-007, FR-011 | Priority: P0

- **Given** a connected call on a mobile viewport
- **When** the user mutes and later hangs up
- **Then** outbound audio stops while muted
- **And** hang-up ends the call for both people

**AC-009** | Links to: FR-008 | Priority: P0

- **Given** a call whose socket opened 3 seconds ago
- **When** either person hangs up
- **Then** `early_dropoff` is true
- **And** a call that ends at 6 seconds has `early_dropoff` false

**AC-010** | Links to: FR-009 | Priority: P0

- **Given** a finished call
- **When** an admin reads session metadata
- **Then** wait, connected, path, duration, and leave flags are present
- **And** the metadata payload contains no media bytes and no transcript

**AC-011** | Links to: FR-010 | Priority: P0

- **Given** a finished call with a review of 5 and tag `mvp` and no Report
- **When** storage is audited
- **Then** no video object and no transcript exist for that call

**AC-012** | Links to: FR-010, FR-021 | Priority: P0

- **Given** a call in progress
- **When** one participant presses Report on the other
- **Then** the latest 60 seconds are stored
- **And** that file is submitted to TurboScribe
- **And** the reported user's id is on the report even if a later reconnect uses a new session id

**AC-013** | Links to: FR-012 | Priority: P0

- **Given** a pending certificate whose module level differs from the claim
- **When** an admin approves it with a CEFR they type
- **Then** `verified` is true and `verified_cefr` is the admin's value

**AC-014** | Links to: FR-013 | Priority: P0

- **Given** IELTS overall 8.5
- **When** the module runs
- **Then** the result is proposed C2
- **And** IELTS 8.0 returns borderline C1 or C2
- **And** CELPIP returns four component results and does not choose one level

**AC-015** | Links to: FR-014, FR-015 | Priority: P0

- **Given** a subject at weight 70 and a good finished session
- **When** the other person submits rating 5 and tag `mvp`
- **Then** the weight increases by 10 + 5 + 4 = 19, to 89
- **And** no video is stored

**AC-016** | Links to: FR-015 | Priority: P0

- **Given** a user at weight 44 and another user at weight 80 in the regular queue, and a language fit
- **When** the lower-priority user is alone in that pool
- **Then** they are paired with the regular user
- **And** a user at weight 45 stays in the regular pool

**AC-017** | Links to: FR-015 | Priority: P1

- **Given** two lower-priority users who are a language fit
- **When** the matcher runs
- **Then** they can be paired with each other
- **And** a user is never refused a match solely for a low weight while any legal candidate exists

**AC-018** | Links to: FR-016 | Priority: P0

- **Given** two users with a past connected call
- **When** one sends a re-request and the other does nothing for 30 seconds
- **Then** the sender sees "no response"
- **And** a second re-request to that receiver inside 5 minutes returns 429

**AC-019** | Links to: FR-017 | Priority: P0

- **Given** A has blocked B
- **When** B's client sends signaling toward A
- **Then** the server does not forward it and no media path is created
- **And** B's client receives the same unavailable result it receives when A is offline

**AC-020** | Links to: FR-018 | Priority: P0

- **Given** two users with a shared connected call and an accepted friendship
- **When** one invites a friend call and the other accepts
- **Then** a call starts without either user entering the queue

**AC-021** | Links to: FR-019 | Priority: P0

- **Given** a user with four accepted friends
- **When** they invite all four and two accept within 30 seconds
- **Then** the call has 3 participants
- **And** media is peer-to-peer among those three
- **And** a fifth friend cannot be added as a sixth participant

**AC-022** | Links to: FR-020 | Priority: P0

- **Given** a user whose weight moves from 24 to 14
- **When** the update commits
- **Then** a warning is shown and the queue refuses them until they accept the current guidelines
- **And** after they accept, they can match in the lower-priority pool

**AC-023** | Links to: FR-020 | Priority: P0

- **Given** a user at weight 5
- **When** the ban rule runs and 24 hours pass
- **Then** `banned_until` is cleared and the weight is 6
- **And** they are not banned again by the lift itself

**AC-024** | Links to: FR-021 | Priority: P0

- **Given** three misconduct reports against a user with no positive review between them
- **When** the third is stored
- **Then** the user is banned for 24 hours
- **And** a later positive review of that user, before the third report, would have set the count to 0

**AC-025** | Links to: FR-022 | Priority: P0

- **Given** a user with a remaining `no-show` tag and weight 70
- **When** they are matched
- **Then** the partner card shows displayed score 3.5 and the tag `no-show`
- **And** the payload does not contain the integer 70

**AC-026** | Links to: FR-023 | Priority: P0

- **Given** a misconduct report and an offline reporter
- **When** an admin dismisses it and removes the negative tag
- **Then** the tag delta is reversed
- **And** a notification is waiting the next time the reporter opens the app
- **And** a non-admin request for the video returns 403

**AC-027** | Links to: FR-023, BR-015 | Priority: P0

- **Given** a reporter at weight 80
- **When** an admin marks the report abusive
- **Then** the reporter's weight is 20
- **And** they see a bullying warning and must accept the guidelines again

**AC-028** | Links to: FR-024 | Priority: P1

- **Given** a catalog prompt with a translation in the matched target language
- **When** the call connects
- **Then** that participant sees the translated text
- **And** a participant with no stored translation sees the source text

### Scenario catalog

| ID | Type | Scenario | Input | Expected outcome | Links |
|----|------|----------|-------|------------------|-------|
| SC-001 | Positive | First sign-in | Valid Google token | Profile weight 70 | AC-001 |
| SC-002 | Negative | Queue before guidelines | No acceptance | 403 GUIDELINES_REQUIRED | AC-003 |
| SC-003 | Positive | Mutual beats a longer one-way wait | Ages 20s and 90s | Mutual pair | AC-005 |
| SC-004 | Edge | One-way only after 60s | One-way candidate at 30s | Still waiting | AC-005 |
| SC-005 | Positive | Direct path | Open network | path direct | AC-007 |
| SC-006 | Positive | Relay path | Direct blocked | path relay, both notified | AC-007 |
| SC-007 | Edge | Early drop-off | Hang up at 3s | early_dropoff true | AC-009 |
| SC-008 | Negative | Rating does not keep media | 5 stars, MVP, no Report | No video, no transcript | AC-011 |
| SC-009 | Positive | Report keeps one minute | Report pressed | File stored, TurboScribe queued, admins only | AC-012 |
| SC-010 | Edge | Report after reconnect | New session id, same users | Report rows store user ids | AC-012 |
| SC-011 | Positive | Stacked weight | 70, rating 5, MVP, good session | Weight 89 | AC-015 |
| SC-012 | Edge | Lower-priority lone user | Weight 44, regular partner weight 80 | They match if languages fit | AC-016 |
| SC-013 | Negative | Blocked signaling | Block exists | No forward, no media, no "blocked" reason | AC-019 |
| SC-014 | Positive | Friend call skips queue | Accepted friends, accept invite | Call without queue | AC-020 |
| SC-015 | Edge | Group partial accept | 4 invites, 2 accept | 3-person direct call | AC-021 |
| SC-016 | Edge | Ban lift | Weight 5, 24h elapsed | Weight 6, not instantly re-banned | AC-023 |
| SC-017 | Negative | Abusive reporter | Admin marks abusive, weight was 80 | Weight 20, bullying warning | AC-027 |
| SC-018 | Negative | Non-admin video fetch | Ordinary session | 403 | AC-026 |
| SC-019 | Edge | IELTS borderline | Band 8.0 | Admin must choose C1 or C2 | AC-014 |
| SC-020 | Positive | Guidelines topics | Publish body missing the recording disclosure | Publish rejected | BR-014 |

### Contract checks

- Provider and consumer agree on `match.ready`, `invite.no_response`, and the review body in `specs/contracts/`.
- `invite.no_response` has no reason field in every environment.
- The CEFR module's exam ids are its test templates. `GET /exams` lists them, and the certificate upload form offers only those.

## 9. Architecture & Design Decisions

| ID | Decision | Rationale | Alternatives rejected |
|----|----------|-----------|----------------------|
| DD-001 | Next.js browser client, Node.js HTTP and WebSocket server, PostgreSQL, WebRTC, TURN, Google Sign-In | This is the stack named in the proposal | A native app, a second database, a message broker |
| DD-002 | Domain events are database rows plus WebSocket frames | The proposal does not include a broker. Clients recover through HTTP. | Kafka or a similar bus |
| DD-003 | Queue match has no second accept step. Invites do. | The proposal's partner card is informational. Friend, group, and re-request were specified as accept or ignore. | Accept step on every queue match |
| DD-004 | Mesh of direct peer connections for groups of up to 5, TURN per pair that needs it | The team asked for direct connections and a cap of 5 | A media server |
| DD-005 | Rolling 60-second buffer in iteration 1 is discarded at hang-up. Retention and TurboScribe start in iteration 2 with the Report button. | Ratings are iteration 2, and a rating must not keep media. The Report button is the only keep trigger. | Transcribing every call |
| DD-006 | CEFR mappings live behind one module interface, data per exam | New exams should be new mappers | A one-off converter per screen |
| DD-007 | Weight changes use a row lock and then clamp | Concurrent reviews must not lose an update | Last-write-wins on the whole profile |
| DD-008 | Block privacy uses the same client event as no answer | The team required that a blocked person cannot tell block from offline | A 403 that says blocked |

## 10. System Diagrams

### Context

A learner uses the Next.js app in a browser. The app talks to the Node.js server for records and for signaling. The server stores records in PostgreSQL. Google checks the sign-in token. A TURN server carries media only when two browsers cannot connect directly. In iteration 2, a misconduct Report causes the server to store a one-minute file and send that file to TurboScribe. Admins use the same web app with admin routes. Participants' media does not go to the admin during the call.

```mermaid
C4Context
  title HolaThere context
  Person(learner, "Learner", "Finds a partner and talks")
  Person(admin, "Admin", "Certificates and, later, reports")
  System(app, "HolaThere", "Web app and Node server")
  System_Ext(google, "Google Sign-In", "Identity token")
  System_Ext(turn, "TURN", "Relay when direct fails")
  System_Ext(turbo, "TurboScribe", "File in, transcript out")
  Rel(learner, app, "HTTPS, WebSocket, WebRTC")
  Rel(admin, app, "HTTPS")
  Rel(app, google, "Verify token")
  Rel(app, turn, "Relay")
  Rel(app, turbo, "Retained file only")
```

### Call path

The matchmaker writes a two-person session and sends `match.ready`. Each browser then exchanges SDP and ICE through the server. Media flows browser to browser, or browser to TURN to browser. The server tells both clients the path. Hang-up finalizes metadata and deletes the buffer unless a Report was stored.

```mermaid
sequenceDiagram
  participant A as Browser A
  participant S as Node server
  participant B as Browser B
  A->>S: Join queue
  S->>S: Match FIFO
  S->>A: match.ready
  S->>B: match.ready
  A->>S: SDP offer
  S->>B: SDP offer
  B->>S: SDP answer
  S->>A: SDP answer
  A->>B: Media direct or via TURN
  S->>A: call.path
  S->>B: call.path
  A->>S: Hang up
  S->>B: call.ended
```

## 11. Operational & Failure Behavior

| Failure | Detection | System behavior | Recovery |
|---------|-----------|-----------------|----------|
| Google token rejected | 401 from verification | No session | User retries sign-in |
| Direct media fails | ICE does not connect | Use TURN, tell both users | If TURN fails, end the call, `connected` false |
| Either socket drops | WebSocket close | Run hang-up for that participant | Metadata still written |
| TurboScribe error | Non-success on the file upload | Keep the video, transcript status `failed` | Admin retry |
| Two weight updates at once | Concurrent transactions | Row lock, apply in order, clamp | No lost update |
| User banned | `banned_until` in the future | 403 on queue and invites | Automatic lift after 24 hours, then weight + 1 |
| Guidelines republished | Version integer increases | Queue and invites require the new version | User accepts the new body |

| Signal | What to emit | Where |
|--------|--------------|-------|
| Counter | Queue joins, matches, setup failures, relay calls, reports, bans | Application log metrics |
| Histogram | Time from queue join to match, time from match to socket open | Application log metrics |
| Log | State change with ids and timestamps. No media, transcript, certificate, or review text | JSON stdout |
| Report | Relay share, setup failure share, early-drop-off share | Test report |

No paging tool was named. Alerts are the test report and CI, not a production on-call rotation.

## 12. Governance: Engineering Guardrails Reference

This feature is governed by [Engineering Guardrails](../docs/engineering-guardrails.md).

### Feature-specific additions

| Rule | Applies to | Reason |
|------|------------|--------|
| Do not store audio or video except the 60-second file created by a MisconductReport | FR-010, FR-021 | Privacy rule from intake |
| Do not send a file to TurboScribe unless that retention row exists | FR-010 | TurboScribe is file-in, text-out, and only for a kept recording |
| Do not put weight, transcript text, or a block reason on a partner-facing or invite payload, except the displayed 0–5 score and remaining negative tags | FR-016, FR-022 | Block privacy and the display rule |
| Do not implement estimated wait, time zone, a review note, payments, or a user directory | §2 | Non-goals |
| Admin video and transcript routes check the admin role on the server | FR-023 | Admins only |

### Scope boundary for AI agents

Agents implementing this spec may add the application, its tests, and migrations that match `specs/contracts/`. They may not add a native app, a payment provider, a message broker, a live translation API, or a second proficiency scale. If a task needs one of those, the agent stops and asks.

## 13. Security & Compliance

| Item | Handling |
|------|----------|
| Identity | Email and password, with Google Sign-In as an added way in that uses the Gmail address. The server verifies the Google token. One email is one account. |
| Session | httpOnly cookie, 24-hour draft lifetime, cleared on logout. |
| Authorization | Users read and change their own profile, reviews, blocks, and history. Admins additionally use `/admin` routes. |
| Blocks | Not labeled as blocks on the client. |
| Reports | Immutable. A user cannot file one for a session they were not in. |
| Media | One minute, only after Report, admins only, transcribed by TurboScribe. |
| Certificates | Uploaded file visible to the submitting user and to admins. |
| Logs | No conversation content, certificate contents, or transcripts. |
| Abuse | Weight floor via the abusive-reporter action, warning, 24-hour ban. No permanent automatic ban. |
| Out of scope | Penetration test and a formal threat-model document, as the proposal already limits security testing to the checks in its testing section. |

The recording disclosure in BR-014 is mandatory in the guidelines the user accepts. This replaces the proposal's earlier claim that nothing about the call is ever retained.

## 14. Review Gates

### Before coding

- [ ] Status on this file is Accepted by a person on the HolaThere team
- [ ] D-001 through D-012 are confirmed or replaced
- [ ] Non-goals remain in §2
- [ ] Contracts in `specs/contracts/` match the accepted text

### Before merge of an implementation change

- [ ] The change maps to a FR and an AC in this spec
- [ ] Tests named by those AC ids passed
- [ ] No media object exists after a test call that had no Report
- [ ] No new dependency without human approval

### Before release of a candidate

- [ ] NFR-001 through NFR-008 have a recorded result
- [ ] NFR-009 through NFR-011 are labeled lab-only if they are run
- [ ] Desktop and mobile browser loops completed
- [ ] Guidelines body contains every topic in BR-014
- [ ] Relay usage is in the test report

## 15. Work Breakdown & Traceability Map

Iteration 1 delivers FR-001 through FR-013. Iteration 2 delivers FR-014 through FR-024. Weight is initialized in FR-001 and only affects matching in FR-015.

| Requirement | Design | Coarse task, after acceptance | Tests |
|-------------|---------|-------------------------------|-------|
| FR-001 | DD-001, session cookie | Sign-in and session | AC-001 |
| FR-002, FR-003 | Profile and guidelines version | Profile and gate | AC-002, AC-003, SC-020 |
| FR-004, FR-005, FR-006 | IMatchmaker | Queue and FIFO match | AC-004, AC-005, AC-006 |
| FR-007, FR-008, FR-011 | WebRTC, TURN | Call, mute, hang-up, path notice | AC-007, AC-008, AC-009 |
| FR-009, FR-010 | Metadata, buffer | Metadata and delete-on-end | AC-010, AC-011 |
| FR-012, FR-013 | ICefrModule, admin routes | Certificates and guidelines admin | AC-013, AC-014 |
| FR-014, FR-015 | IWeightService | Review and weight | AC-015, AC-016, AC-017 |
| FR-016, FR-018, FR-019 | Invites | Re-request, friends, groups | AC-018, AC-020, AC-021 |
| FR-017 | Block | Block and signaling refusal | AC-019, SC-013 |
| FR-020, FR-021, FR-022 | Warning, ban, retention | Report, warning, ban, card | AC-012, AC-022, AC-023, AC-024, AC-025 |
| FR-023 | Admin review | Dismiss, video ACL, abusive reporter | AC-026, AC-027 |
| FR-024 | Catalog | Prompts | AC-028 |
| NFR-001–NFR-011 | §6 | Evaluation pass | Scenario catalog |

Atomic file lists and wave briefs belong in `specs/implementation-plan.md` after this draft is accepted. They are not written yet.
