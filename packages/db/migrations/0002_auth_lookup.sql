CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (email);

CREATE OR REPLACE FUNCTION auth_lookup_user(p_email text)
RETURNS TABLE (
  id uuid,
  org_id uuid,
  password_hash text,
  display_name text,
  role text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, org_id, password_hash, display_name, role
  FROM users
  WHERE email = p_email
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION auth_lookup_user(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION auth_lookup_user(text) TO comclass_app;
  END IF;
END
$$;
