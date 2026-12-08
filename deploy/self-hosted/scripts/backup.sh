#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"
BACKUP_DIR="${2:-$ROOT_DIR/backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 2
fi

set -a
source "$ENV_FILE"
set +a

mkdir -p "$BACKUP_DIR"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

TMP_POSTGRES="$BACKUP_DIR/.postgres-$STAMP.dump.tmp"
TMP_ARCHIVE="$BACKUP_DIR/.garage-$STAMP.tar.gz.tmp"
TMP_GARAGE="$(mktemp -d /tmp/comclass-garage-backup.XXXXXX)"

cleanup() {
  rm -f "$TMP_POSTGRES" "$TMP_ARCHIVE"
  rm -rf "$TMP_GARAGE"
}
trap cleanup EXIT

compose exec -T postgres \
  pg_dump -U "${POSTGRES_ADMIN_USER:-comclass_admin}" -d "${POSTGRES_DB:-comclass}" -Fc \
  > "$TMP_POSTGRES"

if ! compose exec -T postgres pg_restore --list < "$TMP_POSTGRES" | grep -q "TABLE DATA public whiteboard_documents"; then
  echo "Backup verification failed: whiteboard_documents missing from dump" >&2
  exit 1
fi
mv "$TMP_POSTGRES" "$BACKUP_DIR/postgres-$STAMP.dump"

# Garage image does not include sh/tar, so copy data out and archive on the host.
compose cp garage:/var/lib/garage/data "$TMP_GARAGE/data"
compose cp garage:/var/lib/garage/meta "$TMP_GARAGE/meta"
tar -czf "$TMP_ARCHIVE" -C "$TMP_GARAGE" data meta
mv "$TMP_ARCHIVE" "$BACKUP_DIR/garage-$STAMP.tar.gz"

find "$BACKUP_DIR" \( -name 'postgres-*.dump' -o -name 'garage-*.tar.gz' \) \
  -mtime "+$RETENTION_DAYS" -delete

printf 'Backup completed: %s\n' "$BACKUP_DIR"
