# 班聯網（ComClass）M8.5-A 作業與評量｜實作後視覺審查報告（2026-12-16）

> **審查者**：`minimax-m4`（實作後視覺審查）｜**分支**：`review/m85a-m4`｜**工作目錄**：`.comclass-m85a-m4-review`（獨立 git worktree）
> **審查對象**：M8.5-A 三角色畫面的前端實作（`apps/web`）＋ `packages/design-tokens` ＋ 三載具截圖與自動 metrics
> **權威順序**：2026-12-15-ui-ux-ssot.md → 2026-12-16-comclass-m85a-lms-assignments.md（計畫）→ 2026-12-16-m85a-lms-visual-spec.md（M4 視覺規格）→ m85-lms-blocks-ux-prototype.html（原型 v3）
> **本檔以外未修改任何檔案**（未改程式碼、測試、截圖、後端；未切分支、未合併、未部署）

---

## 0. 結論摘要

| 面向 | 結果 |
| --- | --- |
| 零水平溢位（1180×820／390×844／1440×900） | **通過**。9 筆實測 `scrollWidth == clientWidth == bodyScrollWidth`（visual-metrics.json） |
| WCAG AA 對比 | **通過**。9 筆 `contrastViolations: []`；另以 sRGB 相對亮度公式重算 19 組關鍵組合，全部 >= AA |
| 熱區 >= 48px | **1 處未達**：標記移除鈕 32×32px（`h-8 w-8`）。其餘互動元素以 `min-h-12 min-w-12` 或等效寬度達標 |
| 禁用工程字眼 | **通過**。`Rubric`／`ClamAV`／`M8A`／`M8.5`／`peer_review`／`不可否認`／`稽核`／`雜湊`／`SHA-256` 在使用者可見字串零出現（`assignment-labels.ts` 的禁用清單屬測試斷言用，不渲染） |
| 台灣現場用語 | **通過**。教師端一律「評分規準」（4 處）、學生端（3 檔）與家長端（3 處）一律「評分標準」；無簡體字、無 emoji 當圖示 |
| 隱私紅線 | **通過**。學生端／家長端 DOM 未見教師控制項、未發布分數與評語、他人姓名／學號、班級排名、下載 URL、雜湊值、ISO 時間字串 |
| 色彩與動效紅線 | **通過**。TSX 與 CSS 零硬編碼色碼、零 `linear` 緩動、零 `transition-all`、零 `overflow-hidden`、零 `--tag-*` 用於級別／AI／狀態 |
| 交付判定 | **有條件可交付**：P0 2 項（阻斷）必須先修；P1 13 項建議交付前一併處理；P2 27 項可列後續 |

**P0（阻斷總驗收）2 項**：① 家長端總等第以前端比例回推，與學生端（依老師選取的等第）在同一份已發布成績上顯示不同等第；② AI 初評參考框、AI 草擬按鈕、同儕互評開關未包 `ModuleGate`，旗標關閉時仍渲染（違反硬規則 #6）。

---

## 1. 審查範圍與方法

### 1.1 實際閱讀與檢視的標的

1. **規格與原型**：`docs/design/2026-12-16-m85a-lms-visual-spec.md`（744 行，全文）、`docs/design/m85-lms-blocks-ux-prototype.html`（原型 v3；逐條比對 `.preview-stage`／`.preview-sheet`／`.annotation-pin`／`.criteria-levels`／`.level-btn`／`.level-desc`／`.chip`／`.toast`／`.assign-card`／`.phrase-chip`／`.grade-table` 的 CSS 與區塊結構）。
2. **截圖**：`docs/design/m85a-screenshots/` 9 張（teacher-assignments、student-assignments、parent-reports × 1180×820／390×844／1440×900），全部逐張檢視；關鍵區域以 2–4 倍裁切放大複驗。
3. **自動 metrics**：`docs/design/m85a-screenshots/visual-metrics.json`（9 筆：scrollWidth／clientWidth／bodyScrollWidth／contrastViolations）。
4. **前端實作**：
   - 頁面：`pages/teacher/TeacherAssignmentsPage.tsx`、`pages/student/StudentAssignmentsPage.tsx`、`pages/student/StudentAssignmentDetailPage.tsx`、`pages/parent/ParentReportsPage.tsx`
   - 元件：`components/assignments/` 全部 27 個檔案
   - lib：`lib/assignment-labels.ts`、`lib/annotation-math.ts`
   - 樣式：`packages/design-tokens/src/tokens.css`、`apps/web/src/styles/app.css`
   - 共用元件（為驗證契約）：`ui/AppButton.tsx`、`ui/Modal.tsx`、`shell/TabBar.tsx`、`lib/nav-items.ts`、`packages/ui/src/components/ToastProvider.tsx`
5. **測試**：`tests/e2e/m85a-assignments.spec.ts`（653 行）、`apps/web/src/__tests__/m85a-*.test.tsx`（4 檔共 32 個 RTL/單元 case）。
6. **後端契約（唯讀對照）**：`packages/contracts/src/assignments.ts`、`apps/api/src/modules/assignments/routes.ts`（僅用來判斷「前端自算」或「API 缺口」，不審查後端）。

### 1.2 證據等級標記

本報告每一項判定都標註證據來源，避免把「程式碼推論」寫成「畫面已驗證」：

- **[截圖]**：在 9 張截圖中直接看到。
- **[metrics]**：`visual-metrics.json` 實測值。
- **[程式碼]**：原始碼逐行閱讀（含 Tailwind 類別、CSS、ARIA 屬性）。
- **[契約]**：後端契約／路由回應欄位（唯讀對照）。
- **[E2E/RTL]**：測試斷言有覆蓋。

### 1.3 證據限制（必讀，避免誤讀本報告）

1. **截圖是 viewport 裁切（非 full page）**。`captureViewports()` 以 `fullPage: false` 截圖，且未先捲回頁首。實測結果：
   - `teacher-assignments-1180.png`／`-1440.png` 的畫面**已捲到批改工作台中段**，頁首的 `PageTitleCard`、作業列表、班級切換膠囊、分區頁籤、5 顆篩選膠囊**不在畫面內**。
   - `teacher-assignments-390.png` 是唯一看得到教師頁頂部（頁籤、5 顆膠囊、發布狀態與按鈕）的截圖。
   - 學生端與家長端三張都是從頁首開始。
2. **教師截圖是在「旋轉 180°＋紙張中央 1 顆標記」的狀態下拍的**（E2E 先右轉 90°、存檔後再右轉 90°，並以「在紙張中央新增標記」建立 50%/50% 標記）。因此預覽紙面文字在截圖中是**上下顛倒**的，這是測試流程造成的狀態，不是實作缺陷；但也代表這批截圖無法用來驗證「正常閱讀狀態」的預覽外觀。
3. **零溢位與對比只量到 3 個畫面狀態**：教師「批改工作台」分頁、學生作業詳情頁、家長報告頁。**未量到**：教師「平時成績冊」分頁、「同儕互評監控」分頁、「＋ 指派新作業」彈窗、學生作業列表頁（`/student/assignments`）。本報告對這四處的溢位與對比判定只來自程式碼，不宣稱已實測。
4. **熱區 >= 48px 沒有任何自動斷言**（E2E 與 RTL 皆未呼叫 `getBoundingClientRect()` 量測）。本報告的熱區判定全部來自程式碼類別（`min-h-12 min-w-12`／`h-8 w-8`）與截圖像素量測。
5. **390 的 4 級按鈕 2×2 未在截圖中出現**（390 教師截圖只到預覽工具列）。2×2 僅由程式碼（`grid-cols-2 … min-[900px]:grid-cols-4`）判定。
6. 規格允許的 `ModuleGate` 預設值、E2E 環境的假 S3 圖檔（1 KB 佔位圖）等環境因素，會影響部分視覺判讀，已於對應條目註明。

---

## 2. 對照 M4 視覺規格與原型 v3 的逐項結果

### 2.1 4 級制 tokens 與色彩規則（規格 §2.1–§2.6、附錄 B）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 8 個 `--level-*` token | 別名既有 accent，不新增色相；`--level-proficient-soft` 為字面值 | `tokens.css` 完整定義 8 個，值與規格逐字一致 | [程式碼] | ✅ |
| Tailwind 橋接 | `app.css` 的 `@theme inline` 以 `var()` 轉接 8 個 `--color-level-*` | 完整 8 個 | [程式碼] | ✅ |
| 固定順序 | 優良 → 精熟 → 基礎 → 待加強 | `LEVEL_ORDER` 單一真相；`RubricLevelButtons` 依 `LEVEL_ORDER` 排（不依分數重排） | [程式碼][RTL] | ✅ |
| 未選中按鈕 | `bg-surface-elevated`＋`border-border-control`＋`text-text-primary`＋8px 級別色點 | 完全一致（`h-2 w-2 rounded-full`＋`bg-level-*`） | [程式碼][截圖] | ✅ |
| 選中按鈕 | `bg-level-*`＋`border-2 border-level-*`＋`text-on-accent`＋`aria-pressed` | 三種線索齊備 | [程式碼][截圖] | ✅ |
| `.level-desc` | `bg-surface-elevated`＋`border-l-4 border-level-*`＋開頭粗體「<級別>表現：」 | 一致（原型 3px／`--role-teacher` 已依規格改為 4px／級別色） | [程式碼][截圖] | ✅ |
| 唯讀級別 | 色點＋文字，不填色 | `LevelIndicator`（成績冊／學生回饋／家長列共用） | [程式碼][截圖] | ✅ |
| 待加強不是錯誤 | 不得 `role="alert"`、不得警示圖示、不得紅底滿版 | 未使用 `role="alert"`；紅色僅出現在色點與選中填色 | [程式碼][截圖] | ✅ |
| 分數格式 | `tabular-nums`、`27 / 30` | 一致 | [程式碼][截圖] | ✅ |
| 模式互斥 | `gradingMode !== 'four_level'` 不渲染 4 級控制項 | 工作台在 `criteria.length === 0` 時只顯示「這份作業沒有設定評分規準。」 | [程式碼] | ✅ |
| 對比實算 | §2.4 表 | 重算 19 組（含 4 級選中、淡底文字、邊框、焦點環）全部 >= AA，最低為 `--border-control` on canvas 3.71:1（非文字門檻 3:1） | [metrics][程式碼] | ✅ |
| 禁用組合 | `--accent-lock`／`--accent-live` 當淡底文字、`--border-subtle` 當控制項邊框 | 前兩者未使用；**checkbox 標籤列用了 `border-border-subtle`（1.50:1）** | [程式碼] | ⚠️ P2-11 |
| 動效 | `.preview-sheet` `transition: transform 0.28s var(--ease-spring)`＋`prefers-reduced-motion` 停用 | `app.css` 一致；按鈕用 `transition-colors`；無數字滾動動畫 | [程式碼] | ✅ |
| 禁止事項 | 硬編碼色碼、`--tag-*`、`--role-*` 非角色語意、`linear`、`transition-all`、emoji、`overflow: hidden` | 全數零違規（`components/assignments` ＋ 4 個頁面掃描）；`--role-*` 僅用於教師／家長角色識別與篩選膠囊選中（規格指定） | [程式碼] | ✅ |

### 2.2 教師端 `/teacher/assignments`（規格 §3）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 路由與外殼 | `RoleShell`＋`PageTitleCard`（badge「班級管理」、title「作業與評量」、description、`＋ 指派新作業`） | 逐字一致；`nav-items` 已新增晶片與 `spaceForPath` 明確判斷 | [程式碼][E2E] | ✅ |
| CTA 文案 | `＋ 指派新作業`（全形加號為文案） | 文案正確，但**同時又掛了 `Plus` 圖示**，畫面會出現兩個加號 | [程式碼] | ⚠️ P2-01 |
| 作業列表卡 | `<button>`、`min-h-12`、`rounded-tile`、選中 `aria-pressed`＋`border-role-teacher`＋`bg-role-teacher-soft`；單元名／標題／班級膠囊／截止／遲交膠囊／待批改 N／缺交 M | 結構與選中樣式一致；**標題用 `break-words` 未加 `line-clamp-2`**（規格要求） | [程式碼] | ⚠️ P2-05 |
| 跨班卡 | 「已派發 N 班」＋班級切換膠囊 | 一致；**但截止時間只取 `distributions[0]`、`allowLate` 用 `some()`**，各班截止／遲交不同時卡片會失真 | [程式碼] | ⚠️ P2-06 |
| 空／載入／錯誤 | `EmptyState`「尚未指派任何作業」＋說明＋primary；`Skeleton rows={3}`；`ErrorState`＋重試 | 逐字一致 | [程式碼][RTL] | ✅ |
| 兩層表單（第 1 層） | 標題／班級 checkbox 群組／截止 `datetime-local`／各班不同截止／允許遲交 switch／說明／教師附件 | 全部到位，`aria-invalid`＋`aria-describedby`＋`role="alert"` 齊備；checkbox 列 `min-h-12` | [程式碼][RTL] | ✅ |
| 兩層表單（第 2 層） | 進階設定折疊（`aria-expanded`＋`aria-controls`）／繳交方式／評分模式／總分／規準表格／同儕互評／讓學生看到評分標準 | 全部到位；**分組只顯示一句說明，沒有「沿用課堂分組／自訂分組」與組別名稱、成員 UI** | [程式碼] | ⚠️ P1-11 |
| 表單容器 | 桌面 `Modal` `max-w-[720px]`、`max-h-[90dvh]`；`<768px` 自動 `BottomSheet` | `Modal` 會自動變 `BottomSheet`（焦點移入／Tab 循環／Esc／焦點回歸皆具備），**但面板寬度是共用的 `max-w-[520px]`**，3×4 規準表格在彈窗內每欄僅約 90px | [程式碼] | ⚠️ P1-10 |
| 表單送出 | 驗證未過時 primary `disabled` | **未 disabled**，改為點擊後才驗證並顯示 `role="alert"` | [程式碼] | ⚠️ P2-07 |
| 附件狀態 | 「檔案已安全上傳 ✓」／「安全檢查中…」／「處理失敗」 | 實際顯示「已上傳，送出後完成安全檢查」（非附錄 A 字串），未輪詢掃描結果；時間欄印的是「現在」而非上傳時間 | [程式碼] | ⚠️ P2-08 |
| AI 草擬 | `ModuleGate flag="aiTutor"`＋降級時仍展開可編輯表格 | 降級訊息與展開表格正確；**未包 `ModuleGate`** | [程式碼][RTL] | ⛔ P0-2 |
| 3 向度 × 4 級表格 | `>=900px` `<table>`（`table-fixed`、`w-full`、`scope`、欄頭色點＋級別＋預設分數）；`<900px` 向度卡片＋2×2；`＋ 新增向度`（達 8 個 disabled＋`aria-describedby`）；`移除向度`（`Modal` 確認） | 全部到位；**`＋ 新增向度` disabled 時未接 `aria-describedby="rubric-max-criteria"`** | [程式碼][RTL] | ⚠️ P2-09 |
| 唯讀快照 | 已派發／已批改顯示「評分規準（已派發版本）」，不得有編輯控制項 | `readonly` 分支已寫好但**全站沒有任何呼叫端**，此畫面不存在 | [程式碼] | ⚠️ P2-10 |
| 5 顆篩選膠囊 | 文字與順序固定、`role="group"`＋`aria-label="批改狀態篩選"`、畫布層、`aria-pressed`、數字來自 API、`aria-live` | 逐項一致；數字用 `detail.filterCounts`（未自算）；另有 `sr-only` 的 `aria-live="polite"` 摘要 | [程式碼][截圖][E2E] | ✅ |
| 發布狀態與按鈕 | 「草稿未曝光（N 份待發布）」／「已統一發布至學生與家長端 ✓」＋「統一發布已批改成績（N 份）」，已發布時 `disabled`「已發布」 | 一致；**N 由前端 `rows.filter(gradingStatus==='draft')` 加總**（規格 §1.3 #15 要求來自 API） | [程式碼][截圖] | ⚠️ P1-12 |
| 待批改歸零引導卡 | 置中卡、`PartyPopper` 48px、標題／說明、兩顆按鈕、不得 `role="alert"`、不得 emoji | 逐字一致，且與篩選列發布鈕同一 handler（`() => setPublishOpen(true)`） | [程式碼][RTL] | ✅ |
| 學生切換列 | 「← 上一位」／`<select aria-label="選擇批改學生">`／「下一位 →」、頭尾 disabled、右側說明、`aria-live` 宣告 | 結構一致（箭頭改用 `ChevronLeft/Right` 圖示＋`aria-label`）；選項文字為「學生1・待批改（已交 v1）」，**沒有座號**（契約 `TeacherGradeRow` 無座號欄位，屬 API 缺口） | [程式碼][截圖][契約] | ⚠️ P2-12 |
| 左覽預覽區 | 標頭（姓名／檔名・大小／最新版膠囊／遲交膠囊）、第二列（安全上傳＋上傳時間）、工具列（手寫拍照／報告內文／左轉／右轉／－／百分比／＋／簡易標記）、標記提示、繳交歷史紀錄 | 全部到位；工具列 `role="toolbar"`＋`aria-label`＋每顆 `min-h-12 min-w-12`；歷史紀錄 `aria-expanded`＋`aria-controls`＋「批改版／舊版僅查閱」 | [程式碼][截圖] | ✅ |
| 預覽舞台 | `min-h-[280px]`（附錄 B；原型 `.preview-stage` 亦為 280px） | **未加**。實測 1440 截圖中舞台僅 **540×50px**，紙面文字被標記釘整行蓋住 | [截圖][程式碼] | ⚠️ P1-04 |
| 右評 4 級按鈕 | 標題「評分規準與批改回饋」＋說明＋總分／模式切換、每向度 `.criteria-row`、4 顆按鈕、描述區、評語片語、評語欄 | 逐字一致；片語 `min-h-12`＋虛線框；`aria-label="<向度名>"`＋`aria-pressed` | [程式碼][截圖][RTL] | ✅ |
| 分組微調 | `bg-surface-panel`（不得角色色）、標題「分組套用：第 N 組（成員）」、「批改分數套用全組」、每組員姓名／基礎分數／`－`＋`＋`（`min-h-12 min-w-12`＋`aria-label`）／調整值／最終分數、上下限 `disabled`＋`aria-describedby` | 全部到位；**「批改分數套用全組」實際行為是把所有組員調整值歸零**（等於清除個別微調，且無確認、無 `aria-live`） | [程式碼][截圖][RTL] | ⚠️ P2-13 |
| AI 初評參考框 | `ModuleGate flag="aiTutor"`、中性底＋虛線、`Sparkles`、「僅供老師參考，確認後才計分」、「AI 依規準產出初評草稿」、降級 `role="status`、不寫入正式評分、兩條採用路徑 | 版面與降級一致；**未包 `ModuleGate`**；**建議清單直接印出 `criterionId` 原始 ID（如 `criterion-understanding：精熟`）**，未顯示向度名稱 | [程式碼][RTL] | ⛔ P0-2 / ⚠️ P1-05 |
| 退回訂正 | `Modal`、必填訂正說明（1–200 字、`aria-invalid`＋`aria-describedby`）、說明文案、成功 Toast、立即移出待批改 | 逐字一致 | [程式碼][E2E][RTL] | ✅ |
| 統一發布 | `Modal`、文案、「確認發布」、成功後 `StatusPill` live＋按鈕 `disabled`「已發布」 | 一致 | [程式碼][E2E] | ✅ |
| 缺交名單與催繳 | 標題「未繳交名單（缺交 N 人）」、說明、outline 按鈕（不得 danger）、冷卻 `disabled`＋`aria-describedby`、「已於 MM/DD HH:mm 催繳」、每生一列＋`StatusPill tone="warn"`「尚未繳交」 | 全部到位；**時間用 `Intl.DateTimeFormat('zh-TW')` 而非統一的 `formatDateTime`**，可能出現 12 小時制「上午／下午」字樣，與規格 `MM/DD HH:mm` 不一致 | [程式碼] | ⚠️ P2-14 |
| 平時成績冊 | 標題／說明／匯出鈕、`Stat`（平均、繳交率）、`>=900px` 表格（座號／姓名、繳交型態、各次作業、狀態、操作、`table-fixed`＋`scope`）、`<900px` 卡片、未交顯示「未交」＋`aria-label="未繳交"`、分組每人獨立一列 | 全部到位；**「座號／姓名」欄只印姓名**（契約 `GradebookStudentRow` 無座號，屬 API 缺口）；「繳交型態」「狀態」都只取 `cells[0]`，多作業時會失真 | [程式碼][E2E][契約] | ⚠️ P2-12 |
| 修改分數 | `Modal`、學生唯讀、新分數（`min-h-12`＋`inputMode`）、必填修改原因（2–200 字）、Toast | 一致；**但 `GradeOverrideDialog` 是單一實例且 `useState(currentScore)` 只在掛載時取值**，第二位學生開啟時分數欄仍是前一位的值 | [程式碼] | ⚠️ P1-09 |
| 成績修改紀錄 | 標題「成績修改紀錄」（不得寫「稽核」）、每筆「姓名：原分數 → 新分數（原因）」＋時間・修改者 | 標題與格式正確（無「稽核」）；**沒有「修改者」**，且**紀錄只存在本機 state，重整後消失**，未向後端取歷史 | [程式碼] | ⚠️ P1-08 |
| 雙盲互評監控 | 標題／說明、「已配對 N 份・每人 M 份」（API）、「防止人情全滿或惡意低分」、`<5` 人遮蔽膠囊、異常列（類型膠囊＋匿名代號＋評閱者實名＋說明＋排除／恢復）、排除 `Modal`（原因選填） | 版面與隱私正確（實名只在教師端）；**異常列沒有「說明」欄位**（看不出被標記的原因）；另新增了規格未列的「開始配對互評」與「互評明細」兩區（合理擴充，非違規） | [程式碼][E2E][RTL] | ⚠️ P2-15 |
| 教師端邊界 | 未發布顯示「草稿未曝光（N 份待發布）」 | 一致 | [程式碼][截圖] | ✅ |

### 2.3 學生端 `/student/assignments` 與詳情（規格 §4）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 列表卡 | `<Link>` 整張可點、`min-h-12`、`focus-ring`、`rounded-card`；單元名 → 標題（`line-clamp-2`＋`title`）→ 截止 → 分段狀態膠囊（不得混合百分比進度條） | 完全一致；五種狀態膠囊文案逐字符合附錄 A | [程式碼][截圖][RTL] | ✅ |
| 詳情順序 | 標題卡 → 評分標準 → 上傳 → 繳交證明 → 同儕互評 → 已發布回饋 → 加入學習歷程草稿 | 順序正確；另在「評分標準」與「上傳」之間插入「訂正說明卡」（規格 §4.4 要求顯示訂正說明，位置合理，但**該卡沒有標題**，與其他卡片層級不一致） | [程式碼][截圖] | ⚠️ P2-16 |
| 繳交前自檢 | 折疊鈕（`aria-expanded`＋`aria-controls`）、每向度一張 `Tile`＋「優良標準：<描述>」、僅 `showRubricToStudents` 為真時渲染 | 折疊與「查看本次作業評分標準（繳交前自檢）」一致；**用 `rounded-tile bg-surface-panel` 的 div 取代共用 `Tile`**；只顯示「優良標準」符合規格 | [程式碼][截圖] | ⚠️ P2-17 |
| 上傳流程 | 選檔 → 上傳 → 輪詢掃描（每 3 秒、上限 60 秒）→ `ready` → 「確認繳交新版」；四種狀態文案與 `aria-busy`／`aria-live`／`role="alert"` | 狀態文案與無障礙屬性齊備；**輪詢是每 2 秒且沒有 60 秒上限**；**「確認繳交新版」只呼叫 `onRefresh()`，沒有對應的確認 API** | [程式碼][E2E] | ⚠️ P2-18 |
| 前端先擋 | 「文件或圖片不可超過 25MB」＋格式白名單＋`role="alert"` | 逐字一致；隱藏 `<input type="file">` 以 `AppButton` 觸發，鍵盤可操作 | [程式碼][RTL] | ✅ |
| 繳交證明 | 「繳交證明（已收件）」＋「目前批改依據：<檔名>・已於 MM/DD HH:mm 確認檔案已安全上傳 ✓」＋「預覽老師看到的畫面」；不得顯示雜湊／ISO／URL | 逐字一致；預覽彈窗只顯示本人可見資訊（作業、檔名、大小、時間、狀態） | [程式碼][截圖][RTL] | ✅ |
| 同儕互評 | 標題「雙盲同儕互評｜作品 #A4」＋「跨組匿名保護中」＋說明（用「評分標準」）＋作品摘錄（匿名）＋三欄位＋「請寫出具體建議（至少 5 字）」＋送出後完成膠囊；`<5` 人只顯示質性說明；DOM 不得含原作者姓名／學號／ID | 標題、匿名膠囊、說明、三欄位、驗證、完成膠囊、`<5` 人說明全部到位；**「作品摘錄」只有一行「作品 #A1 的作品（PDF・1.0 MB）」，沒有任何作品內容或預覽**，學生實際上無法觀摩作品 | [程式碼][E2E][RTL] | ⚠️ P1-06 |
| 發布後回饋 | 僅 `published` 渲染（未發布整塊不存在）；「老師給你的具體回饋（優先顯示）」→ 總等第與分數 → 各向度等第明細 → 老師的標記（唯讀 `<span>`、無 `tabindex`、反向旋轉） | 順序與唯讀標記正確；**「老師的標記」疊在一張只有一行文字的空白紙張上，沒有作品圖**，學生看不到標記相對位置 | [程式碼][RTL] | ⚠️ P1-07 |
| 加入學習歷程草稿 | `ModuleGate flag="portfolioDraft"`＋已有 `ready` 版本；「加入學習歷程草稿」／「已加入學習歷程草稿 ✓」／Toast／失敗重試 | 完全一致 | [程式碼][RTL] | ✅ |
| 學生端隱私紅線 | DOM 不得出現 `ai_pregrade_draft`、未發布分數與評語、他人姓名／學號／ID、教師端控制項、班級排名、下載 URL、雜湊 | 通過。E2E 另斷言 `學生3` 不出現、`老師已發布回饋` 發布前不出現、禁用字眼 regex 零命中 | [程式碼][E2E][RTL][截圖] | ✅ |

### 2.4 家長端 `/parent/reports` 作業進度區塊（規格 §5）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 位置與條件 | 既有內容之後；三條件（`parent_digest` 開啟＋已選取孩子＋綁定 `approved`）同時成立才渲染；未核准沿用既有 `EmptyState`「尚無已核准的親子綁定」 | 位置正確；`parentDigest` 關閉時整塊不渲染（RTL 有斷言）；未核准時由 `getParentOverview` 回空清單 → 走既有 `EmptyState` | [程式碼][RTL][截圖] | ✅ |
| 區塊標題與說明 | 「孩子作業與評量進度」＋說明＋`StatusPill tone="lock"`「已核准親子綁定 ✓」 | 逐字一致 | [程式碼][截圖] | ✅ |
| 每份作業一列 | `min-h-16`、標題（`truncate`＋`title`）、繳交狀態說明、狀態膠囊、已發布時級別色點＋級別文字＋分數＋老師評語（`line-clamp-3`＋`title`） | 版面一致（用 `bg-surface-panel` 的 div 取代共用 `Row`）；**繳交狀態少了版本（規格為「準時繳交（v3）」）** | [程式碼][截圖] | ⚠️ P2-19 |
| 總等第來源 | 級別色點＋級別文字（應為老師選取的等第） | **前端以「最終分數 ÷ 滿分」回推等第**（`resolveOverallLevel`）。E2E 實測資料下家長端顯示「優良 90 / 30」，但老師選取的是兩個「精熟」——**同一份已發布成績在學生端與家長端顯示不同等第** | [程式碼][契約][截圖][E2E] | ⛔ P0-1 |
| 滿分來源 | 來自 API | API 已回 `maxScore`（路由第 2237 行），前端優先採用；**但仍保留 `FALLBACK_MAX_SCORE = 30` 硬編碼後援**，且註解仍寫「契約尚未帶作業滿分（API 缺口）」（已過時） | [程式碼][契約] | ⚠️ P2-20 |
| 分數顯示條件 | `showScoreToStudents` 為真才顯示 | 條件為 `showRubricToStudents && (rubricSnapshot?.showScoreToStudents ?? true)`；**快照缺漏時預設為真（fail-open）** | [程式碼] | ⚠️ P2-21 |
| 家長端隱私 | 不得出現其他同學、排名、班級平均、互評明細、未發布草稿、教師控制項、下載／匯出入口；不得提供催繳或提醒老師 | 通過（無匯出／下載／催繳；未發布不渲染分數與評語） | [程式碼][RTL][截圖][E2E] | ✅ |
| 用語 | 一律「評分標準」 | 3 處全為「評分標準」 | [程式碼][截圖] | ✅ |

### 2.5 手寫照片旋轉與 `.annotation-pin` 百分比定位（規格 §6）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| DOM 結構 | `.annotation-pin` **必須是 `.preview-sheet` 的子節點** | 是（E2E 斷言 `sheet.contains(pin)` 通過） | [程式碼][E2E][RTL] | ✅ |
| `.annotation-pin` 為按鈕本身 | §6.1 範例為 `<button class="annotation-pin">`；§1.3 #1 說按鈕 `min-h-12 min-w-12`、膠囊在內層 | **實作多包一層**：`<span class="annotation-pin">` → `<button>` → `<span class="pin-chip">`。功能等價，但驗收若用 `button.annotation-pin` 選擇器會抓不到 | [程式碼] | ⚠️ P2-02 |
| `.preview-sheet` transform | 只含 `rotate()` 與 `scale()`，不得 `translate()` | 一致（`transform: rotate(θdeg) scale(z)`） | [程式碼][E2E] | ✅ |
| 旋轉正規化 | 只有 `0/90/180/270`；不得送出 −90／450 | `normalizeRotation`＋單元測試（−90→270、450→90） | [程式碼][RTL] | ✅ |
| 縮放範圍 | `0.7–1.45`、步進 `0.15`、只改 `scale()` | 一致（`ZOOM_MIN/MAX/STEP`） | [程式碼][RTL] | ✅ |
| 百分比座標不變 | 旋轉／縮放前後 `left`／`top` 百分比字串完全不變 | 一致；E2E 逐一比對 `pinBefore.left === pinAfter.left` | [程式碼][E2E][RTL] | ✅ |
| 座標換算純函式 | `lib/annotation-math.ts` 的 `pointerToSheetPercent`，公式同 §6.3、夾制 5–95、四捨五入整數 | 公式逐行一致 | [程式碼][RTL] | ✅ |
| 單元測試矩陣 | `0/90/180/270` × `z∈{0.7,1,1.45}` × 四角與中心，誤差 < 1% | 中心點 4×3 全覆蓋；**四角只測了旋轉 0／縮放 1**，且沒有「誤差 < 1%」的往返斷言 | [RTL] | ⚠️ P2-22 |
| 反向旋轉 | `rotate(-θ)` 施加在按鈕層，90°／270° 文字仍水平 | 一致；截圖（旋轉 180°）中標記文字為正向可讀，紙面文字為顛倒，兩者互不干擾 | [程式碼][截圖] | ✅ |
| 標記文字與移除鈕 | 1–100 字、`truncate`＋`title`、移除鈕 `aria-label="移除標記 ①"` | 一致；**移除鈕 `h-8 w-8`（32px）低於 48px 熱區紅線，且視覺上蓋住膠囊最後一個字** | [程式碼][截圖] | ⚠️ P1-02 |
| 標記模式提示 | `text-meta font-semibold text-accent-warn`＋不得 `role="alert"` | 一致；`#b91c1c` on `#f4f7f9` 實算 6.01:1（AA 通過） | [程式碼][截圖] | ✅ |
| 觸控路徑 | `pointerdown`／`pointerup`＋位移 < 10px 才視為點擊 | 一致 | [程式碼] | ✅ |
| 鍵盤路徑 | 「在紙張中央新增標記」＋方向鍵 1%／`Shift`+方向鍵 5%＋`aria-label` 宣告座標＋`Delete`／`Backspace` 移除 | 新增、移除、方向鍵 1% 都有；**`Shift`+方向鍵 5% 沒有接上**（`lib` 有 `nudgePercent(percent, dir, large)` 並有測試，但元件自寫一份 `nudge`，未讀 `event.shiftKey`）；座標宣告出現在新增表單（「位置：水平 64%、垂直 38%」）而非標記的 `aria-label` | [程式碼][RTL] | ⚠️ P1-03 |
| 儲存與失敗 | `PATCH` markup、儲存中 `aria-busy`、失敗保留本機變更＋`ErrorState` 風格訊息＋重試 | `PATCH` 與 `aria-busy` 正確；**失敗只彈 Toast，沒有 `ErrorState` ＋重試** | [程式碼] | ⚠️ P2-23 |
| 切換學生落地 | 未儲存時提示「尚有未儲存的標記」 | **未實作**。`useEffect([currentRow])` 會直接以該生資料覆寫 `rotation`／`annotations`，未儲存的標記與旋轉會被靜默丟棄 | [程式碼] | ⚠️ P1-01 |
| 學生端唯讀標記 | `<span>`、無 `button`／`tabindex`、仍套反向旋轉 | 一致 | [程式碼][RTL] | ✅ |

### 2.6 響應式（規格 §7）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 三載具零水平溢位 | `scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`；不得用 `overflow-x: hidden` | 9 筆全數相等（見 §3）；原始碼零 `overflow-hidden`／`overflow-x-hidden` | [metrics][程式碼] | ✅ |
| 1180 雙欄 | 批改工作台維持左覽右評 | `lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]`（lg=1024px）；1180 截圖確認雙欄 | [程式碼][截圖] | ✅ |
| 390 單欄 | 預覽在上、評分在下；預覽區不巢狀捲動 | 單欄堆疊；`.preview-stage` 未設 `overflow`（整頁捲動） | [程式碼][截圖] | ✅ |
| 390 篩選膠囊兩列 | `flex-wrap`、每顆 `min-h-12`、發布鈕換行 `w-full` | 膠囊兩列（全部／待批改／已批改、已退回／缺交）且每顆 48px 高；發布鈕換行且**視覺上約滿寬（332px），但沒有 `w-full` 類別**，是文字長度造成的巧合 | [程式碼][截圖] | ⚠️ P2-03 |
| 4 級按鈕欄數 | `1180` 以上 4 欄、`390` 為 `2×2` | `grid-cols-2 … min-[900px]:grid-cols-4`；1180／1440 截圖確認 4 欄；**390 的 2×2 未出現在截圖中** | [程式碼][截圖] | ⚠️ 未驗證（見 §5） |
| 表格 / 成績冊 900px 門檻 | `<900px` 改卡片、表格不水平捲動 | 規準表格與成績冊皆 `hidden min-[900px]:block` ＋ `min-[900px]:hidden` 卡片 | [程式碼] | ✅ |
| 底部固定動作列 | 僅 `<900px`、`sticky bottom-[var(--tabbar-height)]`、不得遮住 Tab Bar 與內容最後一列 | 類別正確（`min-[900px]:static`）；內容為「退回訂正」＋小字＋「儲存草稿並看下一位」 | [程式碼] | ✅ |
| 零溢位配套 | `min-w-0`、`break-words`、`truncate`／`line-clamp`、`shrink-0`、`flex-wrap`、無固定寬度 | 普遍落實；**未量測的 4 個畫面狀態（成績冊／互評監控／指派表單／學生列表）不在本次溢位證據內** | [程式碼] | ⚠️ 見 §5 |

### 2.7 無障礙（規格 §8）

| 項目 | 規格要求 | 實作 | 證據 | 判定 |
| --- | --- | --- | --- | --- |
| 對比 | 文字 >= 4.5:1、控制項邊框與焦點環 >= 3:1 | 9 筆截圖狀態自動檢查 0 違規；19 組手算全數通過 | [metrics][程式碼] | ✅ |
| 鍵盤 | 不得 `tabindex > 0`；整張卡可點用 `<button>`／`<a>` | 僅 `tabIndex={-1}`（隱藏檔案輸入框）；卡片皆 `<button>`／`<Link>` | [程式碼] | ✅ |
| 焦點可見 | 3px `outline-accent-primary`＋2px 偏移 | 一致使用 `focus-visible:outline-3 outline-offset-2 outline-accent-primary`（含 4 級按鈕、膠囊、標記釘、組員 ±、縮放鈕、歷史紀錄折疊） | [程式碼] | ✅ |
| 對話框 | `role="dialog"`＋`aria-modal`＋`aria-labelledby`、焦點移入、Tab 循環、Esc、關閉後焦點回歸 | 共用 `Modal` 全部具備 | [程式碼] | ✅ |
| 頁籤 | `tablist`／`tab`／`tabpanel`＋`aria-selected`＋左右方向鍵 | 角色與 `aria-selected`／`aria-controls`／`aria-labelledby` 齊備；**沒有左右方向鍵處理** | [程式碼] | ⚠️ P2-04 |
| 開關 | `role="switch"`＋`aria-checked`＋`aria-labelledby` | 三個開關（允許遲交、開放同儕互評、讓學生看到評分標準）皆具備 | [程式碼] | ✅ |
| 4 級按鈕群 | `role="group"`＋`aria-label="<向度名>"`＋每顆 `aria-pressed` | 一致 | [程式碼] | ✅ |
| 熱區 | 全部互動元素 >= 48px（含標記釘、組員 ±、縮放鈕、篩選膠囊、checkbox 標籤列） | 除標記移除鈕（32px）外全部達標；**無自動斷言** | [程式碼][截圖] | ⚠️ P1-02 |
| 即時宣告 | 上傳／掃描／退回／發布／篩選數字／Toast 用 `aria-live="polite"`；錯誤用 `role="alert"` | 一致（篩選數字以 `sr-only` 摘要宣告；上傳以 `aria-live`＋`aria-busy`） | [程式碼] | ✅ |
| 減少動態 | `prefers-reduced-motion` 停用旋轉／縮放補間 | `app.css` 已處理 | [程式碼] | ✅ |
| 表單 | 每個輸入框有 `<label>` 或 `aria-label`；錯誤 `aria-describedby`＋`aria-invalid` | 一致（規準表格的輸入框用 `aria-label`） | [程式碼] | ✅ |
| 表格 | `scope="col"`／`scope="row"`；未交生分數欄 `aria-label="未繳交"` | 一致 | [程式碼] | ✅ |
| 圖示與圖片 | 圖示 `aria-hidden`、不得 emoji、預覽圖 `alt` 含姓名與內容描述 | `AppIcon` 統一處理；預覽 `alt="<姓名>的手寫實驗紀錄照片"`；無 emoji | [程式碼] | ✅ |

### 2.8 文案與用語（規格 §1.4、§10.5）

| 項目 | 結果 | 證據 |
| --- | --- | --- |
| 禁用字眼（`Rubric`／`ClamAV`／`M8A`／`M8.5`／`peer_review`／`不可否認`／`稽核`／`雜湊`／`SHA-256`／`worker`／`queue`／`token`／`API`／`DB`／`scan_status`／`ai_pregrade_draft`／`blind_label`／`grade_entries`／`submission_versions`） | 可見字串零出現。唯一命中在 `lib/assignment-labels.ts` 的 `FORBIDDEN_UI_TERMS`（測試斷言用，不渲染） | [程式碼][E2E][RTL] |
| 五個逐字字串 | `＋ 指派新作業`、`檔案已安全上傳 ✓`、`繳交證明（已收件）`、`退回訂正`、`加入學習歷程草稿` 全部逐字一致 | [程式碼][截圖] |
| 角色用語 | 教師「評分規準」；學生與家長「評分標準」（含 `rubricTerm()` 單一真相） | [程式碼][截圖] |
| 簡體字 | 零（以簡體專用字集掃描 139 處命中全為正體字，如「作／布／收／通／效／准」） | [程式碼] |
| emoji 當圖示 | 零（全部 `lucide-react`＋`AppIcon`） | [程式碼] |
| 原型專用控制項 | 「模擬學校模組開關」、角色切換列、錯題本／自主學習頁籤皆未實作（符合 §1.3 #13／#14） | [程式碼] |

---

## 3. 響應式實測（引用 `visual-metrics.json`）

| 頁面 | 寬度 | scrollWidth | clientWidth | bodyScrollWidth | 對比違規 |
| --- | --- | --- | --- | --- | --- |
| teacher-assignments | 1180 | 1180 | 1180 | 1180 | `[]` |
| teacher-assignments | 390 | 390 | 390 | 390 | `[]` |
| teacher-assignments | 1440 | 1440 | 1440 | 1440 | `[]` |
| student-assignments | 1180 | 1180 | 1180 | 1180 | `[]` |
| student-assignments | 390 | 390 | 390 | 390 | `[]` |
| student-assignments | 1440 | 1440 | 1440 | 1440 | `[]` |
| parent-reports | 1180 | 1180 | 1180 | 1180 | `[]` |
| parent-reports | 390 | 390 | 390 | 390 | `[]` |
| parent-reports | 1440 | 1440 | 1440 | 1440 | `[]` |

- 9 筆全部 `scrollWidth == clientWidth == bodyScrollWidth`，**零水平溢位成立**；E2E 另以 `toBeLessThanOrEqual(clientWidth + 1)` 斷言並在結尾彙總 `expect(report.filter(…)).toEqual([])`。
- 截圖實際尺寸經量測為 1440×900、1180×820、390×844，與驗收尺寸一致。
- 視覺層級觀察（僅限截圖可見範圍）：
  - **1440／1180 教師**：左覽（預覽）與右評（評分規準）雙欄成立；右欄 4 級按鈕 4 欄、每顆含色點與級別文字；評語片語膠囊、評語框、分組微調依序排列，層級清楚。**但預覽舞台只有 540×50px**（P1-04），是整個畫面最弱的一塊；工具列的縮放控制項被 `flex-wrap` 拆成兩列，「－」與「100%／＋」分離（P2-24）；標記膠囊末字被自己的移除鈕遮住（P1-02）。
  - **390 教師**：頁籤 → 5 顆膠囊（兩列）→ 發布狀態 → 發布按鈕 → 上一位／選單／下一位（三列）→ 說明 → 預覽標頭 → 工具列，順序正確；底部 Tab Bar 正常，但「已儲存標記」Toast 蓋住第 4 顆頁籤。
  - **1440／1180／390 學生**：標題卡（截止、狀態膠囊）→ 評分標準折疊 → 訂正說明 → 重新繳交 → 繳交證明，層級與隱私訊息優先順序正確。
  - **1440／1180／390 家長**：既有報告區塊之後接「孩子作業與評量進度」＋「已核准親子綁定 ✓」，每份作業一列（標題、繳交狀態、級別色點＋等第、分數、老師評語），無任何動作按鈕，符合唯讀定位。

---

## 4. 問題清單

### P0（阻斷總驗收，必須先修）

**P0-1｜家長端總等第以前端比例回推，與學生端不一致（同一份成績兩種等第）**
- 現象：家長端 `ParentAssignmentProgressPanel.resolveOverallLevel()` 以「`finalScore ÷ maxScore`」對照評分標準各等第分數帶的中點回推總等第；學生端 `StudentFeedbackPanel.overallLevelKey()` 則取老師實際選取的等第（最差者）。
- 實測證據：E2E 儲存的選取是兩個「精熟」、`finalScore = 90`、`maxScore = 30`；家長端截圖（發布後拍攝）顯示「**優良** 90 / 30」。學生端在同一份資料下會顯示「**精熟**」（依 `overallLevelKey()` 取最差等第推算；學生端截圖是在發布前拍攝，未涵蓋此畫面，故此處為程式碼推論）。同一份已發布成績因此出現兩種等第。
- 根因：`ParentAssignmentSummary` 契約沒有 `rubricSelections`（家長 API 未回傳每向度等第），前端改用比例回推。
- 為什麼是 P0：① 家長看到的是老師沒有選過的等第；② 一旦老師走「修改分數」流程，家長端等第會跟著分數變動、學生端不會，兩端會長期分歧；③ 違反規格 §1.3 #15「數字一律來自 API，不得前端自算或寫死」的精神（等第是成績訊號，比數字更敏感）。
- 建議修法（擇一）：(a) 後端在 `ParentAssignmentSummary` 補 `rubricSelections`（或直接補 `overallLevelKey`），前端改讀 API；(b) 在 API 補齊前，家長端**不顯示等第**，只顯示分數與老師評語（分數本身已來自 API）。
- 是否阻斷交付：**是**。

**P0-2｜AI 初評參考框、AI 草擬按鈕、同儕互評開關未包 `ModuleGate`（旗標關閉仍渲染）**
- 現象：`GradingWorkbench` 直接渲染 `<AiPregradePanel>`；`CreateAssignmentDrawer` 直接渲染 AI 草擬按鈕與「開放同儕互評」開關。三處都沒有 `ModuleGate flag="aiTutor"`／`flag="peerReview"`。
- 對照：規格 §3.5.7、§3.3 第 2 層第 3／5 項明文要求 `ModuleGate`；硬規則 #6「旗標關閉＝子層不存在，不是 hidden、不是 disabled」。學生端的 `peerReview`／`portfolioDraft` 已正確使用 `ModuleGate`，教師端頁籤也正確以 `flags.peerReview && peerReviewEnabled` 把關，形成同一頁內兩套標準。
- 影響：學校關閉 `ai_tutor` 時，教師仍會看到「AI 依規準產出初評草稿」與「AI 初評與評語協作」並可點擊（後端會回降級訊息）；關閉 `peer_review` 時，指派表單仍可開啟互評。
- 是否阻斷交付：**是**（紅線級）。

### P1（建議交付前一併處理）

| # | 問題 | 位置 | 證據 | 阻斷？ |
| --- | --- | --- | --- | --- |
| P1-01 | 切換學生會靜默丟棄未儲存的標記與旋轉，沒有「尚有未儲存的標記」提示（§6.6） | `GradingWorkbench` `useEffect([currentRow])` | [程式碼] | 否，但有資料遺失風險 |
| P1-02 | 標記移除鈕 `h-8 w-8`（32×32px）低於 48px 熱區紅線，且視覺上蓋住膠囊最後一個字（截圖可見「位」被遮） | `AnnotationPin.tsx` | [程式碼][截圖] | 否（紅線級，建議同批修） |
| P1-03 | `Shift`+方向鍵 5% 微調未接上；`lib` 的 `nudgePercent` 有實作與測試但沒人用，元件自寫一份且未讀 `event.shiftKey`（§6.5.2） | `SubmissionPreviewCanvas.tsx` / `AnnotationPin.tsx` | [程式碼][RTL] | 否 |
| P1-04 | 預覽舞台缺 `min-h-[280px]`（附錄 B 與原型皆為 280px）。實測 1440 舞台僅 540×50px，標記釘整行蓋住紙面文字 | `app.css` / `SubmissionPreviewCanvas.tsx` | [截圖][程式碼] | 否 |
| P1-05 | AI 初評建議清單直接印出 `criterionId` 原始 ID（例：`criterion-understanding：精熟`），未顯示向度名稱；附錄 A 要求以「AI 建議等第」膠囊＋虛線框呈現 | `AiPregradePanel.tsx` | [程式碼] | 否（工程字眼上台面） |
| P1-06 | 學生端互評面板沒有作品摘錄／預覽，只有「作品 #A1 的作品（PDF・1.0 MB）」；學生無法實際觀摩作品（§4.6） | `StudentPeerReviewPanel.tsx` | [程式碼] | 否 |
| P1-07 | 學生端「老師的標記」疊在只有一行文字的空白紙張上，沒有作品圖，看不出標記相對位置（§4.7.4） | `StudentFeedbackPanel.tsx` | [程式碼] | 否 |
| P1-08 | 成績修改紀錄只累積在本次 session 的 state，重整後消失，且沒有「修改者」欄（§3.6 要求時間・修改者） | `CourseGradebookPanel.tsx` / `GradeChangeLog.tsx` | [程式碼] | 否 |
| P1-09 | `GradeOverrideDialog` 為單一實例且分數初值只在掛載時取值，第二位學生開啟時分數欄仍是前一位的值 | `GradeOverrideDialog.tsx` | [程式碼] | 否（可能改錯分數） |
| P1-10 | 指派表單桌面彈窗寬度是共用 `Modal` 的 `max-w-[520px]`（規格要求 720px），3×4 規準表格在彈窗內每欄僅約 90px | `Modal.tsx` / `CreateAssignmentDrawer.tsx` | [程式碼] | 否 |
| P1-11 | 分組作業的「沿用課堂分組／自訂分組」與組別名稱、成員 UI 未實作；且文案宣稱「自訂組別與成員可在指派後於作業詳情調整」，但程式碼中沒有任何分組管理 UI（§3.3 第 2 層） | `CreateAssignmentDrawer.tsx` | [程式碼] | 否 |
| P1-12 | 篩選列發布鈕的「N 份」由前端 `rows.filter(gradingStatus === 'draft')` 加總（§1.3 #15 要求來自 API） | `GradingWorkbench.tsx` | [程式碼] | 否 |
| P1-13 | 學生端上傳輪詢為每 2 秒且無上限（規格為每 3 秒、上限 60 秒）；掃描若卡在 `pending` 會永久輪詢 | `StudentSubmissionUploader.tsx` | [程式碼] | 否 |

### P2（可列後續，不阻斷）

| # | 問題 | 位置 |
| --- | --- | --- |
| P2-01 | `＋ 指派新作業` 同時有 `Plus` 圖示與全形「＋」，畫面出現兩個加號（§1.4 指定「＋」為文案不是圖示） | `TeacherAssignmentsPage.tsx`、`AssignmentListView.tsx` |
| P2-02 | `.annotation-pin` 多包一層 `<span>`，非 §6.1 範例的 `<button class="annotation-pin">` | `AnnotationPin.tsx` |
| P2-03 | 390 發布鈕沒有 `w-full`，目前滿寬是文字長度造成的巧合 | `GradingFilterBar.tsx` |
| P2-04 | 分區頁籤沒有左右方向鍵（§8.5） | `TeacherAssignmentsPage.tsx` |
| P2-05 | 教師作業卡標題未加 `line-clamp-2`（§3.2） | `AssignmentListView.tsx` |
| P2-06 | 跨班卡只取第一班截止時間、`allowLate` 用 `some()`，各班設定不同時會失真 | `AssignmentListView.tsx` |
| P2-07 | 表單驗證未過時 primary 未 `disabled`（§3.3） | `CreateAssignmentDrawer.tsx` |
| P2-08 | 附件狀態文案「已上傳，送出後完成安全檢查」非附錄 A 字串、未輪詢掃描、時間欄印「現在」 | `CreateAssignmentDrawer.tsx` |
| P2-09 | `＋ 新增向度` 達上限 disabled 時未接 `aria-describedby` | `RubricEditorTable.tsx` |
| P2-10 | `RubricEditorTable` 的唯讀快照（評分規準（已派發版本））沒有任何呼叫端 | `RubricEditorTable.tsx` |
| P2-11 | checkbox 標籤列用 `border-border-subtle`（1.50:1）當控制項邊框（§2.4 禁用） | `CreateAssignmentDrawer.tsx` |
| P2-12 | 切換列選項、成績冊「座號／姓名」、缺交名單都沒有座號；契約 `TeacherGradeRow`／`GradebookStudentRow` 無座號欄位（屬 API 缺口，需後端補） | 多處＋契約 |
| P2-13 | 「批改分數套用全組」實際行為是把所有組員調整值歸零（等於清除個別微調），無確認也無 `aria-live` | `GroupScoreAdjuster.tsx` |
| P2-14 | 催繳時間用 `Intl.DateTimeFormat('zh-TW')` 而非 `formatDateTime`，可能出現 12 小時制「上午／下午」 | `MissingReminderPanel.tsx` |
| P2-15 | 互評異常列沒有「說明」欄位，看不出被標記原因 | `PeerReviewGovernancePanel.tsx` |
| P2-16 | 學生端訂正說明卡沒有標題，與其他卡片層級不一致 | `StudentAssignmentDetail.tsx` |
| P2-17 | 繳交前自檢用 div 取代共用 `Tile` | `StudentAssignmentDetail.tsx` |
| P2-18 | 「確認繳交新版」只呼叫 `onRefresh()`，沒有對應的確認 API（需確認後端是否在 finalize 已自動切版） | `StudentSubmissionUploader.tsx` |
| P2-19 | 家長端繳交狀態少了版本（規格為「準時繳交（v3）」） | `ParentAssignmentProgressPanel.tsx` |
| P2-20 | 家長端保留 `FALLBACK_MAX_SCORE = 30` 硬編碼後援，且註解仍寫「契約尚未帶作業滿分（API 缺口）」（API 與契約皆已補 `maxScore`） | `ParentAssignmentProgressPanel.tsx` |
| P2-21 | 家長端分數顯示在快照缺漏時 `?? true`（fail-open） | `ParentAssignmentProgressPanel.tsx` |
| P2-22 | 標記座標單元測試只覆蓋中心點的 4×3 矩陣，四角僅測旋轉 0／縮放 1，且無「誤差 < 1%」斷言 | `m85a-annotation-math.test.tsx` |
| P2-23 | 標記儲存失敗只彈 Toast，沒有 `ErrorState` 風格訊息＋重試（§6.6） | `SubmissionPreviewCanvas.tsx` |
| P2-24 | 縮放控制項（－／100%／＋）在 1180／1440 被 `flex-wrap` 拆到兩列，百分比與按鈕分離 | `SubmissionPreviewCanvas.tsx`（截圖可見） |
| P2-25 | Toast 蓋住 390 底部 Tab Bar；Toast 的關閉鈕因 Root 未設 `relative` 而落在框外（共用 `packages/ui` 元件，非 M8.5-A 程式碼，但會出現在本批畫面） | `ToastProvider.tsx`（截圖可見） |
| P2-26 | 家長端報告卡用 `max-w-3xl`、作業進度區塊為全寬，有報告時兩區寬度不一致（本次截圖無報告，未實際看到） | `ParentReportsPage.tsx` |
| P2-27 | 學生列表頁對每份作業各發一次互評查詢（N+1） | `StudentAssignmentsPage.tsx` |

---

## 5. 未驗證事項（誠實聲明）

以下項目**沒有**在本次審查中取得畫面或量測證據，判定僅來自程式碼，不應視為已驗收：

1. 教師「平時成績冊」分頁、「同儕互評監控」分頁、「＋ 指派新作業」彈窗、學生作業列表頁（`/student/assignments`）的**零溢位與對比**（metrics 未涵蓋）。
2. 390 的 4 級按鈕 `2×2` 版面（截圖未涵蓋）。
3. 390 底部固定動作列的實際樣子（截圖捲在頁首，未涵蓋）。
4. 教師頁頂部的 `PageTitleCard`、作業列表卡、班級切換膠囊（1180／1440 截圖已捲過頭）。
5. AI 初評參考框、成績冊表格、互評監控的實際版面（都在 1180／1440 截圖的可視範圍之外）。
6. 「報告內文」模式的預覽外觀（截圖停在「手寫拍照」模式）。
7. 正常閱讀狀態（旋轉 0°）的預覽紙面外觀——本次截圖是在旋轉 180° 下拍攝。
8. 熱區 >= 48px 的實際量測（無自動斷言；本報告以類別與像素推斷）。
9. 螢幕閱讀器實際播報、`prefers-reduced-motion` 實際行為、觸控裝置實機操作。
10. 後端行為（僅唯讀對照契約與路由，未審查）。

---

## 6. 結論

**是否可交付總驗收：否（需先修 2 項 P0）。**

M8.5-A 的視覺與互動實作整體完成度高，規格中大多數條目逐字落實：三載具零水平溢位與 AA 對比有實測證據且全數通過；4 級制 tokens、5 顆篩選膠囊、歸零引導卡、左覽右評、旋轉與百分比標記（旋轉前後 `left`／`top` 不變、標記在 `.preview-sheet` 內、文字反向旋轉）、分組微調、AI 初評參考框、成績冊未交生與分組展開、雙盲互評監控、學生端上傳／安全上傳標示／繳交證明／匿名互評／發布後回饋／加入學習歷程草稿、家長端僅已發布投影——這些都對得上規格與原型 v3，且隱私與用語紅線零違規。

但有兩件事必須在總驗收前處理：

1. **P0-1 家長端等第不一致**：家長端用分數比例回推等第，與學生端依老師選取的等第不一致；本次 E2E 截圖就已經出現「家長看到優良、老師選的是精熟」。這是會直接被家長與學生看見的成績訊號錯誤，且在「修改分數」後會長期分歧。最小修法是在 API 補齊等第欄位，或在補齊前家長端不顯示等第。
2. **P0-2 模組旗標未把關**：AI 初評、AI 草擬、同儕互評開關三處沒有 `ModuleGate`，違反硬規則 #6；同一頁的學生端與教師頁籤已經正確把關，屬於一致性缺口。

P1 的 13 項中，標記移除鈕 32px（熱區紅線）、切換學生丟棄未儲存標記（資料遺失）、預覽舞台塌陷（畫面可用性）、AI 建議顯示原始 ID（工程字眼上台面）、互評與標記缺作品圖（核心體驗）建議同批處理；其餘可排入下一輪。

P2 的 27 項多為細節與文案對齊（座號需後端補欄位、Toast 為共用元件問題），不影響交付判定。

---

## 附錄 A：本報告引用的實測數字

- `visual-metrics.json`：9 筆，`scrollWidth == clientWidth == bodyScrollWidth`（1180／390／1440），`contrastViolations: []`。
- 截圖尺寸：teacher／student／parent × 1440×900、1180×820、390×844（9 張全數符合）。
- 1440 教師截圖預覽舞台紅框量測：**x 217–756、y 364–413（約 540×50px）**。
- 標記移除鈕：`h-8 w-8` = 32×32px；截圖 4 倍放大可見其覆蓋膠囊末字「位」。
- 對比重算（sRGB 相對亮度）：`--on-accent` on `--level-excellent` 5.02:1／`--level-proficient` 5.47:1／`--level-basic` 5.02:1／`--level-needs-improvement` 6.47:1；`--accent-warn` 文字 on canvas 6.01:1；`--text-secondary` on panel 5.38:1；`--border-control` on canvas 3.71:1；`--border-subtle` on elevated 1.50:1（禁用）；焦點環 on panel 4.62:1。
- RTL／單元測試：`m85a-annotation-math` 7 例、`m85a-parent-assignments` 4 例、`m85a-student` 10 例、`m85a-teacher` 11 例，合計 32 例（規格 §9.6 要求 >= 15）。
- 熱區自動斷言：E2E 與 RTL 皆無（未出現 `getBoundingClientRect()` 量測）。

---

## 附錄 C：t6 後續修正紀錄（2026-12-16）

> 本節由 t6 於 M4 審查完成後追加，不修改 M4 原審查內容。

- **P0-1 已修**：契約 `ParentAssignmentSummary` 新增 `rubricSelections`；家長 API 僅在已發布時回傳老師選取的等第；前端改以 `rubricSelections` 取最差等第（與學生端一致），移除「以分數比例回推等第」作為主要邏輯。RTL／API／E2E 已新增回歸斷言（27/30 但選「精熟」→ 顯示「精熟」）。
- **P0-2 已修**：`CreateAssignmentDrawer` 的 AI 草擬區塊包 `flags.aiTutor`、同儕互評開關／份數包 `flags.peerReview`；`GradingWorkbench` 的 `AiPregradePanel` 包 `flags.aiTutor`。
- **P1 已修**：P1-02（移除鈕 48px 熱區）、P1-03（Shift 方向鍵 5% 微調）、P1-04（`.preview-stage` min-height 280px）、P1-05（AI 建議顯示向度名稱）、P1-09（修改分數對話框 key 重置）、P1-10（指派彈窗 720px）、P1-13（輪詢 3 秒／60 秒上限）。
- **仍未處理 P1**：P1-01（切換學生未儲存標記提示）、P1-06／P1-07（互評與標記缺作品圖）、P1-08（成績修改紀錄查詢歷史）、P1-11（分組自訂 UI）、P1-12（發布份數改 API 欄位）。
- **修正後驗證**：`m85a-assignments.spec.ts` 通過並重拍 9 張截圖；`visual-metrics.json` 仍為 9/9 零水平溢位、WCAG AA 0 違規；教師／學生／家長禁用工程字眼與隱私斷言維持通過。
- 因 MiniMax 額度已近上限（業主指示 20:00 前不派 minimax），本次未再次派 M4 複審；上述修正以自動測試與 E2E 實測結果為準，已如實記錄。
