CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  plan text NOT NULL,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  email text NOT NULL,
  password_hash text,
  display_name text NOT NULL,
  role text NOT NULL,
  oidc_provider text,
  oidc_sub text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_org_email_uq ON users (org_id, email);

CREATE TABLE IF NOT EXISTS lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  author_id uuid NOT NULL,
  title text NOT NULL,
  subject text NOT NULL,
  grade_band text NOT NULL,
  ast_json jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  visibility text NOT NULL,
  content_license text NOT NULL,
  forked_from_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lessons_org_idx ON lessons (org_id);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  lesson_id uuid NOT NULL,
  lesson_snapshot_json jsonb NOT NULL,
  lead_teacher_id uuid NOT NULL,
  status text NOT NULL,
  join_code text NOT NULL,
  pairing_code text NOT NULL,
  pairing_expires_at timestamptz NOT NULL,
  active_block_id text,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_join_code_uq ON sessions (join_code);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_pairing_code_uq ON sessions (pairing_code);
CREATE INDEX IF NOT EXISTS sessions_org_idx ON sessions (org_id);

CREATE TABLE IF NOT EXISTS session_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  org_id uuid NOT NULL,
  user_id uuid,
  display_name text NOT NULL,
  anon_alias text NOT NULL,
  node_role text NOT NULL,
  in_physical_room boolean NOT NULL DEFAULT false,
  is_guest boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_participants_session_idx
  ON session_participants (session_id);

CREATE TABLE IF NOT EXISTS session_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  org_id uuid NOT NULL,
  version integer NOT NULL,
  actor_participant_id uuid,
  verb text NOT NULL,
  object_type text NOT NULL,
  object_id text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS session_events_session_version_uq
  ON session_events (session_id, version);

CREATE TABLE IF NOT EXISTS quiz_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  org_id uuid NOT NULL,
  block_id text NOT NULL,
  participant_id uuid NOT NULL,
  answers_json jsonb NOT NULL,
  client_mutation_id text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS quiz_submissions_mutation_uq
  ON quiz_submissions (client_mutation_id);
CREATE INDEX IF NOT EXISTS quiz_submissions_session_block_idx
  ON quiz_submissions (session_id, block_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  actor_user_id uuid,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_org_idx ON audit_logs (org_id);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users',
    'lessons',
    'sessions',
    'session_participants',
    'session_events',
    'quiz_submissions',
    'audit_logs'
  ]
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
    GRANT USAGE ON SCHEMA public TO comclass_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO comclass_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO comclass_app;
  END IF;
END
$$;
