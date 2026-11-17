-- Evidence transport only; report/moderation tables belong to their features.
-- report_id is an opaque future report reference, validated by an injected
-- server-side authorizer. Production cannot retain media without that check.
CREATE TABLE IF NOT EXISTS recording_clips (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES call_sessions(id),
  captured_by UUID NOT NULL REFERENCES users(id),
  report_id UUID,
  purpose TEXT NOT NULL CHECK (purpose IN ('development', 'report')),
  object_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 12582912),
  duration_seconds DOUBLE PRECISION NOT NULL CHECK (duration_seconds > 0 AND duration_seconds <= 60.25),
  captured_at TIMESTAMPTZ NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > uploaded_at),
  CHECK ((purpose = 'report' AND report_id IS NOT NULL) OR (purpose = 'development' AND report_id IS NULL))
);
CREATE INDEX IF NOT EXISTS recording_clips_session_idx ON recording_clips(session_id);
