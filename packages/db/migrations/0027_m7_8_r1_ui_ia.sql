-- M7.8 R1：課表、校務行事曆、模組開關與公開旁聽邊界

CREATE TABLE IF NOT EXISTS course_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  default_lesson_id uuid REFERENCES lessons(id) ON DELETE SET NULL,
  weekday integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  period_no integer NOT NULL CHECK (period_no BETWEEN 1 AND 16),
  start_time time NOT NULL,
  end_time time NOT NULL,
  room_label text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);

CREATE UNIQUE INDEX IF NOT EXISTS course_schedules_course_slot_uq
  ON course_schedules (course_id, weekday, period_no);
CREATE INDEX IF NOT EXISTS course_schedules_org_weekday_idx
  ON course_schedules (org_id, weekday, start_time);
CREATE INDEX IF NOT EXISTS course_schedules_course_idx
  ON course_schedules (course_id);

ALTER TABLE course_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_schedules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_course_schedules ON course_schedules;
CREATE POLICY tenant_isolation_course_schedules ON course_schedules
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS school_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  visibility text NOT NULL DEFAULT 'org' CHECK (visibility IN ('public', 'org')),
  location text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at >= start_at)
);

CREATE INDEX IF NOT EXISTS school_calendar_events_org_start_idx
  ON school_calendar_events (org_id, start_at);
CREATE INDEX IF NOT EXISTS school_calendar_events_public_start_idx
  ON school_calendar_events (visibility, start_at) WHERE visibility = 'public';

ALTER TABLE school_calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_calendar_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_school_calendar_events ON school_calendar_events;
CREATE POLICY tenant_isolation_school_calendar_events ON school_calendar_events
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
DROP POLICY IF EXISTS school_calendar_events_public_read ON school_calendar_events;
CREATE POLICY school_calendar_events_public_read ON school_calendar_events
  FOR SELECT USING (visibility = 'public');

CREATE TABLE IF NOT EXISTS module_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('org', 'course')),
  course_id uuid REFERENCES courses(id) ON DELETE CASCADE,
  flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'org' AND course_id IS NULL) OR (scope = 'course' AND course_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS module_flags_org_uq
  ON module_flags (org_id) WHERE scope = 'org';
CREATE UNIQUE INDEX IF NOT EXISTS module_flags_course_uq
  ON module_flags (course_id) WHERE scope = 'course';
CREATE INDEX IF NOT EXISTS module_flags_org_idx ON module_flags (org_id);

ALTER TABLE module_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_flags FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_module_flags ON module_flags;
CREATE POLICY tenant_isolation_module_flags ON module_flags
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT 'general'
    CHECK (delivery_mode IN ('general', 'online')),
  ADD COLUMN IF NOT EXISTS audit_policy text NOT NULL DEFAULT 'enrolled_only'
    CHECK (audit_policy IN ('enrolled_only', 'public', 'code_required')),
  ADD COLUMN IF NOT EXISTS audit_code text;

CREATE INDEX IF NOT EXISTS sessions_public_live_idx
  ON sessions (status, delivery_mode, audit_policy)
  WHERE status = 'live';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON course_schedules, school_calendar_events, module_flags
      TO comclass_app;
  END IF;
END
$$;

-- 公開即時課堂目錄：只回傳明確公開（線上、live、lesson public）的課程，不暴露學生或代碼。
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
    AND s.delivery_mode = 'online'
    AND s.audit_policy IN ('public', 'code_required')
    AND l.visibility = 'public'
  ORDER BY s.started_at DESC NULLS LAST
  LIMIT 50
$$;
REVOKE ALL ON FUNCTION list_public_live_sessions() FROM PUBLIC;

CREATE OR REPLACE FUNCTION lookup_public_live_session(p_session_id uuid)
RETURNS TABLE (
  session_id uuid,
  org_id uuid,
  status text,
  course_id uuid,
  delivery_mode text,
  audit_policy text,
  audit_code text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT s.id, s.org_id, s.status, s.course_id, s.delivery_mode, s.audit_policy, s.audit_code
  FROM sessions s
  WHERE s.id = p_session_id
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lookup_public_live_session(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION list_public_live_sessions() TO comclass_app;
    GRANT EXECUTE ON FUNCTION lookup_public_live_session(uuid) TO comclass_app;
  END IF;
END
$$;
