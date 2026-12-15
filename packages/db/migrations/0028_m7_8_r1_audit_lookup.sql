-- M7.8 R1-fix：lookup_public_live_session 與 list_public_live_sessions 一致檢查公開教案邊界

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
  JOIN lessons l ON l.id = s.lesson_id AND l.org_id = s.org_id
  WHERE s.id = p_session_id
    AND l.visibility = 'public'
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lookup_public_live_session(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION lookup_public_live_session(uuid) TO comclass_app;
  END IF;
END
$$;
