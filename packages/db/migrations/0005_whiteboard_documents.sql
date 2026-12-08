CREATE TABLE IF NOT EXISTS whiteboard_documents (
  org_id uuid NOT NULL REFERENCES organizations(id),
  session_id uuid PRIMARY KEY,
  state_base64 text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whiteboard_documents_org_idx ON whiteboard_documents (org_id);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['whiteboard_documents']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON whiteboard_documents TO comclass_app;
  END IF;
END
$$;
