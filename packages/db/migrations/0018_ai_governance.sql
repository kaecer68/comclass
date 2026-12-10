-- M6-A：AI 治理——任務登錄表（全域）、BYOK 金鑰、稽核事件

-- 任務登錄表：全域治理資料（super_admin 寫入、平台內讀取），不開 RLS
CREATE TABLE IF NOT EXISTS ai_task_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_key text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  display_name text NOT NULL,
  min_stage text NOT NULL DEFAULT 'elementary'
    CHECK (min_stage IN ('elementary', 'junior', 'high')),
  max_stage text NOT NULL DEFAULT 'high'
    CHECK (max_stage IN ('elementary', 'junior', 'high')),
  enabled boolean NOT NULL DEFAULT true,
  approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('approved', 'pending', 'blocked')),
  cost_tier text NOT NULL DEFAULT 'medium'
    CHECK (cost_tier IN ('low', 'medium', 'high')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_task_registry_task_provider_model_uq
  ON ai_task_registry (task_key, provider, model);
CREATE INDEX IF NOT EXISTS ai_task_registry_task_idx
  ON ai_task_registry (task_key, enabled, approval_status);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ai_task_registry TO comclass_app';
  END IF;
END $$;

-- BYOK 金鑰：僅存 AES-256-GCM 密文（base64），永不存明文
CREATE TABLE IF NOT EXISTS ai_byok_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  tag text NOT NULL,
  key_fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS ai_byok_keys_org_user_idx
  ON ai_byok_keys (org_id, user_id, created_at DESC);

ALTER TABLE ai_byok_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_byok_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ai_byok_keys ON ai_byok_keys;
CREATE POLICY tenant_isolation_ai_byok_keys ON ai_byok_keys
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ai_byok_keys TO comclass_app';
  END IF;
END $$;

-- 稽核事件：不存全文（隱私最小化），M6-B 起寫入
CREATE TABLE IF NOT EXISTS ai_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  task_key text,
  model text,
  decision text,
  reason text,
  input_hash text,
  output_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_audit_events_org_idx
  ON ai_audit_events (org_id, created_at DESC);

ALTER TABLE ai_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ai_audit_events ON ai_audit_events;
CREATE POLICY tenant_isolation_ai_audit_events ON ai_audit_events
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ai_audit_events TO comclass_app';
  END IF;
END $$;
