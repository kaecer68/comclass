-- Hub-Free bridge: school-side fork attribution fields
ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS forked_from_hub_version_id uuid;
ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS forked_from_hub_attribution jsonb;
CREATE INDEX IF NOT EXISTS lessons_forked_from_hub_version_idx
  ON lessons (forked_from_hub_version_id);
