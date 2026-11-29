-- New accounts start in the neutral pool. Existing scores are preserved.
ALTER TABLE profiles ALTER COLUMN weight SET DEFAULT 75;

-- All score writers (including reviews) open the gate in the same transaction.
-- Accepting the guidelines clears it; staying below 50 does not reopen it.
CREATE OR REPLACE FUNCTION open_reputation_warning() RETURNS trigger AS $$
BEGIN
  IF OLD.weight > 50 AND NEW.weight <= 50
     AND NEW.banned_until IS NOT DISTINCT FROM OLD.banned_until THEN
    NEW.warning_gate_open := TRUE;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER profiles_reputation_warning
BEFORE UPDATE OF weight ON profiles
FOR EACH ROW EXECUTE FUNCTION open_reputation_warning();
