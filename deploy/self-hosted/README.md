# ComClass self-hosted Mac Mini runbook

## Demo topology

- Public origin: `https://comclass.goluck.uk`
- Edge: existing Cloudflare Tunnel on Mac Mini
- Origin: ComClass Caddy on `127.0.0.1:8080`
- Compose project: `comclass`

The deployment is intentionally HTTP-only behind Caddy because Cloudflare Tunnel terminates public TLS. Caddy must not try to issue public certificates for the tunnel-only origin.

## Required env

Create `deploy/self-hosted/.env` on the host and keep it `chmod 600`:

```bash
COMPOSE_PROJECT_NAME=comclass
DOMAIN=:80
CADDY_HTTP_PORT=127.0.0.1:8080
CADDY_HTTPS_PORT=127.0.0.1:8443
POSTGRES_DB=comclass
POSTGRES_ADMIN_USER=comclass_admin
POSTGRES_ADMIN_PASSWORD=<openssl rand -hex 32>
APP_DB_PASSWORD=<openssl rand -hex 32>
JWT_SECRET=<openssl rand -hex 32>
GARAGE_RPC_SECRET=<openssl rand -hex 32>
GARAGE_ADMIN_TOKEN=<openssl rand -hex 32>
GARAGE_METRICS_TOKEN=<openssl rand -hex 32>
S3_BUCKET=comclass
S3_PUBLIC_ENDPOINT=https://comclass.goluck.uk
S3_ACCESS_KEY_ID=<Garage key ID, must start with GK>
S3_SECRET_ACCESS_KEY=<matching Garage secret key>
CORS_ORIGIN=https://comclass.goluck.uk
ALLOW_REGISTRATION=false
```

## Start or update

Run from the repo root:

```bash
export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd ~/workspace/comclass

docker compose \
  --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml \
  up -d --build
```

The `migrate` service applies every `packages/db/migrations/*.sql` file once and records it in `schema_migrations`; this works on an existing PostgreSQL volume, not only on first initdb. The API, realtime, and worker services wait for it to complete.

After the stack is healthy, create the Garage single-node layout and bucket once:

```bash
./deploy/self-hosted/scripts/init-garage.sh deploy/self-hosted/.env
```

`init-garage.sh` configures a single-node `dc1` layout when needed. The `S3_ACCESS_KEY_ID` must be a Garage key ID (`GK...`); create one with `docker exec <garage-container> /garage -c /etc/garage.toml key create comclass` and put its secret in `.env`.

For a release update, first check out the intended commit, then run the same command.

## Pull-based image deploy

`.github/workflows/images.yml` builds `linux/arm64` images and pushes them to GHCR on every push to `main`:

```text
ghcr.io/<owner>/comclass-api:main
ghcr.io/<owner>/comclass-realtime:main
ghcr.io/<owner>/comclass-worker:main
ghcr.io/<owner>/comclass-web:main
```

Set the four image variables in `.env`, log in to GHCR when the packages are private, then deploy without building on the host:

```bash
./deploy/self-hosted/scripts/deploy-pull.sh deploy/self-hosted/.env
```

For a private package, set `GHCR_USERNAME` and `GHCR_TOKEN` (a token with `read:packages`) in `.env`; `deploy-pull.sh` logs in through stdin so the token is not placed in the process arguments. Alternatively run `docker login ghcr.io` once before the script.

The script refuses to run unless `API_IMAGE`, `REALTIME_IMAGE`, `WORKER_IMAGE`, and `WEB_IMAGE` are all set. It runs `docker compose pull` followed by `docker compose up -d --no-build`.

If the GHCR packages stay private, build the four images on the host instead. This is the path used by the Mac Mini demo host:

```bash
PATH="$HOME/.orbstack/bin:$PATH" \
  ./deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env
```

It builds `comclass-api`, `comclass-realtime`, `comclass-worker`, and `comclass-web` from the checked-out commit, then runs `docker compose up -d --no-build`; the `migrate` service applies new migrations before the app services start.

## Media processing

The `worker` service consumes `comclass-media` jobs from Redis. It downloads the original upload from Garage, re-encodes with `sharp`, strips EXIF, stores the processed object, and marks the `media_assets` row ready. Whiteboard image elements keep only the asset id in Y.Doc; binary image data stays in S3 and is hydrated into Excalidraw on demand.

The browser reaches Garage through Caddy at `/$S3_BUCKET/*`; `S3_PUBLIC_ENDPOINT` must be the public origin (for example `https://comclass.goluck.uk`) while the worker keeps the internal `S3_ENDPOINT=http://garage:3900`.

Media and community attachments are uploaded to the `quarantine/` prefix. The worker scans them with ClamAV before processing; set `CLAMAV_HOST=clamav` and start the `scan` profile:

```bash
docker compose --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml --profile scan up -d
```

Community attachments and voice messages require ClamAV; in production the worker fails fast when `CLAMAV_HOST` is unset. The self-hosted env example sets `COMPOSE_PROFILES=scan` and `CLAMAV_HOST=clamav`. The official ClamAV image is `linux/amd64`; Apple Silicon hosts run it with OrbStack/Rosetta via `CLAMAV_PLATFORM=linux/amd64` (compose default). Ready media assets expire after `MEDIA_RETENTION_DAYS` (default 30); community attachments expire after 365 days; the worker removes expired and orphaned objects hourly.

Set `MEDIA_REQUIRE_REVIEW=true` to keep processed assets in `moderation_status=pending` until a teacher calls `POST /api/v1/media/:id/moderation` with `{"decision":"approved"}` or `{"decision":"rejected","reason":"..."}`. Pending and rejected assets do not expose a download URL.

Teachers can set `retention_policy` through `POST /api/v1/media/:id/retention`: `standard` (30 days), `extended` (365 days), or `legal_hold` (no automatic expiry and explicit deletion is blocked until the policy changes).

## TURN over TLS 與校園網路

LiveKit 的內建 TURN 可用 TURN over TLS 穿透只開放 443/TCP 的校園網路。相關環境變數：

```bash
LIVEKIT_TURN_DOMAIN=turn.example.com
LIVEKIT_TURN_TLS_PORT=5349
LIVEKIT_TURN_TLS_HOST_PORT=5349
LIVEKIT_TURN_EXTERNAL_TLS=true
LIVEKIT_TURN_CERT_FILE=/etc/livekit/certs/turn.crt
LIVEKIT_TURN_KEY_FILE=/etc/livekit/certs/turn.key
```

`.env.self-hosted.example` 預設使用 `5349/TCP` 與 `LIVEKIT_TURN_EXTERNAL_TLS=true`，不佔用 Caddy 的 443；`LIVEKIT_TURN_TLS_PORT` 未設定時 Compose 會關閉 LiveKit 的 TURN/TLS listener，讓既有冒煙與本機啟動不需要憑證。

兩種部署模式：

1. **與 Caddy 443 不衝突的 `5349/TLS`（建議）**：保持 `LIVEKIT_TURN_TLS_PORT=5349`，在防火牆放行 TCP 5349、UDP 3478 與 `LIVEKIT_TURN_RELAY_START`～`END`（預設 30000–30499）。若由 LiveKit 直接終止 TLS，設 `LIVEKIT_TURN_EXTERNAL_TLS=false`，把 `turn.crt`／`turn.key` 放到 `deploy/self-hosted/certs/`（容器內 `/etc/livekit/certs/`）；若由 Caddy 或外部反向代理終止 TLS，設 `LIVEKIT_TURN_EXTERNAL_TLS=true` 並讓代理把 TURN/TLS 連線轉到 LiveKit 的 5349 埠。
2. **獨立 `turn.<domain>:443`**：把 `LIVEKIT_TURN_DOMAIN` 設為獨立子網域（例如 `turn.example.com`），DNS 直接指向主機，`LIVEKIT_TURN_TLS_PORT=443` 且 `LIVEKIT_TURN_TLS_HOST_PORT=443`（前者是 LiveKit 容器內監聽埠，後者是對外埠映射），並把主機 443 留給 TURN/TLS（Caddy 的公開入口可改走其他埠或由 Cloudflare Tunnel 轉入本機 HTTP）。憑證與 `LIVEKIT_TURN_EXTERNAL_TLS` 的設定方式同上。`LIVEKIT_TURN_TLS_PORT=0` 或留空時 Compose 仍使用 `LIVEKIT_TURN_TLS_HOST_PORT` 預設 5349 做安全映射，不會出現 `0:0/tcp`。

**Cloudflare Tunnel 注意事項**：Cloudflare Tunnel 只轉送設定的 HTTP(S)／WebSocket 主機名稱，不會轉送任意 UDP（ICE／TURN UDP、relay 埠）或原始 TURN/TLS TCP 連線。學校若把網站放在 Cloudflare Tunnel 後面，仍必須另外提供可直達的 TURN 端點（例如獨立 `turn.<domain>` 的 DNS 指向主機並開放上述 TCP/UDP 埠，或放在有公網 IP 的獨立中繼主機）；不能只靠 Cloudflare Tunnel 讓 LiveKit TURN 生效。若校園網路只開放 443/TCP，請使用獨立 `turn.<domain>:443` 或由反向代理轉送 5349/TLS，並確認 LiveKit 對外宣告的 `LIVEKIT_TURN_DOMAIN` 與憑證主機名稱一致。

LiveKit 容器會把 `deploy/self-hosted/certs` 唯讀掛載到 `/etc/livekit/certs`；此目錄只保留說明檔，憑證私鑰不得提交到版本控制。媒體 token 端點會回傳非敏感的 `turnTlsEnabled` 旗標，前端預檢僅用它顯示白話提示，不會阻止加入。

## Verification

```bash
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS https://comclass.goluck.uk/healthz
curl -fsS http://127.0.0.1:3002/metrics | head

docker compose --env-file deploy/self-hosted/.env -f deploy/self-hosted/docker-compose.yml ps
```

A public browser smoke should log in as the seeded demo teacher, create a lesson, pair a projector, join two students, lock/unlock the screen, and submit quiz answers through `https://comclass.goluck.uk`. Public registration is disabled with `ALLOW_REGISTRATION=false`; use `demo@comclass.goluck.uk` / `Demo1234!` after `reset-demo.sh`.

## Realtime scaling

Set `REALTIME_REPLICAS` (default `1`) and run the deploy script; it passes `--scale realtime=<n>` to Compose. Caddy resolves every replica through the Compose service DNS and uses `lb_policy uri_hash` on `/ws/*`, so the session id in `/ws/whiteboard/<sessionId>` pins a session to one replica.

`apps/realtime` uses the same `REDIS_URL` for room events and Hocuspocus cross-replica whiteboard sync. Multiple replicas therefore stay in sync through Redis; `WHITEBOARD_REDIS_ENABLED` must be `true` when `REALTIME_REPLICAS > 1`. A single-replica demo may set it to `false` to avoid the extra pub/sub hop.

Failover check:

```bash
ssh <host> "cd ~/workspace/comclass && BASE_URL=http://127.0.0.1:8080 WS_URL=ws://127.0.0.1:8080 DEMO_EMAIL=demo@comclass.goluck.uk DEMO_PASSWORD='Demo1234!' CLIENTS=10 node tests/load/m2-whiteboard-2replica-failover.mjs"
# wait for READY_FOR_FAILOVER, then kill the replica with the most connections
```

The expected final line is `FAILOVER_PASS ... sizes=11,11,...`.

To measure cross-node Yjs propagation directly, bypass Caddy and pass the two container IPs:

```bash
WS_URLS=ws://<replica-1-ip>:3002,ws://<replica-2-ip>:3002 \
BASE_URL=http://127.0.0.1:8080 CLIENTS=30 ROUNDS=5 \
node tests/load/m2-whiteboard-cross-node.mjs
```

This verifies the Redis extension itself; normal traffic stays sticky to one replica.

## Local OIDC with Dex

Start the optional Dex profile and set the matching API env values:

```bash
docker compose --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml --profile oidc up -d dex
```

The checked-in Dex config uses issuer `http://127.0.0.1:5556/dex`, client `comclass`, redirect `http://127.0.0.1:3000/api/v1/auth/oidc/dex/callback`, and a local test user `teacher@example.com` / `password`. These are development-only values, not production secrets.

Set in `.env`:

```bash
OIDC_REDIRECT_BASE_URL=http://127.0.0.1:3000
OIDC_DEFAULT_ORG_SLUG=demo
OIDC_ALLOWED_EMAIL_DOMAINS=example.com
OIDC_DEX_CLIENT_ID=comclass
OIDC_DEX_CLIENT_SECRET=comclass-local-dev-secret
OIDC_DEX_ISSUER=http://127.0.0.1:5556/dex
```

If the API itself runs inside Compose, use `http://host.docker.internal:5556/dex` for `OIDC_DEX_ISSUER` and keep the redirect URI reachable from the browser at the API origin.

## Performance scope

Run `tests/load/m1-room-120.js` against the local origin or an SSH tunnel to the host. A public Cloudflare path can exceed the 300ms p95 gate because of Internet and edge latency; public URL checks are for functional smoke, not the M1 latency gate.

## Backup

Manual backup:

```bash
./deploy/self-hosted/scripts/backup.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups
```

The backup includes `postgres-<stamp>.dump` (`POSTGRES_DB`), `hub-postgres-<stamp>.dump` (`HUB_DB_NAME`, default `comclass_hub`, when that database exists), and `garage-<stamp>.tar.gz` (Garage `data/` plus `meta/`). Dumps and archives are written to `.tmp` files and atomically moved into place; old artifacts are removed after `BACKUP_RETENTION_DAYS` (default 14). The Garage image has no shell or tar, so the script copies those directories to a temporary host directory before archiving. No database or Garage credentials are printed.

The Mac Mini demo host runs a daily launchd backup at 04:45:

```bash
launchctl print gui/501/com.goluck.comclass-backup
```

Logs:

```bash
tail -f ~/Library/Logs/comclass-backup.log
tail -f ~/Library/Logs/comclass-backup.err.log
```

## Demo reset

The demo host should set `ALLOW_REGISTRATION=false` after seeding and expose only the prepared demo account.

Destructive reset and reseed:

```bash
CONFIRM_RESET=comclass-demo \
  ./deploy/self-hosted/scripts/reset-demo.sh
```

Demo teacher login after reset:

```text
demo@comclass.goluck.uk / Demo1234!
```

The seeded lesson contains class, group, and individual whiteboard blocks.

## Restore

Restore is destructive and replaces the current database, optionally the Hub database, and Garage metadata/data.

Backward-compatible 4-argument restore (main database + Garage only):

```bash
./deploy/self-hosted/scripts/restore.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups \
  postgres-YYYYMMDDTHHMMSSZ.dump \
  garage-YYYYMMDDTHHMMSSZ.tar.gz
```

Restore both databases with the fifth positional argument or `--hub-dump`:

```bash
./deploy/self-hosted/scripts/restore.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups \
  postgres-YYYYMMDDTHHMMSSZ.dump \
  garage-YYYYMMDDTHHMMSSZ.tar.gz \
  hub-postgres-YYYYMMDDTHHMMSSZ.dump

# 等價寫法
./deploy/self-hosted/scripts/restore.sh \
  deploy/self-hosted/.env \
  ~/workspace/comclass-backups \
  postgres-YYYYMMDDTHHMMSSZ.dump \
  garage-YYYYMMDDTHHMMSSZ.tar.gz \
  --hub-dump hub-postgres-YYYYMMDDTHHMMSSZ.dump
```

When a Hub dump is supplied, `restore.sh` restores `HUB_DB_NAME` (default `comclass_hub`), re-grants `comclass_hub_app` table/sequence/function privileges, revokes `PUBLIC CONNECT` (and `comclass_app` CONNECT) on the Hub database, and verifies the grant state before restarting services. Run restore only against a verified backup and never against the production database during drills; use an isolated Compose project for DR testing.

## Rollback

```bash
git checkout <previous-release-sha>

docker compose \
  --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml \
  up -d --build
```

Do not run `docker compose down -v` unless the goal is to destroy local demo data.
