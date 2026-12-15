#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
BACKUP_DIR="${2:-$ROOT_DIR/backups}"
PG_DUMP="${3:-}"
GARAGE_ARCHIVE="${4:-}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

if [[ -z "$PG_DUMP" || -z "$GARAGE_ARCHIVE" ]]; then
  echo "Usage: restore.sh <env-file> <backup-dir> <postgres.dump> <garage.tar.gz>" >&2
  exit 2
fi

if [[ ! -f "$ENV_FILE" || ! -f "$BACKUP_DIR/$PG_DUMP" || ! -f "$BACKUP_DIR/$GARAGE_ARCHIVE" ]]; then
  echo "Env file or backup artifact not found" >&2
  exit 2
fi

set -a
source "$ENV_FILE"
set +a

compose() {
  docker compose --profile scan --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

compose stop api realtime worker web caddy
compose up -d postgres garage

compose exec -T postgres dropdb -U "${POSTGRES_ADMIN_USER:-comclass_admin}" --if-exists "${POSTGRES_DB:-comclass}"
compose exec -T postgres createdb -U "${POSTGRES_ADMIN_USER:-comclass_admin}" "${POSTGRES_DB:-comclass}"
compose exec -T postgres pg_restore -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" --no-owner \
  < "$BACKUP_DIR/$PG_DUMP"

GARAGE_CONTAINER="$(compose ps -q garage)"
if [[ -z "$GARAGE_CONTAINER" ]]; then
  compose up -d garage
  GARAGE_CONTAINER="$(compose ps -q garage)"
fi

compose stop garage
docker run --rm \
  --volumes-from "$GARAGE_CONTAINER" \
  -e "GARAGE_ARCHIVE=$GARAGE_ARCHIVE" \
  -v "$BACKUP_DIR":/backup:ro \
  alpine:3.20 \
  sh -c 'rm -rf /var/lib/garage/data /var/lib/garage/meta && mkdir -p /var/lib/garage/data /var/lib/garage/meta && tar -xzf "/backup/$GARAGE_ARCHIVE" -C /var/lib/garage'
compose start garage

compose up -d
printf 'Restore completed from: %s\n' "$BACKUP_DIR"
