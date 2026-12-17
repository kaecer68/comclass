-- Hub-Free Learn Hub independent database schema (14 tables)
-- ADR-020: this database is isolated from the school `comclass` database.

CREATE TABLE IF NOT EXISTS hub_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  avatar_url text,
  role text NOT NULL DEFAULT 'creator' CHECK (role IN ('creator','learner','moderator','admin')),
  linked_school_org_hash text,
  county_code text,
  school_tier text,
  bio text,
  plc_badge text,
  infringement_strikes integer NOT NULL DEFAULT 0 CHECK (infringement_strikes >= 0),
  publishing_suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_users_role_idx ON hub_users (role);
CREATE INDEX IF NOT EXISTS hub_users_county_idx ON hub_users (county_code);

CREATE TABLE IF NOT EXISTS hub_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  resource_type text NOT NULL CHECK (resource_type IN ('lesson_pack','interactive_video','embedded_deck','public_vod','live_showcase')),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  grade_band text NOT NULL DEFAULT '',
  duration_bucket text NOT NULL DEFAULT '',
  hardware_tier text NOT NULL DEFAULT 'projector_only' CHECK (hardware_tier IN ('projector_only','student_tablets','self_paced')),
  trust_tier text NOT NULL DEFAULT 'ai_draft' CHECK (trust_tier IN ('ai_draft','classroom_tested','peer_verified')),
  ai_provenance text NOT NULL DEFAULT 'human' CHECK (ai_provenance IN ('human','ai_assisted','notebooklm_derived')),
  license_type text NOT NULL CHECK (license_type IN ('cc_by','cc_by_sa','cc_by_nc_sa','cc0','external_embed_only','all_rights_reserved')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  commerce_eligible boolean NOT NULL DEFAULT false,
  latest_version_id uuid,
  forked_from_version_id uuid,
  fork_lineage_depth integer NOT NULL DEFAULT 0,
  adopted_schools_count integer NOT NULL DEFAULT 0,
  adopted_counties_count integer NOT NULL DEFAULT 0,
  fork_count integer NOT NULL DEFAULT 0,
  bookmark_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','takedown_pending','takedown','archived')),
  search_tsv tsvector,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hub_resources_commerce_license_check CHECK (
    NOT (license_type IN ('cc_by_nc_sa','external_embed_only') AND commerce_eligible)
  )
);
CREATE INDEX IF NOT EXISTS hub_resources_author_idx ON hub_resources (author_id);
CREATE INDEX IF NOT EXISTS hub_resources_explore_idx ON hub_resources (grade_band, subject, status);
CREATE INDEX IF NOT EXISTS hub_resources_search_tsv_gin_idx ON hub_resources USING gin (search_tsv);

CREATE OR REPLACE FUNCTION hub_resources_update_search_tsv()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.search_tsv := to_tsvector(
    'simple',
    coalesce(NEW.title, '') || ' ' || coalesce(NEW.summary, '') || ' ' ||
    coalesce(NEW.subject, '') || ' ' || coalesce(NEW.grade_band, '') || ' ' ||
    coalesce(NEW.duration_bucket, '') || ' ' || coalesce(NEW.resource_type, '')
  );
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hub_resources_search_tsv_trigger ON hub_resources;
CREATE TRIGGER hub_resources_search_tsv_trigger
BEFORE INSERT OR UPDATE OF title, summary, subject, grade_band, duration_bucket, resource_type
ON hub_resources
FOR EACH ROW EXECUTE FUNCTION hub_resources_update_search_tsv();

CREATE TABLE IF NOT EXISTS hub_content_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  version_num integer NOT NULL CHECK (version_num >= 1),
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  embed_provider text NOT NULL DEFAULT 'none' CHECK (embed_provider IN ('none','youtube','canva','google_slides','phet','openstax','mit_ocw','ntu_ocw','hls_vod')),
  embed_url text,
  link_status text NOT NULL DEFAULT 'healthy' CHECK (link_status IN ('healthy','degraded','broken')),
  link_checked_at timestamptz,
  link_failure_since timestamptz,
  co_authors jsonb NOT NULL DEFAULT '[]'::jsonb,
  plc_name text,
  linked_observation_count integer NOT NULL DEFAULT 0,
  copyright_declaration_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  provenance_signature text,
  published_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','takedown','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resource_id, version_num)
);
CREATE INDEX IF NOT EXISTS hub_content_versions_resource_idx ON hub_content_versions (resource_id, version_num DESC);
CREATE INDEX IF NOT EXISTS hub_content_versions_embed_idx ON hub_content_versions (embed_provider, link_status);

CREATE TABLE IF NOT EXISTS hub_resource_taxonomy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  publisher text NOT NULL CHECK (publisher IN ('kang_hsuan','han_lin','nan_yi','lung_teng','tai_yu','san_min','cross_disciplinary')),
  unit_label text NOT NULL DEFAULT '',
  curriculum_codes text[] NOT NULL DEFAULT '{}',
  verified_by_count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_resource_taxonomy_resource_idx ON hub_resource_taxonomy (resource_id);
CREATE INDEX IF NOT EXISTS hub_resource_taxonomy_publisher_idx ON hub_resource_taxonomy (publisher);

CREATE TABLE IF NOT EXISTS hub_video_checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES hub_content_versions(id) ON DELETE CASCADE,
  trigger_type text NOT NULL CHECK (trigger_type IN ('timestamp_sec','slide_index')),
  trigger_value integer NOT NULL CHECK (trigger_value >= 0),
  prompt_type text NOT NULL CHECK (prompt_type IN ('single_choice','reflection','checkpoint_note')),
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_video_checkpoints_version_idx ON hub_video_checkpoints (version_id, trigger_value);

CREATE TABLE IF NOT EXISTS hub_media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES hub_content_versions(id) ON DELETE CASCADE,
  asset_type text NOT NULL CHECK (asset_type IN ('vod_hls','caption_vtt','audio_overview','mindmap_image')),
  original_key text,
  clean_key text,
  mime_type text,
  size_bytes integer,
  scan_status text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','scanning','ready','quarantined','failed')),
  exif_stripped boolean NOT NULL DEFAULT false,
  student_release_verified boolean NOT NULL DEFAULT false,
  scan_result text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_media_assets_version_idx ON hub_media_assets (version_id, asset_type);
CREATE INDEX IF NOT EXISTS hub_media_assets_status_idx ON hub_media_assets (scan_status);

CREATE TABLE IF NOT EXISTS hub_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','unlisted','public','plc_showcase')),
  plc_name text,
  county_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_collections_owner_idx ON hub_collections (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hub_collection_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES hub_collections(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  curator_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (collection_id, resource_id)
);
CREATE INDEX IF NOT EXISTS hub_collection_items_collection_idx ON hub_collection_items (collection_id, sort_order);

CREATE TABLE IF NOT EXISTS hub_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  tag_label text NOT NULL DEFAULT '',
  tag_color text NOT NULL DEFAULT 'yellow',
  personal_note text NOT NULL DEFAULT '',
  last_seen_version_num integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, resource_id)
);
CREATE INDEX IF NOT EXISTS hub_bookmarks_user_idx ON hub_bookmarks (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hub_learner_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  version_id uuid REFERENCES hub_content_versions(id) ON DELETE SET NULL,
  completed_checkpoints jsonb NOT NULL DEFAULT '[]'::jsonb,
  watched_seconds integer NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
  notes_text text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, resource_id)
);
CREATE INDEX IF NOT EXISTS hub_learner_progress_user_idx ON hub_learner_progress (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS hub_practice_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  ease_score integer NOT NULL CHECK (ease_score BETWEEN 1 AND 5),
  fit_level text NOT NULL CHECK (fit_level IN ('remedial','general','advanced')),
  classroom_note text NOT NULL DEFAULT '',
  verified_adopted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resource_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS hub_practice_reviews_resource_idx ON hub_practice_reviews (resource_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hub_takedown_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  version_id uuid REFERENCES hub_content_versions(id) ON DELETE SET NULL,
  case_type text NOT NULL CHECK (case_type IN ('copyright','privacy_student','child_safety','broken_link')),
  reporter_email text NOT NULL,
  reporter_name text NOT NULL,
  claim_detail text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','taken_down','counter_noticed','restored','dismissed')),
  takedown_at timestamptz,
  counter_notice_at timestamptz,
  resolved_at timestamptz,
  audit_trail_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_takedown_cases_resource_idx ON hub_takedown_cases (resource_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hub_takedown_cases_status_idx ON hub_takedown_cases (status);

CREATE TABLE IF NOT EXISTS hub_contributor_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES hub_users(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  reason text NOT NULL CHECK (reason IN ('publish_verified','checkpoint_remix','ai_import_redeem')),
  reference_resource_id uuid REFERENCES hub_resources(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_contributor_credits_user_idx ON hub_contributor_credits (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hub_partner_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_type text NOT NULL CHECK (partner_type IN ('county_node','plc_showcase','creator_fellow')),
  org_name text NOT NULL,
  county_code text,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  subject_focus text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','active')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hub_partner_applications_status_idx ON hub_partner_applications (status, created_at DESC);


CREATE TABLE IF NOT EXISTS hub_resource_adoptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES hub_resources(id) ON DELETE CASCADE,
  school_org_hash text NOT NULL,
  county_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resource_id, school_org_hash)
);
CREATE INDEX IF NOT EXISTS hub_resource_adoptions_resource_idx
  ON hub_resource_adoptions (resource_id, school_org_hash);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_hub_app') THEN
    GRANT USAGE ON SCHEMA public TO comclass_hub_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO comclass_hub_app;
  END IF;
END $$;
