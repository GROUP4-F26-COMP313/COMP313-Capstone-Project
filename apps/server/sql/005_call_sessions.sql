-- Call session metadata for FR-009.
-- Idempotent. Does not drop or update user rows.
-- No column holds audio, video, or transcript text.
-- queued_at is kept per participant because each person joins the queue at a
-- different time. Wait time is started_at - queued_at for that participant.
-- A participant stayed until the end when left_at is null or equals ended_at.

CREATE TABLE IF NOT EXISTS call_sessions (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('queue', 'friend', 'group')),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  path TEXT CHECK (path IS NULL OR path IN ('direct', 'relay')),
  connected BOOLEAN NOT NULL DEFAULT FALSE,
  early_dropoff BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS call_participants (
  session_id UUID NOT NULL REFERENCES call_sessions (id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users (id),
  queued_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  PRIMARY KEY (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS call_participants_user_id_idx
  ON call_participants (user_id);

CREATE INDEX IF NOT EXISTS call_sessions_started_at_idx
  ON call_sessions (started_at);
