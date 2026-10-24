-- Guidelines gate (#58): when the user accepted the guidelines.
-- guidelines_version_accepted (already in profiles) is the accepted flag.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS guidelines_accepted_at TIMESTAMPTZ;