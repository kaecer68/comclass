# Hub-Free 切片 2 生產部署與三層煙測紀錄（2026-12-18）

## 合併與部署

- PR #149（`feat/hub-free-slice2`，head `b860807`）CI 3/3 綠後 Squash Merge 至 `main`：`b9b6727`。
- 遠端分支 `feat/hub-free-slice2` 已刪除。
- 本機與 Mac Mini（`kaecer@100.65.194.77`，`~/workspace/comclass`）同步至 `b9b6727`。
- Mac Mini 部署：`deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`，未輸出／未改動既有密鑰）exit 0。
- 部署輸出：`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest hub-api=comclass-hub-api:latest replicas=2`。

## 台灣 K12 Seed（冪等）

- 對 Mac Mini `comclass_hub` 執行 `packages/hub-db/seed/demo_resources.sql`（以 compose postgres 容器 psql，`ON_ERROR_STOP=1`）。
- 寫入結果：users 1（`hub-seed-teacher@example.tw`）、resources 4、versions 4、checkpoints 5、taxonomy 4。
- 重跑一次驗證冪等：仍維持 4 筆資源／4 版本／5 檢核點／4 課綱標籤，無重複列。
- 4 筆示範資源：
  - `0194a000-0000-7000-8000-000000000101` LIS 國中理化：牛頓第一運動定律與慣性（2 檢核點）
  - `0194a000-0000-7000-8000-000000000102` PhET × Canva：國小等值分數互動課（1 檢核點）
  - `0194a000-0000-7000-8000-000000000103` Google 簡報：高中探究水資源與校園節水（1 檢核點）
  - `0194a000-0000-7000-8000-000000000104` MIT 開放課程：雙語微積分導讀與檢核（1 檢核點）

## 容器層

```
comclass-api-1|Up 42 seconds (healthy)
comclass-caddy-1|Up 36 seconds (healthy)
comclass-clamav-1|Up 2 days (healthy)
comclass-egress-1|Up 2 days
comclass-garage-1|Up 2 days (healthy)
comclass-hub-api-1|Up 42 seconds (healthy)
comclass-livekit-1|Up 23 hours
comclass-postgres-1|Up 2 days (healthy)
comclass-realtime-1|Up 42 seconds (healthy)
comclass-realtime-2|Up 42 seconds (healthy)
comclass-redis-1|Up 2 days (healthy)
comclass-web-1|Up 45 seconds (healthy)
comclass-worker-1|Up 42 seconds
worker|running|RestartCount=0
livekit|running|RestartCount=0
livekit error/fatal/panic log count: 0
```

## 前台與資料層

- `/hub`、`/hub/create`、`/hub/bag`、`/hub/alliance`、`/hub/admin` 全部 HTTP 200，回傳 SPA root。
- 生產 `/hub` 載入 `index-BDKrbxoI.js`，與本機最新建置 bundle 一致。
- 實際以瀏覽器渲染 `/hub`：顯示 4 筆台灣 K12 示範教案、篩選與卡片；頁面可見文字不含禁用工程字眼（`YouTube IFrame`／`youtube-nocookie`／`台灣法遵閘門`／`百寶箱・輔導團・治理`／`OER`）。
- `GET /hub-api/v1/resources?limit=30` 回傳 total 4，四筆標題、學段、學科、授權與信任等級正確。
- 四筆詳情 `GET /hub-api/v1/resources/:id` 全部 200，latestVersion versionNum 1，檢核點數量與類型正確（2／1／1／1），作者為「種子示範教師」。

## 媒體上傳真掃描鏈路煙測

以隔離暫存 Hub 帳號與私人資源執行（不影響示範資料）：

1. `POST /hub-api/v1/auth/register` → 201；`POST /hub-api/v1/resources` 私人資源 → 201。
2. `POST /hub-api/v1/media/init` → 201（assetId `7fd5d0c7-27f3-4f89-9a63-7a4bcc9a74ad`，originalKey `hub-media/.../original`）。
3. 未上傳直接 `POST /hub-api/v1/media/finalize` → **400**（`尚未上傳媒體檔案，無法送交掃描`）。
4. `PUT /hub-api/v1/media/:assetId/upload` 上傳 107 bytes 測試音檔 → **200**（`uploaded:true, sizeBytes:107`）。
5. `POST /hub-api/v1/media/finalize` → **200**（`scanStatus:"scanning"`）。
6. 等待 Worker ClamAV 掃描：`GET /hub-api/v1/media/:assetId/download` → **200**，cleanKey `hub-media/.../clean`。
7. DB 驗證：`scan_status=ready`、`original_key IS NULL`、`clean_key=hub-media/.../clean`、`scan_result=clamav`。
8. S3 清潔物件驗證（Garage `comclass-hub`）：物件大小 107 bytes，SHA-256 `dbd587a6eb0778d45759361db43732eae41f49e4b5819b9ca0c1bbcb126ba959`，與上傳位元組完全一致。

## 清理與保留

- 刪除本次煙測 S3 `clean` 與 `original` 物件，查詢確認皆已不存在。
- 刪除本次暫存 DB 測試列（media_assets／content_versions／resources／users 與相關表），查詢確認：
  - 測試帳號、測試資源、測試版本、測試媒體資產殘留數皆為 **0**。
  - 4 筆台灣 K12 示範資源、4 版本、5 檢核點、4 課綱標籤與 `hub-seed-teacher@example.tw` 完整保留。

## 備註

- 本階段未啟動 M9A／M10 等下一里程碑，待業主拍板。
- 本文件與部署期間未輸出或改動任何密鑰。
