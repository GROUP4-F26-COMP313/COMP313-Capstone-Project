-- One immutable end-of-call review per reviewer, partner, and call.
-- Tags are the base set only. No column holds a note, audio, video, or transcript.
-- good_session_bonus records the reversible +4 so a later report or negative tag
-- can subtract it once. A review does not change consecutive_misconduct_reports.

CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES call_sessions (id),
  reviewer_id UUID NOT NULL REFERENCES users (id),
  subject_id UUID NOT NULL REFERENCES users (id),
  rating NUMERIC(2, 1) NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  good_session_bonus BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK (reviewer_id <> subject_id),
  CHECK (rating IN (0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5)),
  CHECK (
    tags <@ ARRAY[
      'good-partner',
      'mvp',
      'conversation-starter',
      'no-show',
      'inappropriate-behavior'
    ]::text[]
  ),
  UNIQUE (session_id, reviewer_id, subject_id)
);
