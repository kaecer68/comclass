-- P0-2：公開課櫥窗防測試污染（is_test_fixture 標記與歷史測試殘留房隔離）
ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS is_test_fixture boolean NOT NULL DEFAULT false;

-- 將既有歷史 E2E 測試殘留房標記為測試資料，不破壞歷史紀錄
UPDATE sessions s
SET is_test_fixture = true
FROM lessons l
WHERE l.id = s.lesson_id
  AND l.org_id = s.org_id
  AND (
    l.title LIKE 'R2 五載具驗收課%'
    OR l.title LIKE 'R2 推薦公開物理課%'
    OR l.title LIKE 'R2 線上公開課%'
  );

-- 公開即時課堂目錄：強制過濾 s.is_test_fixture = false，杜絕測試房外露
CREATE OR REPLACE FUNCTION list_public_live_sessions()
RETURNS TABLE (
  session_id uuid,
  lesson_id uuid,
  lesson_title text,
  course_id uuid,
  course_name text,
  subject text,
  grade_band text,
  teacher_display_name text,
  started_at timestamptz,
  audit_policy text,
  delivery_mode text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    s.id,
    s.lesson_id,
    l.title,
    s.course_id,
    c.name,
    l.subject,
    l.grade_band,
    u.display_name,
    s.started_at,
    s.audit_policy,
    s.delivery_mode
  FROM sessions s
  JOIN lessons l ON l.id = s.lesson_id AND l.org_id = s.org_id
  JOIN users u ON u.id = s.lead_teacher_id
  LEFT JOIN courses c ON c.id = s.course_id AND c.org_id = s.org_id
  WHERE s.status = 'live'
    AND s.is_test_fixture = false
    AND s.delivery_mode = 'online'
    AND s.audit_policy IN ('public', 'code_required')
    AND l.visibility = 'public'
  ORDER BY s.started_at DESC NULLS LAST
  LIMIT 50
$$;
REVOKE ALL ON FUNCTION list_public_live_sessions() FROM PUBLIC;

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
    AND s.status = 'live'
    AND s.is_test_fixture = false
    AND s.delivery_mode = 'online'
    AND s.audit_policy IN ('public', 'code_required')
  ORDER BY s.started_at DESC NULLS LAST
$$;
REVOKE ALL ON FUNCTION list_public_live_sessions_for_lessons(uuid[]) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION list_public_live_sessions() TO comclass_app;
    GRANT EXECUTE ON FUNCTION list_public_live_sessions_for_lessons(uuid[]) TO comclass_app;
  END IF;
END
$$;
