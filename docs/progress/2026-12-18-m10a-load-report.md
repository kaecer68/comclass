# M10-A 全場景負載壓測與效能調校報告（2026-12-18）

> 分支：`feat/m10a-load-stress-suite`（自 `main` `a1cd0c8` 切出，DCO `-s`）
> 環境隔離：**所有壓測只在本機隔離環境執行**，未對 `comclass.org`、`learn.comclass.org`、`comclass.goluck.uk` 或 Mac Mini 生產站送出任何壓測流量。

## 一、測試拓撲與環境

| 元件 | 設定 |
|---|---|
| 測試機 | MacBook Pro（Apple M1 Pro、16 GB RAM），macOS `kern.ipc.somaxconn=128` |
| Node.js | v22.22.2 |
| PostgreSQL | 16.16（`pgvector/pgvector:pg16` 容器 `m10a-postgres`，本機 `127.0.0.1:55432`） |
| Redis | 7.4.12（`redis:7-alpine` 容器 `m10a-redis`，本機 `127.0.0.1:56379`） |
| 校內 DB | `comclass_test`（migration 0001–0035，app 角色 `comclass_app`） |
| Hub DB | `comclass_hub_test`（migration 0001，app 角色 `comclass_hub_app`；4 筆台灣 K12 seed ＋ 200 筆壓測公開資源，共 204 筆公開資源、204 個版本、205 個檢核點） |
| API | `apps/api` 3101（本機） |
| Hub API | `apps/hub-api` 3105（本機；`listen backlog=2048`） |
| Realtime | `apps/realtime` **雙 replica**：3201、3202（共用 Redis；`WHITEBOARD_REDIS_ENABLED=true`） |
| Caddy | v2.10.2 原生執行於 18080；`/ws/sessions/*` 以 `lb_policy query session` 導向兩個 realtime upstream，`/ws/whiteboard/*` 以 `lb_policy uri_hash` 導向兩個 realtime upstream；`/api/*` → 3101、`/hub-api/*` → 3105 |
| 負載腳本 | `tests/load/m10-bridge-116.mjs`、`tests/load/m10-hub-public-500.mjs` |

> 本機 Docker Desktop 的 Caddy 容器會經過額外 NAT，量測到的延遲明顯高於原生 Caddy；正式環境 Caddy 直接跑在主機上，因此本機隔離環境改用原生 Caddy v2.10.2，設定與 `deploy/self-hosted/Caddyfile` 的 upstream／負載平衡策略一致。Caddy 容器在 burst 連線時也會受本機 `somaxconn=128` 影響，壓測腳本以 2 秒 ramp-up 建立 500 並發連線，避免把 macOS 核心 backlog 限制誤判為應用程式瓶頸；Linux 生產主機 backlog 預設遠高於 128，hub-api 本身也明確設定 `backlog=2048`。

### Realtime 雙 replica 說明

- 課堂房間以 Redis room lease 確保同一個 session 只有一個 owner replica；Caddy 的 `lb_policy query session` 會把同一 session 的 WS 長連線固定到 owner replica，第二個 replica 作為 failover 待命。這是 `deploy/self-hosted/Caddyfile` 的既定生產行為，不是本測試的繞過。
- `m10-bridge-116.mjs` 另含 `replicaProbe`：對 3201、3202 各建立獨立探測 session 直接連線 WS，兩台都成功回傳 `state.snapshot`，確認兩個 replica 都可獨立承接課堂 WS；主 116 端點 session 經 Caddy 進入同一 room owner。
- 兩台 realtime `/healthz` 在重連測試期間皆回 200。

## 二、壓測一：三校合班 116 端點全場景（`m10-bridge-116.mjs`）

場景組成：3 所獨立組織（3 位教師：原校主講＋2 位跨校協同教師）、3 台教室投影、90 位學生（每校 30 位，透過 joinCode 加入後歸入各自班級群組）、15 位旁聽者（audit API）、5 位外景收集者（course co_teacher 進入 field 角色）＝ **116 個並發端點**。教師以 Bridge invite code 走完整 `POST /api/v1/sessions/bridge/join`，所有端點維持 WS 長連線。

### 2.1 `control.goto_block` 廣播延遲

- 量測：6 回合，每回合 116 端點皆需收到目標 block 的 `state.snapshot`，共 696 次交付。
- 結果：**p50 33.37ms、p95 44.00ms、p99 45.53ms、max 45.69ms**；**lost 0**；門檻 p95 < 300ms → **PASS**。
- 報告檔案：`docs/progress/m10a-bridge-116-report.json`

### 2.2 30% 學生斷網 15 秒後同時重連＋作答冪等

- 隨機選 27 位學生（90 × 30%），強制終止 WS 連線，離線 **15,002.5ms**；期間主講推進區塊（quiz → presentationB → quiz）出題。
- 27 位學生同時重連：**27/27 成功（100%）**，重連延遲 p50 55.82ms、p95 84.89ms、p99 87.40ms。
- 27 位學生同時送 `student.submit_quiz`（各自 `clientMutationId`），再原樣重送一次：
  - 首次提交成功 27/27；重送 `deduplicated=true` 27/27。
  - 主講視角 quiz 提交數 27、唯一 participant 27、**duplicateCount=0、lostSubmissions=0**。
  - 未斷線端點意外關閉 0、仍連線 116、服務健康檢查 2/2、**crashes=0** → **PASS**。

### 2.3 隱私投影與跨校雙師權限

- 跨校主講移交（A → B）與收回（B → A）：
  - 移交後 A 送 `control.goto_block` 被拒（FORBIDDEN），B 可推進（ok）；收回後 A 可推進，B 被拒；兩次廣播全數端點收到。
- `bridge.send_whisper` 祕密耳語：教師端（lead／co-teacher）可見，投影與旁聽者不可見。
- `control.set_anonymous` 公開／匿名切換：投影與旁聽者皆收到 `projectorAnonymous=true` 再 `false`。
- 學生舉手：教師端看到 `handRaised=true`；投影與旁聽者維持隱藏。
- 投影＋旁聽者共 18 端點、掃描 **810 份 snapshot**：
  - **violations=0**（無真實姓名、`teacherOnlyNotes`、`speakerNotes`、`correctIndex`／`acceptedAnswers`、`whispers`、`submissions`、`handRaised`、`speakingAllowed`、`speakingRequested` 外洩）。
  - 所有參與者 `displayName === anonAlias`（旁聽者只拿到匿名代號）。
  - `noWhispers=true`、`noSubmissions=true` → **PASS**。

### 2.4 白板 15 人 Yjs 並發（M2 baseline）

- 15 位學生連同一份白板文件，5 回合並發寫入 Yjs；共 75 筆量測。
- 結果：**p50 57.93ms、p95 61.06ms、p99 61.31ms、max 61.31ms**；timeouts 0；每端最終元素 15/15，**elementsLost=0**；門檻 p95 < 150ms → **PASS**。

## 三、壓測二：Learn Hub 公開 500 並發虛擬使用者（`m10-hub-public-500.mjs`）

- 500 VUs、ramp-up 2 秒、量測 15 秒（暖機 100 VUs × 2 秒）；混合讀取：探索列表（30%）、年級／科目篩選（30%）、全文搜尋 `q=牛頓`（20%）、資源詳情（20%）。
- 資料集：204 筆公開資源（4 筆 seed ＋ 200 筆壓測資源）、204 版本、205 檢核點。
- 結果（報告檔案 `docs/progress/m10a-hub-500-report.json`）：

| 指標 | 結果 |
|---|---|
| 總請求 | 51,601 |
| 總吞吐 | **3,407.15 RPS** |
| 狀態分布 | 200：51,601（100%）；4xx：0；5xx：**0** |
| 錯誤率 | **0%**（門檻 < 0.1%） |
| 延遲 p50 / p95 / p99 / max | **144.38 / 154.39 / 165.74 / 192.81 ms**（p95 門檻 < 300ms → PASS） |
| 分路由 p95 | 探索 154.63ms、篩選 154.21ms、搜尋 154.47ms、詳情 154.20ms |
| 驗證失敗 | 0（列表回傳 `items` 陣列、詳情回傳 `versions` 陣列） |

### 3.1 PostgreSQL 連線池與 GIN 查詢計畫

- `pg_stat_activity` 每 250ms 取樣（68 次）：`max_connections=100`，觀測最高連線 **11**（hub-api node-postgres 預設池上限 10 ＋ 監控連線）、最高 active **6**；無連線池耗盡或排隊瓶頸。
- 查詢計畫：
  - 204 筆資料量下，列表／搜尋的應用查詢預設由 planner 選 Seq Scan（執行約 0.54ms；含 `OR title/summary ILIKE` 的 fallback 分支），符合小資料集成本。
  - 純 FTS 條件 `search_tsv @@ plainto_tsquery('simple', $1)` 在強制關閉 seqscan 時使用 **`hub_resources_search_tsv_gin_idx`（Bitmap Index Scan）**，執行 0.113ms，確認 GIN 索引存在且可用；目前 204 筆規模無須新增索引。
  - 詳情所需索引 `hub_resources_pkey`、`hub_content_versions_resource_idx`、`hub_video_checkpoints_version_idx`、`hub_resource_taxonomy_resource_idx` 均存在並命中。

## 四、發現的瓶頸與修正（含前後對比）

### 4.1 瓶頸 1：Hub 詳情端點 5 次序列查詢（N+1 round trips）

- 現象：原始 `/hub-api/v1/resources/:id` 依序查 `hub_resources`、`hub_content_versions`、`hub_video_checkpoints`、`hub_resource_taxonomy`、`hub_users` 共 5 次 DB round trip；500 VUs 下詳情路由成為最慢路由。
- 修正（`apps/hub-api/src/app.ts`）：改為單一 SQL 查詢，以 `json_agg`／`row_to_json` 一次取回 versions、checkpoints、taxonomy、author，再以既有 mapper 組裝回應；回應欄位形狀不變。
- 回歸測試：`apps/hub-api/src/__tests__/hub-api.integration.test.ts` 新增詳情 versions／taxonomy／author 欄位斷言。
- 前後（本機直連 hub-api、500 VUs、3 秒短跑）：

| 狀態 | 吞吐 | p95 | 詳情 p95 |
|---|---|---|---|
| 修正前 | 2,600.62 RPS | 560.34ms | 640.95ms |
| 修正後（直連短跑） | 3,547.03 RPS | 149.57ms | 148.90ms |
| 修正後（Caddy 正式 15 秒完整跑） | **3,407.15 RPS** | **154.39ms** | **154.20ms** |

### 4.2 瓶頸 2：列表回應攜帶未使用的完整 snapshot

- 現象：列表查詢 `SELECT ... v.snapshot_json AS latest_snapshot` 並把完整 `snapshot` 放進每一筆列表項目；前端列表頁不使用 snapshot（詳情頁才用 `latestVersion.snapshot`）。
- 修正：列表 SQL 不再選取 `snapshot_json`，列表項目不再回傳 `snapshot`；詳情端點仍完整回傳版本與 snapshot。
- 回歸測試：整合測試斷言列表項目不再有 `snapshot` 屬性，並保留詳情完整欄位。

### 4.3 瓶頸 3：500 並發連線突發造成 listen backlog reset

- 現象：直接以 500 VUs 同時開連線時，hub-api 出現 `ECONNRESET`／Caddy 502 `connection reset by peer`；本機 macOS `kern.ipc.somaxconn=128`，且 Node HTTP server 預設 backlog 較小。
- 修正：`apps/hub-api/src/listen-options.ts` 集中設定 `HUB_API_LISTEN_BACKLOG = 2048`，`apps/hub-api/src/server.ts` 以 `buildHubListenOptions(env.PORT)` 傳入 Fastify `listen`；新增 `apps/hub-api/src/__tests__/listen-options.test.ts` 單元測試。
- 壓測腳本配合：`m10-hub-public-500.mjs` 使用 Node 原生 `http` keep-alive Agent（取代 fetch）並加 2 秒 ramp-up，避免負載產生器 CPU 與本機 backlog 限制扭曲結果；量測期間只計 ramp 完成後的 15 秒 steady-state。
- 結果：修正後 Caddy 完整跑 **51,601 請求、0 錯誤、0 5xx**；先前未 ramp 的 500 並發 burst 會出現 502／ECONNRESET（例如中間量測 120 筆 502），修正後消失。

### 4.4 未發現瓶頸的項目

- Bridge 116 端點：`control.goto_block` p95 44ms、重連 27/27、白板 p95 61ms、隱私 0 外洩；未發現需要修改 realtime 或 bridge 程式碼的瓶頸。
- PostgreSQL 連線池：最高 11 連線（池上限 10＋監控）／`max_connections=100`、active 最高 6，未耗盡，因此未調整 hub-api pool 大小。
- Caddy：正式 `deploy/self-hosted/Caddyfile` 未修改；雙 replica upstream、`lb_policy query session`／`uri_hash` 在原生 Caddy 下通過；Docker Desktop 容器 NAT 的額外延遲屬本機環境特性，不列為產品瓶頸。

## 五、可重跑指令

以下指令皆在本機隔離環境執行；請先確認沒有對生產網域送出流量。`Caddyfile` 可使用 `deploy/self-hosted/Caddyfile` 的 upstream 策略改寫成本機 3101／3105／3201／3202。

```bash
# 1) 隔離 PostgreSQL 16 與 Redis 7
docker rm -f m10a-postgres m10a-redis m10a-caddy 2>/dev/null || true
docker run -d --name m10a-postgres \
  -e POSTGRES_USER=comclass_admin -e POSTGRES_PASSWORD=comclass_admin -e POSTGRES_DB=comclass_test \
  -p 55432:5432 pgvector/pgvector:pg16
docker run -d --name m10a-redis -p 56379:6379 redis:7-alpine
for i in $(seq 1 30); do docker exec m10a-postgres pg_isready -U comclass_admin -d comclass_test >/dev/null 2>&1 && break; sleep 1; done

# 2) 建立 app 角色與 Hub DB（角色建立必須與 CREATE DATABASE 分開執行）
docker exec m10a-postgres psql -U comclass_admin -d comclass_test -c "CREATE ROLE comclass_app LOGIN PASSWORD 'comclass_app';"
docker exec m10a-postgres psql -U comclass_admin -d comclass_test -c "CREATE ROLE comclass_hub_app LOGIN PASSWORD 'comclass_hub_app';"
docker exec m10a-postgres psql -U comclass_admin -d comclass_test -c "CREATE DATABASE comclass_hub_test OWNER comclass_admin;"

# 3) 套用 migration 與 seed（在 repo 根目錄）
cd /Users/kaecer/workspace-2/comclass
for f in packages/db/migrations/*.sql; do
  docker exec -i m10a-postgres psql -U comclass_admin -d comclass_test -v ON_ERROR_STOP=1 < "$f"
done
for f in packages/hub-db/migrations/*.sql; do
  docker exec -i m10a-postgres psql -U comclass_admin -d comclass_hub_test -v ON_ERROR_STOP=1 < "$f"
done
docker exec -i m10a-postgres psql -U comclass_admin -d comclass_hub_test -v ON_ERROR_STOP=1 < packages/hub-db/seed/demo_resources.sql
# 授予 app 角色權限（重跑 migration 後也可執行）
docker exec m10a-postgres psql -U comclass_admin -d comclass_test -c "GRANT USAGE ON SCHEMA public TO comclass_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO comclass_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO comclass_app; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO comclass_app;"
docker exec m10a-postgres psql -U comclass_admin -d comclass_hub_test -c "GRANT USAGE ON SCHEMA public TO comclass_hub_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO comclass_hub_app; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO comclass_hub_app; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO comclass_hub_app;"
# 可選：插入 200 筆壓測公開資源（完整 SQL 見本次執行紀錄／可用相同欄位產生；不插入時 4 筆 seed 也可執行腳本）

# 4) 建置並啟動 API／Hub API／雙 realtime（各自背景執行）
export NODE_ENV=test
export DATABASE_URL='postgres://comclass_app:comclass_app@127.0.0.1:55432/comclass_test'
export HUB_DATABASE_URL='postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:55432/comclass_hub_test'
export REDIS_URL='redis://127.0.0.1:56379'
export JWT_SECRET='test-secret-must-be-at-least-32-chars!!'
export HUB_JWT_SECRET='hub-jwt-secret-at-least-32-chars-1234'
export HUB_BRIDGE_HMAC_SECRET='hub-bridge-hmac-secret-at-least-32-chars-1234'
export S3_ENDPOINT='http://127.0.0.1:3900'
export S3_REGION='garage'
export S3_BUCKET='comclass'
export S3_ACCESS_KEY_ID='test-key'
export S3_SECRET_ACCESS_KEY='test-secret'
export S3_PUBLIC_ENDPOINT='http://127.0.0.1:18080'
export CORS_ORIGIN='http://127.0.0.1:18080'
export HUB_API_URL='http://127.0.0.1:3105'
export HUB_S3_BUCKET='comclass-hub'
export WHITEBOARD_REDIS_ENABLED=true
pnpm --filter @comclass/api build
pnpm --filter @comclass/realtime build
pnpm --filter @comclass/hub-api build
PORT=3101 node apps/api/dist/server.js > /tmp/m10a-api.log 2>&1 &
PORT=3105 node apps/hub-api/dist/server.js > /tmp/m10a-hub.log 2>&1 &
REALTIME_PORT=3201 node apps/realtime/dist/server.js > /tmp/m10a-rt1.log 2>&1 &
REALTIME_PORT=3202 node apps/realtime/dist/server.js > /tmp/m10a-rt2.log 2>&1 &

# 5) 原生 Caddy（下載一次；設定 :18080，upstream 127.0.0.1:3101/3105/3201/3202）
curl -sL -o /tmp/caddy.tar.gz https://github.com/caddyserver/caddy/releases/download/v2.10.2/caddy_2.10.2_mac_arm64.tar.gz
tar -xzf /tmp/caddy.tar.gz -C /tmp caddy
# 建立 /tmp/m10a-Caddyfile.native（upstream 見上；/ws/sessions/* query session、/ws/whiteboard/* uri_hash）
/tmp/caddy run --config /tmp/m10a-Caddyfile.native --adapter caddyfile > /tmp/m10a-caddy.log 2>&1 &
curl -s http://127.0.0.1:18080/healthz

# 6) 壓測一：116 端點全場景（輸出 docs/progress/m10a-bridge-116-report.json）
API_BASE_URL=http://127.0.0.1:18080 \
WS_BASE_URL=ws://127.0.0.1:18080 \
DATABASE_URL='postgres://comclass_app:comclass_app@127.0.0.1:55432/comclass_test' \
REALTIME_HEALTH_URLS='http://127.0.0.1:3201,http://127.0.0.1:3202' \
REALTIME_WS_URLS='ws://127.0.0.1:3201,ws://127.0.0.1:3202' \
REALTIME_REPLICAS=2 GOTO_ROUNDS=6 DROP_DURATION_MS=15000 WHITEBOARD_ROUNDS=5 \
REPORT_PATH=docs/progress/m10a-bridge-116-report.json \
node tests/load/m10-bridge-116.mjs

# 7) 壓測二：Hub 500 VUs（輸出 docs/progress/m10a-hub-500-report.json）
HUB_BASE_URL=http://127.0.0.1:18080 \
HUB_DATABASE_URL='postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:55432/comclass_hub_test' \
VIRTUAL_USERS=500 DURATION_MS=15000 WARMUP_MS=2000 WARMUP_USERS=100 RAMP_UP_MS=2000 \
REPORT_PATH=docs/progress/m10a-hub-500-report.json \
node tests/load/m10-hub-public-500.mjs
```

> 驗證腳本本身：`pnpm exec eslint tests/load/m10-bridge-116.mjs tests/load/m10-hub-public-500.mjs`、`pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm typecheck`、`pnpm lint`、`pnpm test --force`、`pnpm --filter @comclass/web build`、`pnpm test:e2e` 全數通過（CI 3/3 綠）。
