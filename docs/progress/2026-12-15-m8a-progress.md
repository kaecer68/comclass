# M8A 執行進度（2026-12-15）

分支：`feat/m8a-portfolio`（base main `e37bba5`）｜計畫：`docs/superpowers/plans/2026-12-15-comclass-m8a.md`

## 切片 1：後端／worker／契約（Tasks 1–6）

- [x] **Task 1 契約（`packages/contracts/src/m8a.ts`）**：artifact 型別／狀態／透明度指標／PortfolioDraft／RubricAssessment／ParentReport／家長 DTO／匯出／MOE 摘要 v0／school overview；`EVALUATIVE_TERMS`＋schema refine 擋評價詞。契約測試 46 pass（新增 5）。
- [x] **Task 2 migration 0030＋Drizzle schema**：`ai_artifacts`（FORCE RLS、trigger 狀態機、published 不可變、`ai_artifacts_published` view）、`ai_artifact_exports`（FORCE RLS）、`ai_audit_events.session_id`。DB 測試 14 pass（新增 5：RLS、trigger、view、exports）。
- [x] **Task 3 AI safety／prompt／registry 種子**：共用抽取 `LlmClient`→`@comclass/contracts`、`resolveModel`→`@comclass/db`（api 原檔 re-export 零行為變更）；M8A prompt／透明度／postcheck 於 `@comclass/contracts`；`tutorChat` 寫入 `ai_audit_events.session_id`；seed 新增 `portfolio_draft`／`parent_digest`（MiniMax-M3.1-Flash junior–high）。api 133 tests 全綠。
- [x] **Task 4 worker 彙整＋queue＋補償掃描**：`apps/worker/src/artifacts.ts`（模板先行＋時間預算內 AI 加值、guest 排除、透明度確定性計算、冪等 insert、跨 org 補償掃描）、`comclass-artifacts` queue、API `/sessions/:id/end` enqueue、`stageFromGradeBand` 移至 contracts。worker 3 tests 通過（含 ≤180s 與無 LLM 降級）。
- [x] **Task 5 硬閘門 API**：`apps/api/src/modules/artifacts/routes.ts`（教師清單/詳情/編輯重置/核准/退回/發布、家長 `/parent/reports`、學生 `/me/portfolio`、學校 `/admin/portfolios/overview`、匯出請求/列表/下載）；抽出 `m7-8/flags.ts`；`/sessions/:id/end` enqueue。API 整合測試涵蓋 0 洩漏、狀態機、編輯重置、跨租戶、旗標、透明度隱藏、匯出 404/202、學校總覽與審計；另補 Task 11 旗標獨立×匿名整合測試（worker 4 tests）。
- [x] **Task 6 匯出管線**：`apps/worker/src/artifact-exports.ts`（Markdown、PDF via LibreOffice、圖片包 ZIP via sharp＋fflate、教育部摘要 ZIP v0 PDF＋JSON）、queue `action=export` 分支、`artifact.export_requested` 審計、fflate（MIT）依賴。worker 4 tests 通過（含透明度隱藏與失敗狀態）。

## 切片 2：前端（Tasks 7–10、12）— 主控審查後才開工

## 切片 1 完成驗證（2026-12-15）

- `pnpm check:licenses`：PASS（942 套件，含 fflate MIT）
- `pnpm check:zh-hant`：PASS
- `pnpm check:env-contract`：PASS
- `pnpm typecheck`：PASS（18/18）
- `pnpm lint`：PASS（0 錯誤）
- `pnpm test --force`：PASS（16/16 tasks：contracts 46、db 14、api 134、worker 44、web 159、realtime 33+2 skip、whiteboard-sync 8、ui 3、offline-sync 6）
- `pnpm --filter @comclass/web build`：PASS（主入口 110.76 KB；最大 chunk 701.35 KB）
- 新增測試已加 afterAll 清理 org，避免共享測試 DB 累積；本地測試 DB 先前累積 8,654 個 org 造成既有 `retention.test.ts` 超時，已一次性重設 org 級測試資料（非產品程式變更）。

## 未解風險／待後續

- M4 實作後視覺審查與前端 Tasks 7–10、12 尚未開始（等主控審查本 PR 後再開工）。
- 本地測試 DB 非空時，既有 API 測試會持續累積 organization，長期可能再次拖慢 `retention.test.ts`；CI 全新 DB 不受影響。
