-- To cleanse the DB for testing purposes, run this script. It will delete all data from the database and reset the auto-increment counters for all tables. Use with caution!

DROP TABLE IF EXISTS
  messages,
  conversation_members,
  conversations,
  retained_media,
  report_outcome_notices,
  misconduct_reports,
  friendships,
  blocks,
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