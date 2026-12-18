# TANet 443 TURN/TLS 穿透與 Demo／正式雙實例運維手冊（2026-12-18）

> 適用版本：ComClass `main`（M10-C 運維文件）  
> 目的：讓學校在僅開放 TCP 80/443 的嚴格防火牆環境仍可進行 WebRTC 課堂媒體；並提供同一開源 repo 拆分 `comclass.org` 正式站與 `comclass.goluck.uk` Demo 站的獨立 Compose 運維方式。

## 一、Cloudflare Tunnel 與 WebRTC 媒體的邊界（必讀）

- **Cloudflare Tunnel 只轉送 HTTP/HTTPS 與 WebSocket，不轉送 UDP/WebRTC 媒體封包**。`comclass.org`、`learn.comclass.org` 的 HTTP API、Whiteboard/Realtime WSS 與頁面可經 Tunnel 進入，但 LiveKit 的 RTP/RTCP 媒體不會經 Tunnel 轉送。
- 進入學校網路若只允許 TCP 80/443，必須讓 LiveKit 的 **TURN over TLS 直接暴露於公網 `turn.<domain>:443`**，不能只依賴 Cloudflare Tunnel。
- 建議 DNS：
  - `turn.comclass.org` 以 **A/AAAA 直指正式主機公網 IP**（不要開 Cloudflare 橘色 Proxy；Tunnel 也不會轉送 TURN）。
  - 若使用 Cloudflare，僅使用 DNS-only 或另行評估 Cloudflare Spectrum（非本手冊預設方案）。
- 防火牆／安全群組至少允許：
  - **TCP 443 inbound**：TURN/TLS（`turn.<domain>:443`）。
  - **UDP 30000–30499 inbound**：TURN relay 埠範圍（`LIVEKIT_TURN_RELAY_START`／`END`）；若學校端僅允許 443，仍需在公網主機端保留 relay 埠，讓 TURN/TLS 會話可配置 relay candidate。
  - 若學校允許 UDP，可另外開放 LiveKit RTC `7882–8121/udp`、TURN UDP `3478/udp`；不是嚴格 443-only 的必要條件，但可降低 relay 使用率。
- **主機 port 443 只能有一個服務監聽**：本 repo 的 Caddy 預設會映射 host `CADDY_HTTPS_PORT`（預設 443）；若 LiveKit TURN/TLS 要使用 host 443，請把 Caddy HTTPS host port 改為 8443（或依實際反向代理需求調整），確認 `ss -ltnp`／`lsof -iTCP:443` 只有 LiveKit 或其前置終止 TLS 的代理。Cloudflare Tunnel 只需要 Caddy HTTP :80，正式站目前 `DOMAIN=:80`。

## 二、LiveKit TURN/TLS 443 標準配置

### 1. 憑證取得與放置

- 憑證必須包含 `turn.<domain>` 的 SAN（例如 `turn.comclass.org`）。可用 DNS-01 的 ACME 用戶端（certbot、lego、acme.sh）取得，避免占用 80/443 的 HTTP-01 驗證：
  ```bash
  # 範例：certbot DNS-01（依實際 DNS provider 外掛調整）
  sudo certbot certonly --manual --preferred-challenges dns \
    -d turn.comclass.org
  ```
- 將 fullchain 與私鑰放到 repo 的 `deploy/self-hosted/certs/`（Compose 會掛載到容器內 `/etc/livekit/certs:ro`）：
  ```bash
  install -d -m 750 deploy/self-hosted/certs
  sudo install -m 644 /etc/letsencrypt/live/turn.comclass.org/fullchain.pem \
    deploy/self-hosted/certs/turn.crt
  sudo install -m 600 /etc/letsencrypt/live/turn.comclass.org/privkey.pem \
    deploy/self-hosted/certs/turn.key
  ```
- 確認 `turn.crt` 權限可被 LiveKit 容器讀取（容器內 `/etc/livekit/certs/turn.crt`、`turn.key`），憑證到期前需更新並重啟 LiveKit。

### 2. `.env` 設定（實際變數名稱以本 repo 為準）

在 `deploy/self-hosted/.env` 設定以下非密鑰／路徑設定（不要輸出或提交 `.env` 內容）：

```dotenv
LIVEKIT_TURN_DOMAIN=turn.comclass.org
LIVEKIT_TURN_TLS_PORT=443
LIVEKIT_TURN_TLS_HOST_PORT=443
LIVEKIT_TURN_EXTERNAL_TLS=false
LIVEKIT_TURN_CERT_FILE=/etc/livekit/certs/turn.crt
LIVEKIT_TURN_KEY_FILE=/etc/livekit/certs/turn.key
LIVEKIT_TURN_RELAY_START=30000
LIVEKIT_TURN_RELAY_END=30499
CADDY_HTTPS_PORT=8443
```

說明：
- 本 repo 的 LiveKit 設定使用 `LIVEKIT_TURN_CERT_FILE`／`LIVEKIT_TURN_KEY_FILE`（不是 `LIVEKIT_TURN_TLS_CERT_FILE`；若派工單使用後者，請以 repo 與 Compose 實際變數為準）。
- `LIVEKIT_TURN_EXTERNAL_TLS=false`：由 LiveKit 自己終止 TLS（標準 `turn.<domain>:443` 直連方案）。
- 若改由外部 reverse proxy 終止 TLS，才設 `LIVEKIT_TURN_EXTERNAL_TLS=true`，並由該 proxy 監聽 443 轉發至 LiveKit TURN 埠；本手冊預設使用 LiveKit 直連。
- `LIVEKIT_TURN_TLS_PORT` 與 `LIVEKIT_TURN_TLS_HOST_PORT` 都要是 `443`，避免出現 host `0:0/tcp` 或容器監聽與 host 映射不一致。
- `deploy/self-hosted/docker-compose.yml` 的 livekit 服務會把 `${LIVEKIT_TURN_TLS_HOST_PORT:-5349}:${LIVEKIT_TURN_TLS_HOST_PORT:-5349}/tcp` 映射到 host；請確認 `CADDY_HTTPS_PORT` 已避開 443。

### 3. 重啟與 443 端點驗證

```bash
cd /Users/kaecer/workspace-2/comclass
export PATH="$HOME/.orbstack/bin:$PATH"   # 若為 Mac Mini OrbStack 環境
docker compose --profile scan --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml up -d livekit caddy

# 1) 主機 port 檢查：443 應由 livekit（或指定的 TLS 終止代理）持有，不是 Caddy
lsof -nP -iTCP:443 -sTCP:LISTEN

# 2) TLS 握手與憑證 SAN 檢查（從外部網路或 4G/熱點測試）
openssl s_client -connect turn.comclass.org:443 -servername turn.comclass.org -tls1_2 </dev/null 2>&1 \
  | openssl x509 -noout -subject -issuer -dates -ext subjectAltName

# 3) 確認 DNS 直指公網 IP，不是 Cloudflare 橘色代理
dig +short turn.comclass.org

# 4) 容器日誌確認 TURN 已啟用
docker compose --profile scan --env-file deploy/self-hosted/.env \
  -f deploy/self-hosted/docker-compose.yml logs --tail=100 livekit | grep -i turn
```

- 從學校網路（只開 80/443）與外部 4G 各測一次：可連線課堂並取得媒體（或由 TURN relay 中繼），且 `openssl s_client` 握手成功、憑證 SAN 包含 `turn.comclass.org`。
- 可檢查 API 發給前端的 LiveKit token 回傳 `turnTlsEnabled=true`（Wave 2 起 token 只回 boolean，不外洩憑證）；若為 false，表示 `LIVEKIT_TURN_TLS_PORT` 仍為 0 或設定未載入。

### 4. 降級預期與失敗處理

- 若 `turn.<domain>:443` 不可達或憑證錯誤：
  - HTTP/WSS 控制面（課堂控制、白板、作答、匿名投影）仍可經 Caddy 80/443 + Cloudflare Tunnel 運作。
  - WebRTC 媒體可能只能嘗試直連 UDP/TCP 候選；嚴格只開 443 的學校網路可能無法建立音訊／視訊，系統會顯示弱網／連線降級提示，但**不應阻擋加入課堂**（Wave 2 預檢設計）。
  - 教師應有備援：改用單班投影、板書或課後錄影；不要假設 Tunnel 會轉送媒體。
- 憑證到期、port 443 被 Caddy 占用、或 `LIVEKIT_TURN_TLS_PORT=0` 都會造成相同降級；部署後務必從校外網路實測 `openssl s_client`。

## 三、同一 repo 拆分 Demo 與正式雙實例

> 目標：`comclass.org`（正式，含 `learn.comclass.org`）與 `comclass.goluck.uk`（Demo）完全獨立：獨立 Compose project、獨立 PostgreSQL/Garage volumes、獨立 Caddy host port、獨立 Cloudflare Tunnel ingress；Demo 可執行 `reset-demo.sh` 而不影響正式資料。

### 1. 獨立環境檔

複製正式 `.env` 為 `deploy/self-hosted/.env.demo`（不提交版控，不輸出內容），至少調整：

```dotenv
COMPOSE_PROJECT_NAME=comclass-demo
POSTGRES_DB=comclass_demo
HUB_DB_NAME=comclass_hub_demo
S3_BUCKET=comclass-demo
HUB_S3_BUCKET=comclass-hub-demo
CADDY_HTTP_PORT=18080
CADDY_HTTPS_PORT=18443
DOMAIN=:80
HUB_DOMAIN=learn-demo.comclass.goluck.uk
PUBLIC_BASE_URL=https://comclass.goluck.uk
CORS_ORIGIN=https://comclass.goluck.uk,https://learn-demo.comclass.goluck.uk
API_IMAGE=comclass-demo-api:latest
REALTIME_IMAGE=comclass-demo-realtime:latest
WORKER_IMAGE=comclass-demo-worker:latest
WEB_IMAGE=comclass-demo-web:latest
HUB_API_IMAGE=comclass-demo-hub-api:latest
LIVEKIT_TURN_TLS_HOST_PORT=15349
LIVEKIT_TURN_RELAY_START=31000
LIVEKIT_TURN_RELAY_END=31499
```

- 所有密鑰（`JWT_SECRET`、`HUB_JWT_SECRET`、`HUB_BRIDGE_HMAC_SECRET`、`POSTGRES_ADMIN_PASSWORD`、`APP_DB_PASSWORD`、`HUB_APP_DB_PASSWORD`、`GARAGE_*`、`S3_*`、`LIVEKIT_API_*`）在 `.env.demo` 使用**全新獨立值**，不與正式共用。
- 獨立 image tags 可避免重建 Demo 時替換正式 image tag；即使共用 repo，容器與 volumes 仍由 `COMPOSE_PROJECT_NAME` 隔離（例如 `comclass-demo_pgdata`、`comclass-demo_garage_data`、`comclass-demo_garage_meta`）。

### 2. 同機第二實例的 host port 衝突處理

`docker-compose.yml` 的 `livekit` 與 `dex` 有固定 host port；若 Demo 與正式跑在同一台主機，請用 Compose override 覆寫 host ports（Compose v2.24+ 可用 `!override`）：

```yaml
# /opt/comclass/deploy/self-hosted/docker-compose.demo.override.yml
services:
  dex:
    ports: !override
      - "15556:5556"
  livekit:
    ports: !override
      - "17880:7880"
      - "17881:7881"
      - "17882-18121:7882-8121/udp"
      - "13478:3478/udp"
      - "15349:5349/tcp"
      - "31000-31499:30000-30499/udp"
```

> 若 Docker Compose 版本不支援 `!override`，請在獨立主機／VM 執行 Demo，或使用專用的 demo compose 檔；不要在正式 `.env` 上覆寫任何 port。

### 3. 啟動、Tunnel ingress 與 reset

```bash
# Demo 啟動（在 repo 根目錄；使用 .env.demo）
bash deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env.demo
# 若使用 override，請以相同 env 檔搭配 override 啟動（或把 override 納入部署 wrapper）

# Garage 初始化（只初始化 Demo 專案與 Demo buckets）
COMPOSE_PROJECT_NAME=comclass-demo bash deploy/self-hosted/scripts/init-garage.sh deploy/self-hosted/.env.demo

# Cloudflare Tunnel（獨立 config 或同一 config 增加 ingress，host 指向 Demo Caddy port 18080）
# ingress 範例：
#   - hostname: comclass.goluck.uk
#     service: http://127.0.0.1:18080
#   - hostname: learn-demo.comclass.goluck.uk
#     service: http://127.0.0.1:18080
# 修改 cloudflared config 前先備份；重啟 cloudflared 後檢查 tunnel connections。

# Demo 重置（只影響 COMPOSE_PROJECT_NAME=comclass-demo 的 POSTGRES_DB=comclass_demo）
CONFIRM_RESET=comclass-demo bash deploy/self-hosted/scripts/reset-demo.sh deploy/self-hosted/.env.demo
```

- `reset-demo.sh` 已改為讀取 env 檔的 `COMPOSE_PROJECT_NAME`、`POSTGRES_DB`、`POSTGRES_ADMIN_USER`；**切勿**對正式 `.env` 執行 `CONFIRM_RESET=comclass-demo`。
- 備份與還原同樣以 env 檔區分：Demo 使用 `backup.sh deploy/self-hosted/.env.demo ~/workspace/comclass-demo-backups` 與 `restore.sh deploy/self-hosted/.env.demo ...`；正式與 Demo 的備份目錄、volumes、DB 名稱皆分離。
- 驗收隔離：在 Demo 執行 reset 後，正式站查詢 `comclass` 與 `comclass_hub` 的資料筆數／內容不應改變；以 `docker volume ls | grep comclass` 確認兩個 project 前綴的 volumes 同時存在且不共用。
