-- M7B-3：worker 找出已可播放但尚未產生字幕的錄影；查詢本身不暴露其他資料。
CREATE OR REPLACE FUNCTION list_caption_pending_video_recordings()
RETURNS TABLE (id uuid, org_id uuid, hls_prefix text, duration_seconds integer)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT id, org_id, hls_prefix, duration_seconds
  FROM video_recordings
  WHERE status = 'ready'
    AND captions_status = 'pending'
    AND hls_prefix IS NOT NULL
  ORDER BY ready_at ASC NULLS LAST, updated_at ASC
  LIMIT 3
$$;

REVOKE ALL ON FUNCTION list_caption_pending_video_recordings() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_caption_pending_video_recordings() TO comclass_app';
  END IF;
END $$;
