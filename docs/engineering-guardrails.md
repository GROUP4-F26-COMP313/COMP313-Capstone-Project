# Engineering Guardrails (Constitution)

_Version: 2026-12-12 | Owner: HolaThere team | Applies to: the HolaThere prototype_

This document is the shared constitution for every feature spec. `specs/specs.md` references it and adds feature-specific rules.

## 1. Secrets and credentials

- Never commit secrets, tokens, API keys, or credentials.
- Inject secrets at runtime from the environment. Do not hardcode them in source, fixtures, or committed config.
- TURN credentials and the TurboScribe credential are issued or read on the server. The browser receives only the short-lived TURN credential required to join a call.

## 2. Data access

- The browser talks to the Node.js server over HTTP and WebSocket. It does not connect to PostgreSQL.
- All database access goes through the server's repository layer.
- Audio and video are not written to the database except the single retained misconduct file defined in the HolaThere spec.

## 3. Authentication and authorization

- Accounts are created with an email, a username, and a password. Login accepts an email or a username with that password.
- Google Sign-In is an added way in. It uses the Gmail address on the ID token. One email is one account. A new Google account must save a username before the rest of the app is available. The display name is the username.
- Every HTTP route that reads or changes a user's data checks the server session.
- A missing or expired session returns 401. A signed-in user who is not allowed to perform the action returns 403.
- The person who saves a block is told that the other person is blocked and that they will not be matched again. The other person is not told in an error. A refused block request does not use the word block. In a group chat, neither side of a block sees the other's messages.

## 4. Errors and logs

- Do not return stack traces or database errors to the browser.
- Error bodies use `{ "error_code", "message", "request_id" }`.
- Do not log audio, video, transcripts, certificates, or the text of a review.
- Log state changes with ids and timestamps, not the contents of a conversation.

## 5. Privacy

- The rolling one-minute buffer is deleted at the end of the call unless a misconduct Report was stored for that call.
- Only an admin can open a retained file or its transcript.
- TurboScribe receives a retained file. It is not on the live call path.
- Time zone is not collected. A rating under 3 stores a written reason on the review. A rating of 3 or higher does not.

## 6. Dependencies and generated code

- Do not add a runtime dependency without a human approving it in review.
- Pin dependency versions.
- Generated tests must assert real outcomes.
- If a change needs a behavior listed as a non-goal, stop and ask a person.
- Source control belongs to a person. Do not run git commands to stage, commit, branch, or push.
- If a spec field needed to implement a requirement is missing, stop and ask. Do not fill it in.
