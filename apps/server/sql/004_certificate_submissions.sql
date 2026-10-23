-- Certificate submissions for FR-013.
-- Idempotent. Does not drop or update user rows.
-- The contract does not name a blob store. File bytes are not written to disk
-- or to Postgres. Only the original filename, media type, and size are stored.
-- file_object_key stays empty until a blob store exists.
-- This file does not approve a submission or set proficient_languages.verified.

CREATE TABLE IF NOT EXISTS certificate_submissions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (id),
  proficient_language_id UUID NOT NULL REFERENCES proficient_languages (id) ON DELETE CASCADE,
  exam TEXT NOT NULL CHECK (exam IN ('ielts_overall', 'celpip_general', 'toefl_ibt_0_120', 'toefl_ibt_1_6')),
  scores JSONB NOT NULL,
  file_object_key TEXT NOT NULL DEFAULT '',
  original_filename TEXT NOT NULL,
  media_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  module_result JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_cefr TEXT CHECK (admin_cefr IS NULL OR admin_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  reviewed_by UUID REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS certificate_submissions_user_id_idx
  ON certificate_submissions (user_id);

CREATE INDEX IF NOT EXISTS certificate_submissions_proficient_language_id_idx
  ON certificate_submissions (proficient_language_id);
