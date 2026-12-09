-- M5-A：108 課綱 RAG 語料庫 + 公開教案讀取政策
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS curriculum_standards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  subject text NOT NULL,
  stage text NOT NULL,
  domain text,
  text text NOT NULL,
  embedding vector(1024),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS curriculum_standards_subject_idx
  ON curriculum_standards (subject, stage);
CREATE INDEX IF NOT EXISTS curriculum_standards_text_trgm_idx
  ON curriculum_standards USING gin (text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS curriculum_standards_embedding_idx
  ON curriculum_standards USING hnsw (embedding vector_cosine_ops);

-- 公開教案：跨機構唯讀（保留 FORCE RLS，僅新增 permissive SELECT）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'lessons' AND policyname = 'lessons_public_read'
  ) THEN
    CREATE POLICY lessons_public_read ON lessons FOR SELECT USING (visibility = 'public');
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT ON curriculum_standards TO comclass_app;
  END IF;
END
$$;
