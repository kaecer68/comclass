-- M8.5-A：非同步作業、4 級制評分規準、雙盲同儕互評與平時成績冊

CREATE TABLE IF NOT EXISTS rubric_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'school', 'public')),
  criteria jsonb NOT NULL DEFAULT '[]'::jsonb,
  usage_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rubric_templates_org_owner_idx ON rubric_templates (org_id, owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS rubric_templates_org_visibility_idx ON rubric_templates (org_id, visibility);

CREATE TABLE IF NOT EXISTS assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES lessons(id) ON DELETE SET NULL,
  title text NOT NULL,
  unit_name text,
  description text NOT NULL DEFAULT '',
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  competency_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  submission_mode text NOT NULL DEFAULT 'individual' CHECK (submission_mode IN ('individual', 'group')),
  grading_mode text NOT NULL DEFAULT 'four_level' CHECK (grading_mode IN ('none', 'points', 'four_level')),
  max_score numeric(6,2) NOT NULL DEFAULT 30,
  rubric_snapshot jsonb,
  show_rubric_to_students boolean NOT NULL DEFAULT true,
  peer_review_enabled boolean NOT NULL DEFAULT false,
  peer_review_count integer NOT NULL DEFAULT 2 CHECK (peer_review_count BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assignments_org_teacher_idx ON assignments (org_id, teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assignment_distributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL,
  allow_late boolean NOT NULL DEFAULT true,
  grades_published_at timestamptz,
  peer_review_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, course_id)
);
CREATE INDEX IF NOT EXISTS assignment_distributions_org_course_due_idx
  ON assignment_distributions (org_id, course_id, due_at DESC);

CREATE TABLE IF NOT EXISTS assignment_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  distribution_id uuid NOT NULL REFERENCES assignment_distributions(id) ON DELETE CASCADE,
  group_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (distribution_id, group_name)
);
CREATE INDEX IF NOT EXISTS assignment_groups_org_dist_idx ON assignment_groups (org_id, distribution_id);

CREATE TABLE IF NOT EXISTS assignment_group_members (
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES assignment_groups(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_representative boolean NOT NULL DEFAULT false,
  PRIMARY KEY (group_id, student_id)
);
CREATE INDEX IF NOT EXISTS assignment_group_members_org_student_idx
  ON assignment_group_members (org_id, student_id);

CREATE TABLE IF NOT EXISTS submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  distribution_id uuid NOT NULL REFERENCES assignment_distributions(id) ON DELETE CASCADE,
  student_id uuid REFERENCES users(id) ON DELETE CASCADE,
  group_id uuid REFERENCES assignment_groups(id) ON DELETE CASCADE,
  current_version_no integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'returned')),
  return_reason text,
  returned_at timestamptz,
  is_late boolean NOT NULL DEFAULT false,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_submission_owner CHECK (
    (student_id IS NOT NULL AND group_id IS NULL) OR
    (student_id IS NULL AND group_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_submissions_individual
  ON submissions (distribution_id, student_id) WHERE student_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_submissions_group
  ON submissions (distribution_id, group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS submissions_org_dist_status_idx
  ON submissions (org_id, distribution_id, status);

CREATE TABLE IF NOT EXISTS submission_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  version_no integer NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL,
  original_key text,
  s3_key text,
  content_sha256 text,
  scan_status text NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'scanning', 'ready', 'failed', 'quarantined', 'deleted')),
  scan_result text,
  scanned_at timestamptz,
  exif_stripped boolean NOT NULL DEFAULT false,
  preview_text text,
  student_note text,
  rotation_deg integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0, 90, 180, 270)),
  annotations jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (submission_id, version_no)
);
CREATE INDEX IF NOT EXISTS submission_versions_org_submission_idx
  ON submission_versions (org_id, submission_id, version_no DESC);

CREATE TABLE IF NOT EXISTS grade_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  distribution_id uuid NOT NULL REFERENCES assignment_distributions(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_id uuid REFERENCES submissions(id) ON DELETE SET NULL,
  rubric_selections jsonb NOT NULL DEFAULT '{}'::jsonb,
  base_score numeric(6,2),
  individual_adjustment numeric(6,2) NOT NULL DEFAULT 0,
  final_score numeric(6,2),
  teacher_comment text NOT NULL DEFAULT '',
  ai_pregrade_draft jsonb,
  grading_status text NOT NULL DEFAULT 'ungraded'
    CHECK (grading_status IN ('ungraded', 'draft', 'published')),
  graded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  graded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (distribution_id, student_id)
);
CREATE INDEX IF NOT EXISTS grade_entries_org_dist_status_idx
  ON grade_entries (org_id, distribution_id, grading_status);

CREATE TABLE IF NOT EXISTS grade_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  grade_entry_id uuid NOT NULL REFERENCES grade_entries(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  before_score numeric(6,2),
  after_score numeric(6,2),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS grade_audit_logs_org_entry_idx
  ON grade_audit_logs (org_id, grade_entry_id, created_at DESC);

CREATE TABLE IF NOT EXISTS peer_review_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  distribution_id uuid NOT NULL REFERENCES assignment_distributions(id) ON DELETE CASCADE,
  reviewer_student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  blind_label text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reviewer_student_id, target_submission_id)
);
CREATE INDEX IF NOT EXISTS peer_review_assignments_org_dist_idx
  ON peer_review_assignments (org_id, distribution_id);

CREATE TABLE IF NOT EXISTS peer_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  peer_review_assignment_id uuid NOT NULL UNIQUE REFERENCES peer_review_assignments(id) ON DELETE CASCADE,
  rubric_selections jsonb NOT NULL DEFAULT '{}'::jsonb,
  comment text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  is_outlier_flagged boolean NOT NULL DEFAULT false,
  is_excluded boolean NOT NULL DEFAULT false,
  excluded_reason text,
  excluded_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS peer_reviews_org_idx ON peer_reviews (org_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS assignment_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  distribution_id uuid NOT NULL REFERENCES assignment_distributions(id) ON DELETE CASCADE,
  sent_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_student_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assignment_reminders_org_dist_time_idx
  ON assignment_reminders (org_id, distribution_id, created_at DESC);

-- 12 張表全數 ENABLE / FORCE RLS 與 tenant_isolation policy
ALTER TABLE rubric_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE rubric_templates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_rubric_templates ON rubric_templates;
CREATE POLICY tenant_isolation_rubric_templates ON rubric_templates
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_assignments ON assignments;
CREATE POLICY tenant_isolation_assignments ON assignments
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE assignment_distributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_distributions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_assignment_distributions ON assignment_distributions;
CREATE POLICY tenant_isolation_assignment_distributions ON assignment_distributions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE assignment_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_groups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_assignment_groups ON assignment_groups;
CREATE POLICY tenant_isolation_assignment_groups ON assignment_groups
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE assignment_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_group_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_assignment_group_members ON assignment_group_members;
CREATE POLICY tenant_isolation_assignment_group_members ON assignment_group_members
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_submissions ON submissions;
CREATE POLICY tenant_isolation_submissions ON submissions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE submission_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_submission_versions ON submission_versions;
CREATE POLICY tenant_isolation_submission_versions ON submission_versions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE grade_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE grade_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_grade_entries ON grade_entries;
CREATE POLICY tenant_isolation_grade_entries ON grade_entries
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE grade_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE grade_audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_grade_audit_logs ON grade_audit_logs;
CREATE POLICY tenant_isolation_grade_audit_logs ON grade_audit_logs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE peer_review_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE peer_review_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_peer_review_assignments ON peer_review_assignments;
CREATE POLICY tenant_isolation_peer_review_assignments ON peer_review_assignments
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE peer_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE peer_reviews FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_peer_reviews ON peer_reviews;
CREATE POLICY tenant_isolation_peer_reviews ON peer_reviews
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
ALTER TABLE assignment_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_reminders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_assignment_reminders ON assignment_reminders;
CREATE POLICY tenant_isolation_assignment_reminders ON assignment_reminders
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      rubric_templates, assignments, assignment_distributions,
      assignment_groups, assignment_group_members,
      submissions, submission_versions,
      grade_entries, grade_audit_logs,
      peer_review_assignments, peer_reviews, assignment_reminders
    TO comclass_app;
  END IF;
END $$;
