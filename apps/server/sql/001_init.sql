-- Users, profiles, and language rows for FR-001 and FR-002.
-- Certificate submissions are added in 004_certificate_submissions.sql.
-- Fresh databases use this schema. An existing database created from an older
-- copy of this file is updated by 002_accounts.sql, 003_user_role.sql,
-- and 004_certificate_submissions.sql.

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  username TEXT,
  password_hash TEXT,
  google_subject TEXT,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'learner' CONSTRAINT users_role_check CHECK (role IN ('learner', 'admin')),
  created_at TIMESTAMPTZ NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON users (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_google_subject_key ON users (google_subject);

CREATE TABLE IF NOT EXISTS profiles (
  user_id UUID PRIMARY KEY REFERENCES users (id),
  native_language TEXT,
  introduction TEXT NOT NULL DEFAULT '',
  weight INTEGER NOT NULL DEFAULT 70 CHECK (weight >= 0 AND weight <= 100),
  consecutive_misconduct_reports INTEGER NOT NULL DEFAULT 0,
  warning_gate_open BOOLEAN NOT NULL DEFAULT FALSE,
  banned_until TIMESTAMPTZ,
  guidelines_version_accepted INTEGER
);

CREATE TABLE IF NOT EXISTS proficient_languages (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users (id),
  language TEXT NOT NULL,
  claimed_cefr TEXT NOT NULL CHECK (claimed_cefr IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_cefr TEXT,
  UNIQUE (user_id, language)
);

CREATE TABLE IF NOT EXISTS target_languages (
  user_id UUID NOT NULL REFERENCES users (id),
  language TEXT NOT NULL,
  PRIMARY KEY (user_id, language)
);
