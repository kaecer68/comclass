# 階段 C-1／C-2 合併、Mac Mini 多網域上線與三層煙測紀錄（2026-12-18）

## 合併紀錄

- PR #151（`feat/brand-landing-hub-funnel`）：C-1 收口微調 commit `3771182` 推回，CI 3/3 綠後 Squash Merge 至 `main`：`e9622e4`；遠端分支已刪除。
  - 教師教案頁卡片標題改為「延伸免費資源：班聯網 Learn Hub」。
  - `HubShell` 於 `learn.*` 主機以絕對連結導回主站根網域；一般網域維持 `Link to="/"`。
- PR #152（`feat/multi-domain-comclass-org`）：commit `7aebc35`，CI 3/3 綠後 Squash Merge 至 `main`：`77e9002`；遠端分支已刪除。
  - 新增共用 `parseCorsOrigin` 並套用 API／Hub API。
  - `Caddyfile` 的 `HUB_DOMAIN` 站點改為 `http://{$HUB_DOMAIN:learn.localhost}`；compose caddy service 補傳 `HUB_DOMAIN`。

## Cloudflare Tunnel（Mac Mini）

- 已備份 `~/.cloudflared/config.yml` 為 `config.yml.bak-c2-20261218133155`。
- 於 catch-all 前新增 ingress，完整保留既有 `*.goluck.uk` 與 `comclass.goluck.uk`：
  - `hostname: comclass.org` → `service: http://127.0.0.1:8080`
  - `hostname: learn.comclass.org` → `service: http://127.0.0.1:8080`
- `launchctl kickstart -k gui/$(id -u)/com.goluck.cloudflared` 重啟成功，service running（pid 35874）。
- `~/.cloudflared/cloudflared.log` 確認 4 條 Registered tunnel connection（connIndex 0–3，tpe05／tpe02）。
- 既有公開服務抽查：`atlas.goluck.uk` 200、`member.goluck.uk` 200、`bot.goluck.uk` 404（服務回應）、`git.goluck.uk` 302。

## Mac Mini `.env` 更新（僅非密鑰網址變數）

只修改以下四個非密鑰變數，未輸出／未改動任何密碼、JWT、S3、LiveKit 或 AI 金鑰；`DOMAIN=:80` 維持不變：

- `CORS_ORIGIN=https://comclass.org,https://learn.comclass.org,https://comclass.goluck.uk`
- `PUBLIC_BASE_URL=https://comclass.org`
- `S3_PUBLIC_ENDPOINT=https://comclass.org`
- `HUB_DOMAIN=learn.comclass.org`

## Caddy 設定驗證

- 以 `caddy:2-alpine` 執行 `caddy validate --config - --adapter caddyfile`，環境 `DOMAIN=:80`、`HUB_DOMAIN=learn.comclass.org`：`Valid configuration`。
- 驗證輸出只有 HTTP server（`server is listening only on the HTTP port, so no automatic HTTPS will be applied`），無 HTTPS／ACME server，符合 Cloudflare Tunnel 僅打 `:80` 的架構。
- Mac Mini 實機 `curl -H "Host: ..." http://127.0.0.1:8080`：
  - `comclass.org`：root 200、hub-api 200、api 200
  - `learn.comclass.org`：root 200、hub-api 200、api 200
  - `comclass.goluck.uk`：root 200、hub-api 200、api 200

## 部署結果

- Mac Mini 同步至 `77e9002`，執行 `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（`--profile scan`、realtime 2 replicas），exit 0。
- 容器層：
  - `api`／`hub-api`／`web`／`caddy`／`clamav`／`garage`／`postgres`／`realtime-1`／`realtime-2`／`redis`：healthy
  - `worker`：running，RestartCount=0
  - `livekit`：running，RestartCount=0，error/fatal/panic 日誌數 0
  - `caddy` 日誌無 error／panic／ACME 訊息

## 公開網域實測

- `https://comclass.org/`：200，實際渲染新品牌首頁 `One World, One Classroom`，並顯示 4 張 Learn Hub 活教案精選卡（4 個「試看這堂課」）。
- `https://learn.comclass.org/`：200，自動進入 Learn Hub 探索首頁，顯示 4 筆台灣 K12 示範教案（「共 4 份資源」）；頁首「進入校內教室」`href=https://comclass.org/`。
- `https://www.comclass.org/`：301 → `https://comclass.org/`。
- `https://comclass.goluck.uk/`：200，持續正常。

## 跨網域 CORS 實測

- `Origin: https://comclass.org`：
  - `OPTIONS /api/v1/auth/login` → 204，`Access-Control-Allow-Origin: https://comclass.org`
  - `GET /api/v1/public/live-sessions` → 200，ACAO 同上
  - `OPTIONS /hub-api/v1/resources` → 204，ACAO 同上
  - `GET /hub-api/v1/resources?limit=4` → 200，ACAO 同上，回傳 4 筆
- `Origin: https://learn.comclass.org`：
  - `OPTIONS /api/v1/auth/login` → 204，ACAO `https://learn.comclass.org`
  - `GET /api/v1/public/live-sessions` → 200，ACAO 同上
  - `OPTIONS /hub-api/v1/resources` → 204，ACAO 同上
  - `GET /hub-api/v1/resources?limit=4` → 200，ACAO 同上，回傳 4 筆

## 資料保留

- 本次驗證僅讀取公開頁面與 API，未建立暫存驗證資料。
- 查詢確認 4 筆台灣 K12 示範資源完整保留：seed 教師 1、資源 4、版本 4、檢核點 5、課綱／版本標籤 4。
