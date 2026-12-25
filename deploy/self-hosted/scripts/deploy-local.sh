#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/deploy/self-hosted/.env}"
COMPOSE_FILE="$ROOT_DIR/deploy/self-hosted/docker-compose.yml"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 2
fi

if ! command -v docker >/dev/null 2>&1; then
  export PATH="$HOME/.orbstack/bin:$PATH"
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required (OrbStack users: add ~/.orbstack/bin to PATH)" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

API_IMAGE="${API_IMAGE:-comclass-api:latest}"
REALTIME_IMAGE="${REALTIME_IMAGE:-comclass-realtime:latest}"
WORKER_IMAGE="${WORKER_IMAGE:-comclass-worker:latest}"
WEB_IMAGE="${WEB_IMAGE:-comclass-web:latest}"

PROFILES="${COMPOSE_PROFILES:-scan}"
compose_profile_args=()
platform_profile_enabled=0
IFS=',' read -ra requested_profiles <<< "$PROFILES"
for profile in "${requested_profiles[@]}"; do
  profile="${profile// /}"
  [[ -z "$profile" ]] && continue
  compose_profile_args+=(--profile "$profile")
  if [[ "$profile" == "platform" ]]; then
    platform_profile_enabled=1
  fi
done

cd "$ROOT_DIR"
docker build -f deploy/docker/api.Dockerfile -t "$API_IMAGE" .
docker build -f deploy/docker/realtime.Dockerfile -t "$REALTIME_IMAGE" .
docker build -f deploy/docker/worker.Dockerfile -t "$WORKER_IMAGE" .
docker build -f deploy/docker/web.Dockerfile -t "$WEB_IMAGE" .

REALTIME_REPLICAS="${REALTIME_REPLICAS:-1}"
docker compose "${compose_profile_args[@]}" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --no-build \
  --scale realtime="$REALTIME_REPLICAS"
# Caddy 只在啟動時讀 Caddyfile；部署時明確 reload，讓路由變更立即生效。
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T caddy \
  caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
# realtime 容器重建後 Docker DNS/IP 會變；Caddy 的 dynamic upstream 可能暫存舊 IP。
# 重啟 Caddy 讓 /ws 路由立刻指向新容器，避免部署後登入卡在「正在連線課堂」。
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" restart caddy >/dev/null
printf 'Local build deployment complete: api=%s realtime=%s worker=%s web=%s replicas=%s\n' \
  "$API_IMAGE" "$REALTIME_IMAGE" "$WORKER_IMAGE" "$WEB_IMAGE" "$REALTIME_REPLICAS"
