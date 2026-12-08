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

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 2
fi

set -a
source "$ENV_FILE"
set +a

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  pg_restore -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" \
  --clean --if-exists --no-owner < "$BACKUP_DIR/$PG_DUMP"

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T garage \
  tar -xzf - -C /var/lib/garage < "$BACKUP_DIR/$GARAGE_ARCHIVE"

printf 'Restore completed from: %s\n' "$BACKUP_DIR"
