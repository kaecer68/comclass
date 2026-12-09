-- OIDC identity binding. users already has ENABLE/FORCE ROW LEVEL SECURITY from 0001;
-- this migration only adds a global uniqueness guarantee and a SECURITY DEFINER
-- lookup so the API can resolve (provider, sub) before it knows the tenant.
CREATE UNIQUE INDEX IF NOT EXISTS users_oidc_provider_sub_uq
  ON users (oidc_provider, oidc_sub)
  WHERE oidc_provider IS NOT NULL AND oidc_sub IS NOT NULL;

CREATE OR REPLACE FUNCTION auth_lookup_oidc_user(p_provider text, p_sub text)
RETURNS TABLE (
  id uuid,
  org_id uuid,
  email text,
  display_name text,
  role text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, org_id, email, display_name, role
  FROM users
  WHERE oidc_provider = p_provider AND oidc_sub = p_sub
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION auth_lookup_oidc_user(text, text) FROM PUBLIC;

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
  WHERE lower(email) = lower(p_email)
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT EXECUTE ON FUNCTION auth_lookup_oidc_user(text, text) TO comclass_app;
  END IF;
END
$$;

-- Rollback:
--   DROP FUNCTION IF EXISTS auth_lookup_oidc_user(text, text);
--   DROP INDEX IF EXISTS users_oidc_provider_sub_uq;
--   (auth_lookup_user 的 lower-case 版本由 0002 的原始函數取代)
