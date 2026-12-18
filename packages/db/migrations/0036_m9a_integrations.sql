-- M9A-1：台灣現場四合一互通底座（整合端點、交付紀錄）

CREATE TABLE IF NOT EXISTS integration_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('xapi_lrs', 'byos_s3', 'byos_webdav')),
  name text NOT NULL,
  config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  credentials_enc text,
  enabled boolean NOT NULL DEFAULT true,
  purge_after_archive boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS integration_endpoints_org_kind_idx
  ON integration_endpoints (org_id, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS integration_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES integration_endpoints(id) ON DELETE CASCADE,
  delivery_kind text NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'delivered', 'failed', 'purged')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  payload_sha256 text,
  remote_key text,
  purged_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, delivery_kind, idempotency_key)
);
CREATE INDEX IF NOT EXISTS integration_delivery_logs_org_endpoint_idx
  ON integration_delivery_logs (org_id, endpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS integration_delivery_logs_status_idx
  ON integration_delivery_logs (org_id, status, created_at DESC);

ALTER TABLE integration_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_endpoints FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_integration_endpoints ON integration_endpoints;
CREATE POLICY tenant_isolation_integration_endpoints ON integration_endpoints
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE integration_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_delivery_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_integration_delivery_logs ON integration_delivery_logs;
CREATE POLICY tenant_isolation_integration_delivery_logs ON integration_delivery_logs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      integration_endpoints, integration_delivery_logs
    TO comclass_app;
  END IF;
END $$;
