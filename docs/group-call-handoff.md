# Group call handoff — for the frontend

Stories #257 (start), #258 (leave) and #260 (own mute and camera state), under FR-019 (#207). #259 (rejoin) is deferred; see `docs/proposal-deviations.md`. The invite rules are in [group-call-rules.md](group-call-rules.md). This file lists the routes and socket events that exist now and what is left.

All routes need the session cookie (401 without it) and go through the browser's `/api` proxy. Errors use `{ error_code, message, request_id }`. Routes exist only when the friendship service is on, which is whenever the server starts with `isBlockedBetween` (the real `index.ts` does).

## State machine

```
send ──▶ inviting ──first accept──▶ ready ──fewer than two left──▶ ended
              │                        ▲
              └─ nobody answers in 30s ─────────────────────────▶ ended (no_response)
```

- `inviting`: only the inviter is in. Invites are out.
- `ready`: the inviter and at least one friend accepted. Friends who accept later, inside their own 30 seconds, still join (up to 5 people).
- `ended`: the group is removed. Any later call about it is 404. `ended_reason` is `too_few_participants` or `no_response`.

## Routes

Types are in `apps/client/lib/groupCall.ts`, and the helper for each route has the same name as the action.

| Route | Body | Success | Errors |
|-------|------|---------|--------|
| `POST /group-calls` | `{ user_ids: string[] }` (1 to 4 ids) | 201 `GroupInviteSent` | 422 `VALIDATION_ERROR` (empty list, more than 4, bad or repeated id, own id); 403 `UNAVAILABLE` (someone is not an accepted friend); 403 `GUIDELINES_REQUIRED`; 403 `BANNED`; 409 `BUSY` (already in a group) |
| `POST /group-calls/invites/:inviteId/accept` | none | 200 `GroupSnapshot` | 404 `NOT_FOUND` (late, not yours, declined, blocked, or the group ended) |
| `POST /group-calls/invites/:inviteId/decline` | none | 204 | 404 `NOT_FOUND` |
| `GET /group-calls/:groupId` | none | 200 `GroupSnapshot` | 404 `NOT_FOUND` (not a participant, or ended) |
| `POST /group-calls/:groupId/leave` | none | 200 `GroupSnapshot` (`state: "ended"` if it ended) | 404 `NOT_FOUND` |
| `PUT /group-calls/:groupId/media` | `{ muted?: boolean, camera_off?: boolean }` | 200 `GroupSnapshot` | 422 `VALIDATION_ERROR` (not a boolean); 404 `NOT_FOUND` |

```ts
GroupSnapshot    = { group_id, state: "inviting"|"ready"|"ended", inviter_id,
                     participants: { user_id, muted, camera_off }[],
                     max_participants: 5, ended_reason: "too_few_participants"|"no_response"|null }
GroupInviteSent  = { group_id, expires_at, invites: { invite_id, user_id }[] }
```

A friend who blocked the sender, or whom the sender blocked, is not refused. The invite looks the same to the sender and ends as `no_response`. Do not show any difference.

## Socket events

Sent on the existing Socket.IO connection (`io({ path: "/api/socket.io", addTrailingSlash: false, withCredentials: true })`) to every open tab of the user. `listenToGroupCall` in `lib/groupCall.ts` subscribes to them.

| Event | To | Payload |
|-------|----|---------|
| `group.invite.received` | an invitee | `{ group_id, invite_id, expires_at, from: { display_name, username } }` |
| `group.invite.closed` | an invitee | `{ invite_id }` (answered, declined, expired or cancelled) |
| `group.invite.result` | the inviter, one per invitee | `{ group_id, invite_id, user_id, outcome: "accepted"\|"no_response" }` |
| `group.ready` | each participant, once | `GroupSnapshot` |
| `group.joined` | people already in | `{ group_id, user_id }` |
| `group.left` | people still in | `{ group_id, user_id }` |
| `group.media` | everyone except the person who changed it | `{ group_id, user_id, muted, camera_off }` |
| `group.ended` | people still in, or the inviter | `{ group_id, reason }` |
| `group.signal` | one participant (the target) | `{ group_id, from_user_id, payload }` |

Declined, ignored, late, busy and blocked all show as `no_response` after 30 seconds. A decline only closes the invitee's prompt.

## Signalling: `group.signal`

The one event the client also sends. It carries the WebRTC setup messages between two people in a ready group. The server only relays; it does not look inside an offer or answer beyond the size and shape checks.

Client to server, on the socket, with an ack:

```ts
socket.emit("group.signal",
  { group_id: string, to_user_id: string, payload: GroupSignalPayload },
  (ack: { ok: true } | { ok: false, message: string }) => void)

GroupSignalPayload =
  | { type: "offer" | "answer", sdp: string }                       // sdp under 65,536 characters
  | { type: "candidate", candidate: { candidate: string, sdpMid: string | null,
                                      sdpMLineIndex: number | null, usernameFragment: string | null } }
```

Server to the target's room (`user:<id>`, so every open tab of that user):

```ts
{ group_id: string, from_user_id: string, payload: GroupSignalPayload }
```

- `from_user_id` is the socket's signed-in user. It is never read from the message, so a sender cannot pretend to be someone else.
- Refused (ack `ok: false`, nothing forwarded): the sender is not in the group; the group is not `ready` (still inviting, or ended); the target is not in the group; the target is the sender; `group_id` is not a string; the payload is malformed or too large.
- Same pattern as `call.signal` in `call.socket.ts`, but addressed to one participant instead of "the partner". `call.service.ts` is untouched.
- Server code: `services/groupSignal.service.ts`, `attachGroupSignal` in `controllers/groupInvite.socket.ts`, wired in `app.ts`. Tests: `test/groupSignal.test.ts`.

## How the client builds the mesh

- `lib/groupMesh.ts` (pure, no React or browser types beyond a small connection interface) decides who offers to whom and routes signals. `lib/groupMesh.test.ts` tests it with a fake connection.
- One `RTCPeerConnection` per other person, so 5 people means 4 connections each and 10 in total.
- For each pair, only the person with the smaller user id (lowercased string compare) makes the offer. The other side answers. This avoids both sides offering at once. A signal from the wrong side (an offer sent to the offerer, or an answer sent to the answerer) is ignored.
- Candidates that arrive before the remote description are queued. Signals that arrive before the sender is known as a participant are buffered (up to 50 per person, 8 people) and replayed when they join.
- `components/GroupInvitePanel.tsx` buffers `group.signal` messages before an invite's accept response returns. `lib/groupSignalInbox.ts` keeps a bounded queue per group and replays it when the call's media and mesh are ready. This prevents a late joiner from losing offers while the call screen mounts or device access is pending.
- `lib/useGroupCall.ts` owns the local camera and microphone, refreshes membership before creating the mesh, consumes the signal inbox, and listens to `group.joined`, `group.left`, `group.media` and `group.ended`. A person is added on join and removed on leave. Everything is closed on `group.ended` or on Leave. Mute and camera switch `track.enabled` and are also sent with `setGroupMedia`, so the other tiles show the badges.
- `components/GroupCallScreen.tsx` is the full-screen grid (up to 5 tiles, name, Muted and Camera off badges, mute, camera and Leave), styled like `CallSession.tsx` (`call.css` plus `groupCallScreen.css`). `GroupInvitePanel.tsx` opens it when the group becomes `ready`.
- ICE servers are in `lib/iceServers.ts` and are **STUN only** (`stun:stun.cloudflare.com:3478`). There is no TURN, as in `specs/peer-call.md`. Two people behind strict NATs may not connect. `usePeerCall.ts` now reads the same list; behaviour is unchanged.

## Done

- Server: `groupInvite.service.ts` (rules), `groupInvite.controller.ts` (routes), `groupInvite.socket.ts` (events), `groupSignal.service.ts` (signalling relay), wiring in `app.ts`.
- Server tests: `test/groupInvite.test.ts` (rules), `test/groupInviteRoutes.test.ts` (routes and sockets) and `test/groupSignal.test.ts` (signalling).
- Client: `lib/groupCall.ts`, `lib/groupMesh.ts`, `lib/useGroupCall.ts`, `components/GroupInvitePanel.tsx` (invites, countdown, incoming prompt) and `components/GroupCallScreen.tsx` (the call).
- Client tests: `lib/groupMesh.test.ts`, including a 5-person simulation with a fake connection (10 offers, none doubled), and `lib/groupSignalInbox.test.ts` for early delivery, queue bounds, isolation and cleanup.

## Local browser regression checks

`e2e/groupCall.spec.ts` uses separate signed-in Chromium contexts with synthetic camera/microphone input and real WebRTC connections. It checks groups of 3 and 5, a delayed accept response (offers arrive before the joiner mounts), inbound audio/video and decoded frames for every pair, mute/camera controls, the 5-person cap, leaving while others continue, and ending below 2 participants with media cleanup. Normal mouse clicks and tile/control bounds are checked at desktop, portrait and landscape sizes. The grid uses height-constrained rows so video tiles cannot cover the controls.

With the local API/client running and a migrated **local test database** in the root `.env`, run from the repository root:

```sh
node --env-file=.env node_modules/@playwright/test/cli.js test e2e/groupCall.spec.ts --workers=1
```

The test creates local accounts and accepted friendships, saves screenshots and media statistics under `test-results/group-call-fixes`, and refuses non-local application/database URLs. The 3-person and 5-person regressions and the existing one-to-one direct-media regression passed locally. Synthetic input verifies transport and UI behavior; physical microphone quality, echo and different networks still need the device checks below.

## Needs a person with real devices

- Real camera and microphone in at least 3 browsers or devices, then 5. Check that every tile shows the right person, audio is heard, and nothing echoes (the local tile is muted on purpose).
- Allow, deny and no-device cases: a person who refuses the camera or has none should still join with audio, and a notice is shown.
- Mute and camera toggles show on the other tiles within a moment and match what the other person hears and sees.
- Leave from one person while others stay (3 or more people), and the call ending when only one person is left.
- Closing the tab or losing the network. A `pagehide` beacon calls the leave route, but this was not tried.
- Two people on different networks (home and mobile data), since there is no TURN.
- Safari and Firefox. Only Chromium-style behaviour was assumed.
- Load: 5 people means 4 uploads of video per person. Check that a laptop copes.

## Left to do

- **Relay fallback.** Calls use STUN only today and `specs/peer-call.md` says no TURN. FR-019 and DD-004 say TURN for a pair whose direct path fails. A person must decide which applies. Nothing was added.
- **Connection recovery.** There is no ICE restart or reconnect. A pair that fails stays failed until someone leaves and the call is joined again (which is rejoin, not built).
- **An online and busy check.** The service only knows groups and blocks. An offline friend or one in a one-to-one call still gets an invite and simply does not answer. The one-to-one invites use `queue.isOnline`, `isBusy` and `inCall`.
- **Persistence.** Groups and invites are in memory, so a server restart drops them. There is no `call_sessions` row of kind `group` (the database already allows the kind), so a group call is not in history or reports.
- **Screen share, recording and in-call chat** are not part of this.
- **Route names.** `specs/contracts/interfaces.md` describes `POST /invites` with a `kind` and a single `user_id`. Group calls use `/group-calls` and a `user_ids` list instead. `group.signal` is also not in the contract file. The contract file has not been updated.
- **Rejoin (#259)** is deferred.
