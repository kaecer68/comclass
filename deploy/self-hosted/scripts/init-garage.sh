#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

garage() {
  compose exec -T garage /garage -c /etc/garage.toml "$@"
}

for _ in $(seq 1 60); do
  if garage status >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

if garage layout show 2>/dev/null | grep -q 'No nodes currently have a role'; then
  node_id="$(garage status 2>/dev/null | sed -E 's/\x1b\[[0-9;]*m//g' | awk '/^[0-9a-f]{16}[[:space:]]/ { print $1; exit }')"
  if [[ -z "$node_id" ]]; then
    echo 'Unable to determine Garage node id' >&2
    exit 2
  fi
  garage layout assign -z dc1 -c 10G "$node_id"
  garage layout apply --version 1
fi

if ! garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1; then
  echo 'S3_ACCESS_KEY_ID is not a Garage key (must start with GK); create one with garage key create and update .env' >&2
  exit 3
fi

if ! garage bucket info "$S3_BUCKET" >/dev/null 2>&1; then
  garage bucket create "$S3_BUCKET"
fi

garage bucket allow --read --write --owner "$S3_BUCKET" --key "$S3_ACCESS_KEY_ID"

HUB_S3_BUCKET="${HUB_S3_BUCKET:-comclass-hub}"
if ! garage bucket info "$HUB_S3_BUCKET" >/dev/null 2>&1; then
  garage bucket create "$HUB_S3_BUCKET"
fi
garage bucket allow --read --write --owner "$HUB_S3_BUCKET" --key "$S3_ACCESS_KEY_ID"
printf 'Garage bucket ready: %s, %s\n' "$S3_BUCKET" "$HUB_S3_BUCKET"
