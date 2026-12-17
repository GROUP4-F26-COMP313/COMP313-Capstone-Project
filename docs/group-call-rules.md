# Group call rules — stories #257, #258 and #260

Server rules for FR-019 (#207). The service is `apps/server/src/services/groupInvite.service.ts`, with tests in `apps/server/test/groupInvite.test.ts`. It is not wired into `app.ts` yet, so no route or socket event uses it.

## Rules

- The inviter invites 1 to 4 accepted friends with a `user_ids` list. A group has at most 5 people, including the inviter. An empty list, or a list that would make a sixth person, is a 422 `VALIDATION_ERROR`. So are duplicate ids, a malformed id, and the inviter's own id.
- Every invitee must be an accepted friend. Otherwise the whole send is refused with `UNAVAILABLE` (403, as in `specs/contracts/interfaces.md`) and nobody is invited. A friend the sender has a block with, in either direction, is not refused: the invite is sent and looks the same as one nobody answers.
- Each invitee has 30 seconds (`GROUP_INVITE_WINDOW_MS`, the same value as `INVITE_WINDOW_MS`). Ignored, declined, late, busy and blocked all end as `no_response` for the sender when the window ends. A decline closes the invitee's prompt at once, and the sender still waits.
- The sender must have accepted the current guidelines with no warning gate (`GUIDELINES_REQUIRED`), must not be banned (`BANNED`), and must not already be in a group (`BUSY`).
- The group is ready as soon as the inviter and one friend have accepted. Friends who accept later, inside their own 30 seconds, still join. If nobody accepts, there is no call and the group ends with reason `no_response`.
- Story #258: anyone may leave. The others continue. When fewer than two people remain (`MIN_GROUP_PARTICIPANTS_TO_CONTINUE`), the group ends with reason `too_few_participants`. Invites still waiting are closed.
- Story #260: each person has their own `muted` and `camera_off`, both `false` to start. Changing one person's state never changes another's.

## States

| Group state | Meaning |
|-------------|---------|
| `inviting` | Only the inviter is in. Invites are out. |
| `ready` | The inviter and at least one friend accepted. The call can start. |
| `ended` | Fewer than two remain, or nobody accepted. The group is removed and any later call about it is `NOT_FOUND`. |

| Invite outcome | Meaning |
|----------------|---------|
| `accepted` | The friend joined within 30 seconds. |
| `no_response` | Everything else, with no reason given. |

## Functions

`createGroupInviteService({ areFriends, isBlocked, now? })` returns:

| Function | Who | Result |
|----------|-----|--------|
| `send(sender: AccountRecord, { user_ids })` | inviter | `GroupInviteSent`: `group_id`, `expires_at`, `invites: [{ invite_id, user_id }]` |
| `accept(userId, inviteId)` | invitee | `GroupSnapshot`. `NOT_FOUND` if late, not theirs, blocked or gone. |
| `decline(userId, inviteId)` | invitee | nothing |
| `leave(userId, groupId)` | participant | `GroupSnapshot`, with `state: "ended"` if it ended |
| `setMedia(userId, groupId, { muted?, camera_off? })` | participant | `GroupSnapshot` |
| `get(userId, groupId)` | participant | `GroupSnapshot` |
| `close()` | server | clears timers and groups |
| `events` | server | an `EventEmitter` |

`areFriends` is `friendshipService.areFriends`. `isBlocked` is `blockDirectory.isBlocked`. `now` defaults to `Date.now`.

## Events

Each event goes to one user id, so the socket layer can send it to `user:<id>`. Types are `GroupInviteEvents` in the service file.

| Event | To | Payload |
|-------|----|---------|
| `received` | invitee | `GroupInviteReceived`: `group_id`, `invite_id`, `expires_at`, `from: { display_name, username }` |
| `closed` | invitee | `{ invite_id }` |
| `result` | inviter | `GroupInviteResult`: `group_id`, `invite_id`, `user_id`, `outcome` |
| `ready` | every participant, once | `GroupSnapshot` |
| `joined` | people already in | `{ group_id, user_id }` |
| `left` | people still in | `{ group_id, user_id }` |
| `media` | the others | `{ group_id, user_id, muted, camera_off }` |
| `ended` | people still in, or the inviter | `{ group_id, reason }`, reason `too_few_participants` or `no_response` |

`GroupSnapshot` is `{ group_id, state, inviter_id, participants: [{ user_id, muted, camera_off }], max_participants, ended_reason }`.

## Not built yet

- Routes and socket events for the service, and the wiring in `app.ts`.
- Live group signalling: one WebRTC connection per pair, in `call.service.ts`, which still assumes exactly two people.
- The group call screen and the invite picker on the client.
- A check that an invitee is online or in a one-to-one call. The service only knows groups and blocks.
- A group row in `call_sessions` (kind `group` is already allowed by the database).
- Rejoining a group call (#259). See `docs/proposal-deviations.md`.
