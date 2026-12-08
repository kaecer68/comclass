# 貢獻指南（Contributing Guide）

本專案 **ComClass** 為課堂即時互動系統，全倉原始碼授權為 **AGPL-3.0-only**。

---

## 1. DCO 1.1 簽署（必備）

所有 commit **必須** 包含 `Signed-off-by` 標頭（Developer Certificate of Origin 1.1）。

```bash
git commit -s -m "feat(scope): 中文摘要"
```

- 需要 `Signed-off-by: Name <email>`，**不需要** CLA 額外授權。
- 驗證方式：`git log --format='%s%n%(trailers:key=Signed-off-by)' -n 20`。
- 未簽署的 commit 不得合併。

## 2. 語言規範

- 所有文件、程式碼註解（說明 **why** 而非 what）、UI 文案一律使用**繁體中文**；CI 以 `pnpm check:zh-hant` 強制檢查。
- 英文僅用於程式識別字與技術術語原文。
- 根目錄 [ComClass_PRD_v3.md](./ComClass_PRD_v3.md) 為**產品需求原檔**，開發期間**不得修改**。

## 3. 架構決策紀錄（ADR）

任何影響以下面向的決策，**必須**先寫 ADR（`docs/ADR.md`）再動工：

- Monorepo 結構與套件邊界
- 資料庫 schema 變更、RLS Policy 變更
- 伺服器端權限與角色投影規則
- 部署架構（自架 Compose / 雲端 Helm）
- 授權與第三方套件導入

## 4. 第三方套件授權治理

- 全域授權白名單：`MIT`、`MIT-0`、`ISC`、`BSD-2-Clause`、`BSD-3-Clause`、`Apache-2.0`、`MPL-2.0`、`LGPL-3.0`、`GPL-3.0`、`AGPL-3.0`、`Unlicense`、`CC0-1.0`、`CC-BY-4.0`、`0BSD`、`BlueOak-1.0.0`、`Python-2.0`（僅開發期傳遞依賴）。
- **禁止**引入：`tldraw`（非商用授權）、`SSPL-*`、`BSL-*`、任何專有 SDK。
- 新增套件後必跑 `pnpm check:licenses`，未通過不得合併。

## 5. 工程紅線（不可妥協）

1. **AGPL 授權白名單**：`pnpm check:licenses` 必須 Exit 0。
2. **禁止硬編碼顏色**：前端元件不得出現 `#hex` / `rgb()` / `hsl()`，一律使用 `packages/design-tokens` 語意代幣（ESLint 強制）。
3. **禁止 Linear 動畫**：所有轉場使用 Framer Motion `SPRING_DEFAULT = { type: 'spring', stiffness: 120, damping: 20 }`，並支援 `prefers-reduced-motion`。
4. **互動熱區 >= 48px**：可點擊元件一律 `min-h-12 min-w-12`；大屏主標題 `>= 48px`、內文 `>= 32px`；懸浮控制列 `backdrop-filter: blur(20px)`。
5. **伺服器端角色投影**：大屏與觀察者永遠收不到學生真實姓名、`teacherOnlyNotes`、分數與舉手列表；**禁止**只靠前端隱藏。
6. **PostgreSQL RLS 強制隔離**：含 `org_id` 的資料表一律 `ENABLE/FORCE ROW LEVEL SECURITY`，業務查詢一律走 `withTenantContext`。
7. **不寫入密鑰**：密鑰由 `.env` / Kubernetes Secret 注入，啟動時以 `EnvSchema` fail-fast 驗證。
8. **不修改 PRD 原檔**。

## 6. 開發流程

```bash
pnpm install          # 安裝依賴
pnpm check:licenses   # 授權閘門
pnpm typecheck        # 型別檢查
pnpm lint             # ESLint（含視覺紅線）
pnpm test             # 單元 / 整合測試
```

## 7. 分支與 Commit 慣例

- 分支：`feat/<YYYYMMDD>-<desc>`、`fix/<YYYYMMDD>-<desc>`。
- Commit 訊息：Conventional Commits 格式 + 繁體中文摘要。
  - 例：`feat(realtime): 實作 RoomActor 狀態機與伺服器端角色投影`
- 一次 commit 聚焦單一任務；格式化與功能變更分開提交。
