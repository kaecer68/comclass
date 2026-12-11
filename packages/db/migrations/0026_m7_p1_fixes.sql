-- M7 M4 完整複審 P1：進度防繞過、補課門檻、出席區間、保留期清理與查詢索引。

ALTER TABLE video_makeup_assignments
  ADD COLUMN IF NOT EXISTS last_position_seconds integer NOT NULL DEFAULT 0;

UPDATE video_makeup_assignments AS a
SET required_seconds = LEAST(
  r.duration_seconds,
  GREATEST(60, CEIL(r.duration_seconds * 0.9))
)
FROM video_recordings AS r
WHERE a.recording_id = r.id
  AND r.duration_seconds > 0
  AND a.required_seconds > LEAST(
    r.duration_seconds,
    GREATEST(60, CEIL(r.duration_seconds * 0.9))
  );

WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY session_id, user_id
    ORDER BY joined_at ASC, id ASC
  ) AS rn
  FROM session_attendance_intervals
  WHERE left_at IS NULL
)
UPDATE session_attendance_intervals AS i
SET left_at = now()
FROM ranked
WHERE i.id = ranked.id AND ranked.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS session_attendance_intervals_open_uq
  ON session_attendance_intervals (session_id, user_id)
  WHERE left_at IS NULL;

CREATE INDEX IF NOT EXISTS video_recordings_status_updated_idx
  ON video_recordings (status, updated_at);
CREATE INDEX IF NOT EXISTS video_recordings_status_withdrawn_idx
  ON video_recordings (status, withdrawn_at);
CREATE INDEX IF NOT EXISTS video_deletion_assets_due_idx2
  ON video_deletion_assets (status, next_attempt_at);

CREATE OR REPLACE FUNCTION list_expired_video_recordings()
RETURNS TABLE (
  recording_id uuid,
  org_id uuid,
  hls_prefix text,
  thumbnail_key text,
  transcript_key text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT r.id, r.org_id, r.hls_prefix, r.thumbnail_key, r.transcript_key
  FROM video_recordings r
  WHERE r.status IN ('ready', 'failed')
    AND r.expires_at IS NOT NULL
    AND r.expires_at <= now()
  ORDER BY r.expires_at ASC
  LIMIT 100
$$;

REVOKE ALL ON FUNCTION list_expired_video_recordings() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION list_expired_video_recordings() TO comclass_app';
  END IF;
END $$;
