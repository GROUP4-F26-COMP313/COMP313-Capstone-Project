-- Upgrade existing recording tables; WebM is enforced by the upload service.
ALTER TABLE recording_clips DROP COLUMN IF EXISTS media_type;
