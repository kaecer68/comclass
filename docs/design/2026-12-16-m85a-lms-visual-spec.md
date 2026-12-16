# 班聯網（ComClass）M8.5-A 作業與評量視覺設計規格（2026-12-16）

> **文件定位**：M8.5-A（非同步作業、4 級制評分規準、雙盲同儕互評、平時成績冊）三個角色畫面的版面、資訊層級、狀態、互動、響應式與無障礙規格。實作由 `minimax-m3.1` 依本規格與已核可原型進行（對應計畫 §5.2、Task 8）。
> **權威順序（衝突時由上而下）**：
> 1. [2026-12-15-ui-ux-ssot.md](./2026-12-15-ui-ux-ssot.md)（全站淺色、角色識別、權限裁切＝唯一權威）
> 2. [2026-12-16-comclass-m85a-lms-assignments.md](../superpowers/plans/2026-12-16-comclass-m85a-lms-assignments.md)（定案計畫：資料模型、API、狀態機、驗收閘門）
> 3. **本文件**（三組畫面的視覺與互動細節）
> 4. [m85-lms-blocks-ux-prototype.html](./m85-lms-blocks-ux-prototype.html)（已核可互動原型；本規格與原型衝突處以本規格為準，差異逐條列於 §1.3）
> 5. [2026-12-16-m78r3-m82-visual-spec.md](./2026-12-16-m78r3-m82-visual-spec.md)、[2026-12-15-r1-visual-spec.md](./2026-12-15-r1-visual-spec.md)、[2026-12-15-r2-visual-spec.md](./2026-12-15-r2-visual-spec.md)（既有 token、外殼、共用元件）
> 6. [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)（使用者可見文案）
> **後端契約依據**：`packages/contracts/src/assignments.ts`（`t6` 施工中；本規格只引用欄位名稱，不複製契約內容）
> **分支**：`feat/m85a-lms-fe`（不切分支、不合併、不部署；本檔以外不動任何檔案）｜**日期**：2026-12-16｜**撰寫**：`minimax-m4`

---

## 0. 硬規則（實作者先讀這十二條）

1. **全站淺色日間模式**：三組畫面只用 `--surface-canvas`／`--surface-elevated`／`--surface-panel` 等淺色語意 token；**不得**掛載 `data-theme`。全站唯一深色是線上教室 `[data-theme='online']`，本規格不涉及。
2. **色碼只存在 `packages/design-tokens/src/tokens.css`**：元件與頁面只用 Tailwind token 工具類。ESLint `comclass/no-hardcoded-color` 必須零違規（該規則只掃 `apps/**/*.{ts,tsx}` 與 `packages/ui/**/*.{ts,tsx}`；**CSS 檔內的色碼不會被掃到，需人工審查**，`app.css` 只允許 `var()` 轉接）。4 級制一律用 §2.1 的 `--level-*` token，不得自行挑色。
3. **禁 linear 緩動**：Framer Motion 一律 `SPRING_DEFAULT`（`{ type: 'spring', stiffness: 120, damping: 20 }`）與既有 `springTransition(reducedMotion)`；CSS 過渡用 `--ease-spring` 或 Tailwind 內建非線性曲線。ESLint `comclass/no-linear-easing` 零違規（CSS 需人工審查）。**不得**出現 `linear`、`ease-linear`、`transition-linear`。
4. **熱區 >= 48px**：所有可互動元素（按鈕、4 級按鈕、篩選膠囊、旋轉／縮放鈕、標記釘、組員 ±1、排除鈕、checkbox 標籤列）`getBoundingClientRect()` 寬高皆 >= 48px。原型有 2 處低於 48px，見 §1.3 第 1、2 項。
5. **角色裁切是不渲染**：學生與家長的 DOM 裡**不得存在**教師控制項（退回訂正、統一發布、催繳、排除互評、修改分數、AI 初評），也不得出現「已隱藏…」「你沒有權限」之類的提示文字。
6. **模組開關**：`peer_review`／`ai_tutor`／`portfolio_draft`／`parent_digest` 關閉時對應功能不渲染（沿用 `ModuleGate`：旗標關閉＝子層不存在，不是 `hidden`、不是 `disabled`）。API 取不到旗標時用內建預設，**不得預設全開**。
7. **零水平溢位**：`390×844`、`1180×820`、`1440×900` 皆須 `documentElement.scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`；**不得**用 `overflow-x: hidden`（或任何 `overflow: hidden`）掩蓋溢位（§7.3）。
8. **用語與圖示**：使用者可見字串一律查 [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)；**不得**出現 §1.4 的禁用字眼、簡體字、里程碑代號；**不得用 emoji 當圖示**（原型的 ✨🎉🟠🟢 只是示意），一律 `lucide-react` 經 `AppIcon`（`aria-hidden`）搭配文字。
9. **色彩不是唯一訊息載體**：4 級制＝級別色＋文字標籤＋`aria-pressed`（§2.3）；狀態一律 `StatusPill`（淡底＋`--text-primary`＋8px 色點＋文字）。
10. **隱私**：學生端與家長端**不得**出現 `ai_pregrade_draft`、未發布的分數與評語、他人姓名／學號／ID、班級排名；互評只看得到匿名代號；附件下載用後端短效簽名 URL，**不得**把 URL 印在畫面或 Toast；介面**不得**顯示 SHA-256 雜湊、ISO 時間字串或「不可否認」相關字眼。
11. **字級只用 token**：最小 12px（`--text-meta`）；按鈕與輸入框固定 16px（`--text-title`）；**禁止** `text-[13px]` 這類任意值。本規格不新增字級。
12. **不得順手改其他頁面**：實作範圍限本規格描述的頁面與元件（§9）。既有頁面若需同步調整，必須一次改兩處並在 PR 說明列出差異。

---

## 1. 範圍、權威順序與與原型的偏離

### 1.1 範圍

| 角色 | 路由 | 內容 |
| --- | --- | --- |
| 教師 | `/teacher/assignments` | 作業列表、`＋ 指派新作業` 兩層表單、4 級制評分規準表格、批改工作台、平時成績冊、雙盲互評監控 |
| 學生 | `/student/assignments`、`/student/assignments/:distributionId` | 作業列表、詳情、繳交／訂正上傳、繳交證明、同儕互評、已發布回饋、加入學習歷程草稿 |
| 家長 | `/parent/reports`（既有頁面新增區塊） | 孩子作業與評量進度（僅已發布、已核准親子綁定、`parent_digest` 開啟） |

不在範圍：M8.5-B（自主學習計畫、個人錯題本）、後端、DB、部署、測試以外的檔案。

### 1.2 與既有規格的關係

- **沿用不改**：外殼（`RoleShell`／`AppShell`／`TopBar`／`IconRail`／`TabBar`／`SpaceChips`）、`Card`／`SectionHeader`／`PageTitleCard`／`Row`／`Tile`／`Stat`、`AppButton`、`Chip`／`RoleBadge`／`StatusPill`／`CountBadge`、`Modal`／`BottomSheet`、`EmptyState`／`Skeleton`／`ErrorState`、`ModuleGate`／`useModuleFlags`、`AppIcon`、`roleTheme`、`lib/module-flags.ts`、`lib/nav-items.ts`、`lib/status-labels.ts`、`apiClient`＋`getToken`、`@comclass/ui` 的 `useToast()`。
- **本規格新增**：4 級制語意 token（§2.1）、`components/assignments/` 元件群、`lib/assignment-labels.ts`、`lib/annotation-math.ts`（§9）。
- **不重複定義**：token 值、對比度、外殼斷點、共用元件 props 一律引用 R1／R2／M7.8 R3 規格；本規格只補「新增 token」與「三組畫面的差異」。

### 1.3 與原型 v3 的偏離清單（實作必讀）

| # | 原型做法 | 本規格 | 原因 |
| --- | --- | --- | --- |
| 1 | `.annotation-pin` `min-height: 32px` | 按鈕本身 `min-h-12 min-w-12`；視覺膠囊由內層 `.pin-chip` 呈現 | 熱區紅線（量的是按鈕 `getBoundingClientRect()`） |
| 2 | 5 顆篩選膠囊用原型自刻 `.chip` | 沿用既有篩選膠囊 class（`SchedulePageView`／`CourseModuleFlagsPanel` 同一組） | 不得另寫一套 |
| 3 | AI 區塊用 `--tag-violet-*` | 中性底 `bg-surface-panel`＋虛線 `border-border-control`＋`AppIcon Sparkles`＋文字 | `--tag-*` 保留給個人便利貼／課表顏色；不得新增色相（§2.1、§11 待確認 2） |
| 4 | `✨`、`🎉`、`🟠`、`🟢` emoji 當圖示 | 一律 `lucide-react`＋`AppIcon`＋文字 | 跨平台不一致、無法套 token 色 |
| 5 | `.preview-stage` 背景寫死 `#e9eff4` | `--surface-panel` | 色碼紅線 |
| 6 | 預覽示意 SVG 內寫死 7 個色碼 | 實作預覽用 `<img>`／`<object>`；TSX 內不得出現色碼 | ESLint `no-hardcoded-color` 會擋 |
| 7 | `rotation` 直接累加（可變 −90／450） | 正規化為 `0/90/180/270`（§6.2） | DB `rotation_deg` CHECK 約束 |
| 8 | 4 級按鈕選中一律用 `--role-teacher` | 各級專屬 `--level-*` 填色＋2px 同色框線＋`aria-pressed` | 四級需可辨識；色彩不得是唯一線索 |
| 9 | 分組微調區塊底用 `--role-student-soft` | `bg-surface-panel`＋`border-border-subtle` | 角色色只給角色識別 |
| 10 | 按鈕文字「修改分數（留稽核）」、區塊標題「成績修改稽核紀錄」 | 「修改分數」＋彈窗必填「修改原因」；紀錄區標題「成績修改紀錄」 | 工程字眼不上台面 |
| 11 | 互評建議文案「至少 10 字」 | 「請寫出具體建議（至少 5 字）」 | 契約 `SubmitPeerReviewSchema.comment` 為 `min(5).max(500)` |
| 12 | 自刻置中 Toast | `@comclass/ui` 的 `useToast()` | 既有元件 |
| 13 | 頂部「模擬學校模組開關」與角色切換控制列 | **不實作** | 原型專用 |
| 14 | 原型導覽頁籤（作業與互評／錯題本／自主學習） | **不實作**；維持 R1 四空間導覽，新頁面掛在既有空間晶片（§9.5） | 避免導覽結構分歧 |
| 15 | 數字（已配對 32 份、每人 2 份…）寫死 | 一律來自 API（`filterCounts`、配對結果），不得前端自算或寫死 | 契約 |
| 16 | `.criteria-levels` 在 `<520px` 才變 2 欄 | `<900px` 一律 `2×2` | 1180 雙欄時右欄較窄，4 欄會壓字 |
| 17 | 組員微調用 `－1`／`＋1` 文字鈕 | `min-h-12 min-w-12` 圖示鈕＋`aria-label`「減少 1 分」「增加 1 分」＋顯示調整值與最終分數 | 熱區與可讀性 |
| 18 | 學生端「預覽老師看到的畫面」 | 保留，但只顯示**本人**作品與本人可見資訊 | 隱私 |

### 1.4 禁用工程字眼與用語對照（紅線，驗收必查）

**使用者可見字串一律禁止**：`Rubric`、`rubric`、`ClamAV`、`M8A`、`M8.5`、`peer_review`、`不可否認`、`稽核`、`雜湊`、`SHA-256`、`worker`、`queue`、`token`、`API`、`DB`、`scan_status`、`ai_pregrade_draft`、`blind_label`、`grade_entries`、`submission_versions`、簡體字。

| 概念 | 教師端用語 | 學生端／家長端用語 | 備註 |
| --- | --- | --- | --- |
| 4 級制評量表 | **評分規準** | **評分標準** | 同一份資料、兩種稱呼；由 `lib/assignment-labels.ts` 依角色切換 |
| 4 個等級 | 優良／精熟／基礎／待加強 | 同左 | 固定順序，不得依分數重排 |
| 新增作業 CTA | `＋ 指派新作業` | — | `＋` 為全形加號（文案，不是圖示） |
| 上傳掃描通過 | `檔案已安全上傳 ✓` | `檔案已安全上傳 ✓` | `StatusPill tone="live"` |
| 上傳掃描中 | `安全檢查中…` | `安全檢查中…` | 沿用社群附件文案 |
| 學生繳交證明 | `繳交證明（已收件）` | `繳交證明（已收件）` | 不顯示雜湊與 ISO 時間 |
| 退回重交 | `退回訂正` | `老師請你訂正` | 學生端不顯示「退回」 |
| 發布成績 | `統一發布已批改成績` | `老師已發布回饋` | 學生端不顯示「發布」動作 |
| 轉入歷程 | — | `加入學習歷程草稿` | 受 `portfolio_draft` 控制 |
| AI 草擬 | `AI 依 108 課綱幫我草擬任務與評分規準` | — | 受 `ai_tutor` 控制 |
| AI 初評 | `AI 依規準產出初評草稿` | — | 一律附「僅供老師參考，確認後才計分」 |
| 互評匿名代號 | `作品 #A1` | `作品 #A1` | 教師端另顯示實名對照 |
| 缺交 | `缺交`／`未繳交` | `尚未繳交` | 成績冊分數欄顯示 `未交` |
| 成績修改紀錄 | `成績修改紀錄` | — | 不寫「稽核」 |

> 本文件本身會出現上列禁用字眼（僅出現在禁用清單與驗收條文中）。驗收的自動檢查只掃 `apps/web` 與 `packages/ui` 的使用者可見字串，不得把本文件算入違規。

---

## 2. Design Tokens：4 級制語意色、對比度與動效

### 2.1 新增語意 token（加在 `packages/design-tokens/src/tokens.css` 的 `:root`）

**值一律別名既有語意色，不新增色相**（R1 §1.5.2 禁止新增 SSOT 以外的色相）：

| token | 值 | 用途 |
| --- | --- | --- |
| `--level-excellent` | `var(--accent-live)`（`#15803d`） | 優良：選中填色、8px 色點、描述區左邊框 |
| `--level-excellent-soft` | `var(--accent-live-soft)` | 優良淡底（表格列、膠囊底） |
| `--level-proficient` | `var(--accent-primary)`（`#0f766e`） | 精熟 |
| `--level-proficient-soft` | `rgba(15, 118, 110, 0.10)` | 精熟淡底（與 `--role-teacher-soft` 同值但語意獨立，**不得**互相別名） |
| `--level-basic` | `var(--accent-lock)`（`#b45309`） | 基礎 |
| `--level-basic-soft` | `var(--accent-lock-soft)` | 基礎淡底 |
| `--level-needs-improvement` | `var(--accent-warn)`（`#b91c1c`） | 待加強 |
| `--level-needs-improvement-soft` | `var(--accent-warn-soft)` | 待加強淡底 |

- 為什麼要獨立 token：四級是**評量語意**，不是角色、不是狀態、不是錯誤。獨立 token 讓實作者不必猜「該用哪個 accent」，也避免日後改 accent 時評分色跟著漂移。
- `--level-proficient` 與 `--role-teacher`／`--accent-primary`（焦點環）同值，語意不同（§11 待確認 1）；選中態必須另有 2px 框線＋`aria-pressed`＋文字，不得只靠顏色。
- 深色主題提醒：`--level-proficient-soft` 是字面值，若日後把本頁掛上 `data-theme`，必須在該主題補一組值；M8.5-A 三組畫面一律淺色，不掛 `data-theme`。

### 2.2 Tailwind 橋接（`apps/web/src/styles/app.css` 的 `@theme inline`，用 `var()` 轉接）

```
--color-level-excellent: var(--level-excellent);
--color-level-excellent-soft: var(--level-excellent-soft);
--color-level-proficient: var(--level-proficient);
--color-level-proficient-soft: var(--level-proficient-soft);
--color-level-basic: var(--level-basic);
--color-level-basic-soft: var(--level-basic-soft);
--color-level-needs-improvement: var(--level-needs-improvement);
--color-level-needs-improvement-soft: var(--level-needs-improvement-soft);
```

對應工具類：`bg-level-excellent`／`text-level-excellent`／`border-level-excellent`／`bg-level-excellent-soft`…（其餘三級同理）。**不得**在 TSX 寫 `bg-[#15803d]` 或 `style={{ color: '#15803d' }}`。

### 2.3 4 級制視覺規則

1. **固定順序**：優良 → 精熟 → 基礎 → 待加強（左至右、上至下）。不得依分數或選中狀態重排。
2. **未選中按鈕**：`bg-surface-elevated`＋`border border-border-control`＋`text-text-primary`＋左側 8px 級別色點（`bg-level-*`）＋級別文字。色點讓四顆按鈕在未選中時也看得出順序。
3. **選中按鈕**：`bg-level-*`＋`border-2 border-level-*`＋`text-on-accent`＋`aria-pressed="true"`。三種線索（填色、框線、`aria-pressed`）缺一不可。
4. **展開描述區**（`.level-desc`）：`bg-surface-elevated`＋`border-l-4 border-level-*`＋`text-body`＋`text-text-primary`；開頭粗體「<級別>表現：」。
5. **唯讀表格／卡片**（成績冊、學生端回饋）：級別＝8px 色點＋文字，不填色（避免整片色塊蓋掉內容）。
6. **待加強不是錯誤**：不得用 `role="alert"`、不得配警示圖示、不得用紅底滿版。
7. **分數**：`showScoreToStudents`／`rubricShowScore` 為真才顯示；數字用 `tabular-nums`；格式 `27 / 30`。
8. **模式互斥**：`gradingMode !== 'four_level'` 時不得渲染任何 4 級控制項（只顯示「不計分」或「自訂總分」）。

### 2.4 對比度實算（WCAG 2.1 AA；以下為本規格以 sRGB 相對亮度公式實算）

| 組合 | 對比 | 判定 |
| --- | --- | --- |
| `--on-accent` `#ffffff` on `--level-excellent` `#15803d` | 5.02:1 | 通過（文字） |
| `--on-accent` on `--level-proficient` `#0f766e` | 5.47:1 | 通過 |
| `--on-accent` on `--level-basic` `#b45309` | 5.02:1 | 通過 |
| `--on-accent` on `--level-needs-improvement` `#b91c1c` | 6.47:1 | 通過 |
| `--text-primary` `#102331` on 四個 `--level-*-soft` 淡底 | 13.14–13.96:1 | 通過 |
| `--text-secondary` `#4c6272` on 四個 `--level-*-soft` 淡底 | 5.21–5.53:1 | 通過 |
| 級別色點 on 自己的淡底 | 4.21–5.29:1 | 通過（非文字 >= 3:1） |
| 級別色點 on `--surface-elevated` | 5.02–6.47:1 | 通過 |
| `--border-control` `#6b8296` on `--surface-elevated` | 3.99:1 | 通過（控制項邊框） |
| `--accent-primary` 焦點環 on elevated／canvas／panel | 5.47／5.09／4.62:1 | 通過 |
| `--accent-lock-strong` `#92400e` on `--accent-lock-bg` `#fef3c7` | 6.37:1 | 通過（鎖定類文字） |
| `--accent-lock` `#b45309` 當文字 on `--accent-lock-soft` | 4.21:1 | **禁用**（不過 AA） |
| `--accent-live` `#15803d` 當文字 on `--accent-live-soft` | 4.27:1 | **禁用** |
| `--border-subtle` `#c7d5e0` on `--surface-elevated` | 1.50:1 | **禁用**當控制項邊框（只能當分隔線） |

規則：**淡底上的文字一律 `--text-primary`＋色點**，不得用同色相的 accent 當文字色。

### 2.5 動效與熱區

- 旋轉／縮放：`.preview-sheet { transition: transform 0.28s var(--ease-spring); }`；`prefers-reduced-motion: reduce` 時 `transition: none`。
- 膠囊、按鈕、卡片：`transition-colors`（Tailwind 內建非線性）；需要位移／進場時用 Framer Motion `SPRING_DEFAULT` 或 `springTransition(reducedMotion)`。
- 篩選數字、成績、縮放百分比改變時**不得**用數字滾動動畫（會讓螢幕閱讀器重播）。
- 掃描中狀態用文字＋`aria-busy`，不得只用旋轉動畫當唯一線索。
- 熱區：全部 `min-h-12 min-w-12`（48px）。圖示鈕一律 `iconOnly` + `aria-label`。

### 2.6 禁止事項（視覺）

- 不得硬編碼色碼（含 inline style、SVG fill、canvas 顏色）。
- 不得用 `--tag-*`（個人 6 色票）表示 4 級、AI、狀態或角色。
- 不得用 `--role-*` 表示非角色語意（分組區塊、級別、狀態）。
- 不得用 `linear` 緩動；不得用 `transition-all`（請明確指定 `transition-colors` 或 `transition-transform`，避免無意間把 `transform` 交給預設緩動）。
- 不得用 emoji 當圖示；不得用顏色當唯一線索；不得用 `overflow: hidden` 掩蓋溢位。
---

## 3. 教師端 `/teacher/assignments`

### 3.1 路由、外殼、導覽與權限

- 路由：`/teacher/assignments`（`App.tsx` 新增一條，元素為 `TeacherAssignmentsPage`）。
- 外殼：`<RoleShell>`（教師空間＝72px Icon Rail＋底部 Tab Bar＋SpaceChips；`resolveShellSpace` 對 `/teacher*` 已回傳 teacher space，不需修改）。
- 導覽：`lib/nav-items.ts` 的 `spaceChips(role, 'space')` 新增 `{ label: '作業與評量', href: '/teacher/assignments' }`；`spaceForPath` 對此路徑回傳 `'space'`（預設值即為 `'space'`，請補一個明確判斷避免日後被改壞）。
- 權限：僅 `teacher`（含 `org_admin`／`super_admin` 進入教師空間）。學生與家長的 DOM 不得出現本頁任何控制項。
- 版面由上而下：
  1. `PageTitleCard`（`role="teacher"`、`badge="班級管理"`、`title="作業與評量"`、`description="指派作業、批改、成績冊與同儕互評都在這裡。"`、`action`＝`AppButton variant="primary"`「`＋ 指派新作業`」）。
  2. `AssignmentListView`（§3.2）。
  3. 班級切換膠囊（跨班作業才渲染）。
  4. 分區頁籤（`role="tablist"`、`aria-label="作業與評量分區"`）：`批改工作台`｜`平時成績冊`｜`同儕互評監控`（後者僅 `peer_review` 開啟且該作業 `peerReviewEnabled` 時存在；否則**不渲染**，不是 `disabled`）。
  5. `role="tabpanel"` 內容。

### 3.2 作業列表（`AssignmentListView`）

- 版面：`grid gap-3 sm:grid-cols-2 xl:grid-cols-3`；每張卡是 `<button type="button">`（整張可點），`min-h-12`、`rounded-tile`、`border border-border-subtle`、`bg-surface-elevated`、`p-3`、`text-left`、`focus-ring`；選中：`aria-pressed="true"`＋`border-role-teacher`＋`bg-role-teacher-soft`。
- 卡片內容（由上而下，文字都要 `min-w-0`）：
  1. 單元名（`text-meta` `text-text-secondary`）＋ 右上 `StatusPill`「個人作業」／「分組作業」。
  2. 標題（`text-title font-bold`、`line-clamp-2`、`title` 給全文）。
  3. 班級膠囊（`高一甲、高一乙`，`truncate`＋`title`）＋ 截止時間（`MM/DD（五）HH:mm 截止`）。
  4. `StatusPill`「允許遲交」（live）／「截止鎖定」（lock）。
  5. 進度：`待批改 N`（`tabular-nums`）、`缺交 M`；數字來自 API，不得前端自算。
- 跨班：同一作業派發多班時，卡片顯示「已派發 N 班」；選中後在頁籤上方出現班級切換膠囊（`role="group"`、`aria-label="切換班級"`，沿用既有膠囊 class），切換後 5 顆篩選膠囊數字與名單跟著換（各班截止／遲交／發布狀態獨立）。
- 狀態：載入 `Skeleton rows={3}`；錯誤 `ErrorState`＋重試；空 `EmptyState`「尚未指派任何作業」＋說明「點右上角「＋ 指派新作業」開始。」＋一顆 primary 按鈕。

### 3.3 `＋ 指派新作業` 兩層漸進式表單（`CreateAssignmentDrawer`）

- 容器：桌面用既有 `Modal`（`max-w-[720px]`、`max-h-[90dvh]` 內部捲動）；`<768px` 自動為 `BottomSheet`。標題「指派新作業」，說明「必填欄位填完即可指派；進階設定可先略過。」
- **第 1 層（必填，預設展開）**：
  1. 作業標題：`<label>`＋`<input type="text">`，`min-h-12`，必填；錯誤時 `aria-invalid="true"`＋`aria-describedby` 指向 `role="alert"` 訊息「請填寫作業標題」。
  2. 指派班級：checkbox 群組（`role="group"`＋`aria-labelledby`），每個選項列 `min-h-12`（整列可點）；至少 1 班；錯誤訊息「請至少選擇一個班級」。
  3. 截止時間：`<input type="datetime-local">`，`min-h-12`；跨班時可勾「各班不同截止時間」展開逐班覆寫（每班一列：班名＋截止＋允許遲交）。
  4. 允許遲交：`role="switch"`＋`aria-checked`＋`aria-labelledby`，預設開。
  5. 作業說明：`<textarea rows={4}>`。
  6. 教師附件：沿用社群上傳流程；上傳後 `StatusPill tone="live"`「檔案已安全上傳 ✓」，掃描中「安全檢查中…」，失敗「處理失敗」。
  - 頁尾：`AppButton variant="primary"`「指派作業」＋`variant="ghost"`「取消」。第 1 層未通過驗證時 primary `disabled`（不得只靠顏色表示不可按）。
- **第 2 層（折疊，預設收合）**：切換鈕 `AppButton variant="ghost"`「進階設定」＋`aria-expanded`＋`aria-controls`。
  1. 繳交方式：個人／分組（`role="radiogroup"`）。選分組才渲染「沿用課堂分組／自訂分組」與組別名稱、成員（每列 `min-h-12`）。
  2. 評分模式：`不計分`／`自訂總分`／`4 級制評分規準`。選 `4 級制評分規準` 才渲染 §3.4 表格；選 `自訂總分` 才渲染總分輸入（`input type="number"`、`min-h-12`、`inputMode="numeric"`）。
  3. `AI 依 108 課綱幫我草擬任務與評分規準`：`ModuleGate flag="aiTutor"`；`AppButton variant="outline"`＋`AppIcon Sparkles`；`loading` 時文字換成「處理中…」（既有行為）。**降級**：未設定模型或呼叫失敗時，區塊內以 `role="status"` 顯示「目前未啟用 AI 模型，請直接編輯下方標準模板」，並**仍然展開可編輯的 3 向度×4 級表格**，不得阻塞出題、不得顯示錯誤代碼或模型名稱。
  4. 3 向度 × 4 級表格預覽／微調（§3.4）。
  5. 同儕互評：`ModuleGate flag="peerReview"`；`role="switch"`「開放同儕互評」＋「每位學生互評份數」（1–5，`input type="number"`、`min-h-12`）。
  6. 「讓學生看到評分標準」：`role="switch"`，預設開。
- 送出成功：Toast「已指派作業給 N 個班級」；列表刷新；焦點移到新作業卡（`aria-pressed="true"`）。
- 驗證訊息一律 `role="alert"`＋`aria-describedby`，不得只用紅色或圖示。

### 3.4 4 級制評分規準表格（`RubricEditorTable`，可編輯 3 向度 × 4 級）

- 預設範本 3 向度 × 4 級（實驗變因與設計邏輯／數據表格與誤差分析／結論表達與生活應用），向度可增減至 1–8 個（契約 `criteria` 1..8）。
- **桌面（`>= 900px`）**：`<table>`、`table-layout: fixed`、`w-full`；欄寬：向度 20%＋4 級各 20%；`<thead>` 四欄為「優良／精熟／基礎／待加強」，每欄 header 含 8px 級別色點＋級別文字＋預設分數（`tabular-nums`）；`scope="col"`／`scope="row"`。
  - 向度標題：`<input>`（`min-h-12`、上限 80 字，契約 `title` 1..80）。
  - 每級描述：`<textarea rows={3}>`（1..300 字，契約 `description`）。
  - 列尾：`AppButton variant="outline"`「移除向度」（需 `Modal` 確認）。
  - 表尾：`AppButton variant="outline"`「＋ 新增向度」（達 8 個時 `disabled`＋`aria-describedby` 說明「最多 8 個向度」）。
- **平板／手機（`< 900px`）**：表格隱藏，改「向度卡片」堆疊；每張卡內 4 級以 `2×2` 格呈現（`.criteria-levels` 2 欄），每格 `min-h-12`。
- **唯讀快照**：已派發／已批改的作業顯示快照，標題「評分規準（已派發版本）」，**不得**出現任何編輯控制項；歷史作業以快照為準（計畫 §1.1 第 2 點）。
- 表格不得水平捲動；長文字 `break-words`；不得用 `overflow-x: auto` 當解法。
- 鍵盤：Tab 順序＝向度標題 → 4 級描述（由左至右）→ 下一向度；不得 `tabindex > 0`。

### 3.5 批改工作台（`GradingWorkbench`）：左覽、右評、上篩選

#### 3.5.1 頂部 5 顆篩選膠囊（`GradingFilterBar`）

- 文字固定：`全部（N）`｜`待批改（N）`｜`已批改（N）`｜`已退回（N）`｜`缺交（N）`，順序固定。
- 容器：`role="group"`＋`aria-label="批改狀態篩選"`；**放在畫布層（`bg-surface-canvas`），不要放進 `Card`**，才能沿用既有膠囊選中樣式：
  `inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong`
- 每顆 `aria-pressed`；數字 `tabular-nums`；數字來自 API `filterCounts`（`all`／`pending`／`graded`／`returned`／`missing`），**不得前端自算**。數字變化以 `aria-live="polite"` 宣告。
- 右側同列：發布狀態 `StatusPill`（「草稿未曝光（N 份待發布）」lock／「已統一發布至學生與家長端 ✓」live）＋ `AppButton variant="primary"`「統一發布已批改成績（N 份）」。
- 390px：膠囊 `flex-wrap` 成兩列，每顆仍 `min-h-12`；右側按鈕換行到下一列，`w-full`。

#### 3.5.2 待批改歸零引導卡（`ZeroPendingCard`）

- 條件：篩選＝`待批改` 且筆數 0。
- 內容：置中卡片（`rounded-card border border-border-subtle bg-surface-elevated p-6 text-center`）：
  - `AppIcon`（`PartyPopper` 或 `CheckCircle2`，`aria-hidden`）48px。
  - 標題（`text-h2 font-bold`）：「本次作業已全數批改完成」。
  - 說明（`text-body text-text-secondary`）：「所有待批改作業皆已處理完畢，可點擊下方按鈕統一發布，讓學生與家長同步收到回饋。」
  - 兩顆按鈕：`AppButton variant="primary"`「統一發布已批改成績」＋`variant="secondary"`「查看全部學生」。
- 其他篩選空狀態：`EmptyState`「目前沒有符合此狀態的作業」＋「切換其他狀態膠囊即可檢視學生名單。」
- 不得使用 emoji；不得用 `role="alert"`（這是完成狀態，不是錯誤）。

#### 3.5.3 學生切換列（`StudentSwitchBar`）

- 左：`AppButton variant="outline"`「← 上一位」／`<select aria-label="選擇批改學生">`（選項文字 `08 號 王小明・待批改（已交 v3）`）／`AppButton variant="outline"`「下一位 →」；清單頭尾時對應按鈕 `disabled`。
- 右：說明（`text-meta text-text-secondary`）「左覽、右評、上篩選：批改完點「儲存草稿並看下一位」不必跳頁」。
- 切換後焦點留在切換列（不得跳回頁首）；以 `aria-live="polite"` 宣告「目前批改：08 號 王小明」。
- 390px：`select` 佔滿一行（`w-full`），按鈕換行。

#### 3.5.4 左覽：預覽區（`SubmissionPreviewCanvas`）

- 標頭：姓名（座號）（`text-title font-bold`）＋ 檔名・大小（`text-meta text-text-secondary`，`truncate`＋`title`）；右側 `StatusPill`「最新版 v3（目前批改依據）」＋ 遲交時 `StatusPill tone="warn"`「遲交」。
- 第二列：`StatusPill tone="live"`「檔案已安全上傳 ✓」＋ `StatusPill tone="neutral"`「上傳於 MM/DD HH:mm」。
- 工具列（`role="toolbar"`、`aria-label="作業預覽檢視工具"`，`flex-wrap`）：`手寫拍照`／`報告內文`（切換，`aria-pressed`）｜`左轉 90°`（`aria-label="向左旋轉 90 度"`）｜`右轉 90°`（`aria-label="向右旋轉 90 度"`）｜`－`（`aria-label="縮小預覽"`）＋ 縮放百分比（`tabular-nums`、`aria-live="polite"`）＋`＋`（`aria-label="放大預覽"`）｜`簡易標記`（`aria-pressed`，開啟時文字「標記中」）。每顆 `min-h-12 min-w-12`。
- 舞台與紙張結構見 §6（`.preview-stage` > `.preview-sheet` > 圖片 + `.annotation-pin`）。
- 標記模式提示：`text-meta font-semibold text-accent-warn`「點擊紙張可將標記釘在相對位置；旋轉或縮放都不會跑位。」
- 繳交歷史紀錄：折疊鈕（`aria-expanded`＋`aria-controls`）「繳交歷史紀錄（共 N 版・唯讀封存）」；展開後每版一列（`v3・檔名`＋時間＋備註＋`StatusPill`「批改版」／「舊版僅查閱」）。**舊版唯讀**：不得提供標記、評分、退回控制項。

#### 3.5.5 右評：4 級制按鈕與評語（`RubricLevelButtons`）

- 標頭：標題「評分規準與批改回饋」＋ 說明「點選 4 級制等第，下方展開該等級具體表現描述」＋ 切換鈕（`AppButton variant="secondary"`，文字「目前總分：27 / 30」或「目前模式：僅質性等第」）。
- 每個向度一張 `.criteria-row`（`rounded-tile border border-border-subtle bg-surface-canvas p-3`）：
  1. 標題列：向度名（`text-title font-bold`）＋ 若有 AI 建議則 `StatusPill tone="neutral"`「AI 建議等第」（中性色，不新增色相）。
  2. 4 顆按鈕（`role="group"`＋`aria-label="<向度名>"`）：`min-h-12`、圓角 `rounded-control`、未選中含 8px 級別色點、選中填色（§2.3）；`aria-pressed`。
  3. 描述區 `.level-desc`：`border-l-4` 用**該選中級別**的 `--level-*`。
- 常用評語片語：`min-h-12`、`rounded-full`、`border border-dashed border-border-control`、`bg-surface-elevated`；點擊插入游標處；片語清單來自 `lib/assignment-labels.ts` 單一對照表。
- 評語：`<label for>`「給學生的具體評語」＋`<textarea rows={3}>`，placeholder「寫下優點或下次改進方向…」。
- 底部：`AppButton variant="outline"`「退回訂正」＋ 小字「退回後舊版紀錄會自動保留」；`AppButton variant="primary"`「儲存草稿並看下一位」。
- 鍵盤：4 顆按鈕可用 Tab 依序通過；同向度內可用左右方向鍵移動（roving tabindex 或一般 Tab 皆可，**不得** `tabindex > 0`）。

#### 3.5.6 分組微調（`GroupScoreAdjuster`）

- 僅分組作業渲染。容器：`rounded-tile border border-border-subtle bg-surface-panel p-3`（**不得**用角色色底）。
- 標題「分組套用：第 2 組（林小華、周小安）」＋ `AppButton variant="secondary"`「批改分數套用全組」。
- 每位組員一列（`flex flex-wrap items-center justify-between gap-3`）：姓名（座號）｜基礎分數（唯讀，`tabular-nums`）｜`－`／`＋`（`min-h-12 min-w-12`、iconOnly、`aria-label="減少 1 分"`／「增加 1 分」）｜個別調整值（`+1`／`−2`／`0`，`tabular-nums`）｜最終分數（`base + adjustment`，下限 0、上限 `maxScore`）。
- 超過上下限時對應按鈕 `disabled` 並以 `aria-describedby` 說明「已達最高分」／「已達 0 分」。
- 鍵盤：`＋`／`－` 以 Enter／Space 操作；不得要求拖曳或長按。
- 隱私：組員姓名只出現在教師端。

#### 3.5.7 AI 初評參考框（`AiPregradePanel`）

- 僅 `ModuleGate flag="aiTutor"` 且該作業允許時渲染。
- 容器：`rounded-tile border border-dashed border-border-control bg-surface-panel p-3`，左右 `flex-wrap`。
  - 左：`AppIcon Sparkles`（`aria-hidden`）＋ 標題「AI 初評與評語協作」＋ 說明「僅供老師參考，確認後才計分」。
  - 右：`AppButton variant="outline"`「AI 依規準產出初評草稿」。
- 產出後：AI 建議以「`AI 建議等第` 膠囊＋虛線框」呈現，**不寫入** `rubric_selections`；老師按「採用建議」才寫入，或老師自行點選 4 級按鈕即覆寫（兩條路都要有）。
- 降級：未設定模型或失敗時，區塊內 `role="status"`「目前未啟用 AI 模型，請直接依評分規準批改」；不得顯示錯誤代碼、模型名稱或堆疊。
- 隱私：`ai_pregrade_draft` 永不出現在學生端與家長端 DOM（驗收必查）。

#### 3.5.8 退回訂正（`ReturnForCorrectionDialog`）

- 入口：右評底部 `AppButton variant="outline"`「退回訂正」→ 既有 `Modal`（標題「退回訂正」）。
- 內容：必填「訂正說明」（`<textarea>`，1–200 字，`aria-invalid`＋`aria-describedby`）＋ 說明「退回後會移到「已退回」；學生重交並完成安全檢查後才會回到「待批改」。舊版紀錄會自動保留。」
- 頁尾：`AppButton variant="primary"`「退回訂正」＋`variant="ghost"`「取消」。
- 成功：Toast「已退回訂正，學生會收到通知」；該筆**立即**移出「待批改」進入「已退回」；`aria-live="polite"` 宣告篩選數字變化。

#### 3.5.9 統一發布（`PublishGradesDialog`）

- 入口：篩選列右側 primary 按鈕與歸零引導卡同一顆（同一次實作、同一個 handler）。
- `Modal`：標題「統一發布已批改成績」；內容「將發布 N 份草稿；另有 M 份尚未批改，不會發布。」＋ 說明「發布後學生與家長會看到等第、分數與評語；發布前他們看不到任何成績。」
- 頁尾：`AppButton variant="primary"`「確認發布」＋`variant="ghost"`「取消」。
- 成功：`StatusPill tone="live"`「已統一發布至學生與家長端 ✓」；按鈕改 `disabled`「已發布」。

#### 3.5.10 缺交名單與一鍵催繳（`MissingReminderPanel`）

- 條件：篩選＝`缺交`。
- 標題「未繳交名單（缺交 N 人）」＋ 說明「可一次發送課堂與交流群提醒給所有尚未繳交的同學。」＋ `AppButton variant="outline"`「一鍵發送催繳提醒（N 人）」（**不得**用 danger 紅色：催繳不是錯誤）。
- 每位學生一張 `Row`：座號 姓名＋備註＋`StatusPill tone="warn"`「尚未繳交」。
- 已催繳：按鈕 `disabled`「已發送催繳提醒 ✓」＋ 顯示「已於 MM/DD HH:mm 催繳」（來自 `assignment_reminders`）；10 分鐘冷卻內不可重發，按鈕 `disabled` 並以 `aria-describedby` 說明剩餘時間。
- 不得顯示學生聯絡方式。

### 3.6 平時成績冊（`CourseGradebookPanel`）

- 標題「平時成績冊與校務系統匯出（全班 N 人完整名單）」＋ 說明「以班級全體學生名單為主軸，自動納入缺交學生並將分組作業展開為每位組員獨立成績，匯出試算表不漏人。」＋ `AppButton variant="primary"`「匯出校務系統試算表」。
- **資料規則（驗收必查）**：以 `course_enrollments`（角色 `student`，排除退選）為主表 `LEFT JOIN`，**全班每位學生都有一列**；缺交學生的分數欄顯示 `未交`（`StatusPill tone="warn"`），**不得**顯示 `0`、空白或 `—`；分組作業每位組員各自一列（各自 `final_score`）。
- 表格（`>= 900px`）：欄位 `座號／姓名`｜`繳交型態`（`個人`／`第 N 組`）｜各次作業分數（一作業一欄）｜`狀態`｜`操作`；`table-layout: fixed`＋`w-full`＋`scope="col"`／`scope="row"`；數字 `tabular-nums`。
- 手機（`< 900px`）：表格 `hidden`，改卡片清單（每生一卡：姓名、成績、狀態、「修改分數」）。
- 統計：`Stat` 顯示班級平均與繳交率（`tabular-nums`）。
- 修改分數（`GradeOverrideDialog`）：`Modal` 標題「修改分數」；欄位：學生（唯讀）、新分數（`input type="number"`、`min-h-12`）、**必填**「修改原因」（2–200 字，契約 `reason` `min(2).max(200)`）；頁尾 `AppButton variant="primary"`「儲存修改」＋`variant="ghost"`「取消」；成功 Toast「已更新分數並記錄修改原因」。
- 修改紀錄（`GradeChangeLog`）：標題「成績修改紀錄」；每筆「姓名：原分數 → 新分數（原因）」＋ 時間・修改者。**不得**寫「稽核」。
- CSV 匯出：由後端回傳檔案，前端不得自行組字串；**不得**把下載 URL 印在畫面或 Toast。

### 3.7 雙盲互評監控（`PeerReviewGovernancePanel`）

- 僅 `peerReview` 開啟且該作業 `peerReviewEnabled` 時渲染（否則頁籤不存在）。
- 標題「雙盲同儕互評監控｜<作業標題>」＋ 說明「學生之間雙盲匿名（僅見作品 #A1）；教師端可看實名對照並介入異常。預設不直接計入總分。」＋ `StatusPill tone="live"`「已配對 N 份・每人 M 份」（數字來自 API）。
- 異常警示卡：標題「系統偵測之異常互評警示（N 筆）」＋ `StatusPill tone="lock"`「防止人情全滿或惡意低分」；每筆 `Row`：類型膠囊（warn／已排除時 neutral）＋ 匿名代號（`作品 #A1`）＋ 評閱者實名（**僅教師端**）＋ 說明＋ `AppButton variant="outline"`「排除此筆不計參考」／「已排除（點此恢復）」。
- 排除：開 `Modal` 填「排除原因」（選填，上限 200 字）；恢復不需理由。
- **`< 5` 人遮蔽**：有效繳交份數 `< 5` 時，區塊頂端顯示 `StatusPill tone="lock"`「有效作品少於 5 份：學生端只顯示匿名質性建議，不顯示單一分數」；教師端仍可見完整資料。
- 隱私：實名對照只在教師端；不得出現在學生端任何 DOM。

### 3.8 教師端邊界

- 未發布（`grades_published_at IS NULL`）時顯示「草稿未曝光（N 份待發布）」；教師端不得看到非自己授課班級的學生。
- 教師端不得顯示家長端未發布以外的個資；不得顯示學生的聯絡方式。
---

## 4. 學生端 `/student/assignments` 與詳情

### 4.1 路由與外殼

- 路由：`/student/assignments`（列表）、`/student/assignments/:distributionId`（詳情）；`App.tsx` 新增兩條。
- 外殼：`<RoleShell>`（學生空間＝72px Icon Rail＋底部 Tab Bar＋SpaceChips）。
- 導覽：`spaceChips(role='student', space='space')` 新增 `{ label: '我的作業', href: '/student/assignments' }`。
- 學生端一律稱「**評分標準**」（不得出現「評分規準」）。

### 4.2 列表（`StudentAssignmentCard`）

- 每張卡是 `<Link>`（整張可點、`min-h-12`、`focus-ring`、`rounded-card border border-border-subtle bg-surface-elevated p-4`）。
- 內容：單元名（`text-meta`）→ 標題（`text-title font-bold`、`line-clamp-2`）→ 截止時間 → **分段狀態膠囊**（不得用混合百分比進度條）：
  - `你的任務：已繳交 v3 ✓`（live）／`尚未繳交`（warn）／`老師請你訂正`（warn）／`遲交`（warn）
  - `同儕互評：待完成 0/2` 或 `2/2 完成 ✓`（僅 `peerReview` 開啟且已配對時渲染）
  - `教師進度：批改中（發布後會通知）`（neutral）／已發布時 `老師已發布回饋`（live）
- 空狀態：`EmptyState`「目前沒有作業」＋「老師指派作業後會出現在這裡。」；載入 `Skeleton`；錯誤 `ErrorState`＋重試。

### 4.3 詳情（`StudentAssignmentDetail`）

由上而下（不得調換順序，隱私與安全訊息優先）：

1. 標題卡：單元名、標題、截止時間、狀態膠囊。
2. 「查看本次作業評分標準（繳交前自檢）」折疊鈕（`aria-expanded`＋`aria-controls`）；展開後每個向度一張 `Tile`：向度名＋「優良標準：<描述>」。**僅** `showRubricToStudents` 為真時渲染整塊。
3. 上傳／訂正上傳（§4.4）。
4. 繳交證明（§4.5）。
5. 同儕互評（§4.6，僅 `peerReview` 開啟且已配對）。
6. 已發布回饋（§4.7，僅 `grading_status === 'published'`）。
7. `加入學習歷程草稿`（§4.8，僅 `portfolioDraft` 開啟）。

### 4.4 繳交／訂正上傳與掃描中輪詢（`StudentSubmissionUploader`）

- 檔案限制文案沿用既有：「文件或圖片不可超過 25MB」；格式 PDF／JPEG／PNG／DOCX／PPTX；前端先擋並以 `role="alert"` 顯示白話訊息。
- 流程：選檔 → 上傳 → **輪詢掃描狀態**（每 3 秒、上限 60 秒）→ `ready` → 才可按「確認繳交新版」。
- 狀態呈現：
  | 狀態 | 畫面 | 無障礙 |
  | --- | --- | --- |
  | 上傳中 | 按鈕「上傳中…」、`aria-busy="true"` | `aria-live="polite"` |
  | 掃描中 | 按鈕「安全檢查中…」、`aria-busy="true"` | `aria-live="polite"` 宣告「檔案安全檢查中」 |
  | 通過 | `StatusPill tone="live"`「檔案已安全上傳 ✓」＋「確認繳交新版」可按 | — |
  | 失敗 | `ErrorState`「檔案處理失敗，請重新上傳」＋ 重試 | `role="alert"` |
  | 隔離 | 「未通過安全檢查，已隔離」＋「請確認檔案內容後重新上傳」；**不得**顯示檔案內容或預覽 | `role="alert"` |
- 退回訂正狀態：顯示 `StatusPill tone="warn"`「老師請你訂正」＋ 老師的訂正說明；上傳新版並通過掃描後，狀態回到「已繳交」。
- 舊版自動收折為「繳交歷史紀錄」，不得與最新版混淆；**不得**提供刪除舊版的控制項。
- 輪詢不得用 `setInterval` 堆疊；元件卸載或狀態改變時必須清除。

### 4.5 繳交證明（`SubmissionReceiptCard`）

- 標題「繳交證明（已收件）」＋ 說明「目前批改依據：<檔名>・已於 MM/DD HH:mm 確認檔案已安全上傳 ✓」＋ `AppButton variant="secondary"`「預覽老師看到的畫面」。
- **不得**顯示：SHA-256 雜湊、ISO 時間字串、版本雜湊、「不可否認」或任何稽核字眼。時間一律台灣格式（`MM/DD HH:mm`）。
- 「預覽老師看到的畫面」只顯示**本人**作品與本人可見資訊；不得顯示教師端控制項或其他同學資料。

### 4.6 同儕互評（`StudentPeerReviewPanel`）

- 僅 `peerReview` 開啟且已配對時渲染。
- 標題「雙盲同儕互評｜作品 #A4」＋ 說明「雙盲匿名觀摩，回饋不會直接扣對方成績，最終皆由老師依評分標準計分。」＋ `StatusPill`「跨組匿名保護中」。
- 內容：作品摘錄（匿名）＋ 三個輸入欄（`亮點 1`、`亮點 2`、`1 個具體建議`，各有 `<label>`）＋ `AppButton variant="primary" role="student"`「送出互評回饋」。
- 建議欄文案：「請寫出具體建議（至少 5 字）」；錯誤時 `aria-invalid`＋`aria-describedby`。
- 送出後：顯示「你已完成作品 #A4 的互評回饋 ✓」（`StatusPill tone="live"`）。
- `< 5` 人：只顯示質性建議、**不顯示單一分數**，並顯示說明「班級人數達 5 人以上才會呈現匿名回饋摘要，避免猜測。」
- 隱私（驗收必查）：DOM 與回應**不得**含原作者姓名／學號／ID；檔名以匿名代號呈現（`作品_A4.pdf`）。

### 4.7 發布後：等第／分數／評語（`StudentFeedbackPanel`）

- 僅 `grading_status === 'published'` 渲染；未發布時**整塊不存在**（只留列表的「教師進度：批改中（發布後會通知）」膠囊），不得出現分數 placeholder。
- 由上而下：
  1. 「老師給你的具體回饋（優先顯示）」：`rounded-tile bg-surface-panel p-3`＋ 引文內容（`text-body`）。
  2. 總等第與分數：級別色點＋級別文字（`優良`）＋ 分數 `27 / 30`（`tabular-nums`；`showScoreToStudents` 為真才顯示）。
  3. 各向度等第明細：唯讀表格或卡片（級別色點＋文字，不填色）。
  4. 老師的標記（唯讀）：`.preview-sheet` 內的 `.annotation-pin` 改為 `<span>`（不可點、無 `tabindex`），仍套用反向旋轉（§6.4）。
- 不得出現 `ai_pregrade_draft`、AI 建議等第、其他同學資料或班級排名。

### 4.8 加入學習歷程草稿（`AddToPortfolioButton`）

- 僅 `portfolioDraft` 開啟且已有 `ready` 版本時渲染。
- `AppButton variant="outline"`「加入學習歷程草稿」；`loading` 時「處理中…」；成功 Toast「已加入學習歷程草稿」＋ 按鈕改 `disabled`「已加入學習歷程草稿 ✓」；失敗顯示 `ErrorState` 風格訊息＋重試。

### 4.9 學生端隱私紅線（驗收必查）

DOM 不得出現：`ai_pregrade_draft`、未發布分數與評語、他人姓名／學號／ID、教師端控制項（退回、發布、催繳、排除、修改分數、AI 初評）、班級排名、其他同學作品（除匿名互評）、下載 URL、雜湊值。

---

## 5. 家長端 `/parent/reports` 作業進度區塊

- 位置：`ParentReportsPage` 既有內容之後新增一區塊（`ParentAssignmentProgressPanel`），不新增路由。
- **三個條件同時成立才渲染**：`parent_digest` 開啟（`ModuleGate flag="parentDigest"`）＋ 已選取孩子 ＋ `parentStudentLinks.status === 'approved'`。未核准親子綁定時沿用既有 `EmptyState`「尚無已核准的親子綁定」，**不得**顯示任何作業資料。
- 版面（390px 手機優先）：
  1. `Card`：標題「孩子作業與評量進度」＋ 說明「僅顯示老師已統一發布的評語與評分標準達成摘要；不顯示未發布草稿分數、同儕互評明細與其他同學資料。」＋ `StatusPill tone="lock"`「已核准親子綁定 ✓」。
  2. 每份作業一張 `Row`（`min-h-16`）：標題（`truncate`＋`title`）＋ 繳交狀態說明（`準時繳交（v3）`／`遲交`／`尚未繳交`／`待訂正`）＋ `StatusPill`（`已收件 ✓` live／`已發布回饋` neutral／`尚未繳交` warn）。
  3. 已發布時：級別色點＋級別文字＋（`showScoreToStudents` 為真時）分數 `27 / 30`＋ 老師評語（`line-clamp-3`＋`title` 全文）。
- 家長端一律稱「**評分標準**」。
- 隱私（驗收必查）：不得出現其他同學、班級排名、班級平均、互評明細、未發布草稿、教師端控制項、下載或匯出入口。
- 不得提供「催繳」「提醒老師」之類的動作（避免家長端產生未定義的後端行為）。

---

## 6. 手寫照片旋轉與 `.annotation-pin` 相對百分比定位規格

### 6.1 DOM 結構（必備，驗收會檢查）

```html
<div class="preview-stage" data-annotating="true|false">
  <div class="preview-sheet" style="transform: rotate(90deg) scale(1.15);">
    <img class="preview-image" src="…" alt="王小明的手寫實驗紀錄照片" />
    <button type="button" class="annotation-pin"
            style="left: 64%; top: 38%; transform: translate(-50%, -50%) rotate(-90deg);"
            aria-label="標記 1：單位請補上 m/s²">
      <span class="pin-chip">① 單位請補上 m/s²</span>
    </button>
  </div>
</div>
```

1. `.annotation-pin` **必須是 `.preview-sheet` 的子節點**；不得放在 `.preview-stage`、卡片或更高層（`pin.closest('.preview-sheet')` 不得為 `null`）。
2. `.preview-sheet`：`position: relative`、`transform-origin: center center`、`transition: transform 0.28s var(--ease-spring)`；`transform` 只含 `rotate()` 與 `scale()`，**不得**加 `translate()`（會破壞百分比基準）。
3. `.annotation-pin`：`position: absolute`、`left: <xPct>%`、`top: <yPct>%`、`transform: translate(-50%, -50%) rotate(-<θ>deg)`、`min-h-12 min-w-12`、透明底、`focus-ring`。
4. `.pin-chip`（內層）：`min-h-8`、`rounded-full`、`bg-accent-warn`、`text-on-accent`、`border-2 border-surface-elevated`、`px-2.5`、`text-meta font-bold`、`max-w-[12rem]`、`truncate`＋`title`。視覺膠囊較小但熱區由按鈕撐到 48px。
5. `.preview-stage`：`relative`、`overflow: auto`（僅 `lg:` 以上允許內部捲動）、`rounded-tile`、`border border-border-subtle`、`bg-surface-panel`、`p-3`；標記模式時 `border-accent-warn`＋`cursor: crosshair`。

### 6.2 旋轉與縮放

1. 旋轉值只有四種：`0`、`90`、`180`、`270`。左轉 −90°、右轉 +90°，每次按鈕都要正規化：`θ = ((θ % 360) + 360) % 360`。
2. 儲存 `rotation_deg` 必須是 `0|90|180|270`（DB CHECK 約束）；**不得**把累加後的 −90 或 450 送後端。
3. 縮放 `z` 範圍 `0.7–1.45`、步進 `0.15`；只改 `scale()`，**不得**改容器寬高（避免版面跳動）。
4. 旋轉／縮放只改 `.preview-sheet` 的 inline `transform`；`.annotation-pin` 的 `left`／`top` 百分比**不得**跟著變。
5. `prefers-reduced-motion: reduce` 時 `transition: none`（直接跳轉，不得線性補間）。

### 6.3 座標換算（點擊 → `xPct`／`yPct`）

以 `.preview-sheet` 的 `getBoundingClientRect()` 中心為原點（與原型 `handleSheetClick` 同一套數學，必須抽成純函式 `lib/annotation-math.ts`）：

```
rect   = sheet.getBoundingClientRect()
cx     = rect.left + rect.width / 2
cy     = rect.top  + rect.height / 2
dx     = (clientX - cx) / z
dy     = (clientY - cy) / z
rad    = -θ * Math.PI / 180
localX = dx * cos(rad) - dy * sin(rad) + sheet.offsetWidth / 2
localY = dx * sin(rad) + dy * cos(rad) + sheet.offsetHeight / 2
xPct   = clamp(localX / sheet.offsetWidth  * 100, 5, 95)
yPct   = clamp(localY / sheet.offsetHeight * 100, 5, 95)
```

- 寫入值四捨五入為整數；契約允許 `0..100`，**夾制 5–95 是 UI 護欄**（避免標記被舞台邊緣裁切），不得因此改契約。
- 純函式必須有單元測試：`0/90/180/270` × `z ∈ {0.7, 1, 1.45}` × 四角與中心，斷言誤差 < 1%。

### 6.4 標記渲染與文字反向旋轉

1. 每個標記的 `left`／`top` 直接用儲存的 `xPct`／`yPct`（百分比字串），不得換算成 px。
2. 反向旋轉施加在**按鈕層**（`rotate(-θ)`），內層 `.pin-chip` 不再旋轉；旋轉 90°／270° 時標記文字仍水平可讀。
3. 標記文字 1–100 字（契約）；`truncate`＋`title`；移除鈕 `aria-label="移除標記 ①"`。
4. 標記模式開啟時，`.preview-sheet` 加 `outline: 2px dashed var(--accent-warn)`；**不得**用 `role="alert"`（標記模式不是錯誤）。

### 6.5 鍵盤與觸控替代路徑（必做）

1. 觸控：標記模式用 `pointerdown`，位移 < 10px 才視為點擊；不得同時混用 `click` 與拖曳。
2. 鍵盤：標記模式開啟時提供 `AppButton variant="outline"`「在紙張中央新增標記」；新增後可用方向鍵微調（每次 1%，`Shift`+方向鍵 5%），`aria-label` 宣告目前座標「水平 64%、垂直 38%」；`Delete`／`Backspace` 或「移除標記」按鈕刪除。
3. 不得要求滑鼠才能標記；不得用拖曳當唯一操作。

### 6.6 儲存與失敗處理

- 儲存：`PATCH /teacher/submission-versions/:versionId/markup`（`rotationDeg` + `annotations`）；儲存中按鈕 `aria-busy`；失敗時保留本機變更並顯示 `ErrorState` 風格訊息＋重試。
- 標記與旋轉在切換學生時必須先落地（未儲存時提示「尚有未儲存的標記」）。

### 6.7 驗收斷言（E2E 必查）

1. 旋轉 `0 → 90 → 180 → 270` 前後，同一 `.annotation-pin` 的 `left`／`top` 百分比字串**完全不變**。
2. `pin.closest('.preview-sheet') !== null`。
3. 以紙張局部座標反算，標記中心與原始點的誤差 < 1%（含縮放 `0.7` 與 `1.45`）。
4. 標記文字在 90°／270° 時仍水平（`rotate(-θ)` 生效）。
5. 標記按鈕 `getBoundingClientRect()` 寬高皆 >= 48px。
6. 學生端唯讀標記為 `<span>`，無 `button`／`tabindex`。
---

## 7. 響應式規格（1440 / 1180×820 / 390×844）

### 7.1 斷點策略

- 一律用 **viewport media query**（Tailwind v4 預設 `sm 640`／`md 768`／`lg 1024`／`xl 1280`），不用 container query。
- 表格與雙欄另需 `900px` 門檻：Tailwind 無此斷點，用任意變體 `min-[900px]:`／`max-[899px]:`（尺寸不是色碼，不觸紅線）。

### 7.2 三載具配置

| 載具 | 驗收尺寸 | 導覽 | 教師批改工作台 | 規準表格／成績冊 | 學生端 | 家長端 |
| --- | --- | --- | --- | --- | --- | --- |
| 桌機 | `1440×900` | 72px Icon Rail | 雙欄 `minmax(0,1.05fr) minmax(0,1fr)`、`gap-4`；預覽區可內部捲動（`max-h-[60dvh]`） | 表格 4 欄（規準）／完整表格（成績冊） | 單欄內容 `max-w-content`（1280px）置中 | 既有側邊欄＋單欄 |
| 平板橫向 | `1180×820` | 72px Icon Rail | **雙欄維持**（左覽右評），欄寬 `minmax(0,1fr)`；預覽區 `max-h-[56dvh]` | 規準表格 4 欄（文字 `break-words`）；成績冊表格可見，操作欄按鈕換行 | 單欄；上傳與證明卡片並排 2 欄 | 單欄 |
| 手機 | `390×844` | 底部 Tab Bar（66px＋safe-area） | **單欄堆疊**（預覽在上、評分在下）；預覽區不巢狀捲動（整頁捲動）；4 級按鈕 `2×2`；篩選膠囊兩列；底部固定動作列只放「儲存草稿並看下一位」與「退回訂正」 | 規準改「向度卡片」；成績冊改卡片清單（表格 `hidden`） | 單欄；上傳按鈕 `w-full` | 單欄 |

- 底部固定動作列（僅 `<900px`）：`sticky bottom-[var(--tabbar-height)]`＋`pb-[calc(env(safe-area-inset-bottom)+0.5rem)]`＋`bg-surface-elevated`＋上邊框；不得遮住 Tab Bar、不得遮住內容最後一列。
- 平板雙欄時，左右兩欄各自 `min-w-0`；右欄 4 級按鈕在 `1180` 仍為 4 欄（欄寬較窄，文字 `break-words`），`390` 才變 `2×2`。

### 7.3 零水平溢位規則（每頁必做）

1. 所有 flex／grid 子項加 `min-w-0`。
2. 文字容器 `break-words`；長字串（作業標題、檔名、班級名、評語、標記文字）用 `truncate` 或 `line-clamp-2/3`，並以 `title`／`aria-label` 提供完整文字。
3. 禁止固定寬度（`w-[360px]` 這類）；改用 `w-full max-w-*` 或 `minmax(0,1fr)`。
4. 圖示、色點、頭像、徽章、級別色點用 `shrink-0`。
5. 表格 `table-layout: fixed`＋`w-full`；儲存格與卡片內容 `min-w-0`。
6. 工具列、篩選膠囊、組員微調列、附件列一律 `flex-wrap`。
7. `.preview-stage` 只在 `lg:` 以上允許 `overflow: auto`；`<lg` 一律整頁捲動。
8. 標記膠囊 `max-w-[12rem]`＋`truncate`。
9. 驗收：`document.documentElement.scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`（390／1180／1440）；**不得**用 `overflow-x: hidden` 過關，也不得在 `html`／`body`／外殼容器加 `overflow: hidden`。

---

## 8. 無障礙（WCAG 2.1 AA）

1. **對比度**：全部沿用 §2.4 實算表；文字 >= 4.5:1、控制項邊框與焦點環 >= 3:1。已知不可用的組合（`--accent-lock`／`--accent-live` 配自己的淡底、`--border-subtle` 當控制項邊框）一律禁用。
2. **鍵盤**：每頁第一個 Tab 目標是「跳至主要內容」（`AppShell` 既有）；焦點順序依視覺順序；不得用 `tabindex > 0`；整張卡可點時用 `<button>`／`<a>`（不得 `<div onClick>`）。
3. **焦點可見**：焦點環一律 3px `outline-accent-primary`＋2px 偏移（`AppButton`／`focus-ring` 既有）；4 級按鈕、篩選膠囊、標記釘、組員 ±、縮放鈕都必須有可見焦點環。
4. **對話框**：用既有 `Modal`（`role="dialog"`＋`aria-modal`＋`aria-labelledby`、開啟時焦點移入、Tab 循環、`Esc` 關閉、關閉後焦點回到觸發鈕）。
5. **頁籤**：分區頁籤用 `role="tablist"`／`role="tab"`／`role="tabpanel"`＋`aria-selected`＋左右方向鍵。
6. **開關**：`role="switch"`＋`aria-checked`＋`aria-labelledby`；切換結果以 `aria-live="polite"` 宣告。
7. **4 級按鈕**：`role="group"`＋`aria-label="<向度名>"`＋每顆 `aria-pressed`；選中不得只靠顏色（另有 2px 框線與文字）。
8. **熱區**：所有互動元素 `getBoundingClientRect()` 寬高 >= 48px（含標記釘、組員 ±、縮放鈕、篩選膠囊、checkbox 標籤列）。
9. **色彩非唯一載體**：4 級＝色點／填色＋文字＋`aria-pressed`；狀態＝`StatusPill`（色點＋文字）；遲交／未交＝文字＋膠囊。
10. **即時宣告**：上傳與掃描狀態、退回、發布、篩選數字變化、Toast 用 `aria-live="polite"`；錯誤用 `role="alert"`。宣告只播報摘要，不整頁重播。
11. **減少動態**：`prefers-reduced-motion` 時停用旋轉／縮放補間與進場位移（走既有 `springTransition(true)`）。
12. **表單**：每個輸入框有 `<label>` 或 `aria-label`；錯誤訊息以 `aria-describedby` 關聯並設 `aria-invalid="true"`。
13. **表格**：`scope="col"`／`scope="row"`；未交生的分數欄 `aria-label="未繳交"`。
14. **語意與圖示**：`lang="zh-Hant"`（既有）；圖示一律 `aria-hidden`（`AppIcon`）；不得用 emoji 當圖示；預覽圖片 `alt` 需含學生姓名與內容描述（例：「王小明的手寫實驗紀錄照片」）。
15. **標記鍵盤替代**：§6.5 的「在紙張中央新增標記」＋方向鍵微調＋移除鈕，缺一不可。

---

## 9. 元件清單與檔名建議（給 `minimax-m3.1`，對應計畫 §5.2）

### 9.1 重用（不得另寫一套）

`RoleShell`、`Card`／`SectionHeader`／`PageTitleCard`／`Row`／`Tile`／`Stat`、`AppButton`、`Chip`／`RoleBadge`／`StatusPill`／`CountBadge`、`Modal`／`BottomSheet`、`EmptyState`／`Skeleton`／`ErrorState`、`ModuleGate`／`useModuleFlags`、`AppIcon`、`roleTheme`、`lib/module-flags.ts`、`lib/nav-items.ts`、`lib/status-labels.ts`、`apiClient`＋`getToken`、`@comclass/ui` 的 `useToast()`、既有篩選膠囊 class（`SchedulePageView`／`CourseModuleFlagsPanel`）。

### 9.2 新增頁面

| 檔案 | 路由 |
| --- | --- |
| `apps/web/src/pages/teacher/TeacherAssignmentsPage.tsx` | `/teacher/assignments` |
| `apps/web/src/pages/student/StudentAssignmentsPage.tsx` | `/student/assignments` |
| `apps/web/src/pages/student/StudentAssignmentDetailPage.tsx` | `/student/assignments/:distributionId` |

家長端不新增頁面，於 `apps/web/src/pages/parent/ParentReportsPage.tsx` 內掛 `ParentAssignmentProgressPanel`。

### 9.3 新增元件（`apps/web/src/components/assignments/`）

**教師端**：`AssignmentListView.tsx`、`CreateAssignmentDrawer.tsx`、`RubricEditorTable.tsx`、`GradingFilterBar.tsx`、`ZeroPendingCard.tsx`、`StudentSwitchBar.tsx`、`GradingWorkbench.tsx`、`SubmissionPreviewCanvas.tsx`、`AnnotationPin.tsx`、`RubricLevelButtons.tsx`、`GroupScoreAdjuster.tsx`、`AiPregradePanel.tsx`、`ReturnForCorrectionDialog.tsx`、`PublishGradesDialog.tsx`、`MissingReminderPanel.tsx`、`CourseGradebookPanel.tsx`、`GradeOverrideDialog.tsx`、`GradeChangeLog.tsx`、`PeerReviewGovernancePanel.tsx`

**學生端**：`StudentAssignmentCard.tsx`、`StudentAssignmentDetail.tsx`、`StudentSubmissionUploader.tsx`、`SubmissionReceiptCard.tsx`、`StudentPeerReviewPanel.tsx`、`StudentFeedbackPanel.tsx`、`AddToPortfolioButton.tsx`

**家長端**：`ParentAssignmentProgressPanel.tsx`

### 9.4 新增 lib

| 檔案 | 內容 |
| --- | --- |
| `apps/web/src/lib/assignment-labels.ts` | 4 級標籤（優良／精熟／基礎／待加強）＋級別 key 對照、狀態標籤、評語片語、角色用語切換（教師「評分規準」／學生與家長「評分標準」）、禁用字眼清單（供測試斷言）。單一真相，不得各處硬寫。 |
| `apps/web/src/lib/annotation-math.ts` | §6.3 座標換算純函式（`pointerToSheetPercent`）＋`normalizeRotation`＋`clampPercent`，附單元測試。 |

### 9.5 掛載點

- `apps/web/src/lib/nav-items.ts`：`spaceChips` 教師 space 新增 `{ label: '作業與評量', href: '/teacher/assignments' }`；學生 space 新增 `{ label: '我的作業', href: '/student/assignments' }`；`spaceForPath` 補明確判斷。
- `apps/web/src/App.tsx`：三條路由（沿用既有 lazy／`RoleShell` 包法）。
- `apps/web/src/pages/parent/ParentReportsPage.tsx`：新增作業進度區塊。
- `packages/design-tokens/src/tokens.css` ＋ `apps/web/src/styles/app.css`：§2.1／§2.2 token。

### 9.6 建議實作順序

1. tokens（§2.1／§2.2）→ `lib/assignment-labels.ts` → `lib/annotation-math.ts`（含測試）。
2. 共用元件：`AnnotationPin`、`RubricLevelButtons`、`RubricEditorTable`。
3. 教師端：列表 → 表單 → 篩選列 → 工作台 → 成績冊 → 互評監控。
4. 學生端：列表 → 詳情 → 上傳輪詢 → 證明 → 互評 → 回饋 → 歷程草稿。
5. 家長端區塊。
6. RTL 測試（>= 15 cases，計畫 Task 8）＋ 三載具零溢位截圖檢查。

---

## 10. 驗收 checklist

### 10.1 視覺與響應式

- [ ] `390×844`、`1180×820`、`1440×900` 三載具 `scrollWidth <= clientWidth`，且未使用 `overflow-x: hidden`。
- [ ] `1180×820` 批改工作台維持雙欄（左覽右評）；`390×844` 單欄堆疊。
- [ ] 4 級按鈕：`1180` 以上 4 欄、`390` 為 `2×2`；順序固定為優良→精熟→基礎→待加強。
- [ ] 規準表格與成績冊在 `<900px` 改卡片，表格不水平捲動。

### 10.2 色彩與對比

- [ ] 4 級一律用 `--level-*` token；TSX 與 CSS 無硬編碼色碼（ESLint `comclass/no-hardcoded-color` 零違規）。
- [ ] 未使用 `--tag-*` 表示級別／AI／狀態；未使用 `--role-*` 表示非角色語意。
- [ ] 淡底上的文字一律 `--text-primary`＋色點；未使用 `--accent-lock`／`--accent-live` 當淡底文字色。
- [ ] 無 `linear` 緩動（ESLint `comclass/no-linear-easing` 零違規；CSS 人工確認用 `--ease-spring`）。

### 10.3 互動與熱區

- [ ] 所有互動元素 `getBoundingClientRect()` >= 48px（含標記釘、組員 ±、縮放鈕、篩選膠囊）。
- [ ] 旋轉只產生 `0/90/180/270`；`rotation_deg` 送出值符合 CHECK 約束。
- [ ] 旋轉／縮放前後 `.annotation-pin` 的 `left`／`top` 百分比不變；標記在 `.preview-sheet` 內；文字反向旋轉。
- [ ] 標記有鍵盤替代路徑（新增、微調、移除）。
- [ ] 「待批改」歸零時顯示引導卡，且引導卡按鈕與篩選列的發布按鈕同一個 handler。

### 10.4 角色與隱私

- [ ] 學生端與家長端 DOM 無 `ai_pregrade_draft`、未發布分數／評語、他人姓名／學號、教師端控制項、班級排名、下載 URL、雜湊值。
- [ ] 互評只見 `作品 #A1`；`< 5` 人時學生端不顯示單一分數。
- [ ] 家長端僅在 `parent_digest` 開啟且親子綁定 `approved` 時渲染。
- [ ] 旗標關閉時對應功能不渲染（`peer_review`／`ai_tutor`／`portfolio_draft`／`parent_digest`）。

### 10.5 文案

- [ ] 前端可見字串無 `Rubric`／`ClamAV`／`M8A`／`M8.5`／`peer_review`／`不可否認`／`稽核`／`雜湊`／`SHA-256` 等字眼。
- [ ] 教師端一律「評分規準」；學生與家長端一律「評分標準」。
- [ ] `＋ 指派新作業`、`檔案已安全上傳 ✓`、`繳交證明（已收件）`、`退回訂正`、`加入學習歷程草稿` 五個字串逐字一致。
- [ ] 無 emoji 當圖示；無簡體字。

---

## 11. 待確認事項（給 `t6`／業主）

1. `--level-proficient`（`#0f766e`）與 `--role-teacher`、`--accent-primary`（焦點環）同值、語意不同。是否接受？若要區分，必須新增色相，與 R1 §1.5.2「不得新增 SSOT 以外的色相」衝突，需業主裁決。
2. AI 初評參考框採中性色（不新增色相）。若業主要 AI 專屬色，需新增語意 token `--accent-ai`／`--accent-ai-soft`，不得直接用 `--tag-violet-*`。
3. 家長端是否顯示分數？本規格的預設是「`showScoreToStudents` 為真才顯示分數，否則只顯示等第」。
4. 標記夾制 5–95（UI 護欄）與契約 `0..100` 並存；是否需要把夾制下放後端？
5. 排除互評是否強制填「排除原因」？契約 `excluded_reason` 可空，本規格定為選填。
6. 催繳 10 分鐘冷卻是否要在按鈕上顯示倒數？本規格只要求 `disabled`＋`aria-describedby` 說明剩餘時間。
7. 互評建議字數：契約 `min(5)`，原型寫「至少 10 字」；本規格以契約為準，若要提高門檻需同步改契約。

---

## 附錄 A：可見文案與 `aria-label` 對照（實作直接取用）

| 位置 | 文案 |
| --- | --- |
| 教師頁標題 | 作業與評量 |
| 新增作業 CTA | `＋ 指派新作業` |
| 表單標題 | 指派新作業 |
| 進階設定切換 | 進階設定 |
| AI 草擬 | AI 依 108 課綱幫我草擬任務與評分規準 |
| AI 降級 | 目前未啟用 AI 模型，請直接編輯下方標準模板 |
| 篩選膠囊 | 全部（N）／待批改（N）／已批改（N）／已退回（N）／缺交（N） |
| 發布狀態 | 草稿未曝光（N 份待發布）／已統一發布至學生與家長端 ✓ |
| 發布按鈕 | 統一發布已批改成績（N 份） |
| 歸零引導卡 | 本次作業已全數批改完成／所有待批改作業皆已處理完畢，可點擊下方按鈕統一發布，讓學生與家長同步收到回饋。 |
| 切換列 | ← 上一位／下一位 →／`aria-label="選擇批改學生"` |
| 預覽工具列 | 手寫拍照／報告內文／左轉 90°／右轉 90°／簡易標記／標記中 |
| 工具列 aria-label | 作業預覽檢視工具／向左旋轉 90 度／向右旋轉 90 度／縮小預覽／放大預覽 |
| 標記提示 | 點擊紙張可將標記釘在相對位置；旋轉或縮放都不會跑位。 |
| 鍵盤標記 | 在紙張中央新增標記／移除標記 ① |
| 歷史紀錄 | 繳交歷史紀錄（共 N 版・唯讀封存）／批改版／舊版僅查閱 |
| 分組 | 分組套用：第 N 組（成員）／批改分數套用全組／`aria-label="減少 1 分"`／`aria-label="增加 1 分"` |
| AI 初評 | AI 初評與評語協作／僅供老師參考，確認後才計分／AI 依規準產出初評草稿／AI 建議等第／採用建議 |
| 退回 | 退回訂正／訂正說明／退回後會移到「已退回」；學生重交並完成安全檢查後才會回到「待批改」。舊版紀錄會自動保留。 |
| 催繳 | 未繳交名單（缺交 N 人）／一鍵發送催繳提醒（N 人）／已發送催繳提醒 ✓／已於 MM/DD HH:mm 催繳 |
| 成績冊 | 平時成績冊與校務系統匯出（全班 N 人完整名單）／匯出校務系統試算表／未交／修改分數／修改原因／成績修改紀錄 |
| 互評監控 | 雙盲同儕互評監控｜<作業標題>／系統偵測之異常互評警示（N 筆）／排除此筆不計參考／已排除（點此恢復）／有效作品少於 5 份：學生端只顯示匿名質性建議，不顯示單一分數 |
| 學生端狀態 | 你的任務：已繳交 v3 ✓／尚未繳交／老師請你訂正／遲交／教師進度：批改中（發布後會通知）／老師已發布回饋 |
| 學生端上傳 | 選擇檔案重新繳交／上傳中…／安全檢查中…／檔案已安全上傳 ✓／確認繳交新版／文件或圖片不可超過 25MB／檔案處理失敗，請重新上傳／未通過安全檢查，已隔離 |
| 繳交證明 | 繳交證明（已收件）／目前批改依據：<檔名>・已於 MM/DD HH:mm 確認檔案已安全上傳 ✓／預覽老師看到的畫面 |
| 學生端互評 | 雙盲同儕互評｜作品 #A4／跨組匿名保護中／亮點 1／亮點 2／1 個具體建議／請寫出具體建議（至少 5 字）／送出互評回饋／你已完成作品 #A4 的互評回饋 ✓ |
| 發布後回饋 | 老師給你的具體回饋（優先顯示） |
| 歷程草稿 | 加入學習歷程草稿／已加入學習歷程草稿 ✓ |
| 家長端 | 孩子作業與評量進度／僅顯示老師已統一發布的評語與評分標準達成摘要；不顯示未發布草稿分數、同儕互評明細與其他同學資料。／已核准親子綁定 ✓／已收件 ✓／已發布回饋／尚未繳交 |

---

## 附錄 B：原型數值 → 實作 token 對照

| 原型 | 實作 |
| --- | --- |
| `.preview-stage` `min-height: 280px`、`background: #e9eff4` | `min-h-[280px]`、`bg-surface-panel` |
| `.preview-sheet` `max-width: 420px`、`border-radius: 12px` | `max-w-[420px]`、`rounded-tile`（18px；原型 12px 改用既有 token） |
| `.preview-sheet` `transition: transform 0.28s var(--ease-spring)` | 沿用（`--ease-spring`） |
| `.annotation-pin` `min-height: 32px`、`padding: 2px 10px` | 按鈕 `min-h-12 min-w-12`；內層 `.pin-chip` `min-h-8 px-2.5` |
| `.level-btn` `min-height: 48px`、`border-radius: 12px` | `min-h-12`、`rounded-control`（14px） |
| `.level-desc` `border-left: 3px solid var(--role-teacher)` | `border-l-4`＋該級 `--level-*` |
| `.criteria-levels` 4 欄、`gap: 6px` | `grid-cols-4 gap-1.5`；`<900px` 改 `grid-cols-2` |
| `.assign-card` `border-radius: 18px` | `rounded-tile` |
| `.phrase-chip` `min-height: 48px` | `min-h-12`（沿用） |
| `.grade-table` `padding: 10px 12px` | `p-2.5`／`px-3`（依既有表格樣式） |
| `.toast` 自刻 | `@comclass/ui` `useToast()` |
| `zoom` 0.7–1.45、步進 0.15 | 沿用 |
| `rotation` 累加 | 正規化 `0/90/180/270`（§6.2） |
