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

Declined, ignored, late, busy and blocked all show as `no_response` after 30 seconds. A decline only closes the invitee's prompt.

## Done

- Server: `groupInvite.service.ts` (rules), `groupInvite.controller.ts` (routes), `groupInvite.socket.ts` (events), wiring in `app.ts`.
- Server tests: `test/groupInvite.test.ts` (rules) and `test/groupInviteRoutes.test.ts` (routes and sockets).
- Client: `lib/groupCall.ts` and `components/GroupInvitePanel.tsx`, shown on the friends page. It picks 1 to 4 friends, shows the 30 second countdown and "no response", an incoming invite prompt, and a participant list with mute and camera state, a Mute and Camera toggle for yourself, and Leave. The toggles only update the shown state; nothing is sent or received as media.

## Left to do

- **Multi-peer WebRTC mesh.** `lib/usePeerCall.ts` builds one `RTCPeerConnection` and takes one `partnerId`. A group needs one connection per other person (up to 4 each), with the mute and camera state from `group.media` and `setGroupMedia` applied to the local tracks.
- **Server signalling for groups.** `call.service.ts` is two-person only (`ready.size === 2`, one partner per `signal`). Groups need `call.signal`-style events addressed to a participant, using the group's participant list.
- **The group call screen**, beside `components/CallSession.tsx`: a grid of remote videos, the shared controls (mute, camera, hang-up) wired to the group routes, and the end screen.
- **Relay fallback.** Calls use STUN only today (`stun:stun.cloudflare.com:3478` in `usePeerCall.ts`) and `docs/peer-call` (`specs/peer-call.md`) says no TURN. FR-019 and DD-004 say TURN for a pair whose direct path fails. A person must decide which applies.
- **An online and busy check.** The service only knows groups and blocks. An offline friend or one in a one-to-one call still gets an invite and simply does not answer. The one-to-one invites use `queue.isOnline`, `isBusy` and `inCall`.
- **Persistence.** Groups and invites are in memory, so a server restart drops them. There is no `call_sessions` row of kind `group` (the database already allows the kind), so a group call is not in history or reports.
- **Browser-level checks.** Nothing here has been run in a browser. The client has no tests for the new files.
- **Route names.** `specs/contracts/interfaces.md` describes `POST /invites` with a `kind` and a single `user_id`. Group calls use `/group-calls` and a `user_ids` list instead. The contract file has not been updated.
- **Rejoin (#259)** is deferred.
