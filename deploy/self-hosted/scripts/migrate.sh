#!/bin/sh
set -eu

POSTGRES_HOST="${POSTGRES_HOST:-postgres}"
POSTGRES_PORT="${POSTGRES_PORT:-5432}"
POSTGRES_USER="${POSTGRES_ADMIN_USER:-comclass_admin}"
POSTGRES_DB="${POSTGRES_DB:-comclass}"
HUB_DB_NAME="${HUB_DB_NAME:-comclass_hub}"
HUB_APP_DB_USER="${HUB_APP_DB_USER:-comclass_hub_app}"
HUB_APP_DB_PASSWORD="${HUB_APP_DB_PASSWORD:-comclass_hub_app}"
BRIDGE_DB_NAME="${BRIDGE_DB_NAME:-comclass_bridge}"
BRIDGE_APP_DB_USER="${BRIDGE_APP_DB_USER:-comclass_bridge_app}"
BRIDGE_APP_DB_PASSWORD="${BRIDGE_APP_DB_PASSWORD:-comclass_bridge_app}"
export PGPASSWORD="${POSTGRES_ADMIN_PASSWORD:?POSTGRES_ADMIN_PASSWORD is required}"

psql_cmd() {
  psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"
}

psql_admin() {
  psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d postgres "$@"
}

for _ in $(seq 1 60); do
  if pg_isready -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

psql_cmd -v ON_ERROR_STOP=1 -c "
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
"

for migration in /migrations/*.sql; do
  [ -f "$migration" ] || continue
  name="$(basename "$migration")"
  applied="$(psql_cmd -Atc "SELECT 1 FROM schema_migrations WHERE filename = '$name'")"
  if [ "$applied" = "1" ]; then
    echo "skip $name"
    continue
  fi
  echo "apply $name"
  psql_cmd -v ON_ERROR_STOP=1 -f "$migration"
  psql_cmd -v ON_ERROR_STOP=1 -c "INSERT INTO schema_migrations (filename) VALUES ('$name') ON CONFLICT DO NOTHING"
done

# ---- Hub-Free independent database / role（冪等；既有 volume 不會重跑 initdb） ----
psql_admin -v ON_ERROR_STOP=1 -c "
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${HUB_APP_DB_USER}') THEN
      CREATE ROLE ${HUB_APP_DB_USER} LOGIN PASSWORD '${HUB_APP_DB_PASSWORD}';
    ELSE
      ALTER ROLE ${HUB_APP_DB_USER} WITH LOGIN PASSWORD '${HUB_APP_DB_PASSWORD}';
    END IF;
  END
  \$\$;
"
psql_admin -v ON_ERROR_STOP=1 -c "ALTER DATABASE template1 REFRESH COLLATION VERSION;" >/dev/null 2>&1 || true
if [ "$(psql_admin -Atc "SELECT 1 FROM pg_database WHERE datname = '${HUB_DB_NAME}'")" != "1" ]; then
  echo "create database ${HUB_DB_NAME}"
  psql_admin -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${HUB_DB_NAME} OWNER ${POSTGRES_USER};"
fi
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${POSTGRES_DB} FROM PUBLIC;"
psql_admin -v ON_ERROR_STOP=1 -c "GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO ${POSTGRES_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${HUB_DB_NAME} FROM PUBLIC;"
psql_admin -v ON_ERROR_STOP=1 -c "GRANT CONNECT ON DATABASE ${HUB_DB_NAME} TO ${POSTGRES_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "GRANT CONNECT ON DATABASE ${HUB_DB_NAME} TO ${HUB_APP_DB_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "
  DO \$\$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
      GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO comclass_app;
      REVOKE CONNECT ON DATABASE ${HUB_DB_NAME} FROM comclass_app;
    END IF;
  END
  \$\$;
"
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${POSTGRES_DB} FROM ${HUB_APP_DB_USER};" || true

# ---- ADR-026 P3：私有外景／跨校控制面服務的獨立 database / role（冪等） ----
psql_admin -v ON_ERROR_STOP=1 -c "
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${BRIDGE_APP_DB_USER}') THEN
      CREATE ROLE ${BRIDGE_APP_DB_USER} LOGIN PASSWORD '${BRIDGE_APP_DB_PASSWORD}';
    ELSE
      ALTER ROLE ${BRIDGE_APP_DB_USER} WITH LOGIN PASSWORD '${BRIDGE_APP_DB_PASSWORD}';
    END IF;
  END
  \$\$;
"
if [ "$(psql_admin -Atc "SELECT 1 FROM pg_database WHERE datname = '${BRIDGE_DB_NAME}'")" != "1" ]; then
  echo "create database ${BRIDGE_DB_NAME}"
  psql_admin -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${BRIDGE_DB_NAME} OWNER ${POSTGRES_USER};"
fi
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${BRIDGE_DB_NAME} FROM PUBLIC;"
psql_admin -v ON_ERROR_STOP=1 -c "GRANT CONNECT ON DATABASE ${BRIDGE_DB_NAME} TO ${POSTGRES_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "GRANT CONNECT ON DATABASE ${BRIDGE_DB_NAME} TO ${BRIDGE_APP_DB_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${POSTGRES_DB} FROM ${BRIDGE_APP_DB_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${HUB_DB_NAME} FROM ${BRIDGE_APP_DB_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "REVOKE CONNECT ON DATABASE ${BRIDGE_DB_NAME} FROM ${HUB_APP_DB_USER};"
psql_admin -v ON_ERROR_STOP=1 -c "
  DO \$\$
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
      REVOKE CONNECT ON DATABASE ${BRIDGE_DB_NAME} FROM comclass_app;
    END IF;
  END
  \$\$;
"

psql_hub() {
  psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$HUB_DB_NAME" "$@"
}
psql_hub -v ON_ERROR_STOP=1 -c "
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
"
if [ -d /hub-migrations ]; then
  for migration in /hub-migrations/*.sql; do
    [ -f "$migration" ] || continue
    name="$(basename "$migration")"
    applied="$(psql_hub -Atc "SELECT 1 FROM schema_migrations WHERE filename = '$name'")"
    if [ "$applied" = "1" ]; then
      echo "skip hub $name"
      continue
    fi
    echo "apply hub $name"
    psql_hub -v ON_ERROR_STOP=1 -f "$migration"
    psql_hub -v ON_ERROR_STOP=1 -c "INSERT INTO schema_migrations (filename) VALUES ('$name') ON CONFLICT DO NOTHING"
  done
fi

psql_bridge() {
  psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$BRIDGE_DB_NAME" "$@"
}
psql_bridge -v ON_ERROR_STOP=1 -c "
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
"
if [ -d /bridge-migrations ]; then
  for migration in /bridge-migrations/*.sql; do
    [ -f "$migration" ] || continue
    name="$(basename "$migration")"
    applied="$(psql_bridge -Atc "SELECT 1 FROM schema_migrations WHERE filename = '$name'")"
    if [ "$applied" = "1" ]; then
      echo "skip bridge $name"
      continue
    fi
    echo "apply bridge $name"
    psql_bridge -v ON_ERROR_STOP=1 -f "$migration"
    psql_bridge -v ON_ERROR_STOP=1 -c "INSERT INTO schema_migrations (filename) VALUES ('$name') ON CONFLICT DO NOTHING"
  done
fi

echo "migrations complete"
