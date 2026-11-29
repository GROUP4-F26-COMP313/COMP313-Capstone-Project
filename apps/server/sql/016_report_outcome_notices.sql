-- In-app outcome for the person who filed a report.
-- Kept until they open the app and acknowledge it. No email or push.

CREATE TABLE IF NOT EXISTS report_outcome_notices (
  id UUID PRIMARY KEY,
  report_id UUID NOT NULL UNIQUE REFERENCES misconduct_reports (id),
  reporter_id UUID NOT NULL REFERENCES users (id),
  outcome TEXT NOT NULL CHECK (outcome IN ('dismissed', 'warned', 'banned')),
  created_at TIMESTAMPTZ NOT NULL,
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS report_outcome_notices_unread_idx
  ON report_outcome_notices (reporter_id, created_at)
  WHERE read_at IS NULL;
