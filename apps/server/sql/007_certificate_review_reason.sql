-- Store an optional reason when an administrator rejects a submission.
ALTER TABLE certificate_submissions
ADD COLUMN IF NOT EXISTS rejection_reason TEXT;