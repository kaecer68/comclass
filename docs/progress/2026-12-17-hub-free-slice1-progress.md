# ComClass Hub-Free 切片 1 執行進度

日期：2026-12-17
分支：`feat/hub-free-slice1`（基底 `main 32b153b`）
範圍：ADR-020 獨立底座、14 張表、校內簽章快照橋接、S4 安全嵌入、NotebookLM 交換、避風港治理、共創聯盟 API、Worker Hub queue 與雙軌部署設定；切片 2 前端頁面不在本輪範圍。

## 一、定案文件
- 首筆 commit 納入 `docs/superpowers/plans/2026-12-17-comclass-hub-free.md` 與 `docs/design/hub-free-ux-prototype.html`。

## 二、獨立底座與 14 張表
- 新增 `packages/hub-db`（`@comclass/hub-db`）與 `migrations/0001_hub_free_init.sql`：
  - 14 張表：`hub_users`、`hub_resources`、`hub_content_versions`、`hub_resource_taxonomy`、`hub_video_checkpoints`、`hub_media_assets`、`hub_collections`、`hub_collection_items`、`hub_bookmarks`、`hub_learner_progress`、`hub_practice_reviews`、`hub_takedown_cases`、`hub_contributor_credits`、`hub_partner_applications`。
  - `hub_resources` 具 `visibility`、`commerce_eligible` 與 CHECK：`NOT (license_type IN ('cc_by_nc_sa','external_embed_only') AND commerce_eligible)`；`search_tsv` 由 trigger 維護並建 GIN 索引；預留 `co_authors`、`plc_name`、`linked_observation_count`、`adopted_schools_count`、`adopted_counties_count`、`fork_lineage_depth`、`infringement_strikes`、`publishing_suspended`、`trust_tier`、`ai_provenance`。
- 新增 `apps/hub-api`（Fastify，port 3005）：
  - `HubEnvSchema`／`parseHubEnv` fail-fast，`HUB_JWT_SECRET` 不可與校內 `JWT_SECRET` 相同；`apps/hub-api` 完全未依賴、未 import `@comclass/db`。
  - 獨立帳號註冊／登入／me、探索列表（`search_tsv`、篩選、takedown 隱藏）、詳情（takedown 410）、私人／公開雙軌建立、檢核點 CRUD、自學進度、兩題回饋防灌水與 trust_tier 更新、NotebookLM 匯出／閃卡 CSV／文字轉積木、媒體 init/finalize/download（ready 前 404）、便利貼、策展清單、108 課綱佐證表、Give-to-Get 點數、第 90-4 條通知／取下／三次侵權停權／反通知、共創聯盟申請與管理員列表、內部簽章橋接端點。
- 新增 `packages/contracts/src/hub*.ts`：Hub Zod 契約、S4 嵌入白名單正規化（YouTube→youtube-nocookie、Canva、Google Slides、PhET、OpenStax、MIT OCW、NTU OCW）、`ExternalAiNotebookAdapter` 介面與 Hub env/canonical JSON 工具。

## 三、校內簽章橋接與 Worker
- `apps/api` 新增 `/api/v1/hub-bridge/publish` 與 `/fork`：
  - 檢核機構 `hubPublishMode`（`all_closed` 403）、ADR-021 學生影像 release 閘門（未 release 403）、四項聲明與著作權清潔預掃（未通過 400/422）；遞迴剝除 `teacherOnlyNotes` 與學生／班級 PII；以 HMAC-SHA256（canonical JSON）簽章送往 hub-api。
  - Fork 驗證 hub 版本簽章與 CC 授權繼承（SA/NC 不可改為 `all_rights_reserved`），寫回校內私人教案草稿（migration `0035` 新增 `lessons.forked_from_hub_version_id`／`forked_from_hub_attribution`），並以單向 org hash／county code 更新來源跨校統計。
- `apps/worker` 新增 `comclass-hub` queue：媒體 ClamAV 掃描、圖片去 EXIF、寫入 clean key 並刪除 original key、非 ready 不可下載；外部連結巡檢（YouTube oEmbed／HEAD）與連續 48 小時失敗降為 `broken`；production 無 `CLAMAV_HOST` fail-fast。

## 四、雙軌部署與環境契約
- `docker-compose.yml` 新增 `hub-api`（port 3005）、注入 `HUB_DATABASE_URL`／`HUB_JWT_SECRET`／`HUB_BRIDGE_HMAC_SECRET`／`HUB_S3_BUCKET` 等，migrate 掛載 `packages/hub-db/migrations`。
- `Caddyfile` 新增 `/hub-api/*` 與 `/hub/*` 反向代理至 `hub-api:3005`，並預留 `HUB_DOMAIN` 站台。
- `migrate.sh` 冪等建立 `comclass_hub_app` 角色與 `comclass_hub` DB（同步密碼、雙向撤銷 CONNECT）、套用 Hub migrations；`init-garage.sh` 冪等建立並授權 `HUB_S3_BUCKET`；`.env.self-hosted.example`、`check-env-contract.mjs` 與測試同步更新；`deploy-local.sh` 新增 hub-api image build。
- CI workflow 測試資料庫步驟同步建立 `comclass_hub_app`／`comclass_hub_test`、套用 Hub migration 並雙向撤銷跨庫 CONNECT。

## 五、測試
- `packages/hub-db`：跨庫隔離（hub role 不可查校內 DB、校內 role 不可查 Hub DB）、14 表與 CC/NC CHECK。
- `apps/hub-api`：獨立 JWT／校內 JWT 401、私人／公開建立、白名單 URL、搜尋、檢核點／進度／回饋防灌水、NotebookLM 三格式、媒體 ready 前 404、便利貼／策展／佐證表／點數、避風港 410／三次停權／反通知、聯盟申請、內部簽章橋接。
- `apps/api`：all_closed 403、未 release 學生影像 403、缺聲明 422、PII／teacherOnlyNotes 剝除與 HMAC 驗證、Fork 簽章／SA-NC 繼承／寫回草稿與來源統計、Hub JWT 打校內 API 401。
- `apps/worker`：Hub 媒體掃描＋去 EXIF＋刪原鍵、隔離路徑、48 小時斷鏈 broken、production 無 ClamAV fail-fast。

## 六、本地閘門
- 本地全量閘門：`check:licenses`（942 packages）、`check:zh-hant`、`check:env-contract`、`test:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`@comclass/web build` 全部通過。
  - 測試統計：contracts 70、db 23、hub-db 2、hub-api 9、api 177、realtime 46（2 skipped）、worker 64、web 312、whiteboard-sync 8、ui 3、offline-sync 6。
- 全量 Playwright E2E：27 passed（chromium 26 ＋ webkit-fcp 1），零失敗零跳過（3.5m）。
- 阻斷修補後重跑本地全量閘門：全數通過（hub-db 2、hub-api 9、api 177、worker 64、web 312、realtime 46＋2 skipped）；全量 E2E 重跑 27 passed（chromium 26 ＋ webkit-fcp 1，3.6m）。

## 七、t1 總驗收阻斷修補（2026-12-17 第二輪）

### P0-1：公開註冊提權
- `POST /hub-api/v1/auth/register` 僅允許 `creator`／`learner`；傳入 `admin`／`moderator` 或其他角色一律回 400；管理員僅由 DB 提權。
- 測試改由 DB 提權管理員，並補自註冊 `admin`／`moderator`／`super_admin` 回 400。

### P0-2：媒體 finalize 與下載 IDOR
- `media/finalize` 禁止改寫既有 `original_key`；傳入不符的 `originalKey` 回 400。
- `mediaDownload` 連查版本與資源：`takedown`／`takedown_pending` 回 410；私人資源未登入 404、非作者 403、作者／admin／moderator 才可下載。
- 補測試：偽造 `originalKey` 400、私人媒體跨帳號阻擋、下架後 410。

### P0-3：PUBLIC 跨庫 CONNECT
- `migrate.sh` 與 CI 測試 DB 步驟明確 `REVOKE CONNECT ... FROM PUBLIC`，再分別 `GRANT CONNECT` 給 `comclass_app`（校內）與 `comclass_hub_app`（Hub）及 admin。
- `hub-isolation.integration.test.ts` 改驗證跨庫 `SELECT 1` 本身即被拒絕。

### P0-4：簽章橋接安全
- 兩端 HMAC 驗章改用 `timingSafeEqual`（先比對 Buffer 長度）。
- `bridge/publish` 的 `x-hub-signature` 改保護完整橋接請求本體；`provenance_signature` 仍以 snapshot 簽章；`bridge/publish` 查得作者後檢查 `publishing_suspended`，已停權回 403。
- `bridge/versions/:id` 檢查版本／資源 `takedown` 狀態，命中回 410；校內 `hub-bridge/fork` 收到 410 亦阻斷回 410。
- 補測試：停權作者經橋接發佈 403、竄改 payload 欄位 401、已下架版本讀取與 Fork 410。

### P0-5：重複取下與採用數去重
- `takeDownCase` 改原子條件更新 `WHERE id = $1 AND status <> 'taken_down' RETURNING *`；重複取下回 409 且不重複累加 strikes。
- 新增 `hub_resource_adoptions`（`UNIQUE(resource_id, school_org_hash)`）並授權 `comclass_hub_app`；`fork-stats` 以 `ON CONFLICT DO NOTHING` 寫入後，以 `COUNT(DISTINCT school_org_hash)`／`COUNT(DISTINCT NULLIF(county_code,''))` 更新採用校數／縣市數，`fork_count` 每次 +1。
- 補測試：同案重複取下 409、strikes 不 +2；同校重複 Fork 兩次 `fork_count=2`、校數 1、縣市數 1。

### P1-1／P1-2
- `GET /hub-api/v1/resources` 排序將 `link_status='broken'` 降權放第一順位，再依 `trust_tier`／`updated_at`；補測試。
- `Caddyfile` 主站點與 `HUB_DOMAIN` 僅將 `/hub-api/*` 交 `hub-api:3005`，`/hub/*` 與其他路徑交 `web:80`。
