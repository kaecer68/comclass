-- M9A-2：LTI 1.3 Advantage Tool、OneRoster 1.1 與雲端硬碟選配 BYOS

ALTER TABLE integration_endpoints DROP CONSTRAINT IF EXISTS integration_endpoints_kind_check;
ALTER TABLE integration_endpoints ADD CONSTRAINT integration_endpoints_kind_check
  CHECK (kind IN ('xapi_lrs', 'byos_s3', 'byos_webdav', 'byos_google_drive', 'byos_onedrive'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS sourced_id text;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS sourced_id text;
CREATE INDEX IF NOT EXISTS users_org_sourced_id_idx ON users (org_id, sourced_id);
CREATE INDEX IF NOT EXISTS courses_org_sourced_id_idx ON courses (org_id, sourced_id);

CREATE TABLE IF NOT EXISTS lti_platforms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  issuer text NOT NULL,
  client_id text NOT NULL,
  deployment_id text NOT NULL,
  auth_login_url text NOT NULL,
  auth_token_url text NOT NULL,
  keyset_url text NOT NULL,
  default_launch_mode text NOT NULL DEFAULT 'new_tab'
    CHECK (default_launch_mode IN ('new_tab', 'iframe')),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lti_platforms_org_issuer_idx
  ON lti_platforms (org_id, issuer, client_id, deployment_id);

CREATE TABLE IF NOT EXISTS lti_tool_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kid text NOT NULL UNIQUE,
  alg text NOT NULL DEFAULT 'RS256' CHECK (alg = 'RS256'),
  public_jwk jsonb NOT NULL,
  private_key_enc text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'next', 'retired')),
  rotated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lti_tool_keys_org_status_idx ON lti_tool_keys (org_id, status);

CREATE TABLE IF NOT EXISTS lti_login_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  platform_id uuid NOT NULL REFERENCES lti_platforms(id) ON DELETE CASCADE,
  state text NOT NULL UNIQUE,
  nonce text NOT NULL,
  target_link_uri text NOT NULL,
  storage_mode text NOT NULL DEFAULT 'top_level'
    CHECK (storage_mode IN ('post_message', 'top_level')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  ticket_jti text UNIQUE,
  ticket_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lti_login_states_org_expiry_idx
  ON lti_login_states (org_id, expires_at);

CREATE TABLE IF NOT EXISTS lti_resource_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  platform_id uuid NOT NULL REFERENCES lti_platforms(id) ON DELETE CASCADE,
  resource_link_id text NOT NULL,
  context_id text,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  lesson_id uuid REFERENCES lessons(id) ON DELETE SET NULL,
  assignment_id uuid REFERENCES assignments(id) ON DELETE SET NULL,
  ags_lineitems_url text,
  nrps_context_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_id, resource_link_id, context_id)
);
CREATE INDEX IF NOT EXISTS lti_resource_links_org_idx ON lti_resource_links (org_id, platform_id);

CREATE TABLE IF NOT EXISTS lti_grade_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  resource_link_id uuid NOT NULL REFERENCES lti_resource_links(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL UNIQUE,
  score_given numeric(8, 2) NOT NULL,
  score_maximum numeric(8, 2) NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'synced', 'failed')),
  error_message text,
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lti_grade_sync_logs_org_idx
  ON lti_grade_sync_logs (org_id, resource_link_id, created_at DESC);

ALTER TABLE lti_platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE lti_platforms FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lti_platforms ON lti_platforms;
CREATE POLICY tenant_isolation_lti_platforms ON lti_platforms
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE lti_tool_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE lti_tool_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lti_tool_keys ON lti_tool_keys;
CREATE POLICY tenant_isolation_lti_tool_keys ON lti_tool_keys
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE lti_login_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE lti_login_states FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lti_login_states ON lti_login_states;
CREATE POLICY tenant_isolation_lti_login_states ON lti_login_states
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE lti_resource_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE lti_resource_links FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lti_resource_links ON lti_resource_links;
CREATE POLICY tenant_isolation_lti_resource_links ON lti_resource_links
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE lti_grade_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE lti_grade_sync_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lti_grade_sync_logs ON lti_grade_sync_logs;
CREATE POLICY tenant_isolation_lti_grade_sync_logs ON lti_grade_sync_logs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION lti_public_jwks()
RETURNS TABLE (kid text, public_jwk jsonb)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT k.kid, k.public_jwk
  FROM lti_tool_keys k
  WHERE k.status IN ('active', 'next')
  ORDER BY k.created_at ASC
$$;
REVOKE ALL ON FUNCTION lti_public_jwks() FROM PUBLIC;


CREATE OR REPLACE FUNCTION lti_platform_lookup(
  p_issuer text,
  p_client_id text,
  p_deployment_id text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  org_id uuid,
  name text,
  issuer text,
  client_id text,
  deployment_id text,
  auth_login_url text,
  auth_token_url text,
  keyset_url text,
  default_launch_mode text,
  enabled boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.org_id, p.name, p.issuer, p.client_id, p.deployment_id,
         p.auth_login_url, p.auth_token_url, p.keyset_url, p.default_launch_mode, p.enabled
  FROM lti_platforms p
  WHERE p.issuer = p_issuer
    AND p.client_id = p_client_id
    AND (p_deployment_id IS NULL OR p.deployment_id = p_deployment_id)
    AND p.enabled = true
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION lti_platform_lookup(text, text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION lti_login_state_consume(p_state text)
RETURNS TABLE (
  state_id uuid,
  org_id uuid,
  platform_id uuid,
  nonce text,
  target_link_uri text,
  storage_mode text,
  expires_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE lti_login_states
  SET used_at = now()
  WHERE state = p_state
    AND used_at IS NULL
    AND expires_at > now()
  RETURNING id, org_id, platform_id, nonce, target_link_uri, storage_mode, expires_at
$$;
REVOKE ALL ON FUNCTION lti_login_state_consume(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION lti_ticket_consume(p_jti text)
RETURNS TABLE (
  state_id uuid,
  org_id uuid,
  platform_id uuid
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE lti_login_states
  SET ticket_used_at = now()
  WHERE ticket_jti = p_jti
    AND used_at IS NOT NULL
    AND ticket_used_at IS NULL
  RETURNING id, org_id, platform_id
$$;
REVOKE ALL ON FUNCTION lti_ticket_consume(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      lti_platforms, lti_tool_keys, lti_login_states, lti_resource_links, lti_grade_sync_logs
    TO comclass_app;
    GRANT EXECUTE ON FUNCTION lti_public_jwks() TO comclass_app;
    GRANT EXECUTE ON FUNCTION lti_platform_lookup(text, text, text) TO comclass_app;
    GRANT EXECUTE ON FUNCTION lti_login_state_consume(text) TO comclass_app;
    GRANT EXECUTE ON FUNCTION lti_ticket_consume(text) TO comclass_app;
  END IF;
END $$;
