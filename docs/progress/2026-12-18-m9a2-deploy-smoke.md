# M9A-2 生產部署與三層煙測紀錄（2026-12-18）

## 合併與部署
- PR #164（head `c51c5c4`）GitHub CI 3/3 全綠後 Squash Merge 至 `main`：`4864fbd feat(integrations): M9A-2 LTI 1.3、OneRoster 1.1 與雲端硬碟 BYOS (#164)`；遠端 `feat/m9a2-lti-oneroster-cloud-byos` 已刪除。
- 本機與 Mac Mini（`kaecer@kmacmini`）同步至 `4864fbd`；Mac Mini 執行 `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`、realtime replicas=2）exit 0；未輸出、未改動 `.env` 既有密鑰。

## 第一層：容器
- `api`、`hub-api`、`web`、`caddy`、`clamav`、`garage`、`postgres`、`realtime` ×2、`redis` 全部 healthy。
- `worker` RestartCount=0、`livekit` RestartCount=0（livekit 為 Up 10 hours，無重啟）。

## 第二層：DB Migration
- `schema_migrations` 已套用 `0037_m9a2_lti_and_oneroster.sql`。
- 五張 LTI 表皆存在且 `relrowsecurity=true AND relforcerowsecurity=true`：
  - `lti_platforms`
  - `lti_tool_keys`
  - `lti_login_states`
  - `lti_resource_links`
  - `lti_grade_sync_logs`
- `comclass_app` 對五張表皆具 SELECT／INSERT／UPDATE／DELETE 權限。
- `comclass_app` 對四支函式皆具 EXECUTE 權限：`lti_public_jwks`、`lti_platform_lookup`、`lti_login_state_consume`、`lti_ticket_consume`。
- 觀察項：PostgreSQL 回報既有 collation version mismatch（database 2.36／OS 2.41），非本次 migration 造成，未更動資料庫設定。

## 第三層：功能與安全煙測
> 因生產環境已關閉公開註冊，本次以生產 DB 建立隔離暫存組織與管理員（沿用既有 demo 密碼雜湊，全程不輸出憑證），再以 API 建立暫存教師；測後全部清理。

- `GET https://comclass.org/api/v1/lti/jwks.json` → **200**，`keys` 為陣列，且遞迴檢查不含任何私鑰參數（`d`／`p`／`q`／`dp`／`dq`／`qi`）。
- `GET https://comclass.org/school/integrations` → **200**。
- 教師 token 呼叫 `GET https://comclass.org/api/v1/lti/platforms` → **403**。
- 管理員 `POST https://comclass.org/api/v1/lti/platforms` 傳入 `http://169.254.169.254/latest` → **400**（SSRF 防護）。
- 管理員 `POST https://comclass.org/api/v1/integrations/oneroster/preview` → **200**（users 1／classes 1／enrollments 1，warnings 0）。
- 清理本次暫存組織／管理員／教師／audit log 後，殘留查詢皆為 **0**（org=0、users=0、audit=0、smoke emails=0）；Hub `hub_resources` 公開示範教案仍為 **4** 筆完整保留。
