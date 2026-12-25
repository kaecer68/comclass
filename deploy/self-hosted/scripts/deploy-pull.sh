#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

if ! command -v docker >/dev/null 2>&1; then
  export PATH="$HOME/.orbstack/bin:$PATH"
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

if [[ -n "${GHCR_TOKEN:-}" ]]; then
  if [[ -z "${GHCR_USERNAME:-}" ]]; then
    echo "GHCR_USERNAME is required when GHCR_TOKEN is set" >&2
    exit 1
  fi
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USERNAME" --password-stdin
fi

for variable in API_IMAGE REALTIME_IMAGE WORKER_IMAGE WEB_IMAGE; do
  if [[ -z "${!variable:-}" ]]; then
    echo "$variable must be set for pull-based deployment" >&2
    exit 1
  fi
done

compose() {
  docker compose --profile scan --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

REALTIME_REPLICAS="${REALTIME_REPLICAS:-1}"
compose pull
compose up -d --no-build --scale realtime="$REALTIME_REPLICAS"
printf 'Pull-based deployment complete: api=%s realtime=%s worker=%s web=%s replicas=%s\n' \
  "$API_IMAGE" "$REALTIME_IMAGE" "$WORKER_IMAGE" "$WEB_IMAGE" "$REALTIME_REPLICAS"
