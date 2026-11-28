-- Dismiss restores the weight and misconduct count from before the report.
-- These columns are the profile values captured when the report was filed.

ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_weight INTEGER NOT NULL DEFAULT 70;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_misconduct_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_warning_gate_open BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_banned_until TIMESTAMPTZ;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_guidelines_version_accepted INTEGER;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS prior_guidelines_accepted_at TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE misconduct_reports
    ADD CONSTRAINT misconduct_reports_prior_weight_check
    CHECK (prior_weight BETWEEN 0 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
