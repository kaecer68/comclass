-- M7.8 R3＋M8.2：學習交流社群、週課表擴充、個人課表外觀偏好

-- ---------- R3：週課表欄位擴充 ----------
ALTER TABLE course_schedules
  ADD COLUMN IF NOT EXISTS session_type text NOT NULL DEFAULT 'general'
    CHECK (session_type IN ('general', 'online', 'class_link', 'other')),
  ADD COLUMN IF NOT EXISTS session_type_label text;

CREATE TABLE IF NOT EXISTS user_course_visual_prefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  color_key text NOT NULL DEFAULT 'emerald'
    CHECK (color_key IN ('emerald', 'sky', 'amber', 'rose', 'violet', 'slate')),
  memo_label text CHECK (memo_label IS NULL OR char_length(memo_label) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_course_visual_prefs_user_course_uq
  ON user_course_visual_prefs (user_id, course_id);
CREATE INDEX IF NOT EXISTS user_course_visual_prefs_org_user_idx
  ON user_course_visual_prefs (org_id, user_id);

ALTER TABLE user_course_visual_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_course_visual_prefs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_user_course_visual_prefs ON user_course_visual_prefs;
CREATE POLICY tenant_isolation_user_course_visual_prefs ON user_course_visual_prefs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：社群群組 ----------
CREATE TABLE IF NOT EXISTS community_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE CASCADE,
  session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'course' CHECK (kind IN ('course', 'class', 'custom')),
  name text NOT NULL,
  mode text NOT NULL DEFAULT 'discussion' CHECK (mode IN ('discussion', 'announcement')),
  auto_close_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS community_groups_course_uq
  ON community_groups (org_id, course_id) WHERE course_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS community_groups_org_session_idx
  ON community_groups (org_id, session_id);
CREATE INDEX IF NOT EXISTS community_groups_org_updated_idx
  ON community_groups (org_id, updated_at DESC);

ALTER TABLE community_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_groups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_groups ON community_groups;
CREATE POLICY tenant_isolation_community_groups ON community_groups
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：群組成員 ----------
CREATE TABLE IF NOT EXISTS community_group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES community_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role text NOT NULL CHECK (member_role IN ('teacher', 'student')),
  last_read_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_group_members_org_user_idx
  ON community_group_members (org_id, user_id);
CREATE INDEX IF NOT EXISTS community_group_members_group_role_idx
  ON community_group_members (group_id, member_role);

ALTER TABLE community_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_group_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_group_members ON community_group_members;
CREATE POLICY tenant_isolation_community_group_members ON community_group_members
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：訊息 ----------
CREATE TABLE IF NOT EXISTS community_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES community_groups(id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'announcement', 'system')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  client_mutation_id text,
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS community_messages_idempotency_uq
  ON community_messages (group_id, sender_user_id, client_mutation_id)
  WHERE client_mutation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS community_messages_group_time_idx
  ON community_messages (group_id, created_at DESC);

ALTER TABLE community_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_messages ON community_messages;
CREATE POLICY tenant_isolation_community_messages ON community_messages
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：附件／語音 ----------
CREATE TABLE IF NOT EXISTS community_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES community_groups(id) ON DELETE CASCADE,
  message_id uuid REFERENCES community_messages(id) ON DELETE SET NULL,
  uploader_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('file', 'voice')),
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0,
  duration_ms integer,
  original_key text NOT NULL,
  s3_key text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'scanning', 'ready', 'failed', 'quarantined', 'deleted')),
  scan_result text,
  exif_stripped boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);

CREATE INDEX IF NOT EXISTS community_attachments_group_time_idx
  ON community_attachments (group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS community_attachments_group_status_idx
  ON community_attachments (group_id, status);
CREATE INDEX IF NOT EXISTS community_attachments_expires_idx
  ON community_attachments (expires_at) WHERE expires_at IS NOT NULL;

ALTER TABLE community_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_attachments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_attachments ON community_attachments;
CREATE POLICY tenant_isolation_community_attachments ON community_attachments
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：置頂 ----------
CREATE TABLE IF NOT EXISTS community_pins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES community_groups(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('message', 'attachment')),
  target_message_id uuid REFERENCES community_messages(id) ON DELETE CASCADE,
  target_attachment_id uuid REFERENCES community_attachments(id) ON DELETE CASCADE,
  pinned_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pinned_by_role text NOT NULL CHECK (pinned_by_role IN ('teacher', 'student')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (target_type = 'message' AND target_message_id IS NOT NULL AND target_attachment_id IS NULL)
    OR (target_type = 'attachment' AND target_attachment_id IS NOT NULL AND target_message_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS community_pins_group_message_uq
  ON community_pins (group_id, target_message_id) WHERE target_message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS community_pins_group_attachment_uq
  ON community_pins (group_id, target_attachment_id) WHERE target_attachment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS community_pins_group_idx
  ON community_pins (group_id, created_at DESC);

CREATE OR REPLACE FUNCTION enforce_community_student_pin_limit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  pin_count integer;
BEGIN
  IF NEW.pinned_by_role = 'student' THEN
    SELECT count(*) INTO pin_count
      FROM community_pins
      WHERE group_id = NEW.group_id
        AND pinned_by_user_id = NEW.pinned_by_user_id
        AND pinned_by_role = 'student';
    IF pin_count >= 2 THEN
      RAISE EXCEPTION '學生在單一群組最多只能置頂 2 則留言';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS community_pins_student_limit_insert ON community_pins;
CREATE TRIGGER community_pins_student_limit_insert
  BEFORE INSERT ON community_pins
  FOR EACH ROW EXECUTE FUNCTION enforce_community_student_pin_limit();

ALTER TABLE community_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_pins FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_pins ON community_pins;
CREATE POLICY tenant_isolation_community_pins ON community_pins
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- M8.2：個人群組偏好 ----------
CREATE TABLE IF NOT EXISTS community_group_user_prefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES community_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  sticky_note_text text CHECK (sticky_note_text IS NULL OR char_length(sticky_note_text) <= 60),
  sticky_note_color text CHECK (
    sticky_note_color IS NULL OR sticky_note_color IN ('emerald', 'sky', 'amber', 'rose', 'violet', 'slate')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_group_user_prefs_org_user_idx
  ON community_group_user_prefs (org_id, user_id, sort_order);

ALTER TABLE community_group_user_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_group_user_prefs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_community_group_user_prefs ON community_group_user_prefs;
CREATE POLICY tenant_isolation_community_group_user_prefs ON community_group_user_prefs
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- ---------- 授權 ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON user_course_visual_prefs,
         community_groups,
         community_group_members,
         community_messages,
         community_attachments,
         community_pins,
         community_group_user_prefs
      TO comclass_app;
  END IF;
END
$$;
