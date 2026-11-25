-- Local initiation accounts. The three Ada learner rows are for Playwright.
-- The fourth row is a local admin. Sign-up cannot create that role.
-- Idempotent. Does not delete or update existing users.
-- A second run inserts nothing when the email or username is already taken.
-- ON CONFLICT DO NOTHING covers every unique index, including the expression
-- indexes users_email_lower_key and users_username_lower_key.
-- Profiles are inserted only for the fixed ids created here. An email that
-- already exists under a different id does not get a second profile.

INSERT INTO users (
  id, email, username, password_hash, google_subject, display_name, role, created_at
) VALUES
  (
    '00000000-0000-4000-8000-000000000001',
    'ada.signup@example.com',
    'AdaSignup',
    'scrypt$0JA2vGO8qHDrn6MRqBSHkA$1UwHJNlscbB8ReMA23pTt8JgG7d0JxrSClB9_x4yvpY0ZQPGprk5IITO3xmf8FxGpn_eUwNIz0SAXWtibSJ6mw',
    NULL,
    'AdaSignup',
    'learner',
    TIMESTAMPTZ '2026-01-01T00:00:00Z'
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'ada.email@example.com',
    'AdaByEmail',
    'scrypt$0JA2vGO8qHDrn6MRqBSHkA$1UwHJNlscbB8ReMA23pTt8JgG7d0JxrSClB9_x4yvpY0ZQPGprk5IITO3xmf8FxGpn_eUwNIz0SAXWtibSJ6mw',
    NULL,
    'AdaByEmail',
    'learner',
    TIMESTAMPTZ '2026-01-01T00:00:00Z'
  ),
  (
    '00000000-0000-4000-8000-000000000003',
    'ada.username@example.com',
    'AdaByName',
    'scrypt$0JA2vGO8qHDrn6MRqBSHkA$1UwHJNlscbB8ReMA23pTt8JgG7d0JxrSClB9_x4yvpY0ZQPGprk5IITO3xmf8FxGpn_eUwNIz0SAXWtibSJ6mw',
    NULL,
    'AdaByName',
    'learner',
    TIMESTAMPTZ '2026-01-01T00:00:00Z'
  ),
  (
    '00000000-0000-4000-8000-000000000004',
    'ada.admin@example.com',
    'AdaAdmin',
    'scrypt$0JA2vGO8qHDrn6MRqBSHkA$1UwHJNlscbB8ReMA23pTt8JgG7d0JxrSClB9_x4yvpY0ZQPGprk5IITO3xmf8FxGpn_eUwNIz0SAXWtibSJ6mw',
    NULL,
    'AdaAdmin',
    'admin',
    TIMESTAMPTZ '2026-01-01T00:00:00Z'
  )
ON CONFLICT DO NOTHING;

INSERT INTO profiles (
  user_id, native_language, introduction, weight,
  consecutive_misconduct_reports, warning_gate_open,
  banned_until, guidelines_version_accepted
)
SELECT
  id,
  NULL,
  '',
  70,
  0,
  FALSE,
  NULL,
  NULL
FROM users
WHERE id IN (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004'
)
ON CONFLICT (user_id) DO NOTHING;

-- Guidelines gate: the demo accounts have already accepted guidelines v1,
-- so the Playwright logins still land on /dashboard.
UPDATE profiles
SET guidelines_version_accepted = 1,
    guidelines_accepted_at = now()
WHERE guidelines_version_accepted IS NULL
  AND user_id IN (
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000004'
  );