# M8A 執行進度（2026-12-15）

分支：`feat/m8a-portfolio`（base main `e37bba5`）｜計畫：`docs/superpowers/plans/2026-12-15-comclass-m8a.md`

## 切片 1：後端／worker／契約（Tasks 1–6）

- [x] **Task 1 契約（`packages/contracts/src/m8a.ts`）**：artifact 型別／狀態／透明度指標／PortfolioDraft／RubricAssessment／ParentReport／家長 DTO／匯出／MOE 摘要 v0／school overview；`EVALUATIVE_TERMS`＋schema refine 擋評價詞。契約測試 46 pass（新增 5）。
- [x] **Task 2 migration 0030＋Drizzle schema**：`ai_artifacts`（FORCE RLS、trigger 狀態機、published 不可變、`ai_artifacts_published` view）、`ai_artifact_exports`（FORCE RLS）、`ai_audit_events.session_id`。DB 測試 14 pass（新增 5：RLS、trigger、view、exports）。
- [ ] Task 3 AI safety／prompt／registry 種子
- [ ] Task 4 worker 彙整＋queue＋補償掃描
- [ ] Task 5 硬閘門 API
- [ ] Task 6 匯出管線

## 切片 2：前端（Tasks 7–10、12）— 主控審查後才開工
