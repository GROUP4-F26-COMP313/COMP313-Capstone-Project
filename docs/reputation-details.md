# Reputation details — stories 15.2 and 15.4

Local implementation of #213 and #215. Per the owner's clarification, partner cards show both positive and negative feedback tags. The older issue body describing negative tags only is superseded for this change.

## Partner feedback

The existing authorized partner-card endpoint includes feedback_tags: tag, count, and positive/negative sentiment. Counts come from current review tags across the subject's calls; one review counts once per tag. Removed tags disappear on the next card load. Reviewer identities, reasons and raw reputation weights remain private. Current-match and past-call authorization is unchanged.

## Personal conduct history

The account dropdown links to /profile/misconducts through Conduct history, directly below Edit profile. The history opens as its own page. GET /profile/misconducts always derives the subject from the authenticated session; it accepts no target-user parameter. It returns at most 20 entries and an opaque cursor for older records.

Each entry contains only a reference, report date, review status and a confirmed action label when applicable. Pending reports are clearly distinguished from confirmed misconduct. Dismissed and abusive reports remain visible as closed outcomes. The API excludes reporter identity, session identifiers, media, transcripts and numeric weights. Existing administrator moderation access remains unchanged.

History is available while a warning or suspension is active. The empty, loading, retry and pagination states are implemented. No transcription service or evidence upload is added by these stories.

Learner logout performs a full navigation after clearing the session, discarding Next.js cached private pages. A browser regression test delays the next account's history response and verifies that the former account's records never reappear. Leaving the history page also aborts pending pagination and clears its loading/error state, so older reports remain available after returning.

## Database and validation

Migration 020_reputation_details.sql adds indexes on review subjects and report subjects/dates. No tables, columns, scoring rules or existing records change.

Tests cover account isolation, forged cursors, stable pagination for equal timestamps, live tag removal, private response fields, and PostgreSQL aggregation/selection. Client tests cover tag groups/counts and distinguish pending/closed reports from confirmed actions. Local browser verification and screenshots use synthetic preview accounts only.

Verified locally on 2026-11-29: all 313 backend tests passed with the optional local chat database tests enabled, including isolated PostgreSQL aggregation and pagination. Nine frontend component tests, four development-script tests, 12 deployment-script tests, backend/client type checks, targeted lint and the production build passed. The two browser regression tests cover account switching and interrupted pagination. Chromium also verified dropdown navigation, owner-only records, both tag groups and counts, mobile layouts, empty/retry states and signed-out redirection with no page errors.

The full existing browser run finished with 138 passed, 22 failed and 13 not run after failures in serial groups. Legacy tests include an outdated call.history.updated payload, a removed acceptGuidelines helper, rejection scenarios that wait for successful login/sign-up, and older matchmaking expectations. The four call-history integration failures were reproduced in a separate checkout of unchanged main at f87119f. The screen-share indicator and recording media-startup checks also timed out in this Windows run; their causes were not established. Call/media code is unchanged by these stories. The broader suite is not claimed as fully passing, and its expectations are not relaxed by this feature.

Two optional chat-test fixtures referred to the former 013_conversations.sql filename. They now apply the existing 014_conversations.sql migration, allowing those tests to run.

Latest main also contained a Buffer-to-Blob TypeScript incompatibility in the unused transcription helper. A one-line typed-array conversion fixes compilation without enabling transcription or changing its configuration.
