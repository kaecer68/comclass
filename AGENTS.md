# ComClass — Agent 導航

> 通用工程紀律（語言、分支、授權、紅線）見根目錄 [CONTRIBUTING.md](./CONTRIBUTING.md)。
> 本檔僅為 ComClass 專屬導航，請勿複製通用規則全文。

## 專屬文件（依序讀）

1. [PRD v3 審查報告](./docs/review/2026-12-08-prd-v3-review.md) — 已排除的架構陷阱與拍板預設。
2. [ADR](./docs/ADR.md) — 技術選型與授權治理的唯一權威依據。
3. [架構規格](./docs/architecture.md) — AST、六節點狀態機、角色投影矩陣、資料表、雙軌部署、視覺規範。
4. [Roadmap](./docs/roadmap.md) — M0–M10 里程碑與驗收指標。
5. [M0–M1 實作計畫](./docs/superpowers/plans/2026-12-08-comclass-m0-m1.md) — Task 1–12 TDD 步驟。
6. [執行進度](./docs/progress/2026-12-08-m0-m1-progress.md) — 當前 Task 進度與驗證結果。

## 不可違背的紅線（速查）

| # | 紅線 | 強制機制 |
|---|---|---|
| 1 | AGPL-3.0-only + 授權白名單 | `pnpm check:licenses`（CI 閘門） |
| 2 | 禁止硬編碼色碼 | ESLint `comclass/no-hardcoded-color` |
| 3 | 禁止 linear 緩動 | ESLint `comclass/no-linear-easing` + `SPRING_DEFAULT` |
| 4 | 互動熱區 >= 48px | `min-h-12 min-w-12`；大屏標題 >= 48px |
| 5 | 伺服器端角色投影 | `apps/realtime` 的 `projectStateForRole` 純函式 |
| 6 | PostgreSQL RLS 強制隔離 | `withTenantContext` + `FORCE ROW LEVEL SECURITY` |
| 7 | 不寫入密鑰 | `EnvSchema` fail-fast + `.env` / Secret 注入 |
| 8 | 不修改 PRD 原檔 | 根目錄 `ComClass_PRD_v3.md` |

## 關鍵不變量

- **隱私**：投影在伺服器端完成，`projector` 永遠拿不到學生真實姓名、`teacherOnlyNotes`、分數、舉手列表；`observer` 僅得 `anonAlias`。
- **冪等**：學生作答以 `clientMutationId`（UUIDv7）去重，重送不得遞增 `version`。
- **延遲**：單房 120 連線下 `control.goto_block` 廣播延遲 p95 < 300ms。
- **DCO**：所有 commit 必須 `git commit -s`。

## 常用指令

```bash
pnpm check:licenses                          # 授權閘門
pnpm typecheck && pnpm lint && pnpm test     # 全量檢查
pnpm --filter @comclass/contracts test       # 單套件測試
bash scripts/smoke-self-hosted.sh            # 自架一鍵部署冒煙
```
