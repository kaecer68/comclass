# M8A 執行進度（2026-12-15）

分支：`feat/m8a-portfolio`（base main `e37bba5`）｜計畫：`docs/superpowers/plans/2026-12-15-comclass-m8a.md`

## 切片 1：後端／worker／契約（Tasks 1–6）

- [x] **Task 1 契約（`packages/contracts/src/m8a.ts`）**：artifact 型別／狀態／透明度指標／PortfolioDraft／RubricAssessment／ParentReport／家長 DTO／匯出／MOE 摘要 v0／school overview；`EVALUATIVE_TERMS`＋schema refine 擋評價詞。契約測試 46 pass（新增 5）。
- [x] **Task 2 migration 0030＋Drizzle schema**：`ai_artifacts`（FORCE RLS、trigger 狀態機、published 不可變、`ai_artifacts_published` view）、`ai_artifact_exports`（FORCE RLS）、`ai_audit_events.session_id`。DB 測試 14 pass（新增 5：RLS、trigger、view、exports）。
- [x] **Task 3 AI safety／prompt／registry 種子**：共用抽取 `LlmClient`→`@comclass/contracts`、`resolveModel`→`@comclass/db`（api 原檔 re-export 零行為變更）；M8A prompt／透明度／postcheck 於 `@comclass/contracts`；`tutorChat` 寫入 `ai_audit_events.session_id`；seed 新增 `portfolio_draft`／`parent_digest`（MiniMax-M3.1-Flash junior–high）。api 133 tests 全綠。
- [x] **Task 4 worker 彙整＋queue＋補償掃描**：`apps/worker/src/artifacts.ts`（模板先行＋時間預算內 AI 加值、guest 排除、透明度確定性計算、冪等 insert、跨 org 補償掃描）、`comclass-artifacts` queue、API `/sessions/:id/end` enqueue、`stageFromGradeBand` 移至 contracts。worker 3 tests 通過（含 ≤180s 與無 LLM 降級）。
- [x] **Task 5 硬閘門 API**：`apps/api/src/modules/artifacts/routes.ts`（教師清單/詳情/編輯重置/核准/退回/發布、家長 `/parent/reports`、學生 `/me/portfolio`、學校 `/admin/portfolios/overview`、匯出請求/列表/下載）；抽出 `m7-8/flags.ts`；`/sessions/:id/end` enqueue。API 整合測試涵蓋 0 洩漏、狀態機、編輯重置、跨租戶、旗標、透明度隱藏、匯出 404/202、學校總覽與審計；另補 Task 11 旗標獨立×匿名整合測試（worker 4 tests）。
- [x] **Task 6 匯出管線**：`apps/worker/src/artifact-exports.ts`（Markdown、PDF via LibreOffice、圖片包 ZIP via sharp＋fflate、教育部摘要 ZIP v0 PDF＋JSON）、queue `action=export` 分支、`artifact.export_requested` 審計、fflate（MIT）依賴。worker 4 tests 通過（含透明度隱藏與失敗狀態）。

## 切片 2：前端（Tasks 7–10、12）

分支：`feat/m8a-frontend`（base `d3f628e`，獨立 worktree `.comclass-m8a-frontend`）｜視覺規格：`docs/design/2026-12-15-m8a-visual-spec.md`｜實拍報告：`docs/design/2026-12-15-m8a-visual-review.md`

- [x] **Task 7 教師審核 UI（`TeacherPortfoliosPage`）與 api-client**：新增 `/teacher/portfolios`（lazy route＋`TEACHER_ROLES` 守衛＋次導覽晶片）；`api-client` 補齊 M8A 13 個方法（課堂草稿清單/詳情/重新產生、PATCH、核准/退回/發布、家長報告、學生歷程、學校總覽、匯出請求/列表/下載）；三類草案卡（已結束課堂優先、學生 `zh-TW` 排序、狀態膠囊、範本降級提示、代表作品與規準證據預覽）、核准→發布、退回（選填原因）、inline 編輯（已核准儲存重置草稿並提示、400 錯誤保留表單）、隱藏透明度切換（樂觀更新＋失敗還原）、四格式匯出與紀錄下載；`published` 不渲染編輯／退回。RTL 9 項通過。
- [x] **Task 8 家長手機端 `/parent/reports`**：390px 手機優先；`parent_digest` off 不載入 API、不顯示報告內容；孩子切換（單一孩子仍顯示姓名）、本週探究主題／代表作品（含「課堂共用作品」標示）／進步亮點；僅 `transparency` 存在才渲染「AI 協作透明度」卡（隱藏時 DOM 無卡片與「已隱藏」字樣）；全頁無 `EVALUATIVE_TERMS`。RTL 4 項通過。
- [x] **Task 9 學生端 `/student/portfolio`**：`useModuleFlags`＋`<ModuleGate flag="portfolioDraft">` 把關，off 不呼叫 `/me/portfolio`、不渲染歷程內容；僅顯示已發布歷程（摘要／探究主題／代表作品／`sharedClassWorks` 課堂共用作品／反思／補課完成度／規準評量）與已發布匯出檔列表、重新整理與簽名 URL 下載。RTL 3 項通過。
- [x] **Task 10 學校治理總覽 `/school/portfolios`**：改接 `GET /api/v1/admin/portfolios/overview`（後端 `requireOrgAdmin`，教師 403）；顯示草稿／已核准待發布／已發布統計卡與課堂待審清單、前往教師審核連結；側邊欄更名「學習歷程治理」。RTL 2 項通過。
- [x] **Task 12 全量 E2E、五載具截圖與視覺／無障礙複核**：新增 `tests/e2e/m8a-portfolio.spec.ts`（SQL 播種三類 draft，驗證未核准 0 洩漏、核准→發布、家長／學生僅見已發布、透明度隱藏無卡片、兩旗標 off 隱藏、學校治理統計）；四頁 × 390/680/820/1180/1440 共 **20 張截圖**存 `docs/design/m8a-screenshots/`；`M8A_VISUAL_METRICS` **20/20 零水平溢位、WCAG 2.1 AA 逐文字節點對比 0 違規**（修復 `SpaceChips` 選中態疊於 canvas 對比 4.45:1 → 白底 5.47:1）；補列 `docs/ux-glossary-zh-tw.md` §14；產出 `docs/design/2026-12-15-m8a-visual-review.md`；M4 實作後視覺複核（`docs/design/2026-12-15-m8a-m4-review.md`）指出之 2 P1（school-820 清單逐字斷行、390px 頂列品牌字擠壓裁切）與 4 P2（下拉省略號、匯出鍵邊框、家長卡 `max-w-3xl`、品牌折行）已全部修正並重拍 20 張截圖複驗通過。

## 切片 1 完成驗證（2026-12-15）

- `pnpm check:licenses`：PASS（942 套件，含 fflate MIT）
- `pnpm check:zh-hant`：PASS
- `pnpm check:env-contract`：PASS
- `pnpm typecheck`：PASS（18/18）
- `pnpm lint`：PASS（0 錯誤）
- `pnpm test --force`：PASS（16/16 tasks：contracts 46、db 14、api 134、worker 44、web 159、realtime 33+2 skip、whiteboard-sync 8、ui 3、offline-sync 6）
- `pnpm --filter @comclass/web build`：PASS（主入口 110.76 KB；最大 chunk 701.35 KB）
- 新增測試已加 afterAll 清理 org，避免共享測試 DB 累積；本地測試 DB 先前累積 8,654 個 org 造成既有 `retention.test.ts` 超時，已一次性重設 org 級測試資料（非產品程式變更）。

## 切片 2 完成驗證（2026-12-15）

- `pnpm check:licenses`：PASS（942 套件；根目錄新增 devDependencies `pg`、`@types/pg` 供 E2E SQL 播種）
- `pnpm check:zh-hant`：PASS
- `pnpm check:env-contract`：PASS
- `pnpm typecheck`：PASS（18/18）
- `pnpm lint`：PASS（0 錯誤、0 硬編碼色碼、0 linear 緩動）
- `pnpm --filter @comclass/web test`：PASS（25 檔 / 177 tests，含新增 M8A 18 tests）
- `pnpm test --force`：PASS（16/16 tasks，0 cached：contracts 47、db 14、api 134、worker 46、web 177、realtime 33+2 skip、whiteboard-sync 8、ui 3、offline-sync 6）
- `pnpm --filter @comclass/web build`：PASS（M4 修正後主入口 112.30 KB < 800 KB；最大 chunk 701.35 KB < 1 MiB；M8A 四頁 chunk 4.20–17.70 KB）
- `pnpm test:e2e`：PASS（21/21：Chromium 20＋WebKit FCP 1，WebKit FCP 214.0ms；`M8A_VISUAL_METRICS` 20/20 `scrollWidth === clientWidth` 且 `contrastViolations: []`）
- 全量 E2E 重拍之 `docs/design/r2-screenshots/` 已以 `git restore` 還原，本分支不更動 R2 截圖。

## 未解風險／待後續

- M4 實作後視覺審查已完成（3 頁 PASS、學校頁 FAIL→2 P1＋4 P2 已全數修正複驗通過，詳見 `docs/design/2026-12-15-m8a-m4-review.md` 與 `2026-12-15-m8a-visual-review.md` §7）。
- E2E 未啟動 worker 容器，匯出產檔由 Slice 1 worker 測試覆蓋，前端下載流程由 RTL mock 測試覆蓋。
- H2 跨學期圖表與教育部摘要 v1 官方欄位對齊列後續切片。
- 本地測試 DB 非空時，既有 API 測試會持續累積 organization，長期可能再次拖慢 `retention.test.ts`；CI 全新 DB 不受影響。

---

## 生產部署與煙測紀錄（2026-12-15 13:01–13:10 UTC）

### 1. Squash Merge 與部署
- **PR #127** Squash Merge 至 `main`，squash commit **`368c048451b2c96b5fb29132746904a3b69b8dbf`**（含 DCO `Signed-off-by: ComClass Dev <dev@comclass.local>`）；遠端 `feat/m8a-portfolio` 已刪除。
- **Mac Mini**（透過 Tailscale `100.65.194.77`）：`git pull --ff-only origin main` → HEAD `368c048`。
- 以 `docker compose run --rm migrate` 套用 `0030_m8a_portfolio_artifacts.sql`；`schema_migrations` 前三列：`0030_m8a_portfolio_artifacts.sql`、`0029_m7_8_r2_classrooms.sql`、`0028_m7_8_r1_audit_lookup.sql`。
- `deploy-local.sh` 重建 api／realtime／worker／web，Caddy 重啟；全容器 Healthy（api-1、realtime-1/2、web-1、caddy-1、postgres-1、redis-1、garage-1；worker-1 Up）。
- 套用 `docs/seed/ai-registry.sql`（idempotent，`INSERT 0 3`：`tutor_socratic`、`portfolio_draft`、`parent_digest`，MiniMax-M3.1-Flash junior–high approved；國小 fail closed）。

### 2. 三層生產驗證
- ① `https://comclass.goluck.uk/` 首頁 **200**；主入口 `/assets/index-DQBIiESQ.js` **200（112,302 bytes ≈ 112.30 KB）**。
- ② 未登入 `GET /api/v1/parent/reports?studentUserId=…` → **401**；demo-teacher 登入（role=teacher）`GET /api/v1/sessions/8dcd81a8-419d-4616-905c-96f8e210194b/artifacts` → **200**（部署初 `[]`）；demo-admin（role=org_admin）`GET /api/v1/admin/portfolios/overview` → **200**（smoke 後 totals `{draft:0, teacherApproved:0, published:3}`）；demo-teacher 呼叫 overview 回 403（設計：僅機構管理員）。
- ③ `comclass-api-1`／`realtime-1`／`realtime-2`／`worker-1` 日誌 grep error/fatal/unhandled：**0 筆**。

### 3. 部署後煙測（Demo org `01940000-0000-7000-8000-00000000d00a`）
- **Demo 設定變更（如實記錄）**：
  - 原本 demo org 無 `module_flags` 列（預設 `portfolio_draft=false`、`parent_digest=false`）；以 `demo-admin` `PATCH /api/v1/admin/module-flags` 開啟 `portfolio_draft: true`、`parent_digest: true`。
  - Demo 課堂 `8dcd81a8-419d-4616-905c-96f8e210194b` 由 live 結束（`ended_at = 2026-12-15T13:08:05.177Z`）；3 個 artifacts 已核准並發布（`parent_report` 教師設定 `transparencyHidden=true`）。
- **3 分鐘 SLA 實計（a/b）**：
  - 呼叫 `POST /api/v1/sessions/8dcd81a8-419d-4616-905c-96f8e210194b/end` → 200；**1.39 秒**後 `GET /artifacts` 即可見 3 筆 draft（Demo 學生：`portfolio_draft`、`rubric_assessment`、`parent_report`）。
  - SQL：`max(created_at) - ended_at = 0.043 秒`；`started→可見 ≤ 180 秒`（遠低於門檻）。
  - `generation_mode = template_fallback`（`ai_audit_events.reason = no_approved_model:elementary`）：demo 教案學段為「國小」，依核可決策 registry junior–high fail closed，僅模板產出（非錯誤）。
- **PDF／MOE／image_pack 真轉檔（c，portfolio_draft `bfb85857-4bba-4cb4-9ab8-425d13d46af1`）**：
  - 匯出請求 202；輪詢 `GET /artifacts/:id/exports` → 三種格式皆 **ready**。
  - `pdf`：下載 200、**42,880 bytes**、檔頭 `%PDF-`。
  - `moe_summary`：ZIP 33,500 bytes，entries `['summary.json','summary.pdf']`；`summary.json` version `moe-summary-v0`、`basicInfo.displayName = Demo 學生`；`summary.pdf` 檔頭 `%PDF-`。
  - `image_pack`：ZIP 242 bytes，entries `['manifest.json']`，`items` 0 筆（本堂無代表作品素材）。
- **published-only 抽測（d）**：
  - 發布前：demo-parent `GET /api/v1/parent/reports?studentUserId=…d00d` → 200 `items: []`；demo-student `GET /api/v1/me/portfolio` → 200 `items: []`。
  - 教師 PATCH `parent_report` `{transparencyHidden:true}` → 200；三類 artifacts `approve → publish` 皆 200/200（status `published`）。
  - 發布後：parent reports 200 `items: 1`，`transparency` 鍵不存在、`weekTheme = DEMO 公開課：現在要做什麼`、`childDisplayName = Demo 學生`；student `/me/portfolio` 200 `items: 1`、`rubric` 非空。

### 4. 未解風險（部署後）
- Demo 教案為國小學段，實際 AI 加值為 fail closed 模板；需國中／高中教案＋LLM 才走 `generation_mode='ai'`（M6 同政策）。
- 煙測已將 demo 課堂結束並發布 3 筆 artifacts／產生 3 個匯出檔（demo 資料變更，已如實記錄）。
- `feat/m8a-portfolio` 本地分支與 R2/M8A 殘留 worktree 將於收尾清理（只清本次建立者）。
