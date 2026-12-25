CREATE OR REPLACE FUNCTION session_lookup_by_pairing(p_code text)
RETURNS TABLE (
  session_id uuid,
  org_id uuid,
  pairing_expires_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, org_id, pairing_expires_at
  FROM sessions
  WHERE pairing_code = p_code
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION session_lookup_by_join(p_code text)
RETURNS TABLE (
  session_id uuid,
  org_id uuid
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, org_id
  FROM sessions
  WHERE join_code = p_code
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION session_lookup_by_pairing(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION session_lookup_by_join(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION session_lookup_by_pairing(text) TO comclass_app;
    GRANT EXECUTE ON FUNCTION session_lookup_by_join(text) TO comclass_app;
  END IF;
END
$$;
