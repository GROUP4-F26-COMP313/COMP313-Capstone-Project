-- Drops every application table so a later migrate can rebuild the schema.
-- Children are listed before the tables they reference.
-- Numbered scripts are applied by src/db/migrate.ts in filename order.

DROP TABLE IF EXISTS
  messages,
  conversation_members,
  conversations,
  report_outcome_notices,
  retained_media,
  misconduct_reports,
  blocks,
  friendships,
  reviews,
  recording_clips,
  certificate_submissions,
  call_participants,
  call_sessions,
  target_languages,
  proficient_languages,
  profiles,
  users
CASCADE;

DROP FUNCTION IF EXISTS open_reputation_warning();
