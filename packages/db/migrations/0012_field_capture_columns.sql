-- M4: field-capture assets reuse media_assets with origin discriminator.
-- GPS reuses the existing coarse_gps_json column (rounded to 3 decimals by the API).
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'whiteboard';
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS caption text;
CREATE INDEX IF NOT EXISTS media_assets_session_origin_idx ON media_assets (session_id, origin);
