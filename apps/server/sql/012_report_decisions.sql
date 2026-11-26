-- The filing action stores the weight, count, and warning or ban.
-- Confirming a report does not write those columns again.

ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS decision TEXT NOT NULL DEFAULT 'open';
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS filed_weight INTEGER NOT NULL DEFAULT 70;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS filed_misconduct_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS filed_outcome TEXT NOT NULL DEFAULT 'weight';
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS filed_weight_delta INTEGER NOT NULL DEFAULT 0;
ALTER TABLE misconduct_reports ADD COLUMN IF NOT EXISTS filed_banned_until TIMESTAMPTZ;

DO $$ BEGIN
  ALTER TABLE misconduct_reports
    ADD CONSTRAINT misconduct_reports_decision_check
    CHECK (decision IN ('open', 'confirmed', 'dismissed', 'abusive'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE misconduct_reports
    ADD CONSTRAINT misconduct_reports_outcome_check
    CHECK (filed_outcome IN ('weight', 'warning', 'ban'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE misconduct_reports
    ADD CONSTRAINT misconduct_reports_filed_weight_check
    CHECK (filed_weight BETWEEN 0 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
