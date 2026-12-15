# 班聯網（ComClass）M8A 前端視覺實拍與驗收報告（2026-12-15）

> **分支**：`feat/m8a-frontend`（獨立 worktree `/Users/kaecer/workspace-2/.comclass-m8a-frontend`，base `d3f628e`）
> **對應規格**：[2026-12-15-m8a-visual-spec.md](./2026-12-15-m8a-visual-spec.md)｜[UI/UX SSOT](./2026-12-15-ui-ux-ssot.md)｜[R2 視覺規格](./2026-12-15-r2-visual-spec.md)｜[台灣教育現場用語對照表](../ux-glossary-zh-tw.md)
> **契約依據**：`packages/contracts/src/m8a.ts`、`apps/api/src/modules/artifacts/routes.ts`、`apps/api/src/modules/m7-8/routes.ts`
> **執行者**：M8A 切片 2 前端實作 worker（`kimi-coding/kimi-for-coding`，接手前一位因 402 中斷之未提交實作並補齊修復）
> **狀態**：Tasks 7–10、12 前端實作、RTL 測試、五載具 E2E 實拍與自動化驗收完成；**M4 實作後視覺複核完成（3 頁 PASS、學校頁 2 P1＋4 P2 已全部修正並複驗通過，見 §7）**。

---

## 1. 品質閘門執行結果

| 閘門 | 指令 | 結果 |
| --- | --- | --- |
| 授權白名單 | `pnpm check:licenses` | **PASS**（942 套件；根目錄僅新增測試用 devDependencies `pg@^8.23.1`、`@types/pg@^8.23.1`） |
| 繁體中文 | `pnpm check:zh-hant` | **PASS**（0 簡體字） |
| 部署環境契約 | `pnpm check:env-contract` | **PASS** |
| 型別檢查 | `pnpm typecheck` | **PASS**（18/18 tasks，0 error） |
| ESLint（含視覺紅線） | `pnpm lint` | **PASS**（0 error；0 硬編碼色碼、0 linear 緩動） |
| 前端單元測試 | `pnpm --filter @comclass/web test` | **PASS**（25 檔 / **177 / 177**，含新增 M8A 18 項） |
| 全量測試（0 cached） | `pnpm test --force` | **PASS**（16/16 tasks，見 §1.1） |
| 前端 Production Build | `pnpm --filter @comclass/web build` | **PASS**（主入口 **112.30 KB** < 800 KB；最大單一 chunk **701.35 KB** < 1 MiB） |
| Playwright E2E | `pnpm test:e2e` | **21 / 21 PASS**（Chromium 20 項＋WebKit FCP 1 項；WebKit 冷啟動 FCP **214.0 ms**；M4 修正後重跑） |

### 1.1 `pnpm test --force` 各套件結果（0 cached）

| 套件 | 測試檔 | 通過 / 總數 |
| --- | --- | --- |
| `@comclass/contracts` | 9 | 47 / 47 |
| `@comclass/ui` | 1 | 3 / 3 |
| `@comclass/offline-sync` | 1 | 6 / 6 |
| `@comclass/whiteboard-sync` | 1 | 8 / 8 |
| `@comclass/db` | 4 | 14 / 14 |
| `@comclass/realtime` | 14 | 33 通過、2 skipped（Redis 雙副本選配） |
| `@comclass/web` | 25 | **177 / 177**（含 `m8a-teacher-portfolios` 9、`m8a-parent-reports` 4、`m8a-student-portfolio` 3、`m8a-school-portfolios` 2） |
| `@comclass/worker` | 10 | 46 / 46 |
| `@comclass/api` | 34 | 134 / 134 |
| **Turbo 總計** | **110** | **16/16 tasks successful（0 cached）** |

### 1.2 M8A 路由 Chunk 大小（Production Build）

| Chunk | 大小（minified） | Gzip | 載入時機 |
| --- | --- | --- | --- |
| **主入口 `index-*.js`** | **112.30 KB**（< 800 KB） | 33.62 KB | 首屏 eager |
| `TeacherPortfoliosPage-*.js` | 17.70 KB | 5.68 KB | 進入 `/teacher/portfolios` |
| `StudentPortfolioPage-*.js` | 8.17 KB | 2.59 KB | 進入 `/student/portfolio` |
| `ParentReportsPage-*.js` | 7.43 KB | 2.37 KB | 進入 `/parent/reports` |
| `SchoolPortfoliosPage-*.js` | 4.20 KB | 1.71 KB | 進入 `/school/portfolios` |
| 全專案最大 chunk `index-*.js`（mermaid core） | **701.35 KB**（< 1 MiB） | 171.98 KB | 僅 Excalidraw 文字轉圖表動態載入 |

---

## 2. M8A 前端交付與隱私驗收對照

| # | 驗收要點 | 實作結果 | 驗證證據 |
| --- | --- | --- | --- |
| 1 | 教師 `/teacher/portfolios` 審核閉環 | 課堂下拉（已結束優先、顯示教案・班級・狀態）、依學生分組（`zh-TW` 姓名排序）呈現三類草案卡與狀態膠囊（草稿／待發布（已核准）／已發布）；支援核准、發布、退回（選填原因，<=300 字）、inline 編輯（已核准編輯明示「儲存後將退回草稿重新核准」，400 錯誤保留表單）、家長報告「隱藏透明度指標」切換、四格式匯出（PDF／Markdown／圖片包／教育部摘要）與匯出紀錄／簽名 URL 下載；`template_fallback` 顯示範本提示；已結束課堂可手動重新產生草稿。`published` 卡**不渲染**核准／發布／編輯／退回與透明度切換。 | RTL 9 項；E2E (b) |
| 2 | 家長 `/parent/reports`（390px 手機優先） | `parent_digest` 關閉時不呼叫 `/parent/overview` 與 `/parent/reports`，僅顯示未開啟提示卡；開啟時以 `getParentOverview` 載入孩子並切換（單一孩子仍顯示姓名）；呈現本週探究主題、代表作品（`whiteboard_export` 標示「課堂共用作品」）、進步亮點；**僅 `transparency` 鍵存在時**才渲染 `<section aria-label="AI 協作透明度">`，教師隱藏時 DOM 完全無該卡與「已隱藏」字樣；全頁文字不含 `EVALUATIVE_TERMS`。 | RTL 4 項；E2E (a)(c)(d)(e) |
| 3 | 學生 `/student/portfolio` | `useModuleFlags`＋`<ModuleGate flag="portfolioDraft">` 雙重把關：`portfolio_draft` 關閉時不呼叫 `/me/portfolio`、不渲染任何歷程內容；開啟時僅顯示已發布歷程（摘要、探究主題、代表作品、`sharedClassWorks` 課堂共用作品、反思摘錄、補課完成度事實、規準評量初探／發展中／精熟）與已發布匯出檔列表／重新整理／簽名 URL 下載。 | RTL 3 項；E2E (a)(c)(e) |
| 4 | 學校 `/school/portfolios` | 改接 `GET /api/v1/admin/portfolios/overview`；顯示草稿／已核准待發布／已發布三張統計卡與各課堂待審清單（含待審件數、結束時間、前往教師審核連結）；路由限 `super_admin`／`org_admin`，後端 `requireOrgAdmin` 擋教師 403。 | RTL 2 項；E2E (f) |
| 5 | 未核准 0 洩漏與模組開關 | `draft`／`teacher_approved` 對家長與學生 API 回空列表、頁面 0 筆；教師核准→發布後才可見；兩旗標改回 `false` 後 API `enabled:false, items:[]` 且前端不顯示內容。 | E2E (a)(c)(e) |

---

## 3. 五載具 × 四頁實拍與零水平溢位矩陣

> 判準：`document.documentElement.scrollWidth <= clientWidth` 且 `document.body.scrollWidth <= clientWidth`（未使用 `overflow-x: hidden` 掩蓋）。
> 截圖目錄：`docs/design/m8a-screenshots/`（`fullPage: false`，與 R2 實拍方式一致）。

| 頁面 | 390px | 680px | 820px | 1180px | 1440px |
| --- | --- | --- | --- | --- | --- |
| 教師・學習歷程審核 | [teacher-390.png](./m8a-screenshots/teacher-390.png) ✅ | [teacher-680.png](./m8a-screenshots/teacher-680.png) ✅ | [teacher-820.png](./m8a-screenshots/teacher-820.png) ✅ | [teacher-1180.png](./m8a-screenshots/teacher-1180.png) ✅ | [teacher-1440.png](./m8a-screenshots/teacher-1440.png) ✅ |
| 家長・學習報告 | [parent-390.png](./m8a-screenshots/parent-390.png) ✅ | [parent-680.png](./m8a-screenshots/parent-680.png) ✅ | [parent-820.png](./m8a-screenshots/parent-820.png) ✅ | [parent-1180.png](./m8a-screenshots/parent-1180.png) ✅ | [parent-1440.png](./m8a-screenshots/parent-1440.png) ✅ |
| 學生・個人學習歷程 | [student-390.png](./m8a-screenshots/student-390.png) ✅ | [student-680.png](./m8a-screenshots/student-680.png) ✅ | [student-820.png](./m8a-screenshots/student-820.png) ✅ | [student-1180.png](./m8a-screenshots/student-1180.png) ✅ | [student-1440.png](./m8a-screenshots/student-1440.png) ✅ |
| 學校・學習歷程治理 | [school-390.png](./m8a-screenshots/school-390.png) ✅ | [school-680.png](./m8a-screenshots/school-680.png) ✅ | [school-820.png](./m8a-screenshots/school-820.png) ✅ | [school-1180.png](./m8a-screenshots/school-1180.png) ✅ | [school-1440.png](./m8a-screenshots/school-1440.png) ✅ |

**實測結果（`M8A_VISUAL_METRICS`）**：20 / 20 組合 `scrollWidth === clientWidth` 且 `bodyScrollWidth === clientWidth`（390→390、680→680、820→820、1180→1180、1440→1440），**0 水平溢位**。

---

## 4. WCAG 2.1 AA 無障礙檢核

### 4.1 瀏覽器端逐文字節點對比掃描

- 沿用 R2 E2E（`collectContrastViolations`）走訪 20 組畫面所有可見文字節點，逐層合成背景色後依 WCAG 相對亮度公式實算（一般文字 >= 4.5:1，大字 >= 3:1；排除 `disabled`、`aria-hidden`、`.sr-only`）。
- **首輪掃描發現 1 項違規**：教師頁次導覽選中晶片「學習歷程審核」（`SpaceChips`）原為 `--role-teacher-soft`（10% 青綠）疊在 `--surface-canvas`（`#f4f7f9`）上，`--role-teacher-strong`（`#0f766e`）對比僅 **4.45:1**（R1 原表以白底計算為 4.75:1，未計入霧白畫布疊色）。
- **修正**：`SpaceChips` 選中態改用 `bg-surface-elevated`（白底）＋ `theme.strong` ＋ 2px `theme.frame` 角色框線。修正後四角色選中晶片對比皆 >= **5.47:1**（教師 `#0f766e`／白底 = 5.47:1），不動全域 design token。
- **最終掃描結果**：**20 / 20 組畫面 `contrastViolations: []`（0 違規）**，並已納入 `pnpm test:e2e` 硬斷言。

### 4.2 熱區、鍵盤、語意與視覺紅線

- **熱區**：所有按鈕（`AppButton`）、孩子切換鈕、次導覽晶片、課堂下拉、文字輸入框與透明度切換標籤列皆 `min-h-12`（>= 48px）。
- **語意與鍵盤**：學生分組 `<section aria-label="學生 {姓名}">`、草案卡 `<article aria-label="{類型}">`、孩子切換 `role="group"`＋`aria-pressed`；成功訊息 `role="status"`、錯誤 `ErrorState`（`role="alert"`）；所有互動元素保留 3px `focus-visible:outline-accent-primary` 焦點環。
- **深淺邊界與紅線**：M8A 四頁全為淺色 Light Studio（未掛載 `data-theme`）；ESLint 確認 0 硬編碼色碼、0 linear 緩動；使用者可見文案符合 `ux-glossary-zh-tw.md`（已補列 §14 M8A 用語）。

---

## 5. 接手後實拍迴圈發現並修復的問題

1. **家長報告「隱藏透明度指標」受控 checkbox 競態（E2E 攔截）**：原實作在 `onChange` 先 `setBusyKey` 觸發重繪，但 `transparencyHidden` 仍為舊值 `false`，導致 React 在 PATCH 回應前把勾選彈回，Playwright `.check()` 報 `Clicking the checkbox did not change its state`。已改為先樂觀更新本機狀態、API 失敗時還原，並新增 RTL 測試（deferred PATCH 驗證進行中保持勾選、失敗還原）。
2. **次導覽選中晶片對比 4.45:1 未達 AA**：見 §4.1，改以白底 elevated 承接角色 strong 文字與 2px 框線。
3. **學生分組順序與審核可讀性**：後端依 `studentUserId`（UUID）排序導致姓名順序隨機，前端改以 `localeCompare(..., 'zh-TW')` 排序；並在教師三類草案卡補上唯讀「代表作品」與「規準項目（等級＋證據）」預覽，讓教師核准前可直接檢視完整依據（編輯仍維持規格指定的摘要／主題／亮點欄位）。

---

## 6. 已知邊界與未解風險（誠實回報）

1. **E2E 未啟動 worker 容器**：`playwright.config.ts` 僅啟動 API、Realtime 與 Web Preview，因此 E2E 中「重新產生草稿」與「匯出請求」僅驗證 202 排隊與列表狀態；真實 PDF／ZIP 產檔由 Slice 1 worker 測試覆蓋，前端「可下載→取得簽名 URL→開啟」流程由 RTL mock 測試覆蓋。
2. **完整 `pnpm test:e2e` 會重拍 R2 截圖**：`m7.8-r2-classrooms.spec.ts` 每次執行會覆寫 `docs/design/r2-screenshots/` 15 張含時間戳／動態碼的 PNG。本輪全量 E2E 後已立即以 `git restore -- docs/design/r2-screenshots/` 還原，**本分支不更動任何 R2 截圖**；後續重跑全量 E2E 需同樣還原。
3. **既有非 M8A 小狀況（未改動）**：
   - `media-room-panel.test.tsx` 的「取消預檢會停掉所有預覽 track」在首次高負載並行時曾出現 1 次非同步計時抖動，單獨重跑與 `pnpm test --force` 皆通過（17/17）。
   - 家長／學校舊版側邊欄外殼（`TopBar`）在 390px 下品牌字「班聯網」會折成兩行（R1 既有行為，不影響零溢位與操作）。
4. **H2 跨學期圖表與教育部 v1 欄位**：依計畫列後續切片；教育部摘要目前為 v0 草案（PDF＋JSON），不建官方送審封存庫。

---

## 7. M4 實作後視覺複核與修正紀錄（2026-12-15）

### 7.1 M4 審查結果摘要

主控派遣 `minimax-cn/MiniMax-M4` 依 20 張首屏實拍對照 M8A 視覺規格完成審查，全文見 [2026-12-15-m8a-m4-review.md](./2026-12-15-m8a-m4-review.md)：

- **總評**：`/teacher/portfolios`、`/parent/reports`、`/student/portfolio` 與跨頁一致性 **PASS**；`/school/portfolios` **FAIL**。
- **問題統計**：P0 = 0、P1 = 2、P2 = 4。

### 7.2 P1／P2 修正對照

| # | 等級 | M4 指出問題 | 修正作法（影響檔案） | 複驗結果 |
| --- | --- | --- | --- | --- |
| 1 | P1 | `school-820` 課堂清單標題被右側膠囊壓成窄欄逐字斷行、日期斷三行 | 課堂列單排斷點由 `md:`（768px）延後至 `lg:grid-cols-[1fr_auto]`（1024px），680／820px 改為標題日期在上、狀態膠囊列在下；四顆膠囊加 `whitespace-nowrap` 確保整顆換行不斷字（`SchoolPortfoliosPage.tsx`） | `school-820.png` 標題與日期單行完整顯示，膠囊整列排於下方；680／1180／1440 無逐字斷行、無溢位 |
| 2 | P1（含 P2 品牌折行） | `school-390` 頂列品牌字「班聯網」被壓成直排三行並裁切；`parent-390` 品牌字折兩行 | `TopBar.tsx` 品牌連結加 `min-w-12 shrink-0`，品牌文字改 `hidden whitespace-nowrap sm:inline`：`<640px` 僅顯示 40×40「聯」品牌圖示（保留 `aria-label="班聯網首頁"` 與 >=48px 熱區），`>=640px` 顯示完整「班聯網」單行文字；右側 `AccountMenu` 頭像／姓名／身分徽章完整保留 | `school-390.png`、`parent-390.png`、`teacher-390.png`、`student-390.png` 頂列皆單行置中、不越過 64px header 底線；680px 完整品牌字單行不折行 |
| 3 | P2 | `teacher-390` 課堂下拉文字截斷無省略號 | `<select>` 改 `appearance-none truncate pr-10`＋右側 `ChevronDown` 圖示，並加 `title` 顯示完整課堂名稱（`TeacherPortfoliosPage.tsx`） | `teacher-390.png` 長課堂名顯示為「…潮間…」省略號，下拉箭頭清楚不遮字 |
| 4 | P2 | 匯出 ghost 按鈕無邊框、像純文字 | 四格式匯出與「匯出紀錄」按鈕由 `variant="ghost"` 改為 `variant="outline"`（`border-border-control` 邊框 >=3:1，維持 `min-h-12` 48px 熱區） | `teacher-1180.png`／`teacher-1440.png` 按鈕邊框清晰可辨識 |
| 5 | P2 | `parent` 1180／1440 報告卡過寬、留白偏多 | 報告列表容器加 `max-w-3xl`（768px 舒適閱讀寬度，`ParentReportsPage.tsx`） | `parent-1180.png`／`parent-1440.png` 卡片寬度收斂；390px 維持滿寬單欄 |

### 7.3 修正後全量複驗

- `pnpm --filter @comclass/web test`：**177 / 177 PASS**；`pnpm check:zh-hant`／`pnpm lint`／`pnpm typecheck`（18/18）：**全 PASS**。
- `pnpm --filter @comclass/web build`：**PASS**（主入口 **112.30 KB**、最大 chunk **701.35 KB**）。
- `pnpm test:e2e`：**21 / 21 PASS**（WebKit FCP **214.0 ms**）；`M8A_VISUAL_METRICS` **20 / 20 組合 `scrollWidth === clientWidth === bodyScrollWidth` 且 `contrastViolations: []`**。
- 全量 E2E 重拍之 `docs/design/r2-screenshots/` 已再次以 `git restore` 還原，本分支不更動 R2 截圖。
- **影像抽查**：已實際檢視更新後 `school-820.png`、`school-390.png`、`parent-390.png`、`teacher-390.png`、`parent-1180.png`、`teacher-1180.png`，確認上述 2 P1＋4 P2 全部消除。
