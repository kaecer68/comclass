CREATE TABLE IF NOT EXISTS session_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  org_id uuid NOT NULL,
  name text NOT NULL,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS session_groups_session_name_uq
  ON session_groups (session_id, name);
CREATE INDEX IF NOT EXISTS session_groups_org_idx ON session_groups (org_id);

ALTER TABLE session_participants
  ADD COLUMN IF NOT EXISTS group_id uuid;
CREATE INDEX IF NOT EXISTS session_participants_group_idx
  ON session_participants (session_id, group_id);

ALTER TABLE whiteboard_documents
  ADD COLUMN IF NOT EXISTS block_id text;
ALTER TABLE whiteboard_documents
  ADD COLUMN IF NOT EXISTS scope text;
ALTER TABLE whiteboard_documents
  ADD COLUMN IF NOT EXISTS scope_id text;

UPDATE whiteboard_documents AS wd
SET
  block_id = COALESCE(NULLIF(wd.block_id, ''), s.active_block_id, 'legacy'),
  scope = COALESCE(NULLIF(wd.scope, ''), 'class'),
  scope_id = COALESCE(wd.scope_id, '')
FROM sessions AS s
WHERE s.id = wd.session_id;

UPDATE whiteboard_documents
SET
  block_id = COALESCE(NULLIF(block_id, ''), 'legacy'),
  scope = COALESCE(NULLIF(scope, ''), 'class'),
  scope_id = COALESCE(scope_id, '')
WHERE block_id IS NULL OR block_id = '' OR scope IS NULL OR scope = '' OR scope_id IS NULL;

ALTER TABLE whiteboard_documents
  ALTER COLUMN block_id SET NOT NULL,
  ALTER COLUMN scope SET NOT NULL,
  ALTER COLUMN scope_id SET NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'whiteboard_documents_pkey'
      AND conrelid = 'whiteboard_documents'::regclass
  ) THEN
    ALTER TABLE whiteboard_documents DROP CONSTRAINT whiteboard_documents_pkey;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'whiteboard_documents_document_uq'
      AND conrelid = 'whiteboard_documents'::regclass
  ) THEN
    ALTER TABLE whiteboard_documents
      ADD CONSTRAINT whiteboard_documents_document_uq
      PRIMARY KEY (session_id, block_id, scope, scope_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'whiteboard_documents_scope_check'
      AND conrelid = 'whiteboard_documents'::regclass
  ) THEN
    ALTER TABLE whiteboard_documents
      ADD CONSTRAINT whiteboard_documents_scope_check
      CHECK (scope IN ('class', 'group', 'individual'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS whiteboard_documents_lookup_idx
  ON whiteboard_documents (org_id, session_id, block_id);

CREATE TABLE IF NOT EXISTS media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  session_id uuid,
  uploader_participant_id uuid,
  original_key text NOT NULL,
  s3_key text,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  exif_stripped boolean NOT NULL DEFAULT false,
  coarse_gps_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_assets_org_idx ON media_assets (org_id);
CREATE INDEX IF NOT EXISTS media_assets_session_idx ON media_assets (session_id);
CREATE INDEX IF NOT EXISTS media_assets_status_idx ON media_assets (status);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['session_groups', 'media_assets']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%s ON %I', table_name, table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%s ON %I USING (org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid) WITH CHECK (org_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      table_name,
      table_name
    );
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON session_groups TO comclass_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON media_assets TO comclass_app;
  END IF;
END
$$;
