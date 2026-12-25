-- M7 P0：撤回後清理本機 HLS，並讓零資產撤回可完成 24h SLA。
ALTER TABLE video_recordings
  ADD COLUMN IF NOT EXISTS local_cleaned_at timestamptz;
CREATE OR REPLACE FUNCTION list_withdrawn_video_recordings_for_cleanup()
RETURNS TABLE (
  recording_id uuid,
  org_id uuid
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT r.id, r.org_id
  FROM video_recordings r
  WHERE r.status = 'withdrawn'
  ORDER BY r.withdrawn_at ASC NULLS FIRST
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION list_withdrawn_video_recordings_for_cleanup() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_withdrawn_video_recordings_for_cleanup() TO comclass_app';
  END IF;
END $$;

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
    AND a.attempts < 50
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

CREATE OR REPLACE FUNCTION list_video_recordings_for_local_cleanup()
RETURNS TABLE (
  recording_id uuid,
  org_id uuid,
  status text,
  captions_status text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT r.id, r.org_id, r.status, r.captions_status
  FROM video_recordings r
  WHERE r.status IN ('ready', 'failed', 'withdrawn', 'deleted')
    AND (r.local_cleaned_at IS NULL OR r.status = 'withdrawn')
  ORDER BY r.updated_at ASC
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION list_video_recordings_for_local_cleanup() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_video_recordings_for_local_cleanup() TO comclass_app';
  END IF;
END $$;
