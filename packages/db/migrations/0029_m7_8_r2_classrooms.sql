-- M7.8 R2：共用電子白板匯出歸檔用途標記

ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'attachment';

DO $$
BEGIN
  ALTER TABLE media_assets
    ADD CONSTRAINT media_assets_purpose_check
    CHECK (purpose IN ('attachment', 'whiteboard_export'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

CREATE INDEX IF NOT EXISTS media_assets_session_purpose_idx
  ON media_assets (session_id, purpose)
  WHERE purpose = 'whiteboard_export';

-- 跨校公開教案推薦候選：SECURITY DEFINER 僅回傳 visibility='public' 的安全欄位，不暴露他校私有資料
CREATE OR REPLACE FUNCTION list_public_lesson_candidates(
  p_exclude_author uuid,
  p_exclude_lesson_ids uuid[],
  p_limit integer
)
RETURNS TABLE (
  lesson_id uuid,
  title text,
  subject text,
  grade_band text,
  content_license text,
  updated_at timestamptz,
  teacher_display_name text,
  org_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    l.id,
    l.title,
    l.subject,
    l.grade_band,
    l.content_license,
    l.updated_at,
    u.display_name,
    o.name
  FROM lessons l
  JOIN users u ON u.id = l.author_id
  JOIN organizations o ON o.id = l.org_id
  WHERE l.visibility = 'public'
    AND l.author_id <> p_exclude_author
    AND NOT (l.id = ANY(COALESCE(p_exclude_lesson_ids, '{}'::uuid[])))
  ORDER BY l.updated_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 80), 1), 200)
$$;
REVOKE ALL ON FUNCTION list_public_lesson_candidates(uuid, uuid[], integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION list_public_live_sessions_for_lessons(p_lesson_ids uuid[])
RETURNS TABLE (
  session_id uuid,
  lesson_id uuid,
  status text,
  delivery_mode text,
  audit_policy text,
  started_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT s.id, s.lesson_id, s.status, s.delivery_mode, s.audit_policy, s.started_at
  FROM sessions s
  JOIN lessons l ON l.id = s.lesson_id AND l.org_id = s.org_id
  WHERE s.lesson_id = ANY(COALESCE(p_lesson_ids, '{}'::uuid[]))
    AND l.visibility = 'public'
    AND s.status IN ('pre_class', 'live', 'paused')
    AND s.delivery_mode = 'online'
    AND s.audit_policy IN ('public', 'code_required')
  ORDER BY s.started_at DESC NULLS LAST
$$;
REVOKE ALL ON FUNCTION list_public_live_sessions_for_lessons(uuid[]) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION list_public_lesson_candidates(uuid, uuid[], integer) TO comclass_app;
    GRANT EXECUTE ON FUNCTION list_public_live_sessions_for_lessons(uuid[]) TO comclass_app;
  END IF;
END
$$;
