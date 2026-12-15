#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"
PROJECT_NAME="${PROJECT_NAME:-comclass-smoke}"
HTTP_PORT="${CADDY_HTTP_PORT:-8080}"
HTTPS_PORT="${CADDY_HTTPS_PORT:-8443}"
KEEP="${KEEP:-0}"
ENV_CLEANUP=""

if [[ -z "${ENV_FILE:-}" ]]; then
  ENV_FILE="$(mktemp)"
  ENV_CLEANUP="$ENV_FILE"
  cat > "$ENV_FILE" <<EOF
POSTGRES_DB=comclass
POSTGRES_ADMIN_USER=comclass_admin
POSTGRES_ADMIN_PASSWORD=$(openssl rand -hex 32)
APP_DB_PASSWORD=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)
GARAGE_RPC_SECRET=$(openssl rand -hex 32)
GARAGE_ADMIN_TOKEN=$(openssl rand -hex 32)
GARAGE_METRICS_TOKEN=$(openssl rand -hex 32)
S3_BUCKET=comclass
S3_ACCESS_KEY_ID=test-access-key
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
CORS_ORIGIN=http://127.0.0.1:${HTTP_PORT}
CLAMAV_HOST=clamav
CLAMAV_PORT=3310
CLAMAV_PLATFORM=linux/amd64
EOF
fi

export CADDY_HTTP_PORT="$HTTP_PORT"
export CADDY_HTTPS_PORT="$HTTPS_PORT"
export DOMAIN="${DOMAIN:-:80}"

compose() {
  docker compose --project-name "$PROJECT_NAME" --profile scan --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

cleanup() {
  if [[ "$KEEP" != "1" ]]; then
    compose down --volumes --remove-orphans
  fi
  if [[ -n "$ENV_CLEANUP" ]]; then
    rm -f "$ENV_CLEANUP"
  fi
}
trap cleanup EXIT

compose up -d --build

READY=0
for _ in $(seq 1 120); do
  if curl -fsS "http://127.0.0.1:${HTTP_PORT}/healthz" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 2
done
if [[ "$READY" != "1" ]]; then
  compose ps
  compose logs --tail=80
  exit 1
fi

ALL_HEALTHY=0
for _ in $(seq 1 60); do
  UNHEALTHY=0
  for container_id in $(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT_NAME"); do
    health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container_id")
    if [[ "$health" != "healthy" && "$health" != "none" ]]; then
      UNHEALTHY=1
      break
    fi
  done
  if [[ "$UNHEALTHY" == "0" ]]; then
    ALL_HEALTHY=1
    break
  fi
  sleep 2
done
if [[ "$ALL_HEALTHY" != "1" ]]; then
  compose ps
  exit 1
fi

compose exec -T api wget -qO- http://127.0.0.1:3001/readyz >/dev/null
compose exec -T realtime wget -qO- http://127.0.0.1:3002/readyz >/dev/null
curl -fsS "http://127.0.0.1:${HTTP_PORT}/" >/dev/null

VECTOR_COUNT="$(compose exec -T postgres psql -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" -Atc "SELECT count(*) FROM pg_extension WHERE extname = 'vector';" | tr -d '[:space:]')"
RLS_COUNT="$(compose exec -T postgres psql -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" -Atc "SELECT count(*) FROM pg_class WHERE relname IN ('users','lessons','sessions','session_participants','session_events','quiz_submissions','audit_logs','whiteboard_documents','session_groups','media_assets') AND relrowsecurity AND relforcerowsecurity;" | tr -d '[:space:]')"
WORKER_ID="$(compose ps -q worker)"
if [[ -z "$WORKER_ID" ]]; then
  echo "worker container is not running" >&2
  exit 1
fi

if [[ "$VECTOR_COUNT" != "1" ]]; then
  echo "pgvector check failed: $VECTOR_COUNT" >&2
  exit 1
fi
if [[ "$RLS_COUNT" != "10" ]]; then
  echo "RLS check failed: expected 10 tables, got $RLS_COUNT" >&2
  exit 1
fi

compose ps
printf 'Self-hosted smoke passed: http://127.0.0.1:%s, vector=%s, rls=%s\n' "$HTTP_PORT" "$VECTOR_COUNT" "$RLS_COUNT"
