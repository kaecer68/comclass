# M10-C 災難復原演練與試點準備進度（2026-12-18）

> 分支：`feat/m10c-dr-and-pilot-kit`（自 PR #156 合併後 `main` `9f24156` 切出）  
> 狀態：M10-C 實作、DR 演練與文件完成；本機全量驗證進行中；PR 待 GitHub CI 3/3 綠後回報 t1，**先不合併、先不部署 Mac Mini**。

## 第一段：PR #156（M10-B）合併、部署與安全標頭實測

- PR #156（head `ac24fdb`）GitHub CI 3/3 綠後已 Squash Merge 至 `main`：`9f24156 feat(security): M10-B 資安強化與教育體系合規自檢 (#156)`；已刪除遠端 `feat/m10b-security-hardening`。
- 本機與 Mac Mini（`kaecer@kmacmini`）同步至 `9f24156`；Mac Mini 執行 `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`）exit 0；未輸出、未改動 `.env` 既有密鑰。
- 生產容器：全數 healthy；`worker` RestartCount=0、`livekit` RestartCount=0。
- 線上安全標頭實測（`curl -sI`）：
  - `https://comclass.org/` 與 `https://learn.comclass.org/` 均回 **200**，且帶有 `x-content-type-options: nosniff`、`referrer-policy: strict-origin-when-cross-origin`、`permissions-policy: camera=(self), microphone=(self), display-capture=(self), geolocation=(self)`、`content-security-policy-report-only`（含 YouTube/Canva/Google Slides/PhET/MIT OCW frame-src 白名單與 blob:/data: 圖片媒體）。
  - `https://learn.comclass.org/hub-api/v1/resources?limit=4` 與 `https://comclass.org/hub-api/v1/resources?limit=4` 均回 200。

## 第二段：M10-C 實作與驗證

### 1. 雙庫備份與復原腳本升級

- `deploy/self-hosted/scripts/backup.sh`：
  - 同時匯出 `postgres-<stamp>.dump`（`POSTGRES_DB`）、`hub-postgres-<stamp>.dump`（`HUB_DB_NAME`，預設 `comclass_hub`，若資料庫存在）與 `garage-<stamp>.tar.gz`。
  - 全部先寫 `.tmp` 再 `mv` 原子替換；`BACKUP_RETENTION_DAYS` 清理同時涵蓋 `postgres-*`、`hub-postgres-*`、`garage-*`；不輸出任何 DB／Garage 密鑰。
  - 修正 pipefail 下 `pg_restore --list | grep -q` 造成 SIGPIPE 誤判備份失敗的問題。
- `deploy/self-hosted/scripts/restore.sh`：
  - 保留原本 4 參數向後相容呼叫；新增第 5 個位置參數 `<hub-postgres.dump>` 或 `--hub-dump <file>`，也相容 `pg <hub> <garage>` 的 5 參數順序。
  - 傳入 Hub dump 時還原 `HUB_DB_NAME`、重新授予 `comclass_hub_app` schema/table/sequence/function 權限、撤銷 `PUBLIC CONNECT`（及 `comclass_app` CONNECT）並驗證 `has_database_privilege`；主 DB 也重設 CONNECT 權限。
  - 修正 Garage 還原在 volume mount point 上 `rm -rf /var/lib/garage/data` 造成 Resource busy 的問題，改為清空目錄內容再解壓。
  - 還原前只停止實際存在的服務，還原後只重啟原本 running 的服務，避免在隔離環境啟動無關服務。
- `deploy/self-hosted/scripts/reset-demo.sh`：改為讀取 env 檔的 `COMPOSE_PROJECT_NAME`、`POSTGRES_DB`、`POSTGRES_ADMIN_USER`，確保 Demo 重置只影響 Demo project／DB。
- `deploy/self-hosted/README.md`：同步更新備份與 4 參數／5 參數／`--hub-dump` 還原範例。
- 新增 `scripts/backup-restore.test.mjs`（7 項測試，含 `bash -n` 語法、參數檢核、fake docker 驗證雙庫備份／原子 mv／retention／4 參數相容／5 參數與 `--hub-dump` Hub 還原與權限檢查／`reset-demo.sh` env 隔離），並納入 root `test:backup-restore` 與 CI gates step。

### 2. 本機隔離 Compose 真實 DR 演練（備份 → 清空 → 還原 → 驗真）

環境：獨立 Compose project `comclass-m10c-dr`（PG16 `pgvector/pgvector:pg16`、Garage `dxflrs/garage:v1.0.1`、Redis 7-alpine；獨立 volumes、DB `comclass_drill` 與 `comclass_hub_drill`），未接觸 Mac Mini 生產資料。

- 模擬資料：
  - 校內：organization 1、users 2、courses 1、course_enrollments 2、lessons 1、assignments 1、assignment_distributions 1。
  - Hub：4 筆台灣 K12 seed（hub_users 1、hub_resources 4、hub_content_versions 4、hub_video_checkpoints 5、hub_resource_taxonomy 4）。
  - Garage：上傳 2 個 262,144 bytes 二進位測試檔（校內 bucket `comclass-drill` 與 Hub bucket `comclass-hub-drill`），SHA-256 皆為 `15ccc82a9ee597cfb22e9612d4494538d53e0b180fe51886a7f33d9107c450a9`。
- 備份：`backup.sh` exit 0，耗時約 **1.00 秒**；產出 3 個檔案（`postgres-20261218T093613Z.dump`、`hub-postgres-20261218T093613Z.dump`、`garage-20261218T093613Z.tar.gz`），無 `.tmp` 殘留；Garage archive 含 32 個項目（含 data/meta 實際檔案）；主 DB dump 68 筆 TABLE DATA、Hub dump 16 筆 TABLE DATA。
- 清空：`dropdb` 刪除校內與 Hub 資料庫，停止 Garage 並清空 `data/`、`meta/` 內容；確認兩 DB 均不存在。
- 還原：以 5 參數呼叫 `restore.sh <env> <backup-dir> <postgres.dump> <garage.tar.gz> <hub-postgres.dump>`，exit 0，**RTO（restore 腳本執行至服務重啟完成）約 5.14 秒**。
- 驗真結果：
  - 校內表筆數：org 1、users 2、courses 1、enrollments 2、lessons 1、assignments 1、distributions 1（與備份前完全一致）。
  - Hub 表筆數：hub_users 1、hub_resources 4、hub_versions 4、hub_checkpoints 5、hub_taxonomy 4（一致）。
  - RLS：校內 public schema 強制 RLS 表數 **64**（與備份前一致，`relrowsecurity=true AND relforcerowsecurity=true`）。
  - 跨庫隔離：`PUBLIC CONNECT` 對校內與 Hub DB 皆為 false；`comclass_app` 連校內成功、連 Hub 被拒（User does not have CONNECT privilege）；`comclass_hub_app` 連 Hub 成功、連校內被拒。
  - S3：重新讀取兩個物件（262,144 bytes），SHA-256 與備份前紀錄完全一致（`matched=true` ×2）。
- 演練中發現並修正：backup verification 在 pipefail 下的 SIGPIPE 誤判；restore Garage 在 volume mount point 的 `rm` 失敗；restore 重啟服務範圍改為保留原本 running services。Docker Desktop 綁定掛載需使用 host-visible 路徑（本次使用 `/Users/kaecer/workspace-2/comclass-dr-backups`），正式環境使用 `/Users/.../workspace/comclass-backups` 不受影響。

### 3. TANet 443 TURN/TLS 與雙實例運維手冊

- 新增 `docs/operations/2026-12-18-turn-443-and-dual-instance-runbook.md`：
  - 明列 Cloudflare Tunnel 不轉送 UDP/WebRTC 媒體；嚴格 80/443 防火牆需公網直露 TLS `turn.<domain>:443`。
  - 憑證取得與放置、`LIVEKIT_TURN_DOMAIN`／`LIVEKIT_TURN_TLS_PORT=443`／`LIVEKIT_TURN_TLS_HOST_PORT=443`／`LIVEKIT_TURN_CERT_FILE`／`LIVEKIT_TURN_KEY_FILE`／`LIVEKIT_TURN_EXTERNAL_TLS` 設定、Caddy HTTPS host port 避開 443、防火牆與 `openssl s_client` 驗證指令及降級預期。
  - 同一 repo 拆 Demo／正式雙實例：獨立 `COMPOSE_PROJECT_NAME`、獨立 DB／Garage volumes、獨立 Caddy port 與 tunnel ingress、Demo 專用 image tags、同機 port override 範例、`reset-demo.sh` 與備份隔離方式。

### 4. 45 分鐘混成公開授課試點包與 SUS 問卷

- `docs/pilot/2026-12-18-pilot-runbook.md`：課前 30 分鐘檢查表、45 分鐘實戰動線（預習雷達→單班→原地 2–6 班跨校聯網→外景採集→雙盲互評／匿名大屏→3 分鐘歷程草稿與家長白話報告）、現場翻車應急備援（斷網／無外網／麥克風嘯叫／大屏誤投／外景上傳失敗）與課後收尾。
- `docs/pilot/2026-12-18-sus-survey-template.md`：教師版與學生／家長簡版 SUS 10 題、計分公式、質性回饋欄、M10 試點達標判準（SUS 平均與分群門檻、核心流程完成率、P0 事件與隱私檢核）。

### 5. 全量驗證

- 已通過：`pnpm check:licenses`（942 packages）、`pnpm check:zh-hant`、`pnpm check:env-contract`、`pnpm test:env-contract`、`pnpm test:security-audit`（6 passed）、`pnpm test:backup-restore`（7 passed）、`pnpm typecheck`（21 tasks）、`pnpm lint`、`helm lint`／`helm template`、`caddy validate`（`Valid configuration`）。
- `pnpm test --force`：19 tasks successful（api 178、web 330、worker 64、realtime 46/2 skipped、db 23、contracts 77、hub-api 12、hub-db 2、whiteboard-sync 8、ui 3、offline-sync 6）。
- `pnpm --filter @comclass/web build`：通過（Vite production build + PWA precache 241 entries）。
- `pnpm test:e2e`：**32 passed（4.3m，cold production FCP 210ms < 2s）**；CI E2E 曾因 runner 環境注入的 `support-hub-root` 客服浮層攔截「回報內容問題」滑鼠點擊而失敗，已將該測試改為 focus＋Enter 鍵盤啟用（本地單測重跑通過）；另一次 CI FCP 2.2s 逾門檻屬 runner 效能波動，重跑後通過。
- 待辦：建立 PR 後等 GitHub CI 3/3 全綠；M10-C PR 先不合併、先不部署 Mac Mini。
