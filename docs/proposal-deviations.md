# Proposal deviations

This file is the log of build decisions that differ from the submitted proposals in `docs/Project_Proposal.md` and `docs/COMP313 Project Proposal - detailed.md`. The proposals stay as submitted. Add an entry here when a later decision changes them.

Each entry records the date, what the proposal said, what the build does instead, and who decided. An entry describes the decision on that date. Where a later entry or the root README covers the same area, follow the later description for the running app.

## 2026-10-25 — Test templates live in the CEFR module, not a database table

**Planned story.** Story 13.3 (#140) planned a `test_templates` table (#156), an admin endpoint to add templates (#157), and an admin form to submit them (#158), so admins could add new types of tests without a code change.

**Build instead.** Each test is a template in the CEFR module (`cefrModule.ts`): its language, score inputs and scale, score ranges with their CEFR level, and the source of the official chart. One mapper translates any template, and certificate validation checks scores against the same template. `GET /exams` lists the templates for a language, and the certificate upload form is built from it. Adding a test means adding one template and its tests in a pull request. Admins do not edit templates in the app. IELTS, CELPIP, TOEFL, TEF Canada and TCF Canada are the first templates.

**Reason.** Official CEFR charts change rarely. A wrong mapping would wrongly verify learners, so a mapping change goes through code review and tests. Keeping the tests in one place also replaces the three lists that had to be kept in sync by hand: the module, the database exam check and the upload form. The spec already describes the module this way (FR-013 and DD-006: one module interface, data per exam).

**Status.** Tracked in #140, #156, #157 and #158.

**Decided by.** The team, 2026-10-25, in the group chat.

## 2026-10-25 — Last 60 seconds kept and transcribed when a misconduct report is filed

**Proposal.** Both proposals say calls are not recorded.

- 3.2 Out of Scope lists "Call recording, transcription, and automated analysis of speech or video." It adds "This version does not record" and "Storing calls would break the privacy the user is promised."
- NFR2 Privacy says "No audio, video, or transcript is persisted."
- 1.1 Value Proposition says "there is no recording and no live moderation."
- 1.3 Differentiators says "nothing keeps a copy of the conversation." It also says "The moment a recording feature returns, this paragraph becomes false."
- The short proposal repeats this in its Executive Summary ("the audio and video are not" stored) and in its Description ("no recording is made").
- The proposal was not fully consistent: 7.1 and 7.2 anticipated transcription for moderation. 7.1 says "in addition to possibly having the transcription of the video session". 7.2 lists "Call Transcription: Generating full transcription from video calls, in order to better help the moderation system". Both appear in the detailed proposal.

**Build instead.** The spec keeps the latest 60 seconds of a call's recording and discards older media continuously. If a participant files a misconduct report, the system keeps those 60 seconds of video and sends the file to TurboScribe for a transcript. Only admins can open the video and the transcript. If no misconduct report is filed, the buffer is deleted and no video or transcript is stored. A rating, including one with tags, keeps nothing. TurboScribe only receives a retained file and is not on the live call. The community guidelines must tell users about the buffer, the kept file, admin access and the transcription service. This is FR-010, FR-021, NFR-012 and BR-014 in `specs/specs.md`.

**Reason.** The spec gives two. The recording exists as evidence about a bad actor, and admins alone can open it. TurboScribe transcribes pre-recorded files.

**Status.** Now on main. Tracked in #93, #103, #125, #129 and #131. The Report button, the report clip upload, the transcript service and the admin report review pages are built. This work added tests for empty or missing transcript text, no transcriber configured, a failed clip upload and an expired clip.

**Production setup.** Transcripts need these environment variables: RECORDING_S3_BUCKET, TURBOSCRIBE_API_URL and TURBOSCRIBE_API_KEY. If they are not set, transcripts stay pending.

**Open question.** The TurboScribe endpoint is not confirmed. The comment in `apps/server/src/services/transcription.service.ts` says TurboScribe has no public API.

**Decided by.** Recorded at Peter's request. The rule comes from the 2026-10-17 intake answers in `specs/specs.md`.

## 2026-10-22 — Mutual matchmaking with checked targets

**Previous draft.** Every saved target participated, with a one-way fallback after 60 seconds.

**Build instead.** The user checks one or more saved targets for this attempt. Each participant must offer at least one checked language wanted by the other. Native and proficient languages count, verified or not. Compatibility never relaxes. Matches are automatic and FIFO among compatible users. Queue entries and active matches remain in memory; neither requires a new table. Ending a match, owning-socket disconnect, or logout returns both users to idle. Call media and durable call records remain separate work.

**Decided by.** The project owner in this chat. Feature #174 is specified in `specs/matchmaking.md`. This replaces the earlier single-target queue decision for new attempts.

## 2026-10-22 — Small-project waiting queue

**Draft specification.** Queue entries and domain events are described as database records, and all saved target languages are active for a queue entry.

**Build instead.** The waiting queue is an in-memory Map in the repository layer, with one entry per user and one selected saved target language per attempt. It runs in one backend process and empties on restart. Socket.IO carries private status updates; HTTP handles joining, leaving, and reading the current state. Only the tab that joined owns the entry. Disconnecting that tab or logging out removes its entry; reconnecting does not automatically join again. There is no queue timeout, estimated wait, automatic pairing, or call creation.

**Scope.** This implements the waiting-list portion of feature 4. Matchmaking, the 60-second language-mode change, calls, and guidelines publishing/acceptance remain separate features. The queue currently checks the existing session, username, native language, saved selected target, and active ban. It does not imply that guidelines were accepted; the guidelines prerequisite in draft FR-004 remains unfinished until that feature is integrated.

**Decided by.** The project owner requested a simple in-memory queue in this chat, with tests and a local commit, and no database tables or matchmaking.

## 2026-10-20 — Accounts: form login, with Google as an added sign-in

**Proposal.** The detailed proposal names Google Sign-In as the authentication method. It covers registration, login, logout, and session expiry. The stack table and FR1 say users register and sign in with Google. The short proposal does not describe a second account system.

**Build instead.**

- A person signs up and logs in through the form. Login accepts either an email or a username, together with the password.
- Google sign-in is an extra way in. It uses the Gmail address on the Google account.
- If that Gmail does not already belong to an account, the Google button creates an account and signs the person in.
- If that Gmail already belongs to an account, the Google button signs in to that same account. One email is one account.
- That email can be used for a new account only after the existing account is deleted.
- When Google sign-in creates an account, the person is prompted for a username and cannot continue until that username is saved.
- The display name is the username. This applies to form sign-up and to an account created by Google sign-in.
- A password must be at least 12 characters and must include at least one digit, one uppercase letter, one lowercase letter, and one special character.
- A username is 1 to 32 characters. It uses letters, digits, and underscore, and it must start with a letter. Usernames are unique without regard to case. The proposal did not specify this shape.

**Decided by.** Peter, 2026-10-20, while reviewing the sign-in stories. The username shape was logged the same day because the proposal did not specify it.

`specs/specs.md` FR-001, `specs/contracts/interfaces.md`, and `docs/engineering-guardrails.md` section 3 describe this account system.

## 2026-10-20 — TypeScript

**Proposal.** The detailed proposal names JavaScript for the front end and the back end.

**Build instead.** `apps/client` and `apps/server` are TypeScript.

**Decided by.** The team, 2026-10-20, as the project standard.

## 2026-10-21 — A Google session is bound to one subject

**Proposal.** Google Sign-In covers registration, login, logout, and session expiry. It does not say that one app session belongs to one Google account id, or that sign-out clears Google's remembered sign-in in the browser.

**Build instead.** A Google sign-in session is bound to that token's `sub`. The raw ID token is not stored in the cookie, the database, or a response body. Password sessions have no Google subject. Sign-out clears the app cookie. When this browser session signed in with Google, it tells Google Identity Services to disable automatic sign-in and to revoke that credential. A password session does not.

**Decided by.** Recorded 2026-10-21 while implementing story 1.2.

## 2026-10-21 — Admins cannot sign in with Google

**Proposal.** FR1 says users register and sign in with Google. It does not bar an administrator from that path, and it does not say admin accounts are issued outside the app.

**Build instead.** Sign-up and Google sign-in create learners only. A client cannot choose `admin`. An existing admin who presents a Google token for that email gets 403 `ADMIN_GOOGLE_FORBIDDEN`, no session cookie, and no change to `google_subject`. Admin provisioning is not part of this story.

**Decided by.** Recorded 2026-10-21 while implementing story 1.3.

## 2026-10-22 — A matched partner may see the partner card

**Proposal.** A user cannot read or modify another user's profile, reports, blocks, session history, or reputation.

**Build instead.** A matched partner may see a popup card with that partner's display name, native language, proficient languages with claimed CEFR, a verified checkmark when verified is true, and target languages. Other users still cannot read another user's profile. There is no public profile page.

**Decided by.** Recorded 2026-10-22 while implementing story 2.3.

## 2026-11-26 — Confirming a misconduct report does not punish again

**Plan.** An admin reviewing a report dismisses it, removes tags, or marks it abusive. The warning and the 24-hour ban were described as outcomes of that admin review.

**Build instead.** Filing the report applies the weight change and the misconduct count. That same filing opens a warning, or a 24-hour ban, when the thresholds are met. Confirming the report leaves the reported person's weight and misconduct count at those filed values and does not apply them a second time. Marking the report abusive lowers the reporter's weight to the minimum of their current weight and 20, and makes them accept the guidelines again. It does not raise a weight that is already under 20, and it does not change the reported person's weight or count.

**Decided by.** Recorded 2026-11-26 while implementing story 16.2.

## 2026-11-26 — Dismissing a report undoes the filing change

**Plan.** Dismiss removes wrongful tags and reverses those tag deltas. The warning and the ban were admin outcomes, so dismiss had no filing punishment to undo.

**Build instead.** Filing already applied the weight change and the misconduct count. Dismiss closes the report and reverses those changes, so the reported person's weight and misconduct count match the pre-report values when nothing else has changed them since. Tag removals chosen with that dismiss still reverse those tag deltas. The video stays available to admins.

**Decided by.** Recorded 2026-11-26 while implementing story 16.3.

## 2026-11-28 — The person who blocks is told

**Spec.** Blocks are not labeled as blocks on the client. A blocked person cannot tell a block from someone who is offline, and an error does not use the word block.

**Build instead.** The report screen offers a block. That block is stored in its own table, not on the misconduct report. After it is saved, the person who blocked sees that the other person is blocked and that they will not be matched again. The other person is not told. A refused block request does not use the word block. Either direction still keeps the pair out of a later queue match.

**Decided by.** Recorded 2026-11-28 while implementing story 17.7.

## 2026-11-28 — A rating under 3 stores a written reason

**Plan.** A review has tags and a rating, and no note. The misconduct report also has no written reason.

**Build instead.** On the post-call feedback screen, a rating under 3 shows a reason box. Empty or whitespace-only text is rejected. Choosing No-show or Inappropriate behavior writes that label into the box, and the person can edit it. The reason is stored on the review. If the text is exactly one of those two labels, that existing tag is selected as well, so its current weight deduction applies. A rating of 3 or higher does not ask for or store a reason. Review tags and the misconduct report stay separate.

**Decided by.** Recorded 2026-11-28 while implementing story 17.4.

## 2026-11-29 — A blocked person stops seeing the blocker's group messages

**Spec.** A blocked person cannot tell a block from someone who is offline (FR-017, AC-019). Blocks are not labeled as blocks on the client.

**Build instead.** In a group chat, neither side of a block sees the other's messages. The person who blocked does not see the blocked person's messages (story 18.9, #235). The blocked person does not see the blocker's messages (story 18.6, #232). This covers messages sent before and after the block. The messages are filtered when the history is loaded, not deleted, so an unblock brings them back for both. Other members of the group see every message. Direct chats were already closed in both directions by a block (story 18.8, #234).

**Reason.** Story 18.6 asks for all of the blocker's messages to disappear from the blocked person's chat. A blocked person who opens a shared group can therefore notice that the blocker's earlier messages are gone, and can see other members replying to messages they cannot read. Someone who is only offline does not cause this, so the blocked person may be able to tell they were blocked. The team accepted that trade-off to give the blocker what story 18.6 describes.

**Status.** Tracked in #232 and #235.

**Decided by.** Jumhar, 2026-11-29, while implementing stories 18.9 and 18.6.

## 2026-11-29 — Calling a previous partner who is in a call says so

**Spec.** When a re-request can't reach the other person, the sender sees one "no response" result, whether that person is offline, in a call or blocked (FR-016, FR-017).

**Build instead.** If the previous partner is in a call with someone right now, the sender is told at once: "Ben is on a call right now. Try again later." (story 19.4, #241). Nothing is sent to the partner, and the 5-minute cooldown is not used, so the sender can call again as soon as the call ends. Someone who is only waiting in the queue, offline, or who declines or ignores the invite still shows "didn't answer" after 30 seconds. If either person has blocked the other, the sender always gets the ordinary "didn't answer", even while the other person is in a call.

**Reason.** Story 19.4 asks for the busy message. Telling the sender is more useful than making them wait 30 seconds for a call that can't connect. The trade-off is that a previous partner's "in a call" status becomes visible to people they've talked with before. Checking for a block first keeps the block itself hidden: a blocked person can never see that the blocker is in a call.

**Status.** Tracked in #241.

**Decided by.** Jumhar, 2026-11-29, while implementing story 19.4.

## 2026-12-17 — Rejoining a group call is not built

**Spec.** FR-019 describes starting a group call by inviting up to four friends. It has no rule for coming back to a group call after leaving it.

**Build instead.** Story #259 (rejoin a group call) is deferred and not built in this iteration. The story says to file it only if rejoining is needed. Starting a group call (#257), leaving it (#258) and the shared mute, camera and hang-up controls (#260) cover the group call feature (#207). A person who leaves a group call is invited again like anyone else.

**Reason.** Rejoin is not part of FR-019, and nothing in the spec says how it should work: how long a seat is held, and whether it counts against the 5-person limit.

**Status.** Tracked in #259 and #207. Revisit if the team decides rejoining is needed.

**Decided by.** Recorded 2026-12-17 while implementing stories #257, #258 and #260.
