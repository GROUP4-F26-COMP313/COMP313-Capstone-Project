# Ephemeral Chat System — Integration Contract

## Overview

- Parent feature: #206
- Branch: feat/ephemeral-chat-system
- User stories: #249–#256
- Dependency: Friendship System and FR-017 blocking

The ephemeral chat system supports private conversations
between accepted friends and group conversations between
authorized members.

Messages have configurable expiration periods and are
automatically removed from the database after expiration.

## 1. Feature Scope

| Issue | Functionality |
|---|---|
| #249 | Direct and group messaging |
| #250 | Configurable message retention |
| #251 | Basic text messaging |
| #252 | Group creation and invitations |
| #253 | Group member removal |
| #254 | Administrator promotion |
| #255 | Group name customization |
| #256 | Group picture customization |

Online heartbeat (#248) is outside the scope of this branch.

## 2. Architecture

The implementation follows the existing application layers:

- PostgreSQL database
- Chat repository
- Chat service
- Express controller
- Authenticated REST endpoints
- Socket.IO change notifications
- Next.js messaging workspace

REST remains the source of truth for conversation data
and authorization. Socket.IO is used to notify clients
when their chat data should be refreshed.

## 3. Database

Migration:

    apps/server/sql/013_conversations.sql

Tables:

- conversations
- conversation_members
- messages

The migration is registered in migrate.ts.

NUKE.sql includes the new tables in dependency order.

Direct conversation creation uses a transaction and
an advisory lock to prevent duplicate conversations.

## 4. REST API

All endpoints require an authenticated session.

The client accesses these routes through the existing
Next.js /api proxy.

| Method | Endpoint | Request body |
|---|---|---|
| GET | /chat/conversations | None |
| POST | /chat/direct | friend_id |
| POST | /chat/groups | name, friend_ids |
| GET | /chat/conversations/:conversationId | None |
| GET | /chat/conversations/:conversationId/messages | None |
| POST | /chat/conversations/:conversationId/messages | content |
| POST | /chat/conversations/:conversationId/members | friend_id |
| DELETE | /chat/conversations/:conversationId/members/:memberId | None |
| PATCH | /chat/conversations/:conversationId/members/:memberId/promote | None |
| PATCH | /chat/conversations/:conversationId/name | name |
| PATCH | /chat/conversations/:conversationId/picture | avatar_url |
| PATCH | /chat/conversations/:conversationId/retention | retention_seconds |

The authenticated session determines the acting user.
Client-supplied sender or administrator IDs are not trusted.

The API follows the application's existing error-handling
conventions:

- 401: Authentication required
- 403: Operation forbidden or unavailable
- 404: Conversation or resource not found
- 409: Conflicting operation
- 422: Invalid input

## 5. Authorization

### Direct Conversations

- Participants must be accepted friends.
- Blocking is checked in both directions.
- Removing a friendship revokes direct conversation access.
- Unrelated users cannot access conversation details
  or message history.

### Group Conversations

- The creator becomes an administrator.
- Invited friends become regular members.
- Only current members can access group messages.
- Only administrators can invite or remove members,
  promote administrators, rename groups, update group
  pictures, and change shared retention settings.
- Removed members lose access to subsequent REST requests.

The backend enforces permissions independently of the UI.

## 6. Ephemeral Message Retention

The default retention period is seven days.

Supported durations:

| Duration | Seconds |
|---|---:|
| 1 hour | 3600 |
| 24 hours | 86400 |
| 7 days | 604800 |
| 30 days | 2592000 |

Direct conversations support personal retention preferences.

Group conversations use a shared administrator-controlled
retention setting.

Messages store an explicit expires_at timestamp.
Expired messages are excluded from message history.

Existing messages retain their assigned expiration timestamps.

The cleanup scheduler:

- Runs when the HTTP server starts.
- Repeats every 60 seconds.
- Prevents overlapping cleanup operations.
- Retries after temporary database failures.
- Stops scheduling new operations when the server closes.

Cleanup operates independently of chat availability.

The frontend also filters expired messages locally.

Deletion refers to active database records and does not
guarantee removal from database backups or external copies.

## 7. Socket.IO Contract

Event:

    chat.changed

Direction:

    Server -> Client

Payload:

    None

This event is a lightweight invalidation signal.
It does not contain message contents or conversation IDs.

Affected authenticated users receive notifications across
their connected browser tabs.

Notifications are triggered by conversation creation,
message sending, membership changes, administrator
promotion, customization, and retention updates.

Removed group members receive a refresh notification
so their client can clear inaccessible conversations.

The frontend retrieves updated data through the
authenticated REST API.

Notifications are volatile and best-effort.

The frontend reconciles its state:

- On socket connection and reconnection
- On chat.changed events
- Every 15 seconds
- When the browser window receives focus

Notification delivery is not a substitute for
server-side authorization.

## 8. Frontend Integration

New frontend route:

    /messages

Main files:

    apps/client/lib/chat.ts
    apps/client/app/messages/page.tsx
    apps/client/app/messages/messages.css

The messaging workspace reuses WorkspaceShell and
the existing HolaThere design system.

Users can start direct conversations from either
the Messages page or the Friends page.

The Friends page opens an existing or newly created
conversation and navigates to:

    /messages?conversation=<conversationId>

Group management controls are displayed according
to the current user's group role.

## 9. FR-017 Blocking Dependency

Chat depends on the existing FriendshipService
and its bidirectional blocking checker.

The application registers chat routes only when
the chat repository and friendship service are available.

The production blocking implementation must be connected
through the existing isBlockedBetween dependency.

Do not substitute an unconditional false response
or bypass blocking checks to enable chat.

Until this dependency is connected, the frontend
displays an unavailable state.

The blocking policy between existing group members
requires further team coordination.

## 10. Testing

Previously verified chat-specific tests:

| Test suite | Passed |
|---|---:|
| PostgreSQL repository | 13 |
| Service | 19 |
| REST API integration | 8 |
| Socket.IO integration | 3 |
| Cleanup scheduler | 3 |
| Total | 46 |

Last verified full server regression run:

- Total: 208
- Passed: 184
- Failed: 0
- Skipped: 24

Database-dependent integration tests are opt-in
and were exercised separately during development.

Test files:

    apps/server/test/chat.repository.test.ts
    apps/server/test/chat.service.test.ts
    apps/server/test/chat.integration.test.ts
    apps/server/test/chat.socket.test.ts
    apps/server/test/chatCleanup.test.ts

Server and client TypeScript checks passed during
implementation.

The Messages workspace, navigation, and group creation
entry point were visually verified in the browser.

Full authenticated browser messaging workflows remain
to be verified after FR-017 integration.

## 11. Known Limitations and Handoff

- Production FR-017 blocking integration is pending.
- Blocking behavior within existing groups requires
  an agreed policy.
- Group pictures currently use validated HTTPS URLs.
  Secure image hosting and content validation remain
  future integration work.
- Names for group members who are not personal friends
  may require additional profile integration.
- Socket notifications are best-effort and currently
  target connections on the same server instance.
- Previously displayed messages are cleared through
  frontend reconciliation after access is revoked.
- Complete browser end-to-end verification is outstanding.
- Online heartbeat (#248) is intentionally deferred.

These limitations should remain visible during review
and subsequent team integration.