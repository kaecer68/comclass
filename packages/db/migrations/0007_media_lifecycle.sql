ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS scan_result text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_status_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets DROP CONSTRAINT media_assets_status_check;
  END IF;

  ALTER TABLE media_assets
    ADD CONSTRAINT media_assets_status_check
    CHECK (status IN ('pending', 'scanning', 'processing', 'ready', 'failed', 'quarantined', 'deleted'));
END
$$;

UPDATE media_assets
SET expires_at = updated_at + interval '30 days'
WHERE status = 'ready' AND expires_at IS NULL;

CREATE INDEX IF NOT EXISTS media_assets_expires_idx
  ON media_assets (status, expires_at);
