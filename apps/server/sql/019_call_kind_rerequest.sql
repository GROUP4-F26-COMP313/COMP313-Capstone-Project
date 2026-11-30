-- FR-016: a call started from a re-request invite records its own kind,
-- so history and admins can tell it apart from a queue match.
-- Idempotent. Rewrites only the kind check on call_sessions.

ALTER TABLE call_sessions DROP CONSTRAINT IF EXISTS call_sessions_kind_check;

ALTER TABLE call_sessions
  ADD CONSTRAINT call_sessions_kind_check
  CHECK (kind IN ('queue', 'friend', 'group', 'rerequest'));
