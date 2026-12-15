# ComClass M7.8 R3＋M8.2 生產部署與煙測紀錄（2026-12-16）

- 部署目標：Mac Mini（`kaecer@100.65.194.77`；本次由辦公室網域外連線，`kmacmini` mDNS 無法解析，改用 Tailscale IP）
- Repo：`~/workspace/comclass`（`/Users/kaecer/workspace/comclass`）
- 本次上線 commit：main `4d4d39c`，含：
  - PR #129 `5dbf3cb`：M8A 歷程匯出端點存取邊界強化（先前已合併、本次一併部署）
  - PR #131 `8cb545d`：M7.8 R3＋M8.2 學習交流社群、週課表、行事曆與 14 鍵模組開關
  - PR #132 `4d4d39c`：ClamAV 官方 image 指定 `linux/amd64` platform（本次部署阻塞修正）
- 生產網址：`https://comclass.goluck.uk/`

## 1. 部署前準備

### 本機與 Mac Mini 對齊
- MacBook：`git checkout main && git pull --ff-only origin main` → `8cb545d`，後續再 fast-forward 至 `4d4d39c`。
- Mac Mini：`git fetch origin && git pull --ff-only origin main` → `8cb545d`，後續再 fast-forward 至 `4d4d39c`。

### `.env` 檢查（只補缺值，未改任何既有密鑰）
- 既有密鑰（`POSTGRES_ADMIN_PASSWORD`、`APP_DB_PASSWORD`、`JWT_SECRET`、Garage 金鑰、LiveKit 金鑰、AI／LLM 金鑰等）皆確認為 SET，未輸出、未改動。
- 補上：
  - `COMPOSE_PROFILES=scan`
  - `CLAMAV_HOST=clamav`
  - `CLAMAV_PORT=3310`

### 首次部署失敗與修正（PR #132）
- 第一次執行 `deploy/self-hosted/scripts/deploy-local.sh`：四個 image 建置成功，但在 `docker compose --profile scan up` 拉取 ClamAV 時失敗：
  - `Image clamav/clamav:stable Error no matching manifest for linux/arm64/v8`
- 原因：官方 `clamav/clamav:stable` 僅提供 `linux/amd64` manifest；Mac Mini 為 arm64（OrbStack）。已實測 OrbStack 的 `--platform linux/amd64` 模擬可執行（`alpine:3.20` 回傳 `x86_64`）。
- 修正 PR #132（CI 3/3 全綠，已 Squash Merge 至 main `4d4d39c`）：
  - `deploy/self-hosted/docker-compose.yml`：`clamav` service 新增 `platform: ${CLAMAV_PLATFORM:-linux/amd64}`
  - `.env.self-hosted.example` 與 `scripts/smoke-self-hosted.sh` 補 `CLAMAV_PLATFORM=linux/amd64`；README 說明。

## 2. 部署結果

- 執行：Mac Mini `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
- 結果：成功（`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`）。
- 部署流程中：
  - `comclass-migrate-1` 執行完成（套用 migration 0031）
  - `api`、`realtime`×2、`worker`、`web` 重建啟動
  - `clamav`（`scan` profile）建立並啟動
  - Caddy reload 並重啟（`/ws/community/*` 路由生效）

## 3. 容器層驗證

`docker compose --profile scan ps` 摘要（部署後約 30 秒）：

| 容器 | 服務 | 狀態 | 健康 | 重啟次數 |
|---|---|---|---|---|
| comclass-api-1 | api | running | healthy | 0 |
| comclass-caddy-1 | caddy | running | healthy | 0 |
| comclass-clamav-1 | clamav | running | healthy | 0 |
| comclass-egress-1 | egress | running | — | — |
| comclass-garage-1 | garage | running | healthy | — |
| comclass-livekit-1 | livekit | running | — | — |
| comclass-postgres-1 | postgres | running | healthy | — |
| comclass-realtime-1 | realtime | running | healthy | 0 |
| comclass-realtime-2 | realtime | running | healthy | 0 |
| comclass-redis-1 | redis | running | healthy | — |
| comclass-web-1 | web | running | healthy | 0 |
| comclass-worker-1 | worker | running | 無 healthcheck | 0 |

- `worker` 日誌：`import worker started`、`impact worker started`、`maintenance: expiredAssets=0 orphanObjects=0 expiredGuests=0`；無 `NODE_ENV=production` 缺 `CLAMAV_HOST` 的 fail-fast 重啟迴圈。
- `clamav` 日誌：`socket found, clamd started.`；`healthy`。
- 註：`worker` 在測試期間有一筆測試附件因未成功上傳物件，日誌出現 `NoSuchKey` 並將該附件標為 `failed`（詳見第 5 節）；屬測試操作失誤，非部署缺陷，該測試列已清理。

## 4. 資料庫層驗證

### Migration
- `schema_migrations` 查得 `0031_m78r3_m82_community.sql`，套用時間 `2026-12-15 22:32:18.387481+00`。

### RLS（7 張新表）
查詢 `pg_class`：`relrowsecurity = true AND relforcerowsecurity = true` 全數成立。

| 表名 | relrowsecurity | relforcerowsecurity |
|---|---|---|
| `community_attachments` | t | t |
| `community_group_members` | t | t |
| `community_group_user_prefs` | t | t |
| `community_groups` | t | t |
| `community_messages` | t | t |
| `community_pins` | t | t |
| `user_course_visual_prefs` | t | t |

- 7 張表皆存在（`information_schema.tables` 計數 = 7）。
- 觀察（非阻斷）：PostgreSQL 回報既有資料庫 collation version mismatch（建立時 2.36、目前 OS 2.41）；不影響本次 migration 與 RLS 驗證。

## 5. PR #129（M8A 匯出安全硬化）煙測

使用 `https://comclass.goluck.uk` 與 demo 帳號（`demo-teacher`、`demo-student`、`demo-parent`）。

| 情境 | 結果 |
|---|---|
| 未帶 token 下載匯出檔 `/api/v1/artifact-exports/:id/download` | `401`（未認證；已如實記錄） |
| 教師下載既有 portfolio 匯出檔（正向對照） | `200`（含簽名 URL） |
| 學生要求匯出 `parent_report` | `404` |
| 家長要求匯出 `portfolio_draft` | `404` |
| 學生列表 `parent_report` 匯出 | `404` |
| 學生下載發布前建立的舊 portfolio 匯出檔 | `404` |
| 家長下載 portfolio 匯出檔 | `404` |
| 課程覆寫 `portfolio_draft=false`、`parent_digest=false` 後：學生要求匯出 portfolio | `404` |
| 同上：學生下載舊 portfolio 匯出 | `404` |
| 同上：家長要求匯出 parent_report | `404` |
| 同上：教師列表匯出（正向對照） | `200` |
| 還原課程覆寫（`resetKeys`） | `200`，`courseModuleFlags=null`，effective `portfolio_draft=true`、`parent_digest=true` |

結論：已認證但角色×artifactType 錯配、發布前舊匯出、對應 module_flags 關閉者皆回 `404`；未帶 token 為 `401`（認證層）。

## 6. PR #131（M7.8 R3＋M8.2）功能與安全煙測

### 公開行事曆與 R3 API
| 項目 | 結果 |
|---|---|
| `GET /api/v1/public/calendar/feed.ics` | `200`、`Content-Type: text/calendar; charset=utf-8`、含 `BEGIN:VCALENDAR` 與 `END:VCALENDAR` |
| `GET /api/v1/schedules/week`（teacher） | `200` |
| `GET /api/v1/schedules/week`（student） | `200` |
| `GET /api/v1/schedules/week`（admin） | `200` |
| `GET /api/v1/admin/module-flags`（admin） | `200`，14 鍵含 `student_group_start`（值 `false`） |
| `GET /api/v1/admin/module-flags`（teacher） | `403` |

### 社群 WS token 與 Caddy WebSocket
| 項目 | 結果 |
|---|---|
| `POST /api/v1/community/groups/:id/ws-token`（teacher） | `200`，`expiresInSeconds=600`；payload `scope=community`、`groupId` 綁定 |
| 以 community token 呼叫一般 API `/api/v1/schedules/week` | `403`（`社群即時憑證不可存取一般 API`） |
| 以 community token 呼叫 `/api/v1/auth/me` | `403` |
| 經 Caddy 連線 `wss://comclass.goluck.uk/ws/community/:groupId?token=...` | 成功握手，收到 `{"type":"community.ready","groupId":"...","latestMessageAt":null}` |

### 社群附件上傳 → ClamAV → 下載
- 群組：demo 三年二班交流群組（`ca9b0c77-67cb-4550-b38b-c50919495dfd`）。

| 步驟 | 結果 |
|---|---|
| 建立附件（`POST /community/groups/:id/attachments`） | `201`，狀態 `pending` |
| pending 狀態下載 `/community/attachments/:id/download` | `404` |
| 第一次測試上傳 | 因本機執行遠端 docker 指令時 PATH 未含 OrbStack 導致未上傳物件；finalize 後 Worker 回報 `NoSuchKey`，附件轉 `failed`；該列已清理 |
| 第二次測試：直接 PUT 上傳 URL | `200` |
| finalize（`POST .../finalize`） | `202`，狀態 `scanning` |
| 掃描前／進行中下載 | `404` |
| Worker ClamAV 掃描完成 | `GET /community/attachments/:id` → `status=ready` |
| ready 後下載 | `200`，取得簽名 URL，下載內容 42 bytes 且與上傳內容一致 |
| 清理 | 刪除 S3 物件 3 個（ready 的 `community/...` 與 quarantine 路徑）＋ DB 測試列 2 筆；查詢剩餘 0 筆 |

### 首頁與主要路由
| 路由 | 結果 |
|---|---|
| `GET /` | `200` |
| `GET /login` | `200` |
| `GET /app` | `200` |
| `GET /teacher/community` | `200` |
| `GET /school/calendar` | `200` |

## 7. 結論與待辦

- Mac Mini 統一部署完成：PR #129（M8A 匯出安全硬化）＋ PR #131（M7.8 R3＋M8.2）＋ PR #132（ClamAV arm64 部署修正）皆已上線。
- 容器、DB migration／RLS、PR #129 與 PR #131 煙測全數通過（除已如實記錄的未帶 token 401 與一次測試操作失誤）。
- 後續待辦：
  - M4 實作後主觀視覺審查仍待補（先前 MiniMax Token Plan 429；已以 Playwright 5 載具實拍＋WCAG AA 替代並如實記載於 `docs/design/2026-12-16-m78r3-m82-visual-review.md`）。
  - 既有 PostgreSQL collation version mismatch 觀察項可於後續維護窗處理。
