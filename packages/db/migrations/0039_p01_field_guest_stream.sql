-- P0-1：實景外拍即時直播節點（Field-Trip Guest Stream）
-- 候診審核制：外景訪客預設 waiting_preview，僅主講教師可見；明確核准後才進入 approved_on_stage。

CREATE TABLE IF NOT EXISTS field_guest_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  code varchar(6) NOT NULL,
  token_hash text NOT NULL,
  created_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS field_guest_invites_code_uq
  ON field_guest_invites (code);
CREATE UNIQUE INDEX IF NOT EXISTS field_guest_invites_token_hash_uq
  ON field_guest_invites (token_hash);
CREATE INDEX IF NOT EXISTS field_guest_invites_org_session_idx
  ON field_guest_invites (org_id, session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS field_guest_streams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  invite_id uuid NOT NULL REFERENCES field_guest_invites(id) ON DELETE CASCADE,
  guest_label text NOT NULL,
  livekit_identity text NOT NULL,
  status text NOT NULL DEFAULT 'waiting_preview'
    CHECK (status IN ('waiting_preview', 'approved_on_stage', 'disconnected')),
  approved_by uuid,
  approved_at timestamptz,
  disconnected_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS field_guest_streams_org_session_idx
  ON field_guest_streams (org_id, session_id, created_at);
CREATE INDEX IF NOT EXISTS field_guest_streams_session_status_idx
  ON field_guest_streams (session_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS field_guest_streams_livekit_identity_uq
  ON field_guest_streams (livekit_identity);

ALTER TABLE field_guest_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_guest_invites FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_field_guest_invites ON field_guest_invites;
CREATE POLICY tenant_isolation_field_guest_invites ON field_guest_invites
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

ALTER TABLE field_guest_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_guest_streams FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_field_guest_streams ON field_guest_streams;
CREATE POLICY tenant_isolation_field_guest_streams ON field_guest_streams
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

-- 公開入房查核：只回傳必要欄位，避免跨租戶洩漏。
CREATE OR REPLACE FUNCTION lookup_field_guest_invite(p_code text, p_token_hash text)
RETURNS TABLE (
  invite_id uuid,
  org_id uuid,
  session_id uuid,
  code varchar(6),
  expires_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT i.id, i.org_id, i.session_id, i.code, i.expires_at, i.revoked_at
  FROM field_guest_invites i
  WHERE (p_code IS NOT NULL AND i.code = p_code)
     OR (p_token_hash IS NOT NULL AND i.token_hash = p_token_hash)
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION lookup_field_guest_invite(text, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON field_guest_invites, field_guest_streams
      TO comclass_app;
    GRANT EXECUTE ON FUNCTION lookup_field_guest_invite(text, text) TO comclass_app;
  END IF;
END
$$;
