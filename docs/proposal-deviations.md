# Proposal deviations

This file is the log of build decisions that differ from the submitted proposals in `docs/Project_Proposal.md` and `docs/COMP313 Project Proposal - detailed.md`. The proposals stay as submitted. Add an entry here when a later decision changes them.

Each entry records the date, what the proposal said, what the build does instead, and who decided.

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

**Build instead.** A Google sign-in session is bound to that token's `sub`. The raw ID token is not stored in the cookie, the database, or a response body. Password sessions have no Google subject. Sign-out clears the app cookie and tells Google Identity Services to disable automatic sign-in and to revoke the credential when the email is known.

**Decided by.** Recorded 2026-10-21 while implementing story 1.2.

## 2026-10-21 — Admins cannot sign in with Google

**Proposal.** FR1 says users register and sign in with Google. It does not bar an administrator from that path, and it does not say admin accounts are issued outside the app.

**Build instead.** Sign-up and Google sign-in create learners only. A client cannot choose `admin`. An existing admin who presents a Google token for that email gets 403 `ADMIN_GOOGLE_FORBIDDEN`, no session cookie, and no change to `google_subject`. Admin provisioning is not part of this story.

**Decided by.** Recorded 2026-10-21 while implementing story 1.3.

## 2026-10-22 — A matched partner may see the partner card

**Proposal.** A user cannot read or modify another user's profile, reports, blocks, session history, or reputation.

**Build instead.** A matched partner may see a popup card with that partner's display name, native language, proficient languages with claimed CEFR, a verified checkmark when verified is true, and target languages. Other users still cannot read another user's profile. There is no public profile page.

**Decided by.** Recorded 2026-10-22 while implementing story 2.3.
