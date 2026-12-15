# M7.8 R3＋M8.2 實作後視覺審查（替代驗證紀錄）

- 日期：2026-12-16（臺灣時間）
- 分支：`feat/m78r3-m82-community`
- 審查範圍：學習交流社群（教師／學生）、全校視覺化週課表、校務行事曆管理、學習模組開關（14 鍵＋學段預設）

## 1. 審查執行與 429 記載（如實）

- 依業主指示派工 `minimax-m4` 執行實作後視覺審查（子代理 `m78r3-m82-m4-review`）。
- 子代理在讀取檔案／截圖期間遇到供應商額度錯誤：`Provider rate limit exceeded (rate_limit_error, 429): 已達 Token Plan 用量上限`（重試 3 次仍失敗），**未產出任何審查文字**。
- 依業主指示「若遇外部 429 須如實記載並改以 Playwright 5 載具實拍＋WCAG AA 對比度檢核替代，嚴禁假造審查」，本報告不冒充 M4 審查結論，改列替代驗證結果，並保留待額度恢復後由 M4／業主補做的主觀審美複核。
- 前端實作由 `minimax-m3.1` 完成主體；其在最後測試收尾階段亦遇同一 Token Plan 429 中斷，由 `t6` 接手完成整合修正（見 §4）。

## 2. 替代驗證：Playwright 5 載具實拍＋WCAG AA

- 測試：`tests/e2e/m78r3-m82.spec.ts`（全量 `pnpm test:e2e`：22 passed）。
- 截圖：`docs/design/m78r3-m82-screenshots/`，共 25 張（5 頁面 × 390／680／820／1180／1440）。
  - `community-teacher-{390,680,820,1180,1440}.png`
  - `community-student-{390,680,820,1180,1440}.png`
  - `school-schedules-{390,680,820,1180,1440}.png`
  - `school-calendar-{390,680,820,1180,1440}.png`
  - `school-module-flags-{390,680,820,1180,1440}.png`
- 量測：`docs/design/m78r3-m82-screenshots/visual-metrics.json`。
  - 水平溢位：25 組皆 `scrollWidth <= clientWidth + 1` 且 `bodyScrollWidth <= clientWidth + 1`（0 違規）。
  - WCAG 2.1 AA 對比度（瀏覽器內逐文字節點實算）：25 組共 0 違規。
- 功能檢查（同一 E2E）：
  - 教師社群：群組列表→進入群組→看到種子訊息與置頂公告→教師控制項（群組立即開課／發布置頂公告／公告模式／延長設定關閉時間／通訊錄選員建群）皆可見→送出訊息成功→檔案庫顯示 ready 附件。
  - 學生社群：可發起同班小組討論（`student_group_start` 開啟時）→進入群組→**無任何教師控制項**（按鈕計數 0）→送出訊息成功。
  - 學校週課表：全校課表載入、展開 9–16 節顯示第 16 節、課程卡片顯示。
  - 學校行事曆：活動顯示、同步到手機日曆彈窗（iPhone webcal 網址／Google 日曆／下載 .ics／下載校內 .ics）可見。
  - 模組開關：14 鍵載入、`student_group_start` 狀態反映、學段一鍵預設按鈕可見。

## 3. 靜態／規範檢查（t6 替代驗證）

- `pnpm lint` 全量通過：ESLint `comclass/no-hardcoded-color`（含字串內 `#hex`／`rgb(`／`hsl(`）與 `comclass/no-linear-easing` 零違規。
- `pnpm check:zh-hant`、`check:env-contract`、`check:licenses`（942 packages）通過。
- `pnpm typecheck` 全量通過；`pnpm test --force` 全量通過（contracts 51、db 16、api 143、realtime 36、worker 48、web 186）。
- `pnpm --filter @comclass/web build` 通過；主入口與單一 chunk 均低於既有門檻（<800 KB／<1 MiB）。
- 熱區／語意：元件使用既有 `min-h-12 min-w-12`（>=48px）與 `StatusPill`／`RoleBadge`；學生 DOM 以條件渲染裁切教師控制項（非 hidden／disabled）。
- 隱私：通訊錄與同班同學端點只回 id／顯示名／角色，無 email／電話；無「誰已讀」名單。

## 4. 整合期間修正與偏離記載

1. **ModuleFlagsProvider 範圍**：M3.1 曾把 Provider 移到 App 層並從 AppShell 移除，導致直接渲染頁面的既有 RTL 測試讀不到旗標。t6 修正為：
   - App 層與 RoleShell（AppShell）皆提供 Provider，但 `ModuleGate.tsx` 以「外層已提供就跳過重複 fetch」方式巢狀去重；
   - `CommunityWorkspace` 與 `TeacherCoursesPage` 在 RoleShell 外呼叫 `useModuleFlags()` 時可取得 App 層旗標，直接渲染頁面的測試仍由 AppShell Provider 提供。
2. **社群 RTL 測試**：補上 `ModuleFlagsProvider` 包裝，使 `learning_community`／`student_group_start` 測試能讀取模擬 API 旗標。
3. **對比度 token 微調**：`--role-teacher-strong` 由 `#0f766e` 調整為 `#0b625c`。原因：E2E 對比度實算顯示教師角色徽章（淡底上的「教師」文字）為 4.45:1（未達 AA 4.5:1）；調整後通過。角色填色 `--role-teacher` 與其他角色色未變，角色識別一致。
4. **排課 409 明細**：後端 409 body 補 `details.conflictType`（`course`／`teacher`／`room`），供前端提示與合班放行判斷。
5. **既有測試更新**：`m78-r1-ia.test.tsx` 的教師社群控制項名稱更新為定案用語（通訊錄選員建群／群組立即開課／發布置頂公告／公告模式），仍保留「學生 DOM 無教師控制項」斷言。

## 5. 結論

- **自動化替代驗收：PASS**（25 組零水平溢位、0 WCAG AA 對比度違規、功能閉環通過、全量本地閘門與 E2E 通過）。
- **M4 主觀視覺審查：待補**（因供應商 429 額度上限未能執行；待額度恢復或業主直接檢視 `docs/design/m78r3-m82-screenshots/` 後可補做）。本報告如實區分自動化驗證與未完成之主觀審查，未假造 M4 結論。
