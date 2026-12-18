# ComClass 教育體系資安與個資合規自檢表（2026-12-18）

> 交付對象：台灣縣市教育網路中心／學校資安與個資窗口  
> 對應版本：ComClass `main`（M10-B 安全強化分支 `feat/m10b-security-hardening`）  
> 實測環境：本機隔離環境（PostgreSQL 16.16、Hub PostgreSQL 16.16、Redis 7.4.12、api、hub-api、realtime）；未對生產站執行壓測或攻擊測試。  
> 自動化稽核報告：`docs/security/m10b-security-audit-report.json`（2026-12-18 執行，`passed=true`）。

## 一、總覽

| 面向 | 狀態 | 主要實碼／證據 |
|---|---|---|
| 認證、密碼與 OIDC | 已實測通過（本機隔離） | `apps/api/src/modules/auth/routes.ts`、`oidc.ts`、`apps/api/src/__tests__/oidc-*.test.ts` |
| RLS 強制與跨庫隔離 | 已實測通過 | `packages/db/migrations/*`、`packages/hub-db/migrations/0001_hub_free_init.sql`、`docs/security/m10b-security-audit-report.json` |
| 三類 JWT 嚴格隔離 | 已實測通過 | `apps/api/src/modules/auth/jwt.ts`、`guard.ts`、`apps/hub-api/src/auth.ts`、稽核報告 `jwtIsolation` |
| CORS 白名單與公開註冊防線 | 已實測通過 | `packages/contracts/src/cors.ts`、`apps/api/src/modules/auth/routes.ts`、`apps/hub-api/src/app.ts`、稽核報告 `cors`／`registrationGuard` |
| RBAC 與越權阻斷 | 已實測通過 | `apps/api/src/modules/auth/guard.ts`、各模組 route、稽核報告 `rbac` |
| ClamAV 掃描與去 EXIF | 已實測通過（程式與測試；生產 ClamAV 服務運作中） | `apps/worker/src/scanner.ts`、`media.ts`、`hub.ts`、`apps/worker/src/__tests__/{scanner,media,hub}.test.ts` |
| AI 防洩答與年齡護欄 | 已實測通過 | `apps/api/src/modules/ai/safety.ts`、`tutor.ts`、`apps/api/src/__tests__/m6-*.test.ts` |
| 著作權法第 90-4 條避風港 | 已實測通過 | `apps/hub-api/src/app.ts`（通知／取下／反通知／410／三次侵權停權）、`hub-api.integration.test.ts` |
| HTTP 安全標頭 | 已實測通過（Caddy validate；CSP 為 Report-Only） | `deploy/self-hosted/Caddyfile` `(security_headers)` |
| 密鑰管理 | 已實測通過（設計與部署檢查） | `packages/contracts/src/env.ts`、`EnvSchema`／`HubEnvSchema`、`deploy/self-hosted/scripts/deploy-local.sh` |
| 生產依賴漏洞現況 | 已修補並通過稽核 | `package.json` `pnpm.overrides.semver@7=7.8.6`、`pnpm audit --prod --json` |
| M10-C／外部配合事項 | 待辦（見第八節） | 443 TURN 憑證、外部滲透測試、CSP 強制化與持續監控 |

## 二、認證與 OIDC（已實測通過）

- 密碼登入：密碼以 scrypt 加鹽雜湊儲存（`apps/api/src/modules/auth/password.ts`）；公開註冊可由 `ALLOW_REGISTRATION=false` 關閉，關閉時 `POST /api/v1/auth/register` 回 **403**（稽核報告 `registrationGuard.status=403`）。
- 學校 JWT 與 Hub JWT 使用不同密鑰（`JWT_SECRET` 與 `HUB_JWT_SECRET` 分離）：
  - 校內 JWT 打 `/hub-api/v1/auth/me` → **401**。
  - Hub JWT 打 `/api/v1/auth/me` → **401**。
  - `scope=community` 的社群 WS token 打校內 REST API → **403**。
  - 以上皆列於 `docs/security/m10b-security-audit-report.json` `jwtIsolation`，三項 `passed=true`。
- OIDC：
  - 未設定 provider 憑證時全部停用；有設定但缺 `OIDC_ALLOWED_EMAIL_DOMAINS` 或 `OIDC_DEFAULT_ORG_SLUG` 時 fail-fast（`oidc-config.test.ts`）。
  - ID token 驗證包含簽章、issuer、audience、email_verified 與允許網域（`oidc-verify.test.ts`、`oidc.integration.test.ts`）；PKCE 與 state cookie 由 `apps/api/src/modules/auth/oidc.ts` 處理。
- 會話範圍 token：課堂／旁聽／社群 token 只能存取各自範圍，跨範圍存取由 `requireAuth`／`requireSessionAuth` 回 403。

## 三、RLS 與跨庫隔離（已實測通過）

- 校內 `comclass` 公開 schema 共 **67** 張表，其中 **64** 張具備 `relrowsecurity=true AND relforcerowsecurity=true`（稽核腳本逐表查詢 `pg_class`）。
- 明確白名單例外（無 RLS，理由已列於報告與 `scripts/security-audit-m10.mjs`）：
  1. `organizations`：全域機構登錄表；租戶資料隔離由各業務表 `org_id` + RLS 與 `SECURITY DEFINER` lookup 強制。
  2. `curriculum_standards`：108 課綱代碼全域參考表，無租戶個資或業務資料。
  3. `ai_task_registry`：AI 任務模型與政策全域註冊表，無租戶個資。
- 未報備而缺少強制 RLS 的業務表：**0**（報告 `unexpectedMissing=[]`）。
- 跨庫角色隔離：
  - `comclass_hub_app` 連校內 `comclass_test` → 拒絕，PostgreSQL 錯誤碼 **42501**。
  - `comclass_app` 連 Hub `comclass_hub_test` → 拒絕，錯誤碼 **42501**。
  - 對應 `deploy/self-hosted/scripts/migrate.sh` 的 `REVOKE CONNECT` 與 CI 的測試資料庫設定；報告 `crossDatabase.passed=true`。

## 四、CORS、RBAC 與媒體防線（已實測通過）

- CORS：
  - `CORS_ORIGIN` 以 `parseCorsOrigins` 解析多來源白名單；以 `Origin: https://evil.example.com` 打 api 與 hub-api，回應均未出現 `Access-Control-Allow-Origin: https://evil.example.com`；允許來源 `https://comclass.org` 可取得對應 ACAO。
  - 報告 `cors.api`／`cors.hub` 均 `evilOriginBlocked=true`、`allowedOriginAccepted=true`。
- RBAC：
  - 匿名 `POST /api/v1/lessons` → **401**。
  - 學生／家長 `POST /api/v1/lessons` → **403**。
  - 旁聽 token（audit join 取得）打 `POST /api/v1/lessons` → **403**；打 `/api/v1/auth/me` → **403**。
  - 報告 `rbac` 五項皆 `passed=true`。
- Hub 資源下架：狀態 `takedown` 的資源詳情回 **410 Gone**（報告 `hubDefenses.hubTakedownResource.status=410`）。
- 媒體防線：
  - Hub 媒體資產 `scan_status=pending` 與 `scanning` 時，`GET /hub-api/v1/media/:assetId/download` 均回 **404**；只有 `ready` 才可下載。
  - 校內媒體：未 ready 或未審核時下載 URL 為 `null`；旁聽者僅能讀取已審核的課堂附件（`apps/api/src/modules/media/routes.ts`）。
  - 報告 `hubDefenses` 三項皆 `passed=true`。

## 五、ClamAV 與去 EXIF（已實測通過）

- Worker `apps/worker/src/scanner.ts` 支援 ClamAV 掃描；`production` 環境未設定 `CLAMAV_HOST` 時 `apps/worker/src/hub.ts` fail-fast，避免無掃描上線。
- 媒體處理：
  - 圖片經重新編碼去除 EXIF，處理後再次檢查不得含 EXIF（`apps/worker/src/media.ts`）；GPS 僅保留授權的粗略座標。
  - Hub 媒體掃描不通過時標記 `quarantined`；通過後寫入 `clean_key`、清除 `original_key`、`exif_stripped=true`（`apps/worker/src/hub.ts`）。
- 回歸測試：`apps/worker/src/__tests__/scanner.test.ts`、`media.test.ts`、`hub.test.ts`；`apps/hub-api/src/__tests__/hub-api.integration.test.ts` 覆蓋未 ready 404、ready 後下載與 originalKey 防偽。
- 生產 Mac Mini 之 `clamav` 容器健康運作；本次 M10-A 部署後容器檢查為 healthy。

## 六、AI 防洩答與年齡護欄（已實測通過）

- `apps/api/src/modules/ai/safety.ts`：
  - 前置規則攔截 prompt injection、直接索取答案、個資索取與兒少不當關鍵字，回覆安全引導句。
  - 系統提示明定蘇格拉底式引導、不得直接給最終答案、臺灣正體中文。
  - 後置 `hasAnswerLeak`／`postcheckTutorReply` 偵測答案外洩樣式並替換為提示。
- 年齡與模型治理（`apps/api/src/modules/ai/tutor.ts`、`resolveModel`）：
  - 由 `gradeBand` 推導 `stage`（國小／國中／高中）；未核准的模型不得使用。
  - 國小課堂僅有 junior 以上模型時 fail-closed 回 503，不以不相容模型替代（`m6-b-ai.integration.test.ts`）。
  - 課堂 AI 助教預設關閉；未開啟時回 404；無金鑰時降級不捏造答案；AI 稽核事件寫入 `ai_audit_events`。
- 測試：`apps/api/src/__tests__/m6-a-ai.integration.test.ts`、`m6-b-ai.integration.test.ts`、`m6-d-ai-governance.integration.test.ts`、`m6-c-eval-dataset.test.ts`。

## 七、著作權法第 90-4 條避風港（已實測通過）

- Hub API 提供：
  - `POST /hub-api/v1/takedown-notices`：權利人通知建立案件（含 audit trail）。
  - 管理員 `POST /hub-api/v1/admin/takedown-cases/:id/take-down`：原子更新資源與版本為 `takedown`、清除搜尋向量、媒體撤權；重複取下回 409。
  - 下架資源詳情／Fork／媒體下載回 **410 Gone**（`apps/hub-api/src/app.ts`；整合測試 `第 90-4 條通知／取下／410／三次侵權停權／反通知與聯盟申請`）。
  - `POST /hub-api/v1/takedown-cases/:id/counter-notice`：反通知流程與狀態轉換；三次侵權停權由 `infringement_strikes` 與 `publishing_suspended` 控制。
- 本次自動化稽核再確認：下架資源詳情回 410（`hubDefenses.hubTakedownResource`）。

## 八、HTTP 安全標頭與 Helm 記憶體對齊（已實測通過）

- `deploy/self-hosted/Caddyfile` 新增共用 `(security_headers)` snippet，並以 `import security_headers` 套用至主站與 `http://{$HUB_DOMAIN}` 站點：
  - `X-Content-Type-Options "nosniff"`
  - `Referrer-Policy "strict-origin-when-cross-origin"`
  - `Permissions-Policy "camera=(self), microphone=(self), display-capture=(self), geolocation=(self)"`（保留課堂視訊、螢幕分享與外景定位）
  - `Content-Security-Policy-Report-Only`：`default-src 'self'`；`script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:`；`connect-src 'self' ws: wss: https:`；`frame-src` 白名單包含 `https://www.youtube-nocookie.com`、`https://www.youtube.com`、`https://www.canva.com`、`https://docs.google.com`、`https://phet.colorado.edu`、`https://ocw.mit.edu`；`img-src`／`media-src` 允許 `data:`、`blob:` 供 Excalidraw 白板與圖檔預覽。
  - 移除 `Server` 標頭。
- `DOMAIN=:80 HUB_DOMAIN=learn.comclass.org caddy validate --config deploy/self-hosted/Caddyfile --adapter caddyfile` → `Valid configuration`（Caddy 對 `:80` 的 HTTP-only 提示為既有部署模式，設定本身合法）。
- Helm：`deploy/cloud/helm/comclass/values.yaml` 的 `clamav.resources.limits.memory` 由 `1Gi` 調高為 `2Gi`；`helm lint` 與 `helm template` 通過，rendered 輸出確認 `memory: 2Gi`。
- 注意：CSP 目前是 **Report-Only**，不會阻擋現有頁面；待收集實際違規報告後再評估升級為強制 CSP（列入待辦）。

## 九、密鑰管理（已實測通過）

- `packages/contracts/src/env.ts` 以 Zod `EnvSchema`／`HubEnvSchema` 驗證環境變數；缺少必要密鑰或格式錯誤時啟動 fail-fast。
- 校內 `JWT_SECRET`、Hub `HUB_JWT_SECRET`、橋接 `HUB_BRIDGE_HMAC_SECRET`、S3 與 AI 金鑰分離；Hub 公開註冊不得自註冊 `admin`／`moderator`。
- `.env` 不進版控；部署腳本 `deploy-local.sh` 只 source `.env`，不輸出密鑰內容；本次 PR #155 Mac Mini 部署未更動 `.env` 既有密鑰。
- 安全稽核報告只記錄狀態碼與錯誤碼，不包含 token、密碼或密鑰值。

## 十、生產依賴漏洞盤點與修補

### 修補前（2026-12-18 `pnpm audit --prod --json`）
- 生產相依套件數：505；弱點統計：info 0、low 0、**moderate 1**、high 0、critical 0。
- 唯一項目：
  - 套件：`semver` 7.8.5（路徑 `apps/api > bullmq > semver`）
  - 公告：**CVE-2026-137201 / GHSA-rfgr-cjwv-66j6**，CVSS 6.2
  - 類型：range parsing 的 Regular Expression DoS（ReDoS）；需要將超長（約 16,000 字元以上）且含大量 `v`／`=` 的惡意 range 字串傳入 `new Range()`／`validRange()`／`satisfies()` 等 API。
  - 實際觸發路徑評估：本專案未將使用者輸入直接作為 semver range；`bullmq` 內部使用受信任的版本範圍。仍屬可安全升級修復的相依套件弱點，因此直接修補，不倚賴「非直接暴露」理由。
- 修補措施：根目錄 `package.json` 的 `pnpm.overrides` 新增 `"semver@7": "7.8.6"`；執行 `pnpm install` 更新 lockfile。
- 修補後：`pnpm audit --prod --json` 回 **0 vulnerabilities**（dependencies 504，info/low/moderate/high/critical 全 0）；`pnpm check:licenses` 通過（942 packages）；`pnpm audit --prod --audit-level high` 通過。
- 持續作為：CI `gates` job 內建 `pnpm audit --prod --audit-level high`，High/Critical 會直接擋 PR。

## 十一、仍待 M10-C／外部配合事項

| 項目 | 現況 | 建議下一步 |
|---|---|---|
| 443 TURN/TLS 憑證 | Wave 2 已支援獨立 `turn.<domain>:443` 與 5349/TLS 設定；正式憑證與外部可達驗證仍待部署 | M10-C／運維提供 `turn.<domain>` 憑證並以外部網路實測 TURN over TLS 443 |
| CSP 強制模式 | 目前為 `Content-Security-Policy-Report-Only`，先避免誤傷既有頁面 | 收集 Report-Only 報告、修正必要來源後再切換為強制 CSP |
| 外部資安滲透測試／紅隊 | 尚未執行第三方滲透測試 | 上線前／每年安排外部滲透測試與弱點掃描，並依報告追蹤修補 |
| OIDC 正式 IdP 整合 | 本機測試涵蓋設定 fail-fast、ID token 驗證與 PKCE／state；正式 IdP 憑證與網域設定由部署單位提供 | 與縣市 OpenID／Google Workspace 管理員完成正式環境 OIDC 驗證 |
| 依賴持續監控 | 本次已清空生產相依弱點並有 CI audit | 建議持續以 Renovate／Dependabot 與定期 `pnpm audit` 追蹤新公告 |
| ClamAV 病毒碼更新與監控 | 容器健康、production fail-fast 已具備 | 運維持續監控病毒碼更新與 quarantine 告警 |

## 十二、重跑指令（隔離環境）

```bash
# 1) 準備隔離 PostgreSQL 16 + Redis 7 並套用 migration（含跨庫 REVOKE CONNECT）
#    詳細步驟與 M10-A 相同，另啟動第二個 API 以 ALLOW_REGISTRATION=false 驗證註冊關閉：
#    API 3101：ALLOW_REGISTRATION=true
#    API 3102：ALLOW_REGISTRATION=false
#    Hub API 3105、realtime 3201
# 2) 執行安全稽核
cd /Users/kaecer/workspace-2/comclass
API_BASE_URL=http://127.0.0.1:3101 \
API_NO_REGISTRATION_BASE_URL=http://127.0.0.1:3102 \
HUB_BASE_URL=http://127.0.0.1:3105 \
DATABASE_URL='postgres://comclass_app:comclass_app@127.0.0.1:55432/comclass_test' \
HUB_DATABASE_URL='postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:55432/comclass_hub_test' \
ALLOWED_CORS_ORIGIN='https://comclass.org' \
REPORT_PATH=docs/security/m10b-security-audit-report.json \
node scripts/security-audit-m10.mjs

# 3) 單元測試與設定檢查
pnpm test:security-audit
DOMAIN=:80 HUB_DOMAIN=learn.comclass.org caddy validate --config deploy/self-hosted/Caddyfile --adapter caddyfile
helm lint deploy/cloud/helm/comclass
helm template comclass deploy/cloud/helm/comclass > /tmp/comclass-rendered.yaml

# 4) 生產依賴弱點盤點
pnpm audit --prod --json
pnpm audit --prod --audit-level high
pnpm check:licenses
```
