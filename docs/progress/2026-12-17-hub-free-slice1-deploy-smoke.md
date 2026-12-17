# Hub-Free 切片 1 生產部署與三層驗證

日期：2026-12-17
主機：Mac Mini（Tailscale `kaecer@100.65.194.77`）
網址：https://comclass.goluck.uk/
部署版本：`main` `00c876d`（PR #146 `9482561` ＋部署熱修 PR #147 `00c876d`）

## 一、合併、同步與部署修正
- PR #146（feat/hub-free-slice1，head `e5a28e7`）已 Squash Merge 至 `main`：`9482561`，遠端分支已刪除。
- Mac Mini `~/workspace/comclass` 已同步；首次部署發現兩個環境相容問題，已以熱修 PR #147（`00c876d`，CI 3/3 綠）修正並重新部署：
  1. 既有 PG volume 的 `template1` collation version 為 2.36、OS 為 2.41，建立新 `comclass_hub` DB 會失敗；已於 Mac Mini 執行 `ALTER DATABASE template1 REFRESH COLLATION VERSION`，並在 `migrate.sh` 建立 Hub DB 前加入刷新步驟。
  2. `apps/hub-api` runtime 解析 transitive `drizzle-orm` 失敗導致重啟；`server.ts` 改直接使用 `pg` Pool。
  3. `apps/worker` 啟動補上 `hub worker started` 日誌。
- Mac Mini `.env` 以安全亂數補齊（未輸出任何值）：`HUB_DB_NAME=comclass_hub`、`HUB_APP_DB_USER=comclass_hub_app`、`HUB_APP_DB_PASSWORD`、`HUB_JWT_SECRET`、`HUB_BRIDGE_HMAC_SECRET`、`HUB_S3_BUCKET=comclass-hub`、`HUB_API_URL=http://hub-api:3005`、`HUB_DOMAIN=learn.comclass.goluck.uk`。
- 部署指令（沿用既有 `.env` 與 `--profile scan`）：
  `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
  結果：exit 0；`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest hub-api=comclass-hub-api:latest replicas=2`。
- Garage 初始化：`deploy/self-hosted/scripts/init-garage.sh deploy/self-hosted/.env` exit 0；輸出 `Bucket comclass-hub was created.`、`Garage bucket ready: comclass, comclass-hub`。

## 二、容器層（部署後實測）

```
comclass-api-1|Up 25 seconds (healthy)
comclass-caddy-1|Up 18 seconds (healthy)
comclass-clamav-1|Up 40 hours (healthy)
comclass-egress-1|Up 2 days
comclass-garage-1|Up 2 days (healthy)
comclass-hub-api-1|Up 25 seconds (healthy)
comclass-livekit-1|Up 12 hours
comclass-postgres-1|Up 2 days (healthy)
comclass-realtime-1|Up 25 seconds (healthy)
comclass-realtime-2|Up 25 seconds (healthy)
comclass-redis-1|Up 2 days (healthy)
comclass-web-1|Up 12 minutes (healthy)
comclass-worker-1|Up 25 seconds
/comclass-worker-1|running|RestartCount=0
worker log: hub worker started
/comclass-livekit-1|running|health=none
livekit error/fatal/panic log count: 0
```

## 三、DB 與儲存層（實測）

- 校內 `schema_migrations` 含 `0035_hub_bridge_fork_columns.sql`。
- `comclass_hub` `schema_migrations` 含 `0001_hub_free_init.sql`；`public` 共 16 張表（15 張 Hub 表＋`schema_migrations`），含 `hub_resource_adoptions`。
- `comclass_hub_app` 對全部 Hub 表皆具 `DELETE,INSERT,SELECT,UPDATE` 權限（實測列出 15 張表全數具四項權限）。
- 跨庫連線隔離實測：
  - `comclass_hub_app` 連 `comclass` 執行 `SELECT 1`：`FATAL: permission denied for database "comclass" / User does not have CONNECT privilege.`（exit 2）
  - `comclass_app` 連 `comclass_hub` 執行 `SELECT 1`：`FATAL: permission denied for database "comclass_hub" / User does not have CONNECT privilege.`（exit 2）
- Garage：`comclass-hub` bucket 存在（`bucket info` 顯示 `comclass-hub`）。

## 四、功能／安全生產煙測（隔離暫存資料，測後清理）

實測 17 項全部 PASS：

```
PASS GET /hub-api/v1/resources 200
PASS 自註冊 role=admin 回 400 [400]
PASS 一般 creator 註冊 201
PASS 校內 JWT 打 Hub /auth/me 回 401 [401]
PASS Hub JWT 打校內 /auth/me 回 401 [401]
PASS 公開未勾聲明回 400 [400]
PASS 私人草稿 201／公開聲明通過 201
PASS 校內 bridge publish 201 且快照剝除 teacherOnlyNotes
PASS 校內 Fork 兩次皆 201
PASS 同校重複 Fork 統計去重 [{"forkCount":2,"adoptedSchoolsCount":1,"adoptedCountiesCount":1}]
PASS 一般 creator 打治理端點 403 [403]
PASS 管理員取下 200
PASS 取下後詳情 410 [410]
PASS 取下後搜尋隱藏
PASS 重複取下 409 [409]
PASS 校內 Fork 下架版本回 410 [410]
PASS 共創聯盟申請 201
```

### 暫存資料清理（逐表 remaining=0）

校內 DB：

```
users|0
audit_logs|0
lessons|0
```

`comclass_hub`：

```
hub_users|0
hub_resources|0
hub_content_versions|0
hub_video_checkpoints|0
hub_media_assets|0
hub_resource_adoptions|0
hub_takedown_cases|0
hub_collections|0
hub_partner_applications|0
```

## 結論

Hub-Free 切片 1 已部署 Mac Mini 生產環境並通過三層驗證：容器全 healthy／worker RestartCount=0 且 `hub worker started`／livekit 無異常；校內 0035 與 Hub 0001 migration 已套用、15 張 Hub 表與權限完整、跨庫 CONNECT 隔離、Garage `comclass-hub` bucket 就緒；17 項功能／安全煙測全部通過，暫存資料於兩庫逐表清理為 0。切片 2 前端尚未啟動。
