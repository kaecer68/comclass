-- M5-C：舊教案匯入工作（草案 → 教師確認套用）
CREATE TABLE IF NOT EXISTS lesson_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  status text NOT NULL DEFAULT 'uploading'
    CHECK (status IN ('uploading', 'queued', 'processing', 'draft', 'failed', 'applied')),
  error text,
  page_count integer,
  draft jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_import_jobs_org_idx
  ON lesson_import_jobs (org_id, created_at DESC);

ALTER TABLE lesson_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_import_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_lesson_import_jobs ON lesson_import_jobs;
CREATE POLICY tenant_isolation_lesson_import_jobs ON lesson_import_jobs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON lesson_import_jobs TO comclass_app;
  END IF;
END $$;
