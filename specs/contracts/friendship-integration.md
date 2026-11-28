# Friendship System — Integration Guide

## Overview

The friendship system allows learners who have shared a connected call to send friend requests, manage incoming requests, view accepted friends, and remove existing connections.

## Implemented functionality

- Friendship persistence using PostgreSQL.
- In-memory repository for automated testing.
- Connected-call eligibility validation.
- Duplicate and self-request prevention.
- Authenticated friendship API endpoints.
- Incoming request acceptance and rejection.
- Accepted friends list and unfriend functionality.
- Bidirectional blocking validation through an injected dependency.
- Friends dashboard with display names, usernames, and request counts.
- Add Friend button during connected calls.
- Loading, empty, error, and success states.

## API endpoints

All endpoints require an authenticated session. The client accesses them through the existing `/api` proxy.

| Method | Endpoint | Description | Success |
|---|---|---|---|
| POST | `/friend-requests` | Send a request with `user_id` in the body | 201 |
| GET | `/friend-requests` | List incoming requests | 200 |
| POST | `/friend-requests/:id/accept` | Accept a pending request | 200 |
| POST | `/friend-requests/:id/decline` | Decline a pending request | 204 |
| GET | `/friends` | List accepted friends | 200 |
| DELETE | `/friends/:userId` | Remove an accepted friendship | 204 |

### Response contracts

A friendship record contains:

- `id`
- `requester_id`
- `addressee_id`
- `status`: pending or accepted
- `created_at`
- `accepted_at`: nullable

The incoming requests endpoint returns an object containing a `requests` array.

The friends endpoint returns a `friends` array and `current_user_id`.

Each record in these two list endpoints includes a `partner` object containing:

- `id`
- `display_name`
- `username`: nullable

Private account information is not included in the partner object.

## FR-017 — Blocking integration

The friendship system requires the actual bidirectional blocking checker.

The integration point is the `isBlockedBetween` dependency supplied to the application configuration in `apps/server/src/app.ts`.

The checker must determine whether either participant has blocked the other.

Once the blocking service is available, supply its checker through the application initialization in `apps/server/src/index.ts`.

Friendship endpoints are intentionally disabled when this dependency is unavailable. Do not substitute an always-false checker in production.

The friendship service uses this dependency to prevent blocked requests, prevent acceptance after blocking, and filter blocked connections from friendship lists.

## Matchmaking integration

The active match partner profile includes `user_id`, which is used by the Add Friend button to identify the matched learner.

The existing matchmaking algorithm remains unchanged.

## Database migration

Migration: `apps/server/sql/012_friendships.sql`

Apply using:

`npm run migrate --prefix apps/server`

No database reset is required.

## Verification

- Database migrations: 12/12 applied successfully.
- Server TypeScript check: passed.
- Client TypeScript check: passed.
- Server automated tests: 162/162 passed.
- Client automated tests: 4/4 passed.
- Friendship service unit tests: 20/20 passed.
- Friendship API integration tests: 13/13 passed.

The friendship integration tests use an injected blocking checker and in-memory repositories.

## Outstanding work

- Connect the production FR-017 blocking service.
- Verify the complete friendship workflow using two authenticated learners and PostgreSQL after integration.
- Verify concurrent blocking and friendship operations with the production repositories.

Heartbeat ticket #248 is outside the scope of this change and remains deferred.