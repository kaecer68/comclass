# ComClass OpenCode Agent 開發與驗收交接手冊

本文件專為使用者開啟 **OpenCode Agent**（搭配 `superpowers` / `oh-my-openagent`）執行 ComClass 實作與驗收而設計。

---

## 1. 必讀文件清單（請依序載入）

1. [PRD v3.0 審查報告](./review/2026-12-08-prd-v3-review.md) — 了解已排除的架構陷阱（tldraw 授權、Cloudflare 自架限制、iOS Safari Background Sync 缺失）與拍板預設。
2. [架構決策紀錄 (ADR)](./ADR.md) — 10 項技術選型與授權治理的唯一權威依據（含偏離 FastAPI / CSS Modules 預設之紀錄）。
3. [系統架構設計規格 (Architecture Spec)](./architecture.md) — Monorepo 結構、8 種積木 AST、六節點狀態機與角色投影矩陣、14 張 PG+RLS 資料表、雙軌部署、UI/UX 規範。
4. [產品路線圖 (Roadmap M0–M10)](./roadmap.md) — 全系統里程碑切片與各閘門驗收指標。
5. [M0–M1 實作計畫](./superpowers/plans/2026-12-08-comclass-m0-m1.md) — Task 1–12 咬口大小的 TDD 執行步驟與檢核標準。

---

## 2. 給 OpenCode Agent 的 Bootstrap Prompt（可直接複製貼上）

```text
請先完整閱讀以下 5 份文件後再動手寫任何程式碼：
1. docs/review/2026-12-08-prd-v3-review.md
2. docs/ADR.md
3. docs/architecture.md
4. docs/roadmap.md
5. docs/superpowers/plans/2026-12-08-comclass-m0-m1.md

任務目標：
在 `/Users/kaecer/workspace-2/comclass` 嚴格依照 `docs/superpowers/plans/2026-12-08-comclass-m0-m1.md` 的 Task 1 到 Task 12，採 TDD（先寫失敗測試 -> 驗證失敗 -> 最小實作 -> 驗證通過 -> commit）逐一落地 M0（工程底座與雙軌部署）與 M1（單教室即時中控 MVP）。

工作紀律：
- 嚴格遵守以下 8 條工程紅線（不可妥協）。
- 若尚未初始化 git repo，請在 Task 1 先 `git init` 並確認每個 commit 均帶 `-s`（DCO Signed-off-by）。
- 每完成一個 Task，必須執行該 Task 指定的全部驗證指令，確認全部通過後才能進入下一個 Task，並在最終回報附上實測指令與真實輸出。
- 開發過程保持語言為繁體中文。
```

---

## 3. 不可違背的 8 條工程紅線

1. **AGPL 授權白名單**：全倉程式碼為 `AGPL-3.0-only`；所有第三方套件必經 `pnpm check:licenses` 驗證，禁止引入 `tldraw`、`SSPL`、`BSL` 或專有 SDK。
2. **禁止硬編碼顏色**：前端元件禁止出現 `#hex`、`rgb()`、`hsl()`（由 `eslint.config.mjs` 強制攔截），一律從 `packages/design-tokens` 讀取 60-30-10 語意代幣。
3. **禁止 Linear 動畫**：所有動態轉場必須使用 Framer Motion `SPRING_DEFAULT = { type: 'spring', stiffness: 120, damping: 20 }`（含 `prefers-reduced-motion` 支援），禁止 `linear` 緩動曲線。
4. **互動熱區 >= 48px**：所有可點擊按鈕必須具備 `>= 48×48px`（`min-h-12 min-w-12`）；大屏公播端主標題 `>= 48px`、內文 `>= 32px`；懸浮控制列使用 `backdrop-filter: blur(20px)`。
5. **伺服器端角色投影**：`apps/realtime` 必須透過 `projectStateForRole` 根據角色輸出視圖，**大屏與觀察者永遠收不到學生真實姓名、`teacherOnlyNotes`、分數與舉手列表**，禁止只靠前端隱藏。
6. **PostgreSQL RLS 強制隔離**：所有含 `org_id` 的資料表必須開啟 `ENABLE/FORCE ROW LEVEL SECURITY`，所有業務查詢必須走 `withTenantContext(db, { orgId, userId }, ...)`，且應用連線不可使用 superuser。
7. **不寫入密鑰**：所有密鑰由 `.env` 或 Kubernetes Secret 注入，並於啟動時以 `EnvSchema` fail-fast 驗證。
8. **不修改 PRD 原檔**：開發期不得改動根目錄 [ComClass_PRD_v3.md](../ComClass_PRD_v3.md)。

---

## 4. M0 與 M1 最終驗收檢核表

當 OpenCode 回報 M0–M1 完工時，請確認以下所有指令均已實際執行且通過：

| 驗收項目 | 驗證指令 | 通過門檻 |
| --- | --- | --- |
| 授權合規 | `pnpm check:licenses` | Exit 0，0 筆非白名單授權 |
| 型別與靜態規範 | `pnpm typecheck && pnpm lint` | Exit 0，0 硬編碼色碼 / linear 動畫違規 |
| 單元與整合測試 | `pnpm test` | 含 `contracts`、`ui`、`db`（RLS 跨租戶阻斷）、`api`、`realtime`（投影與 WS 重連）、`web` 全數 PASS |
| 4-Context E2E 閉環 | `pnpm exec playwright test tests/e2e/m1-classroom-loop.spec.ts` | 教師＋大屏＋學生 A＋學生 B 全閉環通過；大屏不含學生真實姓名；學生斷網草稿無遺失 |
| 120 連線壓測 | `k6 run tests/load/m1-room-120.js` | `checks 100%`，`control.goto_block` 廣播延遲 **p95 < 300ms** |
| 自架一鍵部署冒煙 | `bash scripts/smoke-self-hosted.sh` | Postgres(pgvector+RLS)、Redis、Garage、Caddy、API、Realtime、Web 全容器健康就緒 |
