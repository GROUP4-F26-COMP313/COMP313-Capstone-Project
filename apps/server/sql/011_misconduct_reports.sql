-- One misconduct report per reporter, partner, and call.
-- The retained clip is an object key, not the media bytes.
-- A transcript stays empty until it is ready. Failure does not remove the clip.

CREATE TABLE IF NOT EXISTS misconduct_reports (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES call_sessions (id),
  reporter_id UUID NOT NULL REFERENCES users (id),
  subject_id UUID NOT NULL REFERENCES users (id),
  created_at TIMESTAMPTZ NOT NULL,
  CHECK (reporter_id <> subject_id),
  UNIQUE (session_id, reporter_id, subject_id)
);

CREATE INDEX IF NOT EXISTS misconduct_reports_reporter_idx
  ON misconduct_reports (reporter_id, created_at DESC);

CREATE TABLE IF NOT EXISTS retained_media (
  report_id UUID PRIMARY KEY REFERENCES misconduct_reports (id),
  video_object_key TEXT NOT NULL UNIQUE,
  duration_seconds DOUBLE PRECISION NOT NULL CHECK (duration_seconds > 0 AND duration_seconds <= 60.25),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 12582912),
  expires_at TIMESTAMPTZ NOT NULL,
  transcript_text TEXT,
  transcript_status TEXT NOT NULL CHECK (transcript_status IN ('pending', 'ready', 'failed')),
  CHECK (
    (transcript_status = 'ready' AND transcript_text IS NOT NULL AND length(btrim(transcript_text)) > 0)
    OR (transcript_status <> 'ready' AND transcript_text IS NULL)
  )
);
