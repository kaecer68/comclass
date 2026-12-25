-- M7A：遠距參與——名冊邀請、等候室、出席區間、發言權

-- 一次性遠距邀請：DB 只存 sha256(raw token)，原始 token 只在建立回應出現一次
CREATE TABLE IF NOT EXISTS session_remote_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'used', 'revoked')),
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

CREATE INDEX IF NOT EXISTS session_remote_invites_session_user_idx
  ON session_remote_invites (session_id, user_id, status);

ALTER TABLE session_remote_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_remote_invites FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_remote_invites ON session_remote_invites;
CREATE POLICY tenant_isolation_session_remote_invites ON session_remote_invites
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 等候室：invite_id 唯一，確保同一邀請只建立一筆等候
CREATE TABLE IF NOT EXISTS session_waiting_room (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  invite_id uuid NOT NULL UNIQUE REFERENCES session_remote_invites(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'admitted', 'rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS session_waiting_room_session_status_idx
  ON session_waiting_room (session_id, status);

ALTER TABLE session_waiting_room ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_waiting_room FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_waiting_room ON session_waiting_room;
CREATE POLICY tenant_isolation_session_waiting_room ON session_waiting_room
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 出席彙總：每位學生每堂課一筆
CREATE TABLE IF NOT EXISTS session_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('present', 'remote', 'absent', 'excused')),
  reason text,
  first_joined_at timestamptz,
  last_left_at timestamptz,
  minutes integer NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'teacher')),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'approved')),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS session_attendance_session_user_uq
  ON session_attendance (session_id, user_id);

ALTER TABLE session_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_attendance FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_attendance ON session_attendance;
CREATE POLICY tenant_isolation_session_attendance ON session_attendance
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 出席區間：left_at 為 NULL 表示仍在線
CREATE TABLE IF NOT EXISTS session_attendance_intervals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'teacher'))
);

CREATE INDEX IF NOT EXISTS session_attendance_intervals_session_user_idx
  ON session_attendance_intervals (session_id, user_id, joined_at);

ALTER TABLE session_attendance_intervals ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_attendance_intervals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_session_attendance_intervals ON session_attendance_intervals;
CREATE POLICY tenant_isolation_session_attendance_intervals ON session_attendance_intervals
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 參與者發言權欄位（舊資料相容）
ALTER TABLE session_participants
  ADD COLUMN IF NOT EXISTS speaking_allowed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS speaking_requested boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_remote_invites TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_waiting_room TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_attendance TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON session_attendance_intervals TO comclass_app';
  END IF;
END $$;
