-- A block is its own row. It is not a column on a misconduct report.
-- Either direction keeps the pair out of a later queue match.
-- Only the user who created a row may delete that row.

CREATE TABLE IF NOT EXISTS blocks (
  id UUID PRIMARY KEY,
  blocker_id UUID NOT NULL REFERENCES users (id),
  blocked_id UUID NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (blocker_id <> blocked_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS blocks_direction_key
  ON blocks (blocker_id, blocked_id);

CREATE INDEX IF NOT EXISTS blocks_blocked_idx
  ON blocks (blocked_id);
