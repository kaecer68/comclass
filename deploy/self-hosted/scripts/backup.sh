#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"
BACKUP_DIR="${2:-$ROOT_DIR/backups}"
STAMP="${BACKUP_STAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 2
fi

set -a
source "$ENV_FILE"
set +a

POSTGRES_DB="${POSTGRES_DB:-comclass}"
POSTGRES_ADMIN_USER="${POSTGRES_ADMIN_USER:-comclass_admin}"
HUB_DB_NAME="${HUB_DB_NAME:-comclass_hub}"
BRIDGE_DB_NAME="${BRIDGE_DB_NAME:-comclass_bridge}"

mkdir -p "$BACKUP_DIR"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

TMP_POSTGRES="$BACKUP_DIR/.postgres-$STAMP.dump.tmp"
TMP_HUB_POSTGRES="$BACKUP_DIR/.hub-postgres-$STAMP.dump.tmp"
TMP_BRIDGE_POSTGRES="$BACKUP_DIR/.bridge-postgres-$STAMP.dump.tmp"
TMP_ARCHIVE="$BACKUP_DIR/.garage-$STAMP.tar.gz.tmp"
TMP_GARAGE="$(mktemp -d /tmp/comclass-garage-backup.XXXXXX)"

cleanup() {
  rm -f "$TMP_POSTGRES" "$TMP_HUB_POSTGRES" "$TMP_BRIDGE_POSTGRES" "$TMP_ARCHIVE"
  rm -rf "$TMP_GARAGE"
}
trap cleanup EXIT

compose exec -T postgres \
  pg_dump -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB" -Fc \
  > "$TMP_POSTGRES"

if ! compose exec -T postgres pg_restore --list < "$TMP_POSTGRES" | grep -F "TABLE DATA public whiteboard_documents" >/dev/null; then
  echo "Backup verification failed: whiteboard_documents missing from dump" >&2
  exit 1
fi
mv "$TMP_POSTGRES" "$BACKUP_DIR/postgres-$STAMP.dump"

HUB_BACKED_UP=0
if compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
  "SELECT 1 FROM pg_database WHERE datname = '${HUB_DB_NAME}'" | tr -d '[:space:]' | grep -q '^1$'; then
  compose exec -T postgres \
    pg_dump -U "$POSTGRES_ADMIN_USER" -d "$HUB_DB_NAME" -Fc \
    > "$TMP_HUB_POSTGRES"

  if ! compose exec -T postgres pg_restore --list < "$TMP_HUB_POSTGRES" | grep -E "TABLE.*public hub_resources" >/dev/null; then
    echo "Backup verification failed: hub_resources missing from Hub dump" >&2
    exit 1
  fi
  mv "$TMP_HUB_POSTGRES" "$BACKUP_DIR/hub-postgres-$STAMP.dump"
  HUB_BACKED_UP=1
else
  echo "Hub database ${HUB_DB_NAME} not found; skipping Hub dump" >&2
fi

BRIDGE_BACKED_UP=0
if compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
  "SELECT 1 FROM pg_database WHERE datname = '${BRIDGE_DB_NAME}'" | tr -d '[:space:]' | grep -q '^1$'; then
  compose exec -T postgres \
    pg_dump -U "$POSTGRES_ADMIN_USER" -d "$BRIDGE_DB_NAME" -Fc \
    > "$TMP_BRIDGE_POSTGRES"

  if ! compose exec -T postgres pg_restore --list < "$TMP_BRIDGE_POSTGRES" | grep -E "TABLE.*public bridge_entitlements" >/dev/null; then
    echo "Backup verification failed: bridge_entitlements missing from bridge dump" >&2
    exit 1
  fi
  mv "$TMP_BRIDGE_POSTGRES" "$BACKUP_DIR/bridge-postgres-$STAMP.dump"
  BRIDGE_BACKED_UP=1
else
  echo "Bridge database ${BRIDGE_DB_NAME} not found; skipping bridge dump" >&2
fi

# Garage image does not include sh/tar, so copy data out and archive on the host.
compose cp garage:/var/lib/garage/data "$TMP_GARAGE/data"
compose cp garage:/var/lib/garage/meta "$TMP_GARAGE/meta"
tar -czf "$TMP_ARCHIVE" -C "$TMP_GARAGE" data meta
mv "$TMP_ARCHIVE" "$BACKUP_DIR/garage-$STAMP.tar.gz"

find "$BACKUP_DIR" \
  \( -name 'postgres-*.dump' -o -name 'hub-postgres-*.dump' -o -name 'bridge-postgres-*.dump' -o -name 'garage-*.tar.gz' \) \
  -mtime "+$RETENTION_DAYS" -delete

HUB_STATE="skipped"
if [[ "$HUB_BACKED_UP" = "1" ]]; then
  HUB_STATE="hub-postgres-$STAMP.dump"
fi
BRIDGE_STATE="skipped"
if [[ "$BRIDGE_BACKED_UP" = "1" ]]; then
  BRIDGE_STATE="bridge-postgres-$STAMP.dump"
fi
printf 'Backup completed: %s (postgres=postgres-%s.dump, hub=%s, bridge=%s, garage=garage-%s.tar.gz)\n' \
  "$BACKUP_DIR" "$STAMP" "$HUB_STATE" "$BRIDGE_STATE" "$STAMP"
