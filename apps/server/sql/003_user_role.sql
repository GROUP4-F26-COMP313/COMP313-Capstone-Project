-- Add users.role for learner and admin accounts.
-- Idempotent. Does not drop user rows.
-- Existing rows stay and become learners. This file does not create admin accounts.

ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'learner';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_role_check CHECK (role IN ('learner', 'admin'));
  END IF;
END $$;
