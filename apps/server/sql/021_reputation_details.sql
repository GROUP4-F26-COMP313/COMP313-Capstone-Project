-- Derived feedback summaries and private subject history; no new personal data.
CREATE INDEX IF NOT EXISTS reviews_subject_tags_idx ON reviews (subject_id);
CREATE INDEX IF NOT EXISTS misconduct_reports_subject_history_idx
  ON misconduct_reports (subject_id, created_at DESC, id DESC);
