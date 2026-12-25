ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS received_bytes integer NOT NULL DEFAULT 0;
