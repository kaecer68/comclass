# 首頁 UX v2（Gemini 審查後優化）進度（2026-12-19）

## 背景

依 Gemini 對未登入首頁的審查（約 78 分，缺「畫面展示」與「減法」），完成其「最小改動、最大升級」四步。決策（使用者拍板，全選推薦方案）：

1. 首屏右側預覽用 **Playwright 對乾淨示範資料截圖**（真實畫面）。
2. 免登入進班：首頁單行 6 碼迷你輸入＋「進班」，`StudentSessionPage` 讀 `?code=` 帶入。
3. 技術術語：第二屏改白話；術語留頁尾信任條，細節補進現有 `/hub/alliance`，不新增路由。
4. 角色卡 CTA 只連現有路由。

## 變更

| 項目 | 檔案 |
|---|---|
| 首頁重構：預覽圖頁籤、第二屏減字、空狀態移除、角色卡 CTA、進班迷你輸入、PWA 文案 | `apps/web/src/pages/LandingPage.tsx` |
| `/join?code=` 自動帶入（英數大寫、最多 6 碼） | `apps/web/src/pages/StudentSessionPage.tsx` |
| 技術與授權細節（AGPL／OIDC／TURN/TLS／Fork）收進聯盟頁 | `apps/web/src/pages/hub/HubAlliancePage.tsx` |
| 預覽圖產生腳本（`CAPTURE_LANDING=1` 才執行） | `tests/e2e/landing-preview-capture.spec.ts` |
| 預覽圖 | `apps/web/public/landing/{open,collab,ai}.webp`（1280×800） |

### 首頁行為

- 區塊標題 `Learn Hub 活教案精選`；無公開即時課時**不顯示**「目前沒有…」，有時才顯示「正在進行公開課」；Hub 與公開課皆空時整塊隱藏。
- 角色區標題 `無論你是哪個角色，馬上開始使用`：老師 → `/hub/create`（次要 `/login?role=teacher`）；學生與家長 → `/join`、`/hub`；教網中心 → `/hub/alliance`。
- 進班：`form[aria-label="免登入進班"]`，未輸入也導向 `/join`（不是死胡同）。

## 設計取捨與已知限制

- **與 R1 決策的差異**：R1 審查曾要求「首頁無 6 碼大輸入區塊」，目的是避免巨大的 6 格輸入與旁聽碼混淆。本次為使用者明確要求，採**單行迷你輸入**（非 `grid-cols-6`）且標示「課堂代碼」「學生進班」，與旁聽碼完全分離；舊的文字連結 `免登入進班（課堂代碼）` 已由表單取代，相關測試已同步。
- 預覽圖唯一的模擬：AI 初評的 LLM 回應（本機未接模型）以 `page.route` 回傳示範草稿；其餘為真實頁面與 API。畫面下方標示「實際產品畫面（示範資料）」。
- 介面改版後預覽圖需重截：`CAPTURE_LANDING=1 pnpm exec playwright test tests/e2e/landing-preview-capture.spec.ts --project=chromium`。
- Gemini 稱第二屏與首屏右側「一字不差重複」略有誇大（主題相同、文字確實過密），減字方向仍正確。

## 額外順手修正

- 截圖時發現學生進行白板活動（`apps/web/src/pages/StudentSessionPage.tsx`）外層容器僅設 `min-h-[55dvh]`（無明確 `height`），導致內層 `<WhiteboardPanel>` 的 `h-full` 無法取得定高、Excalidraw `<canvas>` 高度為 0；已補上 `h-[62dvh] min-h-[480px]`，並驗證學生可正常在白板作畫同步至教師九宮格。

## 驗證結果

- 靜態檢查通過：`pnpm check:licenses`（942 套件）、`pnpm check:zh-hant`、`pnpm check:env-contract`、`pnpm typecheck`（13 套件）、`pnpm lint`。
- 全量單元測試通過：`pnpm test --force`（19 tasks 全部成功；含 `@comclass/web` 47 檔案 347 tests、`@comclass/api` 47 檔案 198 tests）。
- 建置通過：`pnpm --filter @comclass/web build`。
- 首頁與關聯 Playwright E2E 通過（16/16 passed）：`brand-landing-hub-funnel.spec.ts`、`brand-landing-responsive.spec.ts`、`m3.5-role-portals.spec.ts`、`m7.8-r1-ia.spec.ts`、`m1-classroom-loop.spec.ts`、`fcp.spec.ts`（chromium 與 webkit-fcp；冷啟動 FCP 分別為 `132.0ms` 與 `1649.0ms`）。
- 五載具（390×844／712×1138／820×1180／1180×820／1440×900）視覺量測（`docs/design/brand-landing-screenshots/visual-metrics.json`）：五個目標頁全數零水平溢位、零 `< 48px` 按鈕、WCAG AA 對比零違規；並以人工檢視 `landing-1440.png`、`landing-390.png` 與三張 `apps/web/public/landing/{open,collab,ai}.webp`（1280×800）。

