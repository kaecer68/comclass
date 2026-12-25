#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

usage() {
  cat >&2 <<'USAGE'
Usage:
  restore.sh <env-file> <backup-dir> <postgres.dump> <garage.tar.gz> [<hub-postgres.dump>]
  restore.sh <env-file> <backup-dir> <postgres.dump> <garage.tar.gz> --hub-dump <hub-postgres.dump>
  restore.sh <env-file> <backup-dir> <postgres.dump> <garage.tar.gz> [--hub-dump <hub.dump>] [--bridge-dump <bridge.dump>]

Four-argument calls remain supported for backward compatibility. The optional Hub dump
restores HUB_DB_NAME (default comclass_hub) together with comclass_hub_app grants and
a PUBLIC CONNECT revocation check. The optional bridge dump restores BRIDGE_DB_NAME
(default comclass_bridge) together with comclass_bridge_app grants and the same
CONNECT revocation checks.
USAGE
}

HUB_DUMP=""
BRIDGE_DUMP=""
POSITIONAL=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --hub-dump)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        usage
        exit 2
      fi
      HUB_DUMP="$2"
      shift 2
      ;;
    --hub-dump=*)
      HUB_DUMP="${1#*=}"
      shift
      ;;
    --bridge-dump)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        usage
        exit 2
      fi
      BRIDGE_DUMP="$2"
      shift 2
      ;;
    --bridge-dump=*)
      BRIDGE_DUMP="${1#*=}"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      POSITIONAL+=("$1")
      shift
      ;;
  esac
done

ENV_FILE="${POSITIONAL[0]:-$ROOT_DIR/deploy/self-hosted/.env}"
BACKUP_DIR="${POSITIONAL[1]:-$ROOT_DIR/backups}"
PG_DUMP="${POSITIONAL[2]:-}"
GARAGE_ARCHIVE="${POSITIONAL[3]:-}"

if [[ ${#POSITIONAL[@]} -ge 5 && -z "$HUB_DUMP" ]]; then
  if [[ "${POSITIONAL[3]}" == *garage* || "${POSITIONAL[3]}" == *.tar.gz ]]; then
    GARAGE_ARCHIVE="${POSITIONAL[3]}"
    HUB_DUMP="${POSITIONAL[4]}"
  else
    HUB_DUMP="${POSITIONAL[3]}"
    GARAGE_ARCHIVE="${POSITIONAL[4]}"
  fi
fi

if [[ -z "$PG_DUMP" || -z "$GARAGE_ARCHIVE" ]]; then
  usage
  exit 2
fi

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
HUB_APP_DB_USER="${HUB_APP_DB_USER:-comclass_hub_app}"
BRIDGE_DB_NAME="${BRIDGE_DB_NAME:-comclass_bridge}"
BRIDGE_APP_DB_USER="${BRIDGE_APP_DB_USER:-comclass_bridge_app}"

resolve_artifact() {
  local name="$1"
  if [[ -f "$name" ]]; then
    printf '%s' "$name"
  elif [[ -f "$BACKUP_DIR/$name" ]]; then
    printf '%s' "$BACKUP_DIR/$name"
  else
    return 1
  fi
}

PG_DUMP_PATH="$(resolve_artifact "$PG_DUMP")" || {
  echo "Env file or backup artifact not found" >&2
  exit 2
}
GARAGE_ARCHIVE_PATH="$(resolve_artifact "$GARAGE_ARCHIVE")" || {
  echo "Env file or backup artifact not found" >&2
  exit 2
}
HUB_DUMP_PATH=""
if [[ -n "$HUB_DUMP" ]]; then
  HUB_DUMP_PATH="$(resolve_artifact "$HUB_DUMP")" || {
    echo "Env file or backup artifact not found" >&2
    exit 2
  }
fi
BRIDGE_DUMP_PATH=""
if [[ -n "$BRIDGE_DUMP" ]]; then
  BRIDGE_DUMP_PATH="$(resolve_artifact "$BRIDGE_DUMP")" || {
    echo "Env file or backup artifact not found" >&2
    exit 2
  }
fi

compose() {
  docker compose --profile scan --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

RUNNING_SERVICES="$(compose ps --services --status running 2>/dev/null | tr '\n' ' ' || true)"
for service in api realtime worker web caddy; do
  if [[ -n "$(compose ps -q "$service" 2>/dev/null || true)" ]]; then
    compose stop "$service"
  fi
done
compose up -d postgres garage

compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${POSTGRES_DB}' AND pid <> pg_backend_pid();" >/dev/null || true
compose exec -T postgres dropdb -U "$POSTGRES_ADMIN_USER" --if-exists "$POSTGRES_DB"
compose exec -T postgres createdb -U "$POSTGRES_ADMIN_USER" "$POSTGRES_DB"
compose exec -T postgres pg_restore -U "$POSTGRES_ADMIN_USER" -d "$POSTGRES_DB" --no-owner \
  < "$PG_DUMP_PATH"
compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "REVOKE CONNECT ON DATABASE \"${POSTGRES_DB}\" FROM PUBLIC; GRANT CONNECT ON DATABASE \"${POSTGRES_DB}\" TO \"${POSTGRES_ADMIN_USER}\"; GRANT CONNECT ON DATABASE \"${POSTGRES_DB}\" TO comclass_app;" >/dev/null

if [[ -n "$HUB_DUMP_PATH" ]]; then
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${HUB_DB_NAME}' AND pid <> pg_backend_pid();" >/dev/null || true
  compose exec -T postgres dropdb -U "$POSTGRES_ADMIN_USER" --if-exists "$HUB_DB_NAME"
  compose exec -T postgres createdb -U "$POSTGRES_ADMIN_USER" "$HUB_DB_NAME"
  compose exec -T postgres pg_restore -U "$POSTGRES_ADMIN_USER" -d "$HUB_DB_NAME" --no-owner \
    < "$HUB_DUMP_PATH"

  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d "$HUB_DB_NAME" -v ON_ERROR_STOP=1 \
    -c "GRANT USAGE ON SCHEMA public TO \"${HUB_APP_DB_USER}\"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO \"${HUB_APP_DB_USER}\"; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO \"${HUB_APP_DB_USER}\"; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO \"${HUB_APP_DB_USER}\";" >/dev/null
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "REVOKE CONNECT ON DATABASE \"${HUB_DB_NAME}\" FROM PUBLIC; GRANT CONNECT ON DATABASE \"${HUB_DB_NAME}\" TO \"${POSTGRES_ADMIN_USER}\"; GRANT CONNECT ON DATABASE \"${HUB_DB_NAME}\" TO \"${HUB_APP_DB_USER}\";" >/dev/null
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN EXECUTE 'REVOKE CONNECT ON DATABASE \"${HUB_DB_NAME}\" FROM comclass_app'; END IF; END \$\$;" >/dev/null

  PUBLIC_CONNECT="$(compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
    "SELECT has_database_privilege('public', '${HUB_DB_NAME}', 'CONNECT');" | tr -d '[:space:]')"
  if [[ "$PUBLIC_CONNECT" != "f" ]]; then
    echo "Hub restore verification failed: PUBLIC CONNECT still granted on ${HUB_DB_NAME}" >&2
    exit 1
  fi
  HUB_APP_CONNECT="$(compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
    "SELECT has_database_privilege('${HUB_APP_DB_USER}', '${HUB_DB_NAME}', 'CONNECT');" | tr -d '[:space:]')"
  if [[ "$HUB_APP_CONNECT" != "t" ]]; then
    echo "Hub restore verification failed: ${HUB_APP_DB_USER} lacks CONNECT on ${HUB_DB_NAME}" >&2
    exit 1
  fi
fi

if [[ -n "$BRIDGE_DUMP_PATH" ]]; then
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${BRIDGE_DB_NAME}' AND pid <> pg_backend_pid();" >/dev/null || true
  compose exec -T postgres dropdb -U "$POSTGRES_ADMIN_USER" --if-exists "$BRIDGE_DB_NAME"
  compose exec -T postgres createdb -U "$POSTGRES_ADMIN_USER" "$BRIDGE_DB_NAME"
  compose exec -T postgres pg_restore -U "$POSTGRES_ADMIN_USER" -d "$BRIDGE_DB_NAME" --no-owner \
    < "$BRIDGE_DUMP_PATH"

  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d "$BRIDGE_DB_NAME" -v ON_ERROR_STOP=1 \
    -c "GRANT USAGE ON SCHEMA public TO \"${BRIDGE_APP_DB_USER}\"; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO \"${BRIDGE_APP_DB_USER}\"; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO \"${BRIDGE_APP_DB_USER}\"; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO \"${BRIDGE_APP_DB_USER}\";" >/dev/null
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "REVOKE CONNECT ON DATABASE \"${BRIDGE_DB_NAME}\" FROM PUBLIC; GRANT CONNECT ON DATABASE \"${BRIDGE_DB_NAME}\" TO \"${POSTGRES_ADMIN_USER}\"; GRANT CONNECT ON DATABASE \"${BRIDGE_DB_NAME}\" TO \"${BRIDGE_APP_DB_USER}\";" >/dev/null
  compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN EXECUTE 'REVOKE CONNECT ON DATABASE \"${BRIDGE_DB_NAME}\" FROM comclass_app'; END IF; IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_hub_app') THEN EXECUTE 'REVOKE CONNECT ON DATABASE \"${BRIDGE_DB_NAME}\" FROM comclass_hub_app'; END IF; END \$\$;" >/dev/null

  BRIDGE_PUBLIC_CONNECT="$(compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
    "SELECT has_database_privilege('public', '${BRIDGE_DB_NAME}', 'CONNECT');" | tr -d '[:space:]')"
  if [[ "$BRIDGE_PUBLIC_CONNECT" != "f" ]]; then
    echo "Bridge restore verification failed: PUBLIC CONNECT still granted on ${BRIDGE_DB_NAME}" >&2
    exit 1
  fi
  BRIDGE_APP_CONNECT="$(compose exec -T postgres psql -U "$POSTGRES_ADMIN_USER" -d postgres -tAc \
    "SELECT has_database_privilege('${BRIDGE_APP_DB_USER}', '${BRIDGE_DB_NAME}', 'CONNECT');" | tr -d '[:space:]')"
  if [[ "$BRIDGE_APP_CONNECT" != "t" ]]; then
    echo "Bridge restore verification failed: ${BRIDGE_APP_DB_USER} lacks CONNECT on ${BRIDGE_DB_NAME}" >&2
    exit 1
  fi
fi

GARAGE_CONTAINER="$(compose ps -q garage)"
if [[ -z "$GARAGE_CONTAINER" ]]; then
  compose up -d garage
  GARAGE_CONTAINER="$(compose ps -q garage)"
fi

GARAGE_ARCHIVE_DIR="$(dirname "$GARAGE_ARCHIVE_PATH")"
GARAGE_ARCHIVE_FILE="$(basename "$GARAGE_ARCHIVE_PATH")"
compose stop garage
docker run --rm \
  --volumes-from "$GARAGE_CONTAINER" \
  -e "GARAGE_ARCHIVE=$GARAGE_ARCHIVE_FILE" \
  -v "$GARAGE_ARCHIVE_DIR":/backup:ro \
  alpine:3.20 \
  sh -c 'mkdir -p /var/lib/garage/data /var/lib/garage/meta && find /var/lib/garage/data /var/lib/garage/meta -mindepth 1 -maxdepth 1 -exec rm -rf {} + && tar -xzf "/backup/$GARAGE_ARCHIVE" -C /var/lib/garage'
compose start garage

if [[ -n "${RUNNING_SERVICES// /}" ]]; then
  # shellcheck disable=SC2086
  compose up -d $RUNNING_SERVICES
else
  compose up -d postgres garage
fi
printf 'Restore completed from: %s\n' "$BACKUP_DIR"
