# M9A-1 生產部署與三層煙測紀錄（2026-12-18）

## 合併與部署
- PR #162（head `37b0d87`）CI 3/3 綠後 Squash Merge 至 `main`：`e106bba feat(integrations): M9A-1 台灣現場四合一互通底座 (#162)`；遠端 `feat/m9a1-tw-campus-connectors` 已刪除。
- 本機與 Mac Mini（`kaecer@kmacmini`）同步至 `e106bba`；Mac Mini 執行 `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`）exit 0；未輸出、未改動 `.env` 既有密鑰。

## 第一層：容器
- api、caddy、clamav、garage、hub-api、postgres、realtime ×2、redis、web 全數 healthy；egress／livekit running。
- `worker` RestartCount=0、`livekit` RestartCount=0。

## 第二層：DB Migration
- `schema_migrations` 最新含 `0036_m9a_integrations.sql`。
- `integration_endpoints`、`integration_delivery_logs` 均存在且 `relrowsecurity=true AND relforcerowsecurity=true`。
- `comclass_app` 對兩表皆具 SELECT／INSERT／UPDATE／DELETE 權限。

## 第三層：功能與安全煙測（隔離暫存學校／管理員／教師，測後已清理）
- `/school/integrations` → 200。
- 教師 token 呼叫 `GET /api/v1/integrations/endpoints` → **403**。
- 管理員 `POST /api/v1/integrations/endpoints` 傳入 `http://169.254.169.254/latest` → **400**（SSRF 防護）。
- `GET /api/v1/integrations/oidc/status` → **200**，回應不含 Secret。
- `POST /api/v1/integrations/roster/preview` → **200**，辨識 1 筆有效名冊。
- `GET /api/v1/integrations/xapi/export?format=json` → **200**（0 statements，尚無已發布成績）。
- 清理暫存組織／管理員／教師與 audit log 後，暫存殘留查詢結果為 **0**；Hub `hub_resources` 公開示範教案仍為 **4** 筆完整保留。
