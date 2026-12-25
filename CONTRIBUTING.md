# 貢獻指南（Contributing Guide）

本專案 **ComClass Community Edition** 全倉原始碼授權為 **AGPL-3.0-only**。歡迎提交問題回報、文件修正與程式碼貢獻。

## 貢獻流程

1. 先開 Issue 描述問題、重現步驟或欲新增的行為；較大的變更請先討論範圍與設計。
2. 從 `main` 建立分支，分支名稱使用 `feat/<YYYYMMDD>-<描述>` 或 `fix/<YYYYMMDD>-<描述>`。
3. 完成變更與測試，執行下列檢查：

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm check:licenses
pnpm check:zh-hant
pnpm check:env-contract
pnpm check:oss-boundary
```

4. 以清楚的 PR 標題與說明送出 Pull Request，描述變更目的、影響範圍與驗證結果。

## DCO 1.1 簽署（必備）

所有 commit **必須** 包含 `Signed-off-by` 標頭（Developer Certificate of Origin 1.1），使用 `git commit -s` 產生：

```bash
git commit -s -m "feat(scope): 繁體中文摘要"
```

- 需要 `Signed-off-by: Name <email>`。
- 驗證方式：`git log --format='%s%n%(trailers:key=Signed-off-by)' -n 20`。
- 未簽署的 commit 不得合併。
- 另須同意下方 CLA（於 PR 留言 `I agree to the ComClass CLA`）。

## 貢獻者授權同意書（CLA v0）

所有外部貢獻須同意 **ComClass Contributor License Agreement（CLA v0）**，全文見 [`CLA.md`](./CLA.md)。

摘要：貢獻者保留其貢獻之著作權；貢獻者授予業主永久、全球、非專屬、免費、不可撤銷的權利，得以任何方式重製、修改、散布、公開傳輸、併入衍生著作並再授權（包含但不限於 AGPL-3.0-only 與商業授權），並就貢獻者擁有或可授權之專利授予同一範圍的非專屬、免費、不可撤銷授權；貢獻者聲明有權依本條款授權其貢獻。

**接受方式**：於 Pull Request 留言 `I agree to the ComClass CLA`（以提交帳號為準），並保留 DCO `Signed-off-by`。若以受僱身分貢獻，須已取得僱主同意。

## 語言與程式風格

- 文件、程式碼註解與 UI 文案使用**繁體中文**；英文用於程式識別字與技術術語原文。CI 以 `pnpm check:zh-hant` 檢查。
- TypeScript 嚴格模式；提交前通過 `pnpm typecheck` 與 `pnpm lint`。
- 前端元件不得硬編碼顏色，使用設計代幣；轉場不得使用 linear 緩動曲線（ESLint 強制）。
- 可點擊元素維持足夠的互動熱區，並通過 `pnpm test` 既有測試。

## 授權與第三方套件

- 本專案以 **AGPL-3.0-only** 授權，詳見 [`LICENSE`](./LICENSE)。
- 新增第三方套件前須確認授權相容；提交前執行 `pnpm check:licenses`，未通過不得合併。
- 禁止引入非商用、SSPL、BSL 或專有 SDK。
- 不得提交密鑰、憑證或實際環境檔（`.env`）。

## Commit 與 PR 慣例

- Commit 使用 Conventional Commits 格式與繁體中文摘要，一次 commit 聚焦單一任務。
- 格式化與功能變更分開提交。
- PR 請說明測試方式與任何尚未涵蓋的風險。
