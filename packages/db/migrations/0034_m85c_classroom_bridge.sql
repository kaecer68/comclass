-- M8.5-C：統一課堂底座 × 班班相聯（2～6 班同校與跨校翻轉共學）

CREATE TABLE IF NOT EXISTS session_class_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  member_org_id uuid NOT NULL,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  class_label text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('same_school', 'cross_school')),
  role_in_bridge text NOT NULL DEFAULT 'co_class'
    CHECK (role_in_bridge IN ('origin_host', 'co_class')),
  is_current_lead boolean NOT NULL DEFAULT false,
  local_practice_paused boolean NOT NULL DEFAULT false,
  students_locked boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);
CREATE INDEX IF NOT EXISTS session_class_groups_org_session_idx
  ON session_class_groups (org_id, session_id, joined_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bridge_single_lead
  ON session_class_groups (session_id)
  WHERE is_current_lead = true;

CREATE TABLE IF NOT EXISTS session_bridge_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  invite_code varchar(12) NOT NULL UNIQUE,
  allowed_scope text NOT NULL DEFAULT 'both'
    CHECK (allowed_scope IN ('same_school', 'cross_school', 'both')),
  max_classes integer NOT NULL DEFAULT 6 CHECK (max_classes BETWEEN 2 AND 6),
  created_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_bridge_invites_org_session_idx
  ON session_bridge_invites (org_id, session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS session_teacher_whispers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL,
  sender_class_group_id uuid REFERENCES session_class_groups(id) ON DELETE SET NULL,
  sender_label text NOT NULL,
  message text NOT NULL,
  is_quick_alert boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_teacher_whispers_org_session_idx
  ON session_teacher_whispers (org_id, session_id, created_at);

ALTER TABLE session_participants
  ADD COLUMN IF NOT EXISTS class_group_id uuid REFERENCES session_class_groups(id) ON DELETE SET NULL;
ALTER TABLE session_participants
  ADD COLUMN IF NOT EXISTS member_org_id uuid;
CREATE INDEX IF NOT EXISTS session_participants_class_group_idx
  ON session_participants (class_group_id);

ALTER TABLE session_class_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_class_groups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_class_groups ON session_class_groups;
CREATE POLICY tenant_isolation_session_class_groups ON session_class_groups
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE session_bridge_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_bridge_invites FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_bridge_invites ON session_bridge_invites;
CREATE POLICY tenant_isolation_session_bridge_invites ON session_bridge_invites
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE session_teacher_whispers ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_teacher_whispers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_teacher_whispers ON session_teacher_whispers;
CREATE POLICY tenant_isolation_session_teacher_whispers ON session_teacher_whispers
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION session_bridge_invite_lookup(p_code text)
RETURNS TABLE (
  invite_id uuid,
  org_id uuid,
  session_id uuid,
  allowed_scope text,
  max_classes integer,
  expires_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, org_id, session_id, allowed_scope, max_classes, expires_at, revoked_at
  FROM session_bridge_invites
  WHERE invite_code = p_code
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION session_bridge_invite_lookup(text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      session_class_groups, session_bridge_invites, session_teacher_whispers
    TO comclass_app;
    GRANT EXECUTE ON FUNCTION session_bridge_invite_lookup(text) TO comclass_app;
  END IF;
END $$;
