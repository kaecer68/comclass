# M10-B 資安強化與教育體系合規自檢進度（2026-12-18）

> 分支：`feat/m10b-security-hardening`（自 PR #155 合併後 `main` `3b66868` 切出）  
> 狀態：M10-B 實作與本機全量驗證完成；PR 待 GitHub CI 3/3 綠後回報 t1，**先不合併、先不部署 Mac Mini**。

## 第一段：PR #155（M10-A）合併、部署與生產煙測

- PR #155（head `ebc36ba`）GitHub CI 3/3 綠（授權／型別／規範／測試閘門、4-terminal Playwright E2E 與 FCP、Helm lint 與 template）。
- 已 Squash Merge 至 `main`：`3b66868 test(load): M10-A 全場景負載壓測與 Hub 效能調校 (#155)`；已刪除遠端 `feat/m10a-load-stress-suite` 分支。
- 本機與 Mac Mini（`kaecer@kmacmini`）同步至 `3b66868`；Mac Mini 執行 `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`）exit 0；未輸出、未改動 `.env` 既有密鑰。
- 生產煙測：
  - 容器全數 healthy：api、caddy、clamav、garage、hub-api、postgres、realtime ×2、redis、web；`egress`／`livekit` running；`worker` RestartCount=0、`livekit` RestartCount=0。
  - `https://comclass.org/`、`https://learn.comclass.org/`、`https://comclass.goluck.uk/` 均回 200。
  - `GET https://comclass.org/hub-api/v1/resources?limit=4` 回 200，共 4 筆，列表項目不含 `snapshot`。
  - `GET https://comclass.org/hub-api/v1/resources/0194a000-0000-7000-8000-000000000101` 回 200，含 `versions`（1）、`checkpoints`（2）、`taxonomy`（1）、`author`。

## 第二段：M10-B 資安強化與合規自檢

### 1. HTTP 安全標頭與 Helm 記憶體對齊

- `deploy/self-hosted/Caddyfile` 新增共用 `(security_headers)` snippet，並套用至主站與 `http://{$HUB_DOMAIN}` 站點：
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(self), microphone=(self), display-capture=(self), geolocation=(self)`
  - `Content-Security-Policy-Report-Only`：涵蓋 `'self'`、`ws:`／`wss:`、YouTube（含 nocookie）／Canva／Google Slides／PhET／MIT OCW `frame-src`，以及 `blob:`／`data:` 圖片與媒體（Excalidraw 白板與圖檔預覽）。
  - 移除 `Server` 標頭。
- `DOMAIN=:80 HUB_DOMAIN=learn.comclass.org caddy validate --config deploy/self-hosted/Caddyfile --adapter caddyfile` → `Valid configuration`（Caddy 對 `:80` 的 HTTP-only 提示為既有模式，設定合法）。
- `deploy/cloud/helm/comclass/values.yaml`：`clamav.resources.limits.memory` `1Gi` → `2Gi`；`helm lint` 與 `helm template` 通過，rendered 輸出確認 `memory: 2Gi`。

### 2. 自動化安全回歸稽核

- 新增 `scripts/security-audit-m10.mjs` 與 `scripts/security-audit-m10.test.mjs`（6 項單元／設定回歸測試），輸出 `docs/security/m10b-security-audit-report.json`（`passed=true`）。
- 本機隔離環境（PostgreSQL 16.16 ×2 DB、Redis 7.4.12、api 3101、api `ALLOW_REGISTRATION=false` 3102、hub-api 3105、realtime 3201）實測結果：
  - **RLS**：校內 public schema 共 67 張表，64 張 `relrowsecurity=true AND relforcerowsecurity=true`；明列 3 張白名單例外及理由（`organizations`、`curriculum_standards`、`ai_task_registry`）；未報備漏網 0。
  - **跨庫角色隔離**：`comclass_hub_app` 連校內 DB 與 `comclass_app` 連 Hub DB 均遭拒絕（PostgreSQL `42501`）。
  - **JWT 隔離**：校內 JWT 打 Hub `/auth/me` 回 401；Hub JWT 打校內 `/auth/me` 回 401；community scope token 打校內 REST API 回 403。
  - **CORS**：`Origin: https://evil.example.com` 對 api 與 hub-api 均未取得對應 ACAO；允許來源 `https://comclass.org` 取得對應 ACAO。
  - **公開註冊防線**：`ALLOW_REGISTRATION=false` 時 `/api/v1/auth/register` 回 403。
  - **RBAC**：匿名建立教案 401；學生／家長／旁聽建立教案 403；旁聽 token 打 `/api/v1/auth/me` 403。
  - **Hub 與媒體防線**：下架資源詳情回 410；`pending`／`scanning` 媒體下載均回 404。

### 3. 依賴弱點盤點與合規自檢表

- 修補前 `pnpm audit --prod --json`：505 個生產相依，high 0／critical 0／moderate 1；`semver` 7.8.5（`apps/api > bullmq > semver`）CVE-2026-137201／GHSA-rfgr-cjwv-66j6（ReDoS in range parsing，CVSS 6.2）。
- 修補：根目錄 `package.json` `pnpm.overrides` 新增 `"semver@7": "7.8.6"` 並更新 lockfile。
- 修補後：`pnpm audit --prod --json` 0 vulnerabilities（504 dependencies，全部嚴重度 0）；`pnpm audit --prod --audit-level high` 通過；`pnpm check:licenses` 通過（942 packages）。
- 產出正式自檢表：`docs/security/2026-12-18-m10-security-checklist.md`，涵蓋認證與 OIDC、RLS 與跨庫隔離、ClamAV＋去 EXIF、AI 防洩答與年齡護欄、著作權法第 90-4 條避風港、HTTP 安全標頭、密鑰管理、依賴漏洞現況，以及待 M10-C／外部配合事項（443 TURN 憑證、外部滲透測試、CSP 強制化、OIDC 正式 IdP、持續監控）。

### 4. 全量驗證

- `pnpm check:licenses`：通過（942 packages）。
- `pnpm check:zh-hant`：通過。
- `pnpm check:env-contract`、`pnpm test:env-contract`：通過。
- `pnpm test:security-audit`：6 passed。
- `pnpm typecheck`：21 tasks successful。
- `pnpm lint`：通過。
- `pnpm test --force`：19 tasks successful（api 178、web 330、contracts/db/hub-db/hub-api/realtime/worker/whiteboard-sync/ui/offline-sync 全數通過）。
- `pnpm --filter @comclass/web build`：通過。
- `helm lint`／`helm template`：通過。
- `pnpm test:e2e`：**32 passed（4.3m）**。
- 待辦：建立 PR 後等 GitHub CI 3/3 全綠；M10-B PR 先不合併、先不部署 Mac Mini。
