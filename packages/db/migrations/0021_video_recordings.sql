-- M7B：錄影、字幕、同意、補課與刪除收據

CREATE TABLE IF NOT EXISTS video_recordings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'recording', 'processing', 'ready', 'failed', 'withdrawn', 'deleted')),
  source text NOT NULL DEFAULT 'livekit_egress'
    CHECK (source IN ('livekit_egress', 'upload')),
  egress_id text,
  hls_prefix text,
  playlist_key text,
  thumbnail_key text,
  duration_seconds integer NOT NULL DEFAULT 0,
  size_bytes bigint NOT NULL DEFAULT 0,
  captions_status text NOT NULL DEFAULT 'pending'
    CHECK (captions_status IN ('pending', 'processing', 'ready', 'failed')),
  transcript_key text,
  published_school boolean NOT NULL DEFAULT true,
  contains_student_media boolean NOT NULL DEFAULT true,
  release_granted boolean NOT NULL DEFAULT false,
  retention_days integer NOT NULL DEFAULT 90,
  expires_at timestamptz,
  error text,
  withdrawn_at timestamptz,
  deleted_at timestamptz,
  delete_receipt_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_recordings_session_idx
  ON video_recordings (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS video_recordings_org_status_idx
  ON video_recordings (org_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS video_recordings_egress_uq
  ON video_recordings (egress_id) WHERE egress_id IS NOT NULL;

ALTER TABLE video_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_recordings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_video_recordings ON video_recordings;
CREATE POLICY tenant_isolation_video_recordings ON video_recordings
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS video_captions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  recording_id uuid NOT NULL REFERENCES video_recordings(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'zh-TW',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  vtt_key text,
  transcript_key text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS video_captions_recording_language_uq
  ON video_captions (recording_id, language);

ALTER TABLE video_captions ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_captions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_video_captions ON video_captions;
CREATE POLICY tenant_isolation_video_captions ON video_captions
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS video_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL
    CHECK (purpose IN ('hub_publish', 'audience', 'ai_training')),
  granted boolean NOT NULL,
  notice_version text NOT NULL,
  captured_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_consents_session_user_purpose_idx
  ON video_consents (session_id, user_id, purpose, created_at DESC);

ALTER TABLE video_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_video_consents ON video_consents;
CREATE POLICY tenant_isolation_video_consents ON video_consents
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS video_makeup_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  recording_id uuid NOT NULL REFERENCES video_recordings(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES users(id),
  status text NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'watched', 'completed')),
  required_seconds integer NOT NULL DEFAULT 0,
  watched_seconds integer NOT NULL DEFAULT 0,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS video_makeup_recording_student_uq
  ON video_makeup_assignments (recording_id, student_id);
CREATE INDEX IF NOT EXISTS video_makeup_student_idx
  ON video_makeup_assignments (student_id, status, created_at DESC);

ALTER TABLE video_makeup_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_makeup_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_video_makeup_assignments ON video_makeup_assignments;
CREATE POLICY tenant_isolation_video_makeup_assignments ON video_makeup_assignments
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS video_deletion_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  recording_id uuid NOT NULL REFERENCES video_recordings(id) ON DELETE CASCADE,
  object_key text NOT NULL,
  kind text NOT NULL
    CHECK (kind IN ('source', 'hls', 'caption', 'thumbnail', 'transcript')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'deleted', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS video_deletion_assets_recording_key_uq
  ON video_deletion_assets (recording_id, object_key);

ALTER TABLE video_deletion_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE video_deletion_assets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_video_deletion_assets ON video_deletion_assets;
CREATE POLICY tenant_isolation_video_deletion_assets ON video_deletion_assets
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON video_recordings TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON video_captions TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON video_consents TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON video_makeup_assignments TO comclass_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON video_deletion_assets TO comclass_app';
  END IF;
END $$;

-- Webhook 依 egress_id 跨 org 找錄影；只回傳 id/org_id，不暴露內容。
CREATE OR REPLACE FUNCTION find_video_recording_by_egress(p_egress_id text)
RETURNS TABLE (id uuid, org_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id, org_id FROM video_recordings WHERE egress_id = p_egress_id LIMIT 1;
$$;

REVOKE ALL ON FUNCTION find_video_recording_by_egress(text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION find_video_recording_by_egress(text) TO comclass_app';
  END IF;
END $$;
