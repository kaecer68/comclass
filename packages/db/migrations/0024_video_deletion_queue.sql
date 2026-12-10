-- M7B-5：撤回後非同步刪除，24 小時內完成；失敗可重試。
ALTER TABLE video_deletion_assets
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE video_deletion_assets
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS video_deletion_assets_due_idx
  ON video_deletion_assets (status, next_attempt_at);

-- worker 跨 org 取待刪除資產；只回傳刪除所需欄位。
CREATE OR REPLACE FUNCTION list_pending_video_deletion_assets()
RETURNS TABLE (
  asset_id uuid,
  org_id uuid,
  recording_id uuid,
  object_key text,
  attempts integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT a.id, a.org_id, a.recording_id, a.object_key, a.attempts
  FROM video_deletion_assets a
  JOIN video_recordings r ON r.id = a.recording_id
  WHERE a.status IN ('pending', 'failed')
    AND a.attempts < 5
    AND a.next_attempt_at <= now()
    AND r.status = 'withdrawn'
  ORDER BY a.next_attempt_at ASC, a.created_at ASC
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION list_pending_video_deletion_assets() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_pending_video_deletion_assets() TO comclass_app';
  END IF;
END $$;
