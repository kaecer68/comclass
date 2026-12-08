ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS moderation_reason text,
  ADD COLUMN IF NOT EXISTS moderated_by uuid,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz,
  ADD COLUMN IF NOT EXISTS retention_policy text NOT NULL DEFAULT 'standard';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_moderation_status_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets DROP CONSTRAINT media_assets_moderation_status_check;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_retention_policy_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets DROP CONSTRAINT media_assets_retention_policy_check;
  END IF;

  ALTER TABLE media_assets
    ADD CONSTRAINT media_assets_moderation_status_check
    CHECK (moderation_status IN ('pending', 'approved', 'rejected'));
  ALTER TABLE media_assets
    ADD CONSTRAINT media_assets_retention_policy_check
    CHECK (retention_policy IN ('standard', 'extended', 'legal_hold'));
END
$$;

UPDATE media_assets
SET expires_at = updated_at + interval '7 days'
WHERE status IN ('failed', 'quarantined') AND expires_at IS NULL;

CREATE INDEX IF NOT EXISTS media_assets_moderation_idx
  ON media_assets (moderation_status);
