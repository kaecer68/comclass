#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

if [[ "${CONFIRM_RESET:-}" != "comclass-demo" ]]; then
  echo "Refusing to reset demo data. Set CONFIRM_RESET=comclass-demo to continue." >&2
  exit 2
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" <<'SQL'
BEGIN;

TRUNCATE TABLE
  media_assets,
  session_groups,
  whiteboard_documents,
  audit_logs,
  quiz_submissions,
  session_events,
  session_participants,
  sessions,
  lessons,
  users,
  organizations
RESTART IDENTITY CASCADE;

INSERT INTO organizations (id, slug, name, plan, settings_json)
VALUES (
  '0193f100-0000-7000-8000-000000000010',
  'comclass-demo',
  'ComClass Demo 學校',
  'self_hosted',
  '{}'
);

INSERT INTO users (id, org_id, email, password_hash, display_name, role)
VALUES (
  '0193f100-0000-7000-8000-000000000011',
  '0193f100-0000-7000-8000-000000000010',
  'demo@comclass.goluck.uk',
  '1e8edb8d39abc290f806bf8505cae9c4:f99a0d4fcfc25679c817c1532338464f1025e50b2b2400c915bc291d9597beb6280209bfb6b6a4c1975bb5a5c44f1aa208baa9c80b76635234783ebb75e3923e',
  'Demo 老師',
  'teacher'
);

INSERT INTO lessons (
  id,
  org_id,
  author_id,
  title,
  subject,
  grade_band,
  ast_json,
  version,
  visibility,
  content_license,
  created_at,
  updated_at
)
VALUES (
  '0193f100-0000-7000-8000-000000000012',
  '0193f100-0000-7000-8000-000000000010',
  '0193f100-0000-7000-8000-000000000011',
  'Demo 水循環',
  '自然',
  '國中',
  $ast${
    "schemaVersion": 1,
    "blocks": [
      {
        "id": "0193f100-0000-7000-8000-000000000101",
        "type": "presentation",
        "phase": "in_class",
        "order": 0,
        "title": "水循環導入",
        "curriculumCodes": ["自-J-A1"],
        "payload": {
          "slides": [{ "title": "水會去哪裡？", "markdown": "觀察蒸發、凝結與降水" }]
        }
      },
      {
        "id": "0193f100-0000-7000-8000-000000000102",
        "type": "quiz",
        "phase": "in_class",
        "order": 1,
        "title": "隨堂檢核",
        "curriculumCodes": ["自-J-A1"],
        "payload": {
          "showResultAfterSubmit": true,
          "questions": [
            {
              "id": "q1",
              "kind": "single_choice",
              "prompt": "水在常壓幾度沸騰？",
              "options": ["50°C", "100°C"],
              "correctIndex": 1
            },
            {
              "id": "q2",
              "kind": "short_text",
              "prompt": "請寫下你觀察到的現象"
            }
          ]
        }
      },
      {
        "id": "0193f100-0000-7000-8000-000000000103",
        "type": "whiteboard",
        "phase": "in_class",
        "order": 2,
        "title": "全班共筆水循環圖",
        "curriculumCodes": ["自-J-A1"],
        "payload": { "mode": "class" }
      },
      {
        "id": "0193f100-0000-7000-8000-000000000104",
        "type": "whiteboard",
        "phase": "in_class",
        "order": 3,
        "title": "小組共筆白板",
        "curriculumCodes": ["自-J-A1"],
        "payload": { "mode": "group" }
      },
      {
        "id": "0193f100-0000-7000-8000-000000000105",
        "type": "whiteboard",
        "phase": "in_class",
        "order": 4,
        "title": "我的學習筆記",
        "curriculumCodes": ["自-J-A1"],
        "payload": { "mode": "individual" }
      }
    ]
  }$ast$::jsonb,
  1,
  'private',
  'cc_by_sa',
  now(),
  now()
);

COMMIT;
SQL

printf 'Demo reset complete. Teacher login: demo@comclass.goluck.uk / Demo1234!\n'
