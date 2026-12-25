-- M8.5-B：108 課綱自主學習計畫追蹤、個人錯題本與學習自我評測

CREATE TABLE IF NOT EXISTS self_directed_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  advisor_teacher_id uuid REFERENCES users(id) ON DELETE SET NULL,
  academic_term text NOT NULL,
  category text NOT NULL CHECK (category IN ('coding', 'language', 'science', 'humanities', 'other')),
  title text NOT NULL,
  motivation text NOT NULL DEFAULT '',
  target_hours numeric(5, 1) NOT NULL DEFAULT 18.0,
  milestones jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'active', 'completed', 'archived')),
  approved_at timestamptz,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_directed_plans_org_student_idx
  ON self_directed_plans (org_id, student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS self_directed_plans_org_advisor_idx
  ON self_directed_plans (org_id, advisor_teacher_id, status);
CREATE INDEX IF NOT EXISTS self_directed_plans_org_status_idx
  ON self_directed_plans (org_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS self_directed_plan_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES self_directed_plans(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision_type text NOT NULL CHECK (revision_type IN ('student_revision', 'teacher_feedback', 'approval')),
  reason text NOT NULL,
  snapshot_before jsonb,
  snapshot_after jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_directed_plan_revisions_org_plan_idx
  ON self_directed_plan_revisions (org_id, plan_id, created_at DESC);

CREATE TABLE IF NOT EXISTS self_directed_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES self_directed_plans(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_no integer NOT NULL CHECK (week_no BETWEEN 1 AND 36),
  hours_spent numeric(4, 1) NOT NULL CHECK (hours_spent > 0 AND hours_spent <= 12),
  mood_status text NOT NULL DEFAULT 'smooth' CHECK (mood_status IN ('smooth', 'stuck', 'adjust')),
  summary text NOT NULL,
  original_key text,
  s3_key text,
  mime_type text,
  file_size_bytes bigint,
  content_sha256 text,
  scan_status text NOT NULL DEFAULT 'none'
    CHECK (scan_status IN ('none', 'pending', 'scanning', 'ready', 'failed', 'quarantined', 'deleted')),
  exif_stripped boolean NOT NULL DEFAULT false,
  scanned_at timestamptz,
  teacher_acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_directed_logs_org_plan_week_idx
  ON self_directed_logs (org_id, plan_id, week_no DESC);
CREATE INDEX IF NOT EXISTS self_directed_logs_org_student_idx
  ON self_directed_logs (org_id, student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS self_directed_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES self_directed_plans(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reflection text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  s3_key text,
  file_size_bytes bigint,
  within_4mb_limit boolean,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS self_directed_exports_org_plan_idx
  ON self_directed_exports (org_id, plan_id, created_at DESC);

CREATE TABLE IF NOT EXISTS error_notebook_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  source_type text NOT NULL DEFAULT 'photo' CHECK (source_type IN ('photo', 'self_assessment')),
  source_question_id uuid,
  subject text NOT NULL,
  unit_name text NOT NULL,
  title text NOT NULL,
  question_text text NOT NULL DEFAULT '',
  causes jsonb NOT NULL DEFAULT '[]'::jsonb,
  solution_note text NOT NULL DEFAULT '',
  mastered_count integer NOT NULL DEFAULT 0,
  last_reviewed_at timestamptz,
  next_review_at timestamptz,
  original_key text,
  s3_key text,
  mime_type text,
  file_size_bytes bigint,
  content_sha256 text,
  scan_status text NOT NULL DEFAULT 'none'
    CHECK (scan_status IN ('none', 'pending', 'scanning', 'ready', 'failed', 'quarantined', 'deleted')),
  exif_stripped boolean NOT NULL DEFAULT false,
  scanned_at timestamptz,
  rotation_deg integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0, 90, 180, 270)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_notebook_entries_org_student_subject_idx
  ON error_notebook_entries (org_id, student_id, subject, unit_name);
CREATE INDEX IF NOT EXISTS error_notebook_entries_org_student_next_review_idx
  ON error_notebook_entries (org_id, student_id, next_review_at);

CREATE TABLE IF NOT EXISTS error_review_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entry_id uuid NOT NULL REFERENCES error_notebook_entries(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('mastered', 'needs_practice')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_review_logs_org_entry_idx
  ON error_review_logs (org_id, entry_id, created_at DESC);

CREATE TABLE IF NOT EXISTS self_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject text NOT NULL,
  unit_name text NOT NULL,
  title text NOT NULL,
  phase text NOT NULL DEFAULT 'post' CHECK (phase IN ('pre', 'post', 'practice')),
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_assessments_org_course_idx
  ON self_assessments (org_id, course_id, created_at DESC);

CREATE TABLE IF NOT EXISTS self_assessment_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES self_assessments(id) ON DELETE CASCADE,
  order_index integer NOT NULL,
  concept_tag text NOT NULL,
  stem text NOT NULL,
  options jsonb NOT NULL,
  correct_index integer NOT NULL,
  explanation text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS self_assessment_questions_org_assessment_idx
  ON self_assessment_questions (org_id, assessment_id, order_index);

CREATE TABLE IF NOT EXISTS self_assessment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES self_assessments(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  correct_count integer NOT NULL,
  total_count integer NOT NULL,
  wrong_question_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_assessment_attempts_org_assessment_student_idx
  ON self_assessment_attempts (org_id, assessment_id, student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS error_notebook_print_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject text,
  unit_name text,
  entry_ids jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  s3_key text,
  file_size_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS error_notebook_print_exports_org_student_idx
  ON error_notebook_print_exports (org_id, student_id, created_at DESC);

ALTER TABLE self_directed_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_directed_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_directed_plans ON self_directed_plans;
CREATE POLICY tenant_isolation_self_directed_plans ON self_directed_plans
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_directed_plan_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_directed_plan_revisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_directed_plan_revisions ON self_directed_plan_revisions;
CREATE POLICY tenant_isolation_self_directed_plan_revisions ON self_directed_plan_revisions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_directed_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_directed_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_directed_logs ON self_directed_logs;
CREATE POLICY tenant_isolation_self_directed_logs ON self_directed_logs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_directed_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_directed_exports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_directed_exports ON self_directed_exports;
CREATE POLICY tenant_isolation_self_directed_exports ON self_directed_exports
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE error_notebook_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE error_notebook_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_error_notebook_entries ON error_notebook_entries;
CREATE POLICY tenant_isolation_error_notebook_entries ON error_notebook_entries
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE error_review_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE error_review_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_error_review_logs ON error_review_logs;
CREATE POLICY tenant_isolation_error_review_logs ON error_review_logs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_assessments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_assessments ON self_assessments;
CREATE POLICY tenant_isolation_self_assessments ON self_assessments
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_assessment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_assessment_questions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_assessment_questions ON self_assessment_questions;
CREATE POLICY tenant_isolation_self_assessment_questions ON self_assessment_questions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE self_assessment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE self_assessment_attempts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_self_assessment_attempts ON self_assessment_attempts;
CREATE POLICY tenant_isolation_self_assessment_attempts ON self_assessment_attempts
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE error_notebook_print_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE error_notebook_print_exports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_error_notebook_print_exports ON error_notebook_print_exports;
CREATE POLICY tenant_isolation_error_notebook_print_exports ON error_notebook_print_exports
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      self_directed_plans, self_directed_plan_revisions, self_directed_logs, self_directed_exports,
      error_notebook_entries, error_review_logs, self_assessments, self_assessment_questions,
      self_assessment_attempts, error_notebook_print_exports
    TO comclass_app;
  END IF;
END $$;
