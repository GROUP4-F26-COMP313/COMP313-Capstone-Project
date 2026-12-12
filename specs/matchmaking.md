# Mutual matchmaking

Feature: [#174 — Matchmaking](https://github.com/GROUP4-F26-COMP313/COMP313-Capstone-Project/issues/174). Implements the pairing and notification tasks #89 and #94.

Feature #199 now adds the [reputation pool rules](../docs/reputation-matchmaking.md): good 80–100, neutral 65–79 and bad 0–64. Same-pool matches have priority. After both users wait 30 seconds, neutral can match upward to good, then downward to bad; good and bad never match. Reciprocal language compatibility remains mandatory.

## Agreed behavior

- A user checks one or more target languages already saved in their profile. All saved targets are checked initially.
- A user's offered languages are their native language plus every proficient language, verified or unverified.
- Two users match only when each offers at least one language checked by the other. They can practice different languages.
- Mutual compatibility is required for the entire wait. There is no one-way fallback, maximum wait, or estimated wait.
- Within each reputation matching stage, search in arrival order and choose the oldest compatible partner. Reserve both users together, once.
- Show both users the partner card automatically, without accept or decline. Include the language selected for each participant's practice.
- A user is either idle, waiting, or matched. They cannot join again while matched.
- Only the owning tab can leave its queue or match. Leaving a match, disconnecting its owning socket, or logging out ends the match for both users. They return to idle and can explicitly join again.
- Partner-profile access is allowed only for the current matched pair.

## Implementation boundary

Queue entries and active matches stay in memory in one server process. Profile data and scores stay in PostgreSQL. Match state is cleared on restart. No queue table is required. Matching runs when a user joins and on the server's queue timer, with serialized eligibility refreshes. The timer stops when the queue is empty or the server closes.

HTTP uses the existing authenticated session. `POST /queue` accepts `target_languages` and `connection_id`; `GET /queue` returns idle, waiting, or matched state. `DELETE /queue` cancels waiting. `DELETE /match` ends a match and requires the owning `connection_id`.

Socket.IO sends `queue.state` to each user's connections and `match.ready` to the two owning sockets. A match payload includes its `id`, the recipient's `connection_id` and `target_language`, and the partner's public profile, including displayed reputation. It includes no email, credentials, raw weight, or moderation details.

A match continues into the direct call in `specs/peer-call.md`. The workspace requires acceptance of the current guidelines before the dashboard. Joining while a reputation warning is open returns `403 GUIDELINES_REQUIRED`. Blocks and the reputation pools above are applied during matching. Existing suspension and profile checks remain in effect. The guidelines text is the page at `/guidelines`; the accepted version is `CURRENT_GUIDELINES_VERSION` in code, not an admin-edited document.

## Verification

Tests cover both language directions, multiple selected targets, proficient languages, FIFO, no one-way fallback after 60 seconds, validation, private notifications, duplicate prevention, owning-tab cleanup, match ending, and partner-profile permissions. Browser tests use two separate signed-in contexts to verify automatic matching and leaving.
