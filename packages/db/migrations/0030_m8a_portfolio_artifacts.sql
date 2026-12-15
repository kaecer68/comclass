-- M8A：學習歷程草稿、教師硬審核與家長白話報告

CREATE TABLE IF NOT EXISTS ai_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  artifact_type text NOT NULL CHECK (artifact_type IN ('portfolio_draft', 'rubric_assessment', 'parent_report')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'teacher_approved', 'published')),
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  transparency_json jsonb,
  transparency_hidden boolean NOT NULL DEFAULT false,
  generation_mode text NOT NULL DEFAULT 'template_fallback' CHECK (generation_mode IN ('ai', 'template_fallback')),
  model text,
  prompt_version text,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_artifacts_approved_requires_approver CHECK (
    status = 'draft' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT ai_artifacts_published_requires_publisher CHECK (
    status <> 'published' OR (published_by IS NOT NULL AND published_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_artifacts_session_student_type_uq
  ON ai_artifacts (session_id, student_user_id, artifact_type);
CREATE INDEX IF NOT EXISTS ai_artifacts_org_student_idx
  ON ai_artifacts (org_id, student_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_artifacts_session_type_status_idx
  ON ai_artifacts (session_id, artifact_type, status);

-- 硬狀態機（DB 層第二道閘門）：draft -> teacher_approved -> published；published 不可變。
CREATE OR REPLACE FUNCTION enforce_ai_artifacts_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'ai_artifacts 必須由 draft 開始（收到 %）', NEW.status;
    END IF;
    IF NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL
       OR NEW.published_by IS NOT NULL OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'draft 不可預先填入核准或發布欄位';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.org_id <> OLD.org_id
     OR NEW.session_id <> OLD.session_id
     OR NEW.student_user_id <> OLD.student_user_id
     OR NEW.artifact_type <> OLD.artifact_type THEN
    RAISE EXCEPTION 'ai_artifacts 的歸屬欄位不可更新';
  END IF;

  IF OLD.status = 'published' THEN
    IF NEW.status <> 'published'
       OR NEW.content_json IS DISTINCT FROM OLD.content_json
       OR NEW.transparency_json IS DISTINCT FROM OLD.transparency_json
       OR NEW.transparency_hidden IS DISTINCT FROM OLD.transparency_hidden
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'published 的 ai_artifacts 不可變更';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status NOT IN ('draft', 'teacher_approved') THEN
    RAISE EXCEPTION 'draft 僅可轉為 teacher_approved（不可直升 %）', NEW.status;
  END IF;

  IF OLD.status = 'teacher_approved' AND NEW.status NOT IN ('teacher_approved', 'draft', 'published') THEN
    RAISE EXCEPTION 'teacher_approved 僅可轉為 published 或退回 draft（收到 %）', NEW.status;
  END IF;

  IF NEW.status = 'teacher_approved' AND (NEW.approved_by IS NULL OR NEW.approved_at IS NULL) THEN
    RAISE EXCEPTION 'teacher_approved 必須有 approved_by 與 approved_at';
  END IF;

  IF NEW.status = 'published'
     AND (NEW.published_by IS NULL OR NEW.published_at IS NULL
          OR NEW.approved_by IS NULL OR NEW.approved_at IS NULL) THEN
    RAISE EXCEPTION 'published 必須有核准與發布欄位';
  END IF;

  IF OLD.status = 'teacher_approved' AND NEW.status = 'teacher_approved'
     AND NEW.content_json IS DISTINCT FROM OLD.content_json THEN
    RAISE EXCEPTION 'teacher_approved 內容修改必須同時退回 draft 重新核准';
  END IF;

  IF NEW.status = 'draft' THEN
    IF NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL
       OR NEW.published_by IS NOT NULL OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'draft 狀態不可帶核准或發布欄位';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_artifacts_guard_insert ON ai_artifacts;
CREATE TRIGGER ai_artifacts_guard_insert
  BEFORE INSERT ON ai_artifacts
  FOR EACH ROW EXECUTE FUNCTION enforce_ai_artifacts_guard();

DROP TRIGGER IF EXISTS ai_artifacts_guard_update ON ai_artifacts;
CREATE TRIGGER ai_artifacts_guard_update
  BEFORE UPDATE ON ai_artifacts
  FOR EACH ROW EXECUTE FUNCTION enforce_ai_artifacts_guard();

ALTER TABLE ai_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_artifacts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ai_artifacts ON ai_artifacts;
CREATE POLICY tenant_isolation_ai_artifacts ON ai_artifacts
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 家長／學生唯讀視圖：只暴露已發布且具完整核准／發布欄位的列。
CREATE OR REPLACE VIEW ai_artifacts_published WITH (security_invoker = true) AS
  SELECT
    id, org_id, session_id, course_id, student_user_id, artifact_type,
    content_json, transparency_json, transparency_hidden,
    approved_at, published_at
  FROM ai_artifacts
  WHERE status = 'published'
    AND approved_by IS NOT NULL AND approved_at IS NOT NULL
    AND published_by IS NOT NULL AND published_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_artifact_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  artifact_id uuid NOT NULL REFERENCES ai_artifacts(id) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('pdf', 'markdown', 'image_pack', 'moe_summary')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
  s3_key text,
  sha256 text,
  size_bytes bigint NOT NULL DEFAULT 0,
  error text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_artifact_exports_artifact_idx
  ON ai_artifact_exports (artifact_id, created_at DESC);

ALTER TABLE ai_artifact_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_artifact_exports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ai_artifact_exports ON ai_artifact_exports;
CREATE POLICY tenant_isolation_ai_artifact_exports ON ai_artifact_exports
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE ai_audit_events ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES sessions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ai_audit_events_session_user_idx
  ON ai_audit_events (org_id, session_id, user_id, event_type);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE ON ai_artifacts TO comclass_app;
    GRANT SELECT ON ai_artifacts_published TO comclass_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ai_artifact_exports TO comclass_app;
  END IF;
END
$$;
