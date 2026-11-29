-- A rating under 3 stores the written reason. Older reviews keep a null reason.
-- Exactly "No-show" or "Inappropriate behavior" also selects that existing tag.

ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reason TEXT;

DO $$ BEGIN
  ALTER TABLE reviews
    ADD CONSTRAINT reviews_reason_present_check
    CHECK (reason IS NULL OR length(btrim(reason)) > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
