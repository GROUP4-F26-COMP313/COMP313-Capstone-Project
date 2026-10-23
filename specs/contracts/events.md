# Event Contracts: HolaThere

_Version: 0.1 | Status: Draft | Implements: specs/specs.md_

These are WebSocket messages and the database rows that record them. The prototype has no separate message broker. Delivery to a connected browser is at-most-once over the socket. The database row is the record that survives a disconnect. Clients recover by reading HTTP resources, not by replaying a stream.

A blocked or missing peer is reported to the sender as `invite.no_response`. The payload has no `reason` field.

## queue.state

The implemented queue and active matches are in memory, with no durable event log or replay. The server sends current state to each user's connected tabs on connection and on changes. Clients also recover through authenticated `GET /queue`. State is idle, waiting, or matched; see `interfaces.md` and `../matchmaking.md`.

## match.ready

The server sends this Socket.IO event only to the two owning sockets when a mutual pair is reserved. Each recipient receives their own satisfied target language and the other user's public profile. The card is informational; there is no accept or decline step.

```json
{
  "id": "match-uuid",
  "connection_id": "recipient-socket-id",
  "target_language": "fr",
  "partner": {
    "display_name": "Partner",
    "native_language": "fr",
    "proficient": [{ "language": "en", "claimed_cefr": "B2", "verified": false }],
    "targets": ["en"]
  }
}
```

The prototype does not send a mode-change event or relax compatibility after 60 seconds. Weight and tags remain iteration 2 fields; the raw weight is never sent. The remaining signaling and call events below describe the separate call feature.

## signal.sdp / signal.ice

**When:** a peer sends an SDP offer, answer, or ICE candidate.
**To:** the other participant of that session, or each other participant of a group session.

```json
{
  "event_type": "signal.sdp",
  "session_id": "uuid",
  "from_user_id": "uuid",
  "description": { "type": "offer", "sdp": "string" }
}
```

```json
{
  "event_type": "signal.ice",
  "session_id": "uuid",
  "from_user_id": "uuid",
  "candidate": { "candidate": "string", "sdpMid": "0", "sdpMLineIndex": 0 }
}
```

If a Block exists in either direction, the server does not forward signaling and does not create a media path.

## call.path

**When:** the server learns the media path.
**To:** every participant.

```json
{
  "event_type": "call.path",
  "session_id": "uuid",
  "path": "direct"
}
```

`path` is `direct` or `relay`.

## call.ended

**When:** any participant hangs up, or the socket session ends.
**To:** the other participants.

```json
{
  "event_type": "call.ended",
  "session_id": "uuid",
  "ended_by": "uuid"
}
```

## invite.received / invite.no_response

**When:** a re-request, friend call, or group invite is created, and when 30 seconds pass with no answer.
**To:** receiver, then sender.

```json
{
  "event_type": "invite.received",
  "invite_id": "uuid",
  "kind": "friend",
  "from_display_name": "string",
  "expires_at": "2026-10-17T16:00:30Z"
}
```

```json
{
  "event_type": "invite.no_response",
  "invite_id": "uuid"
}
```

The sender's screen shows "no response". Offline, ignored, in another call, and blocked all use this event.

## account.warning / account.banned

**When:** a large warning gate opens, or a ban starts.
**To:** that user, on their next authenticated HTTP call or socket connect. Stored until acknowledged (warning) or until `banned_until` (ban).

```json
{
  "event_type": "account.warning",
  "kind": "ill_behaviour",
  "must_accept_guidelines_version": 4
}
```

`kind` is `ill_behaviour` or `bullying`.

```json
{
  "event_type": "account.banned",
  "banned_until": "2026-10-18T16:00:00Z"
}
```

## moderation.queued

**When:** an admin dismisses, warns, or bans from a report, and the reporter is offline.
**To:** stored for the reporter until they next load the app. In-app only.

```json
{
  "event_type": "moderation.queued",
  "report_id": "uuid",
  "outcome": "dismissed"
}
```

`outcome` is `dismissed`, `warned`, or `banned`.
