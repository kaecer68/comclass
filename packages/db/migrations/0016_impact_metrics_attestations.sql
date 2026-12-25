-- M5-D：防灌水開課計量與影響力證明（Ed25519 簽章）

CREATE TABLE IF NOT EXISTS session_metrics (
  session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  lead_teacher_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid,
  started_at timestamptz,
  ended_at timestamptz,
  duration_minutes integer NOT NULL DEFAULT 0,
  student_count integer NOT NULL DEFAULT 0,
  counted boolean NOT NULL DEFAULT false,
  excluded_reason text,
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS session_metrics_org_idx ON session_metrics (org_id, computed_at DESC);
CREATE INDEX IF NOT EXISTS session_metrics_teacher_idx ON session_metrics (lead_teacher_id, started_at DESC);
CREATE INDEX IF NOT EXISTS session_metrics_lesson_idx ON session_metrics (lesson_id, started_at DESC);

ALTER TABLE session_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_metrics FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_metrics ON session_metrics;
CREATE POLICY tenant_isolation_session_metrics ON session_metrics
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_metrics TO comclass_app';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS impact_attestations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
  error text,
  payload_json jsonb,
  signature text,
  public_key text,
  pdf_sha256 text,
  pdf_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS impact_attestations_org_user_idx
  ON impact_attestations (org_id, user_id, created_at DESC);

ALTER TABLE impact_attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE impact_attestations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_impact_attestations ON impact_attestations;
CREATE POLICY tenant_isolation_impact_attestations ON impact_attestations
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 公開驗證：已完成證明的唯讀可見（與 lessons_public_read 同模式，疊加而非取代租戶隔離）
DROP POLICY IF EXISTS impact_attestations_public_read ON impact_attestations;
CREATE POLICY impact_attestations_public_read ON impact_attestations
  FOR SELECT
  USING (status = 'ready');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON impact_attestations TO comclass_app';
  END IF;
END $$;
