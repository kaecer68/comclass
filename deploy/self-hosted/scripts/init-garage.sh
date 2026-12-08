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

if ! garage bucket info "$S3_BUCKET" >/dev/null 2>&1; then
  garage bucket create "$S3_BUCKET"
fi

if ! garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1; then
  garage key import --yes -n comclass "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"
fi

garage bucket allow --read --write --owner "$S3_BUCKET" --key "$S3_ACCESS_KEY_ID"
printf 'Garage bucket ready: %s\n' "$S3_BUCKET"
