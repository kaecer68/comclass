-- M7B-2：worker 需要跨 org 找出待整理的錄影；查詢本身不暴露其他資料。
CREATE OR REPLACE FUNCTION list_processing_video_recordings()
RETURNS TABLE (id uuid, org_id uuid, hls_prefix text, updated_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT id, org_id, hls_prefix, updated_at
  FROM video_recordings
  WHERE status = 'processing' AND hls_prefix IS NOT NULL
  ORDER BY updated_at ASC
$$;

REVOKE ALL ON FUNCTION list_processing_video_recordings() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_processing_video_recordings() TO comclass_app';
  END IF;
END $$;
