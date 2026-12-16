# 班聯網（ComClass）M8.5-B 自主學習計畫、個人錯題本與自我評測視覺設計規格（2026-12-16）

> **文件定位**：M8.5-B（108 課綱自主學習計畫追蹤、教師指導雷達、個人錯題本、單元自我評測與匿名概念熱點、家長正向摘要）四組畫面的版面、資訊層級、狀態、互動、響應式與無障礙規格。實作由 `minimax-m3.1` 依本規格與已核可原型進行（對應計畫 §5 Task 8）。
> **權威順序（衝突時由上而下）**：
> 1. [2026-12-15-ui-ux-ssot.md](./2026-12-15-ui-ux-ssot.md)（全站淺色、角色識別、權限裁切＝唯一權威）
> 2. [2026-12-16-comclass-m85b-learning-blocks.md](../superpowers/plans/2026-12-16-comclass-m85b-learning-blocks.md)（定案計畫：資料模型、API、Worker、驗收閘門）
> 3. **本文件**（四組畫面的視覺與互動細節）
> 4. [m85b-learning-blocks-ux-prototype.html](./m85b-learning-blocks-ux-prototype.html)（已核可互動原型；本規格與原型衝突處以本規格為準，差異逐條列於 §1.3）
> 5. [2026-12-16-m85a-lms-visual-spec.md](./2026-12-16-m85a-lms-visual-spec.md)（同期的作業與評量規格；共用元件、膠囊、輪詢、狀態文案一律沿用）、[2026-12-16-m78r3-m82-visual-spec.md](./2026-12-16-m78r3-m82-visual-spec.md)、[2026-12-15-r1-visual-spec.md](./2026-12-15-r1-visual-spec.md)、[2026-12-15-r2-visual-spec.md](./2026-12-15-r2-visual-spec.md)（既有 token、外殼、共用元件）
> 6. [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)（使用者可見文案）
> **後端契約依據**：`packages/contracts/src/learning-blocks.ts`（`t6` 施工中；本規格只引用欄位名稱與端點，不複製契約內容）。**契約與本規格衝突時以契約為準**，並回報本規格待修。
> **分支**：不切分支、不合併、不部署；本檔以外不動任何檔案｜**日期**：2026-12-16｜**撰寫**：`minimax-m4`

---

## 0. 硬規則（實作者先讀這十六條）

1. **全站淺色日間模式**：四組畫面只用 `--surface-canvas`／`--surface-elevated`／`--surface-panel` 等淺色語意 token；**不得**掛載 `data-theme`。全站唯一深色是線上教室 `[data-theme='online']`，本規格不涉及。
2. **色碼只存在 `packages/design-tokens/src/tokens.css`**：元件與頁面只用 Tailwind token 工具類。ESLint `comclass/no-hardcoded-color` 必須零違規（該規則只掃 `apps/**/*.{ts,tsx}` 與 `packages/ui/**/*.{ts,tsx}`；**CSS 檔內的色碼不會被掃到，需人工審查**，`app.css` 只允許 `var()` 轉接）。本規格**不新增任何 token 與色相**（§2.1）。
3. **禁 linear 緩動**：Framer Motion 一律 `SPRING_DEFAULT`（`{ type: 'spring', stiffness: 120, damping: 20 }`）與既有 `springTransition(reducedMotion)`；CSS 過渡用 `--ease-spring` 或 Tailwind 內建非線性曲線。ESLint `comclass/no-linear-easing` 零違規（CSS 需人工審查）。**不得**出現 `linear`、`ease-linear`、`transition-linear`、`transition-all`。
4. **熱區 >= 48px**：所有可互動元素（按鈕、篩選膠囊、狀態晶片、錯因晶片、旋轉鈕、radio 標籤列、週次選單、時數輸入、移除鈕）`getBoundingClientRect()` 寬高皆 >= 48px。
5. **角色裁切是不渲染**：學生與家長的 DOM 裡**不得存在**教師控制項（核准、點撥片語、解除卡關、建立自我評測、查看匿名熱點），也不得出現「已隱藏…」「你沒有權限」之類的提示文字。
6. **模組開關**：`selfDirectedPlan`／`selfAssessmentErrorlog`／`aiTutor`／`portfolioDraft`／`parentDigest` 關閉時對應功能不渲染（沿用 `ModuleGate`：旗標關閉＝子層不存在，不是 `hidden`、不是 `disabled`）。API 取不到旗標時用內建預設，**不得預設全開**。
7. **零水平溢位**：`390×844`、`1180×820`、`1440×900` 皆須 `documentElement.scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`；**不得**用 `overflow-x: hidden`（或任何 `overflow: hidden`）掩蓋溢位（§8.3）。
8. **用語與圖示**：使用者可見字串一律查 [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)；**不得**出現 §1.4 的禁用字眼、簡體字、里程碑代號；**不得用 emoji 當圖示**（原型的 📷✨⚡🖨️↻✓ 只是示意），一律 `lucide-react` 經 `AppIcon`（`aria-hidden`）搭配文字。
9. **色彩不是唯一訊息載體**：狀態一律 `StatusPill`（淡底＋`--text-primary`＋8px 色點＋文字）；選中態一律另有框線色與 `aria-pressed`（§2.3）。
10. **隱私**：單題錯題與個人自我評測結果只給本人；教師只看作答人數 >= 5 人的班級匿名概念熱點；家長只看 §7 的四個正向數字。介面**不得**顯示雜湊值、ISO 時間字串、下載 URL、稽核字眼。
11. **字級只用 token**：最小 12px（`--text-meta`）；按鈕與輸入框固定 16px（`--text-title`）；**禁止** `text-[13px]` 這類任意值。本規格不新增字級。
12. **每畫面最多一個 `primary` `AppButton`**，`primary` 必須帶 `role`（學生頁 `role="student"`、教師頁 `role="teacher"`、家長頁不設 primary）。
13. **不得實作沒有後端契約的按鈕**：契約沒有對應端點時，該按鈕**不渲染**（不是 `disabled`）。已知缺口見 §12。
14. **數字一律來自 API**（時數、週次、題數、作答人數、錯誤率、檔案大小、已克服次數、各膠囊計數），**不得**前端自算或寫死。
15. **不得宣稱未實作的功能**：後端沒有做的處理，畫面不得宣稱（例：原型寫「已自動去陰影」，後端沒有去陰影處理 → 不得顯示，§1.3 第 1 項）。
16. **不得順手改其他頁面**：實作範圍限本規格描述的頁面與元件（§10）。既有頁面若需同步調整，必須一次改兩處並在 PR 說明列出差異。

---

## 1. 範圍、權威順序與與原型的偏離

### 1.1 範圍

| 角色 | 路由 | 內容 |
| --- | --- | --- |
| 學生 | `/student/self-directed` | 18 週計畫主卡、時數進度、4 階段里程碑、期中微調歷史、每週 30 秒微紀錄、成果報告預覽與下載、3 分鐘起步範本與 AI 拆解 |
| 學生 | `/student/error-notebook` | 科目／單元／錯因篩選、今日回顧建議、10 秒拍題收錄、題目卡（預設遮蔽詳解）、逐步提示助教、變式練習、紙本複習卷匯出；**同頁第二個分區**為「單元自我評測」 |
| 教師 | `/teacher/self-directed` | 指導雷達 4 顆篩選膠囊、學生名單、學生詳情、一鍵點撥片語、核准與回饋 |
| 教師 | `/teacher/courses`（既有頁面新增區塊） | 概念自我評測建立與查看、班級匿名概念熱點 |
| 家長 | `/parent/reports`（既有頁面新增區塊） | 孩子自主學習與複習進度摘要（累計時數／目標、本週有無紀錄、本週複習題數、已克服題數） |

不在範圍：後端、DB、Worker、部署、測試以外的檔案；M8.5-A 的作業與評量畫面（除非 §10.5 掛載點明列）。

### 1.2 與既有規格的關係

- **沿用不改**：外殼（`RoleShell`／`AppShell`／`TopBar`／`IconRail`／`TabBar`／`SpaceChips`）、`Card`／`SectionHeader`／`PageTitleCard`／`Row`／`Tile`／`Stat`、`AppButton`、`Chip`／`RoleBadge`／`StatusPill`／`CountBadge`、`Modal`／`BottomSheet`、`EmptyState`／`Skeleton`／`ErrorState`、`ModuleGate`／`useModuleFlags`、`AppIcon`、`roleTheme`、`lib/module-flags.ts`、`lib/nav-items.ts`、`lib/status-labels.ts`、`lib/annotation-math.ts`（旋轉正規化）、`lib/assignment-labels.ts`（日期與檔案大小格式）、`apiClient`＋`getToken`、`@comclass/ui` 的 `useToast()`、既有篩選膠囊 class（`SchedulePageView`／`CourseModuleFlagsPanel`）。
- **本規格新增**：`components/learning-blocks/` 元件群、`lib/learning-blocks-labels.ts`、`lib/use-export-polling.ts`（§10.3、§10.4）。
- **不重複定義**：token 值、對比度、外殼斷點、共用元件 props 一律引用 R1／R2／M7.8 R3／M8.5-A 規格；本規格只補「四組畫面的差異」。

### 1.3 與原型的偏離清單（實作必讀）

| # | 原型做法 | 本規格 | 原因 |
| --- | --- | --- | --- |
| 1 | 拍題收錄顯示「已自動去陰影並安全上傳 ✓」 | 只顯示「檔案已安全上傳 ✓」 | 計畫 §3.2 的照片處理只有安全檢查、照片資訊處理與內容雜湊，**沒有去陰影**；不得宣稱未實作的功能（硬規則 15） |
| 2 | 錯因晶片用琥珀色（`--accent-lock`） | 顯示用 `StatusPill tone="neutral"`；收錄時的選取晶片用學生角色色 | 錯因不是好壞，也不是需要處理的狀態；琥珀色保留給「待處理／需注意」 |
| 3 | 「卡關求助」用紅色（warn） | 用 `lock`（琥珀）＋文字＋圖示 | 卡關是求助訊號，不是錯誤；紅色會讓學生不敢按。`warn` 只留給真的失敗（檔案處理失敗、隔離、載入失敗、匯出失敗） |
| 4 | 里程碑「進行中」用 `--role-student` 填色 | `neutral` 膠囊＋本階段迷你進度條 | 角色色不得表示非角色語意；改用非顏色線索（迷你進度條＋文字）區分「進行中」與「待進行」 |
| 5 | 「已克服 1 / 2 次」寫死分母 2 | 「已克服 N 次」，N 來自 API | 契約沒有「目標次數」欄位；不得寫死分母（§12 待確認 4） |
| 6 | 科目與單元合成一顆膠囊（`數學｜多項式與三角比`） | 科目膠囊＋單元選單兩層 | 3 科 × 多單元會讓膠囊列在 390px 擠成多行；兩層也對應契約的 `subject` 與 `unitName` 篩選 |
| 7 | 時數輸入 `min=0.5`、`max=6` | `min=0.5`、`max=12`、`step=0.5` | 契約 `hours_spent` 上限為 12；UI 不得比契約更嚴 |
| 8 | 週次選單寫死第 12–14 週 | 依計畫週數由 API 產生（第 1–N 週，預設 18，上限 36），預設選目前週次 | 契約 `week_no` 允許 1–36；不得寫死 |
| 9 | 「最近週誌紀錄」「週誌照片」 | 統一寫「每週紀錄」 | 一個概念一個詞（glossary §0.3） |
| 10 | 「自動拆解 4 階段・免空白焦慮」 | 「4 階段進度・可隨時微調」 | 去掉行銷口吻，改成說明可做什麼 |
| 11 | 頂部四個分頁（自主學習計畫／教師指導雷達／我的錯題本／自我評測與家長摘要） | **不實作**；維持 R1 四空間導覽，新頁面掛在既有空間晶片（§10.5）；自我評測是 `/student/error-notebook` 內的分區頁籤 | 避免導覽結構分歧；原型的分頁是跨角色切換，真實產品不會有 |
| 12 | 頂部品牌列（「班聯網 ComClass｜…」＋高二乙班） | **不實作**（`RoleShell` 既有 Top Bar） | 原型專用 |
| 13 | 自刻右下角 Toast | `@comclass/ui` 的 `useToast()` | 既有元件 |
| 14 | `.photo-box` 虛線框＋`.sheet-mock` 假考卷示意 | 上傳按鈕＋掃描狀態；**通過安全檢查後**才顯示真實照片 | 假考卷會讓人誤以為已有資料；未通過檢查前不得顯示任何內容 |
| 15 | 旋轉角度直接累加（可變 450） | 正規化為 `0/90/180/270`，重用 `lib/annotation-math.ts` 的 `normalizeRotation`／`rotateRight` | 契約 `rotation_deg` 只接受四個值；不得另寫一套 |
| 16 | 📷 ✨ ⚡ 🖨️ ↻ 當圖示 | 一律 `lucide-react`＋`AppIcon`＋文字 | 跨平台不一致、無法套 token 色 |
| 17 | 「確認進度並解除卡關警示」按鈕 | 契約沒有對應端點時**不渲染**（§12 待確認 1） | 硬規則 13：不得實作沒有後端契約的按鈕 |
| 18 | 4 顆點撥片語點擊一律直接送出（含「方向可行，核准執行」會改狀態） | 一般片語立即送出；「方向可行，核准執行」先開核准確認彈窗（§4.6） | 核准是狀態變更，需確認；其餘片語省時是核心價值 |
| 19 | 「建議今日回顧 3 題」用綠色（live） | `neutral` 膠囊＋`AppIcon CalendarClock`，可點擊切換「只顯示今日建議回顧」 | 建議不是成就；計畫 §0.2 第 7 點要求演算法退居輔助 |
| 20 | 自我評測每題預設勾選第 2 個選項 | 不預選 | 預設勾選會送出非本人作答，污染自測紀錄與匿名熱點 |
| 21 | 「已練習人數：24 人（達匿名門檻 ✓）」寫死 | 來自 API；未達門檻時**整塊分布不渲染**，只顯示門檻說明 | 契約 `privacyThresholdMet: false` 時 `stats` 為空陣列；不得顯示 0% 或空圖表 |
| 22 | 家長摘要「本週已完成紀錄 ✓」 | 「本週已有紀錄」／「本週尚未紀錄」（中性，不帶責備） | 家長端只呈現正向進度；`warn` 不進家長端 |
| 23 | 「檔案大小 1.8 MB（符合上傳 4 MB 限制 ✓）」寫死 | 來自 API 的檔案大小與 4 MB 檢核結果 | 硬規則 14 |
| 24 | 成果報告預覽用三段文字摘要 | 沿用摘要式預覽，**不嵌入 PDF 檢視器** | 瀏覽器內建 PDF 檢視器在 390px 會產生水平捲動；平板與離線也不穩 |
| 25 | AI 拆解產出直接覆寫 4 階段預覽 | 產出為**可編輯草稿**，要由學生按「送出計畫書給老師審核」才送出 | AI 產出不得自動送出；降級時同一份草稿仍可編輯 |
| 26 | 週次選單可任選（隱含可補寫多週） | 允許補寫單週，但**不得**提供批次補寫入口 | 計畫 §0.2 第 2 點的設計意圖是「隨手記不補寫」 |
| 27 | 「＋ 新增計畫書（3 分鐘範本）」放在主卡 | 放在頁面標題卡與空狀態；主卡只留「申請微調計畫」與「彙整成果報告」 | 維持每畫面最多一個 primary（硬規則 12） |
| 28 | 學生端「卡關求助老師」文案 | 「卡關求助」 | 與狀態列、教師端膠囊同一個詞；按鈕不需寫出對象 |

### 1.4 禁用工程字眼與用語對照（紅線，驗收必查）

**使用者可見字串一律禁止**（含按鈕、標題、提示、錯誤訊息、Toast、`aria-label`、`alt`、`title`）：

`self_directed_plan`、`self_assessment_errorlog`、`ClamAV`、`EXIF`、`RLS`、`Socratic`、`Spaced Repetition`、`M8.5`、`M8A`、`Rubric`、`RAG`、`SHA-256`、`不可否認`、`peer_review`、簡體字、里程碑代號、模型名稱。

**本規格追加的等義詞（同樣禁止）**：`errorlog`、`error_notebook`、`ai_tutor`、`module_flags`、`scan_status`、`rotation_deg`、`mastered_count`、`next_review_at`、`within_4mb_limit`、`privacyThresholdMet`、`concept_tag`、`snapshot_before`、`snapshot_after`、`milestones`、`worker`、`queue`、`token`、`API`、`DB`、`稽核`、`雜湊`、`掃毒`、`病毒掃描`、`蘇格拉底`、`間隔複習`、`間隔重複`、`遺忘曲線`、`複習演算法`、`去陰影`、`自動去陰影`、`列級安全`、`租戶隔離`。

> 本文件本身會出現上列禁用字眼（僅出現在本節清單與 §11.5 驗收條文）。驗收的自動檢查只掃 `apps/web` 與 `packages/ui` 的使用者可見字串，不得把本文件算入違規。

| 概念 | 學生端用語 | 教師端用語 | 家長端用語 |
| --- | --- | --- | --- |
| 自主學習計畫 | 自主學習計畫 | 自主學習指導 | 自主學習進度 |
| 計畫書 | 計畫書 | 計畫書 | — |
| 4 階段 | 4 階段進度 | — | — |
| 每週微紀錄 | 每週 30 秒微紀錄（隨手記・不補寫） | — | — |
| 每週紀錄（週誌） | 每週紀錄 | 每週紀錄 | — |
| 期中微調 | 申請期中計畫微調／期中計畫微調紀錄 | — | — |
| 狀態 | 進行順利／卡關求助／微調方向 | 進行順利／卡關求助／微調方向 | — |
| 計畫狀態 | 草稿（尚未送出）／待指導老師審核／執行中（指導老師已核准）／已完成／已封存 | 待審核計畫書／執行中 | — |
| 核准 | — | 核准計畫書 | — |
| 點撥 | — | 一鍵點撥片語 | — |
| 成果報告 | 學習歷程多元表現報告 | — | — |
| 匯出動作 | 彙整成果報告／下載成果報告（PDF） | — | — |
| 4 MB 檢核 | 檔案大小 1.8 MB（符合上傳 4 MB 限制 ✓）／檔案大小 5.2 MB（超過 4 MB 上限） | — | — |
| 照片安全 | 上傳中…／安全檢查中…／檔案已安全上傳 ✓／檔案處理失敗，請重新上傳／未通過安全檢查，已隔離 | 同左 | — |
| 錯題本 | 我的錯題本 | — | — |
| 錯因 | 錯因（觀念模糊／計算粗心／題意誤解／公式忘記／時間不夠） | — | — |
| 拍題收錄 | 10 秒拍題收錄（零手打公式） | — | — |
| 遮蔽詳解 | 為避免只看解答產生「以為學會」的錯覺，預設先遮蔽詳解。 | — | — |
| 核對解法 | 我已自己重算，核對解法 | — | — |
| 已克服 | 已克服 N 次／這次自己寫對了（已克服 +1）／還需要再練一次 | — | 已克服 N 題 |
| 逐步提示 | 逐步提示助教／給我下一步提示（第 N / 3 階） | — | — |
| 變式練習 | 換數字再練一題／同概念變式練習題 | — | — |
| 紙本複習卷 | 紙本段考複習卷（題目與詳解自動分頁） | — | — |
| 自我評測 | 單元自我評測／個人練習・不計入正式成績 | 概念自我評測 | — |
| 匿名熱點 | — | 班級匿名概念熱點 | — |
| 匿名門檻 | — | 作答人數未滿 5 人：暫不顯示班級概念分布 | — |
| 家長摘要 | — | — | 孩子自主學習與複習進度 |
| 今日建議 | 建議今日回顧 N 題 | — | — |

> **用字統一**：本文件與實作一律寫「台灣」（與 `docs/ux-glossary-zh-tw.md` 一致），不得混用「臺灣」。時間一律台灣格式 `MM/DD HH:mm`，不得顯示 ISO 字串。

---

## 2. Design Tokens：語意色、對比度與動效

### 2.1 不新增 token（定案）

本規格**不新增任何 token、不新增任何色相**。四組畫面全部沿用 `packages/design-tokens/src/tokens.css` 既有的角色色、語意色、圓角、字級、陰影與緩動。理由：M8.5-B 沒有需要新語意的視覺元素；硬編碼與新增色相都會踩紅線 2。

語意對照（實作直接照這張表挑 token，不得自行挑色）：

| 畫面元素 | token | Tailwind 工具類 |
| --- | --- | --- |
| 頁面底 | `--surface-canvas` | `bg-surface-canvas` |
| 卡片底 | `--surface-elevated` | `bg-surface-elevated` |
| 區塊底（里程碑、提示步驟、變式題、遮蔽詳解） | `--surface-panel` | `bg-surface-panel` |
| 分隔線、卡片框線 | `--border-subtle` | `border-border-subtle` |
| 控制項框線（按鈕、輸入框、膠囊） | `--border-control` | `border-border-control` |
| 主文字 | `--text-primary` | `text-text-primary` |
| 次文字 | `--text-secondary` | `text-text-secondary` |
| 學生角色（主卡左邊框、primary、進度條、選中膠囊） | `--role-student` | `border-role-student`／`bg-role-student` |
| 教師角色（頁首左邊框、primary、選中膠囊） | `--role-teacher` | `border-role-teacher`／`bg-role-teacher` |
| 家長角色（頁首左邊框） | `--role-parent` | `border-role-parent` |
| 順利／完成／通過 | `--accent-live`（`StatusPill tone="live"`） | `bg-accent-live-soft`＋色點 |
| 待處理／需注意（待審核、卡關、兩週未紀錄、超過 4 MB、未達匿名門檻） | `--accent-lock`（`StatusPill tone="lock"`） | `bg-accent-lock-soft`＋色點 |
| 真的失敗（檔案處理失敗、隔離、載入失敗、匯出失敗） | `--accent-warn`（`StatusPill tone="warn"`） | `bg-accent-warn-soft`＋色點 |
| 中性（錯因、題目分類、建議、預設值） | `--surface-panel`（`StatusPill tone="neutral"`） | `bg-surface-panel`＋色點 |
| 焦點環 | `--accent-primary` | `focus-visible:outline-accent-primary` |
| 圓角 | `--radius-card`／`--radius-tile`／`--radius-control` | `rounded-card`／`rounded-tile`／`rounded-control` |
| 緩動 | `--ease-spring` | CSS `transition: … var(--ease-spring)` |

**不得**使用 `--tag-*`（個人 6 色票）表示狀態、錯因、角色或 AI；**不得**用 `--role-*` 表示非角色語意（階段狀態、錯因、卡關）。

### 2.2 Tailwind 橋接

`apps/web/src/styles/app.css` 的 `@theme inline` **不需新增任何一行**（本規格不新增 token）。本規格用到的工具類全部已存在：`bg-surface-*`、`text-text-*`、`border-border-*`、`bg-role-*`／`text-role-*-strong`／`border-role-*`、`bg-accent-*-soft`、`rounded-card`／`rounded-tile`／`rounded-control`、`shadow-card`、`text-h1`／`text-h2`／`text-title`／`text-body`／`text-meta`／`text-num`。

### 2.3 狀態與選中規則

1. **狀態一律 `StatusPill`**：淡底＋`--text-primary`＋8px 色點＋文字（既有元件，已符合「色彩不是唯一線索」）。淡底上的文字**不得**用同色相的 accent 當文字色（§2.4）。
2. **每週紀錄狀態 → tone**（單一對照表放 `lib/learning-blocks-labels.ts`）：

| 值 | 文字 | tone |
| --- | --- | --- |
| `smooth` | 進行順利 | `live` |
| `stuck` | 卡關求助 | `lock` |
| `adjust` | 微調方向 | `neutral` |

3. **計畫狀態 → tone**：`draft` 中性「草稿（尚未送出）」／`pending_approval` lock「待指導老師審核」／`active` live「執行中（指導老師已核准）」／`completed` live「已完成」／`archived` 中性「已封存」。
4. **教師雷達狀態 → tone**：`needs_approval` lock「待審核計畫書」／`stuck` lock「卡關求助」或「兩週未紀錄」（依原因分開兩個文字，tone 相同）／`smooth` live「進行順利」。
5. **篩選膠囊與狀態晶片（可按）**：沿用既有膠囊 class，只換角色色。
   - 教師端（沿用，不改）：`inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong`
   - 學生端（同一組，只換角色色）：`inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-student aria-pressed:bg-surface-elevated aria-pressed:text-role-student-strong`
   - 選中時以 `aria-pressed:font-bold` 加粗（未選中維持 `font-semibold`）作為非顏色線索；`aria-pressed="true"` 必備。膠囊列一律 `flex-wrap`，字重造成的寬度變化不得造成水平溢位。
6. **進度條**（時數、階段迷你條）：軌道 `h-3 w-full rounded-full border border-border-subtle bg-surface-panel`；填色 `bg-role-student`（學生端）。必備 `role="progressbar"`＋`aria-valuemin`／`aria-valuemax`／`aria-valuenow`＋`aria-valuetext`（例：「累計 12 小時，目標 18 小時」），且旁邊一定要有文字「12 / 18 小時」。
7. **錯因**：顯示用 `StatusPill tone="neutral"`；收錄彈窗的選取晶片用學生角色色（§2.3 第 5 點）。
8. **AI 區塊**（AI 拆解、逐步提示助教、變式練習）：中性底 `bg-surface-panel`＋虛線 `border-dashed border-border-control`＋`AppIcon Sparkles`＋文字。**不得**用 `--tag-violet-*` 或任何新色。
9. **卡關、兩週未紀錄、超過 4 MB、未達匿名門檻都不是錯誤**：不得用 `role="alert"`、不得配警示圖示、不得用紅底。
10. **數字**：`tabular-nums`；格式「12 / 18 小時」「答對 2 / 3 題」「62%」。

### 2.4 對比度實算（WCAG 2.1 AA；以下為本規格以 sRGB 相對亮度公式實算，與 M8.5-A §2.4 同一套算法）

| 組合 | 對比 | 判定 |
| --- | --- | --- |
| `--on-accent` `#ffffff` on `--role-student` `#0369a1` | 5.93:1 | 通過（文字） |
| `--on-accent` on `--role-teacher` `#0f766e` | 5.47:1 | 通過 |
| `--on-accent` on `--role-parent` `#b45309` | 5.02:1 | 通過 |
| `--on-accent` on `--accent-live` `#15803d` | 5.02:1 | 通過 |
| `--on-accent` on `--accent-warn` `#b91c1c` | 6.47:1 | 通過 |
| `--text-primary` `#102331` on `--role-student-soft`（疊白底 `#e6f0f6`） | 13.90:1 | 通過 |
| `--text-primary` on `--role-teacher-soft`（`#e7f1f0`） | 13.96:1 | 通過 |
| `--text-primary` on `--role-parent-soft`（`#f6eae1`） | 13.60:1 | 通過 |
| `--text-primary` on `--accent-live-soft`（`#e3f0e8`） | 13.69:1 | 通過 |
| `--text-primary` on `--accent-lock-soft`（`#f5e9df`） | 13.47:1 | 通過 |
| `--text-primary` on `--accent-warn-soft`（`#f7e4e4`） | 13.14:1 | 通過 |
| `--text-secondary` `#4c6272` on 六個淡底 | 5.21–5.53:1 | 通過 |
| `--role-student-strong` `#0369a1` on `--surface-elevated` | 5.93:1 | 通過（選中膠囊文字） |
| `--role-student-strong` on `--role-student-soft` | 5.13:1 | 通過 |
| `--role-teacher-strong` `#0b625c` on `--surface-elevated` | 7.20:1 | 通過 |
| `--role-teacher-strong` on `--role-teacher-soft` | 6.25:1 | 通過 |
| `--role-parent-strong` `#92400e` on `--role-parent-soft` | 6.00:1 | 通過 |
| 進度條填色 `--role-student` on `--surface-panel` | 5.01:1 | 通過（非文字 >= 3:1） |
| 狀態色點 on 自己的淡底（live／lock／warn） | 4.21–5.29:1 | 通過（非文字） |
| 中性色點 `--text-secondary` on `--surface-panel` | 5.38:1 | 通過（非文字） |
| `--border-control` `#6b8296` on `--surface-elevated`／`--surface-canvas`／`--surface-panel` | 3.99／3.71／3.37:1 | 通過（控制項邊框 >= 3:1） |
| `--accent-primary` 焦點環 on elevated／canvas／panel | 5.47／5.09／4.62:1 | 通過 |
| `--text-secondary` on `--surface-panel`／`--surface-canvas` | 5.38／5.92:1 | 通過 |
| `--accent-live` `#15803d` 當文字 on `--accent-live-soft` | 4.27:1 | **禁用**（不過 AA） |
| `--accent-lock` `#b45309` 當文字 on `--accent-lock-soft` | 4.21:1 | **禁用** |
| `--border-subtle` `#c7d5e0` on `--surface-elevated` | 1.50:1 | **禁用**當控制項邊框（只能當分隔線與卡片框線） |

規則：**淡底上的文字一律 `--text-primary`＋色點**，不得用同色相的 accent 當文字色。`ErrorState` 的圖示用 `text-accent-warn`（非文字，5.29:1）不受此限。

### 2.5 動效與熱區

- 進度條寬度、照片旋轉、提示步驟展開：CSS `transition: width 0.35s var(--ease-spring)`／`transition: transform 0.28s var(--ease-spring)`，或 Framer Motion `SPRING_DEFAULT`／`springTransition(reducedMotion)`。**不得** `transition-all`。
- `prefers-reduced-motion: reduce` 時一律 `transition: none`（或走 `springTransition(true)`）。
- 數字改變（時數、題數、百分比、篩選計數）**不得**用數字滾動動畫（會讓螢幕閱讀器重播）。
- 掃描中、匯出中用文字＋`aria-busy`，不得只用旋轉動畫當唯一線索。
- 熱區：全部 `min-h-12 min-w-12`（48px）。圖示鈕一律 `iconOnly`＋`aria-label`。

### 2.6 禁止事項（視覺）

- 不得硬編碼色碼（含 inline style、SVG fill、canvas 顏色、假考卷示意圖）。
- 不得用 `--tag-*` 表示狀態、錯因、角色、AI。
- 不得用 `--role-*` 表示非角色語意。
- 不得用 `linear` 緩動；不得用 `transition-all`。
- 不得用 emoji 當圖示；不得用顏色當唯一線索；不得用 `overflow: hidden` 掩蓋溢位。
- 不得在畫面上嵌入 PDF 檢視器（`iframe`／`object`／`embed`）。

---

## 3. 學生端 `/student/self-directed`

### 3.1 路由、外殼、導覽、權限與旗標

- 路由：`/student/self-directed`（`App.tsx` 新增一條，元素為 `StudentSelfDirectedPage`）。
- 外殼：`<RoleShell>`（學生空間＝72px Icon Rail＋底部 Tab Bar＋SpaceChips；`resolveShellSpace` 對 `/student*` 已回傳 student space，不需修改）。
- 導覽：`lib/nav-items.ts` 的 `spaceChips(role='student', space='space')` 新增 `{ label: '自主學習', href: '/student/self-directed' }`，**僅在 `flags.selfDirectedPlan` 為真時渲染**（比照既有 `recordingMakeup` 的過濾寫法，用 `chips.filter(...)`；不得改既有過濾行為）。`spaceForPath` 補明確判斷：`/student/self-directed` → `'space'`。
- 權限：僅 `student`。教師端控制項不得出現在本頁 DOM。
- 旗標：整頁受 `ModuleGate flag="selfDirectedPlan"` 包住（旗標關閉＝整頁不渲染，路由仍存在但顯示既有「功能未開啟」處理方式，沿用其他頁面做法；不得自創「你沒有權限」文案）。頁內 `aiTutor`（AI 拆解）與 `portfolioDraft`（加入學習歷程草稿）各自再用 `ModuleGate` 包。

### 3.2 頁面骨架（由上而下，不得調換）

1. `PageTitleCard`（`role="student"`、`badge="我的學習"`、`title="自主學習計畫"`、`description="18 週計畫、每週 30 秒微紀錄與成果彙整都在這裡。"`）。有計畫時 `action` 放 `AppButton variant="outline"`「＋ 新增計畫書（3 分鐘範本）」；無計畫時不放 action（改由空狀態提供 primary）。
2. 計畫主卡（§3.3）。
3. 雙欄區（`>= 900px` `grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4`；`< 900px` 單欄）：左＝里程碑與微調紀錄（§3.5、§3.6），右＝每週 30 秒微紀錄（§3.7、§3.8）。
4. 彈窗（§3.9、§3.10、§3.6）。

### 3.3 計畫主卡

- 容器：`Card`（`rounded-card border border-border-subtle bg-surface-elevated shadow-card p-4 md:p-5`），加 `border-l-4 border-role-student`（與 `PageTitleCard` 同一套角色識別）。
- 上半（`flex flex-wrap items-start justify-between gap-3`）：
  - 左（`min-w-0`）：
    1. 膠囊列（`flex flex-wrap items-center gap-2`）：`Chip`「我的學習｜108 課綱彈性時間」＋ 計畫狀態 `StatusPill`（§2.3 第 3 點）。
    2. 計畫標題（`text-h1 font-bold text-text-primary break-words`）。
    3. meta（`text-body text-text-secondary`）：`類型：程式實作｜指導老師：林志明｜第 1–18 週期程`。類型文字用 `lib/learning-blocks-labels.ts` 的對照（`coding` 程式實作／`language` 語言自學／`science` 自然探究／`humanities` 人文田野／`other` 其他）；指導老師未指派時顯示「指導老師：尚未指派」。
  - 右（`flex flex-wrap items-center gap-2`）：`AppButton variant="outline"`「申請微調計畫」＋ `AppButton variant="primary" role="student"`「彙整成果報告」。**這一顆是本頁唯一的 primary**。
- 下半（`mt-4 grid gap-2`）：時數進度（§3.4）。

### 3.4 時數進度

- 文字列（`flex flex-wrap items-baseline justify-between gap-2`）：
  - 左：`text-title font-bold text-text-primary`「累計執行時數：12 / 18 小時」（數字 `tabular-nums`）。
  - 右：`text-body text-text-secondary` 提示：未達標「再完成 6 小時即可達標，彙整上傳學習歷程多元表現」；已達標「已達 18 小時目標 ✓ 可隨時彙整成果報告」。
- 進度條（§2.3 第 6 點）：`role="progressbar"`、`aria-valuemin={0}`、`aria-valuemax={targetHours}`、`aria-valuenow={hours}`、`aria-valuetext="累計 12 小時，目標 18 小時"`、`aria-label="自主學習時數進度"`。
- 達標後填色不得換色（維持 `bg-role-student`），只改文字；不得加慶祝動畫（`prefers-reduced-motion` 之外也不做煙火）。
- 目標時數來自 API（`targetHours`，預設 18）；不得寫死 18。

### 3.5 4 階段里程碑

- 容器：`Card`，內部 `grid gap-3`。
- 標題列：`SectionHeader`（`title="18 週階段里程碑"`、`action={<Chip>4 階段進度・可隨時微調</Chip>}`）。標題的「18 週」改用計畫週數（`第 1–18 週階段里程碑`）。
- 每個階段一塊（**不可點**，因此**不得**用 `Tile` 元件；`Tile` 是 `<button>`／`<Link>`）：`rounded-tile border border-border-subtle bg-surface-panel p-3`：
  1. 標題列（`flex flex-wrap items-start justify-between gap-2`）：`text-title font-bold text-text-primary break-words`「階段一｜第 1–3 週：環境安裝與基礎語法」＋ `StatusPill`。
  2. 說明（`mt-1 text-body text-text-secondary break-words`）。
  3. 階段時數（僅「已完成」與「進行中」渲染）：`text-meta text-text-secondary`「本階段 3 / 5 小時」＋ 迷你進度條（`h-2`，`role="progressbar"`，`aria-label="階段三時數"`）。
- 階段狀態 → `StatusPill`：`已完成・3 小時`（live）／`進行中・3 / 5 小時`（neutral）／`待進行・預計 4 小時`（neutral）。三者的區分靠文字與迷你進度條，不靠顏色（§1.3 第 4 項）。
- 階段資料來自 API 的 `milestones`（4 階段期程規劃）；**不得**前端寫死 4 筆。階段數量以契約為準（§12 待確認 2）。
- 里程碑卡在 `>= 900px` 與微紀錄卡並排時，兩欄各自 `min-w-0`；階段標題用 `break-words`，不得 `truncate`（會吃掉週次資訊）。

### 3.6 期中微調（申請與歷史）

- **入口**：主卡右側 `AppButton variant="outline"`「申請微調計畫」→ `Modal`（標題「申請期中計畫微調（保留原版紀錄）」、說明「108 課綱重視學習調整過程，修改理由也會成為成果報告中的亮點。」）。
  - 內容：
    1. 必填「為什麼需要調整原定進度或目標？」（`<textarea rows={4}>`，1–500 字，`aria-invalid`＋`aria-describedby`，錯誤訊息「請填寫調整原因」）。
    2. 可調整項目（全部選填，但至少要改一項；未改動時以驗證訊息擋下「請至少調整一項內容」）：學習主題名稱（1–200 字）、學習動機（上限 2000 字）、目標時數（1–200）、階段進度（§3.9.1 編輯器，預設帶入目前階段）。
    3. 送出時只送有改動的欄位（後端會保留未送欄位的原值）。
  - 頁尾：`AppButton variant="primary" role="student"`「保留原版並提交調整」＋ `variant="ghost"`「取消」。
  - 成功：Toast「已記錄期中調整並保留原版對照」；里程碑卡下方出現微調紀錄；焦點回到「申請微調計畫」按鈕。
- **歷史**（里程碑卡內，標題「期中計畫微調紀錄（保留歷次對照）」）：
  - 無紀錄時**整塊不渲染**（不得顯示空卡）。
  - 每筆一列（`rounded-tile border border-border-subtle bg-surface-panel p-3`）：
    1. 標題列：日期（`MM/DD HH:mm`）＋ 類型膠囊（`學生調整`／`老師回饋`／`已核准`；前兩者 neutral，核准 live）＋ 理由（`break-words`）。
    2. 對照（`grid gap-2 md:grid-cols-2`）：左「調整前」、右「調整後」，各是一塊 `rounded-tile bg-surface-elevated p-3`，內容為階段標題與時數清單。**不得**用紅綠 diff 當唯一線索；兩個區塊都要有文字標籤。
    3. 老師回饋類型的紀錄只顯示文字（老師的話），不顯示對照。
  - 預設只顯示最近 1 筆，其餘以 `AppButton variant="ghost"`「查看全部微調紀錄（共 N 筆）」＋`aria-expanded`＋`aria-controls` 展開。
  - 隱私：微調紀錄只給本人與指導老師（計畫 §3.1 下載與所有權規則）。

### 3.7 每週 30 秒微紀錄表單

- 容器：`Card`，內部 `grid gap-4`。標題列：`SectionHeader`（`title="每週 30 秒微紀錄（隨手記・不補寫）"`、`action={<Chip>目前第 12 週</Chip>}`；週次來自 API）。
- 欄位由上而下：
  1. **本週執行狀態**：`role="group"`＋`aria-label="本週執行狀態"`，3 顆晶片按鈕（`進行順利`／`卡關求助`／`微調方向`），單選，`aria-pressed`，class 見 §2.3 第 5 點（學生色）。**不得**預設選中（避免沒看就送出）；未選時送出以驗證訊息擋下。
  2. **週次**＋**本次時數**（`grid gap-3 min-[900px]:grid-cols-2`；390px 單欄堆疊）：
     - 週次：`<label for>`「週次」＋ `<select class="min-h-12 w-full rounded-control border border-border-control bg-surface-elevated px-3 text-title">`，選項 `第 1 週`…`第 N 週`（N＝計畫週數，上限 36），已紀錄的週次加註「（已紀錄 2 小時）」；預設選目前週次。
     - 時數：`<label for>`「本次時數（小時）」＋ `<input type="number" inputMode="decimal" min="0.5" max="12" step="0.5" class="min-h-12 w-full …">`。驗證訊息（`role="alert"`＋`aria-describedby`＋`aria-invalid="true"`）：「請輸入 0.5 到 12 之間的時數（以 0.5 小時為單位）」。
  3. **一句話記錄**：`<label for>`「一句話記錄本週完成或卡住的地方」＋ `<textarea rows={3}>`，placeholder「例：順利畫出近七天溫度變化圖，但日期文字重疊待調整。」。必填（1–500 字，契約 `CreateWeeklyLogSchema.summary`）。錯誤訊息「請填寫一句話紀錄」。
  4. **實作照片（選填）**：共用元件 `LearningBlocksPhotoUploader`（§10.3）。
     - 按鈕：`AppButton variant="secondary"`＋`AppIcon Camera`「上傳實作照片（手機直傳）」。
     - 限制文案：「圖片或文件不可超過 25MB」；可接受格式 JPEG／PNG／PDF（依計畫 §3.1 白名單）；前端先擋並以 `role="alert"` 顯示白話訊息。
     - 狀態（沿用 M8.5-A §4.4 同一套文案與輪詢）：

| 狀態 | 畫面 | 無障礙 |
| --- | --- | --- |
| 未選檔 | 只有按鈕 | — |
| 上傳中 | 按鈕「上傳中…」、`aria-busy="true"` | `aria-live="polite"` |
| 掃描中 | 按鈕「安全檢查中…」、`aria-busy="true"` | `aria-live="polite"` 宣告「檔案安全檢查中」 |
| 通過 | `StatusPill tone="live"`「檔案已安全上傳 ✓」＋ 檔名（`truncate`＋`title`）＋ 縮圖（`<img>` `max-w-full h-auto rounded-tile` `alt="第 12 週實作照片"`） | — |
| 失敗 | 「檔案處理失敗，請重新上傳」＋ 重試 | `role="alert"` |
| 隔離 | 「未通過安全檢查，已隔離」＋「請確認檔案內容後重新上傳」；**不得**顯示檔案內容或預覽 | `role="alert"` |
| 已移除 | 「檔案已移除，請重新上傳」 | `role="status"` |

     - 輪詢：每 3 秒、上限 60 秒、單一 `setTimeout` 遞迴（**不得** `setInterval` 堆疊）、卸載或狀態改變時清除。
     - 照片尚未通過安全檢查時，「送出本週紀錄」`disabled` 並以 `aria-describedby` 說明「照片安全檢查完成後才能送出」。
  5. **送出**：`AppButton variant="primary" role="student"`「送出本週紀錄並累計時數」；`loading` 時文字換成「處理中…」；成功 Toast「已紀錄第 12 週（累計 14 小時）」＋`aria-live="polite"` 宣告；主卡時數、進度條與「最近每週紀錄」同步更新；焦點留在送出按鈕（不得跳回頁首）。
- 底部固定動作列（僅 `< 900px`）：送出按鈕改為 `sticky bottom-[var(--tabbar-height)]`＋`pb-[calc(env(safe-area-inset-bottom)+0.5rem)]`＋`bg-surface-elevated`＋上邊框，`w-full`。不得遮住 Tab Bar、不得遮住內容最後一列。

### 3.8 最近每週紀錄

- 位置：微紀錄卡內，分隔線（`border-t border-border-subtle`）之後，標題「最近每週紀錄」。
- 每筆一塊：`rounded-tile border border-border-subtle bg-surface-elevated p-3`：
  - 標題列：「第 11 週・2 小時」（`text-title font-bold`、`tabular-nums`）＋ 狀態 `StatusPill`（§2.3 第 2 點）。
  - 摘要（`mt-1 text-body text-text-secondary break-words`）。
  - 附件列（`mt-2 flex flex-wrap gap-2`）：`StatusPill tone="live"`「附實作照片 ✓」（僅安全檢查通過時）；`StatusPill tone="neutral"`「老師已看過 ✓」（`teacherAcknowledgedAt` 有值時）；照片尚未通過檢查時顯示「安全檢查中…」。
- 預設顯示最近 5 筆；更多以 `AppButton variant="ghost"`「查看全部每週紀錄（共 N 筆）」＋`aria-expanded` 展開。
- 空狀態：`EmptyState`（`title="還沒有每週紀錄"`、`description="填好上方表單，按「送出本週紀錄並累計時數」就完成。"`）。**不得**用 `role="alert"`。
- 說明文字（表單下方一行）：「每週紀錄只有你和指導老師看得到。」（與計畫 §3.1 的所有權規則一致）

### 3.9 新增計畫書彈窗（3 分鐘起步範本）

- 容器：既有 `Modal`（`wide`＝720px、`max-h-[86dvh]` 內部捲動；`< 768px` 自動為 `BottomSheet`）。標題「新增 18 週自主學習計畫書」，說明「選一個起步範本，改成自己的題目，3 分鐘就能送出。」
- **AI 拆解不在這個彈窗裡**：契約的拆解端點需要已存在的計畫 ID，所以拆解入口在主卡（§3.13）。本彈窗只負責建立草稿或直接送出。
- 由上而下：
  1. **起步範本**（`role="group"`＋`aria-label="起步範本"`）：4 顆晶片按鈕（`程式實作`／`語言自學`／`自然探究`／`人文田野`），單選 `aria-pressed`。選中後**覆寫**下方主題、動機、類別與階段欄位（範本內容放 `lib/learning-blocks-labels.ts` 的 `PLAN_TEMPLATES`，不得寫死在元件）。已自行修改過欄位後再選範本，必須先以 `Modal` 確認「選範本會覆蓋你已填的內容」。
  2. **學習主題名稱**：`<label for>`＋`<input type="text">`，`min-h-12`，必填（1–200 字），錯誤訊息「請填寫學習主題名稱」。
  3. **我想解決什麼問題／學習動機**：`<label for>`＋`<textarea rows={3}>`，選填（上限 2000 字）。
  4. **學期**：`<label for>`「學期」＋ `<input type="text">`，`min-h-12`，必填（1–40 字），預設帶入目前學期，錯誤訊息「請填寫學期」。
  5. **學習類別**：`<label for>`「學習類別」＋ `<select class="min-h-12 w-full …">`（`程式實作`／`語言自學`／`自然探究`／`人文田野`／`其他`），預設由起步範本帶入。
  6. **目標時數**：`<label for>`「目標時數（小時）」＋ `<input type="number" inputMode="decimal" min="1" max="200" step="0.5">`，`min-h-12`，預設 18，錯誤訊息「請輸入 1 到 200 之間的時數」。
  7. **階段進度編輯器**（§3.9.1）。
  8. 頁尾：說明「送出後將請指導老師審閱可行性與安全事項」＋ `AppButton variant="primary" role="student"`「送出計畫書給老師審核」＋ `variant="secondary"`「先存草稿」＋ `variant="ghost"`「取消」。
- 成功（送出審核）：Toast「計畫書已送出，指導老師會在雷達中收到通知」；主卡狀態改 `lock`「待指導老師審核」；焦點回到觸發鈕。
- 成功（先存草稿）：Toast「已儲存草稿，可以隨時再修改」；主卡狀態 `neutral`「草稿（尚未送出）」；主卡出現「送出計畫書給老師審核」與「AI 幫我把點子拆成 18 週進度」兩顆按鈕。

#### 3.9.1 階段進度編輯器（新增計畫書、期中微調、AI 拆解共用）

- 每階段一列（`grid gap-2 min-[900px]:grid-cols-[8rem_minmax(0,1fr)_6rem]`），欄位對應契約：
  - 週次區間（`weeks`，上限 60 字，例「第 1–3 週」）。
  - 目標（`title`，必填 1–160 字），錯誤訊息「請填寫階段目標」。
  - 預計時數（`hours`，選填，0–200，step 0.5）。
  - 說明（`description`，選填，上限 600 字，`<textarea rows={2}>`）。
  - 移除鈕（`min-h-12 min-w-12` iconOnly、`aria-label="移除階段三"`）。
- 至少 1 個階段、最多 12 個（契約上限）；`＋ 新增階段` 在 12 個時 `disabled`＋`aria-describedby`「最多 12 個階段」。
- AI 拆解回傳的階段最多 8 個；套用後仍可在編輯器增減到 12 個。
- 階段時數是「預計」值，**不得**與每週紀錄的累計時數混用（每週紀錄上限 12 小時，兩者不同欄位）。

### 3.10 成果報告預覽與下載

- 入口：主卡 `AppButton variant="primary" role="student"`「彙整成果報告」→ `Modal`（`wide`；標題「學習歷程多元表現報告預覽」、說明「單檔整合計畫書＋期中微調＋每週紀錄照片＋反思。」）。計畫狀態不是「執行中」或「已完成」時，按鈕 `disabled`＋`aria-describedby`「指導老師核准後才能彙整成果報告」。
- 由上而下：
  1. 膠囊列（`flex flex-wrap gap-2`）：
     - 檔案大小與 4 MB 檢核（來自 API 的檔案大小與檢核旗標）：通過 `StatusPill tone="live"`「檔案大小 1.8 MB（符合上傳 4 MB 限制 ✓）」；超過 `StatusPill tone="lock"`「檔案大小 5.2 MB（超過 4 MB 上限）」。尚未彙整過時不渲染這顆膠囊。
     - `StatusPill tone="neutral"`「單檔整合計畫書＋每週紀錄＋調整紀錄＋反思」。
  2. 超過 4 MB 時的說明（`text-body text-text-secondary`）：「學校學習歷程平台的上限是 4 MB。建議減少照片張數或壓縮後再彙整；這個檔案仍然可以下載。」**仍可下載**（不阻擋），且**不得**用 `role="alert"`。
  3. 反思欄：`<label for>`「跨週自我反思」＋ `<textarea rows={3}>`（選填，上限 4000 字）。
  4. **同時加入學習歷程草稿**（勾選列，`min-h-12` 整列可點、`<label>` 包住 `<input type="checkbox">`）：**僅在 `ModuleGate flag="portfolioDraft"` 且計畫有對應班級時渲染**；勾選後在產生報告時一併送出。沒有對應班級時不渲染勾選列，改顯示一行中性說明「這個計畫沒有對應課堂，成果只會以 PDF 下載。」
  5. 預覽（`rounded-tile bg-surface-panel p-3 grid gap-3`，**摘要式，不嵌入 PDF 檢視器**）：
     - 「一、自主學習計畫書與期中微調對照」：計畫標題｜累計時數｜微調次數。
     - 「二、執行歷程與每週證據照片摘要」：已收錄 N 則每週紀錄、M 張實作照片。
     - 「三、跨週自我反思與指導老師認證」：反思全文（`break-words`）＋「指導老師簽核狀態：<狀態文字>」。
  6. 匯出狀態（輪詢匯出紀錄端點，`lib/use-export-polling.ts`）：

| 狀態 | 畫面 | 無障礙 |
| --- | --- | --- |
| 尚未彙整 | `AppButton variant="primary" role="student"`「產生成果報告」 | — |
| 處理中 | 「彙整中…」＋`aria-busy="true"` | `aria-live="polite"` 宣告「成果報告彙整中」 |
| 完成 | `StatusPill tone="live"`「成果報告已準備好 ✓」＋ `AppButton variant="secondary"`「下載成果報告（PDF）」 | — |
| 失敗 | `ErrorState` 風格「成果報告產生失敗，請再試一次」＋ 重試；**不得**顯示後端的錯誤訊息字串 | `role="alert"` |

  7. 下載：按下後先向後端取得短效簽名 URL（回應含檔名與有效秒數）再觸發下載；**不得**把 URL 印在畫面、Toast 或 `title`，**不得**快取或重用。狀態不是已完成時後端回 404，前端顯示「成果報告還沒準備好，請稍後再試」。
  8. 頁尾：`AppButton variant="ghost"`「關閉」。
- 學習歷程草稿同步結果（勾選時）：依回應的同步模式顯示 Toast——已建立「已加入學習歷程草稿」、已更新「已更新學習歷程草稿」、已存在「學習歷程草稿裡已經有這份成果」。回應沒有草稿編號時（沒有對應課堂）不顯示成功訊息，改顯示中性說明「這個計畫沒有對應課堂，成果只會以 PDF 下載。」

### 3.11 三態與 disabled

| 情況 | 畫面 |
| --- | --- |
| 載入中 | `Skeleton rows={3}`＋`label="自主學習資料載入中"` |
| 載入失敗 | `ErrorState`（`title="載入自主學習資料失敗"`、`message`＝白話錯誤、`onRetry`） |
| 尚無計畫 | `EmptyState`（`title="還沒有自主學習計畫"`、`description="選一個起步範本，3 分鐘就能送出第一份計畫書。"`、`action`＝`AppButton variant="primary" role="student"`「＋ 新增計畫書（3 分鐘範本）」） |
| 計畫待審核 | 主卡狀態 `lock`；「申請微調計畫」與「彙整成果報告」仍可按（送出前先擋：待審核時計畫書尚未核准，彙整報告按鈕 `disabled`＋`aria-describedby`「指導老師核准後才能彙整成果報告」） |
| 照片檢查中 | 送出鈕 `disabled`＋`aria-describedby`（§3.7） |
| 週次已紀錄 | 選單加註「（已紀錄 N 小時）」，仍可選（允許補寫單週） |

### 3.12 學生端隱私紅線（驗收必查）

DOM 不得出現：教師端控制項（核准、點撥片語、解除卡關）、其他同學姓名／學號／ID、班級排名、下載 URL、雜湊值、ISO 時間字串、稽核字眼、錯題本與自我評測資料。

### 3.13 AI 拆解 18 週進度（主卡入口）

- 入口：主卡右側 `AppButton variant="outline"`＋`AppIcon Sparkles`「AI 幫我把點子拆成 18 週進度」，**僅在計畫狀態為草稿或待審核時渲染**（執行中、已完成、已封存不渲染）；整塊受 `ModuleGate flag="aiTutor"`。
- 容器：`Modal`（`wide`；標題「AI 幫我把點子拆成 18 週進度」、說明「草稿僅供參考，套用前可以自由改寫每一階段；套用後會在微調紀錄留下一筆。」）。
- 內容：
  1. `AppButton variant="outline"`「重新拆解」；`loading` 時文字換成「處理中…」。
  2. 產出：階段編輯器（§3.9.1）預填 AI 回傳的階段（最多 8 個）。
  3. 降級（回應為降級模式）：以 `role="status"` 顯示固定文案「目前未啟用 AI 模型，已先給你標準 4 階段模板，可以直接修改。」並**仍然展開可編輯模板**。**不得**顯示後端訊息字串、錯誤代碼或模型名稱。
  4. 必填「調整原因」（1–500 字，預設帶入「依 AI 拆解草稿調整階段進度」，可改）。
  5. 頁尾：`AppButton variant="primary" role="student"`「套用到我的計畫」＋ `variant="ghost"`「取消」。
- 套用：呼叫期中調整端點（帶階段與調整原因），成功 Toast「已套用並保留原版對照」；微調紀錄新增一筆；主卡里程碑更新；焦點回到觸發鈕。
- 隱私：AI 產出**不會自動套用**，必須由學生按「套用到我的計畫」。

---

## 4. 教師端 `/teacher/self-directed`

### 4.1 路由、外殼、導覽與權限

- 路由：`/teacher/self-directed`（`App.tsx` 新增一條，元素為 `TeacherSelfDirectedPage`）。
- 外殼：`<RoleShell>`（教師空間＝72px Icon Rail＋底部 Tab Bar＋SpaceChips）。
- 導覽：`spaceChips(role='teacher', space='space')` 新增 `{ label: '自主學習指導', href: '/teacher/self-directed' }`，**僅在 `flags.selfDirectedPlan` 為真時渲染**。`spaceForPath` 補明確判斷：`/teacher/self-directed` → `'space'`。
- 權限：僅 `teacher`（含 `org_admin`／`super_admin` 進入教師空間）。學生與家長的 DOM 不得出現本頁任何控制項。
- 旗標：整頁受 `ModuleGate flag="selfDirectedPlan"`。

### 4.2 頁面骨架與 4 顆篩選膠囊

由上而下：

1. `PageTitleCard`（`role="teacher"`、`badge="班級管理"`、`title="自主學習指導"`、`description="先看卡關求助與待審核計畫書，用一鍵短語精準點撥，不當催繳機器。"`）。不放 action。
2. **篩選膠囊列**（放在畫布層 `bg-surface-canvas`，**不要放進 `Card`**，才能沿用既有膠囊選中樣式）：
   - 容器 `role="group"`＋`aria-label="學生狀態篩選"`、`flex flex-wrap gap-2`。
   - 文字固定、順序固定：`全部（N）`｜`待審核計畫書（N）`｜`卡關／兩週未紀錄（N）`｜`進行順利（N）`。
   - class：§2.3 第 5 點（教師色）。每顆 `aria-pressed`；數字 `tabular-nums`；數字來自 API（`all`／`needs_approval`／`stuck`／`smooth`），**不得前端自算**；數字變化以 `aria-live="polite"` 宣告。
   - 篩選由後端做：選中膠囊時以狀態查詢參數重新取名單；後端回傳的計數恆為全體數字（不受篩選影響），前端只負責顯示。
   - 「全部」會包含不屬於三個狀態的計畫（草稿、已完成、已封存）：這些列的狀態膠囊用中性色（`草稿（尚未送出）`／`已完成`／`已封存`），且不會出現在另外三顆膠囊裡。
   - 膠囊下方一行說明（`text-meta text-text-secondary`）：「超過 14 天沒有新紀錄的學生也會出現在「卡關／兩週未紀錄」。」（14 天依計畫 §3.1）
3. 雙欄（`>= 900px` `grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-4`；`< 900px` 單欄）：左＝學生名單（§4.3），右＝學生詳情（§4.4）。

### 4.3 學生名單

- 容器：`Card`，標題 `SectionHeader`（`title="班級學生進度名單"`）。
- 每筆是 `<button type="button">`（整列可點、`min-h-16`、`w-full`、`rounded-tile`、`border border-border-subtle`、`bg-surface-elevated`、`p-3`、`text-left`、`focus-ring`）：
  - 選中：`aria-pressed="true"`＋`border-role-teacher`＋`bg-role-teacher-soft`＋ 標題列右側加 `AppIcon Check`（`aria-hidden`、`shrink-0`）作為非顏色線索。
  - 第 1 行（`flex flex-wrap items-center justify-between gap-2`）：姓名｜類別（`text-title font-bold text-text-primary`）＋ 狀態 `StatusPill`（§2.3 第 4 點）。
  - 狀態文字的來源：後端目前沒有回傳每筆的狀態欄位，前端依與後端相同的規則顯示標籤——待審核 → `待審核計畫書`；非執行中 → `草稿（尚未送出）`／`已完成`／`已封存`；執行中且（沒有每週紀錄、最近一筆為卡關、或最近一筆超過 14 天）→ `卡關求助`（最近一筆為卡關）或 `兩週未紀錄`（沒有紀錄或超過 14 天）；其餘 → `進行順利`。**只供顯示**，不得用來算任何數字；建議後端補一個狀態欄位（§12 待確認 1）。
  - 第 2 行（`text-body text-text-secondary`）：主題（`truncate`＋`title`）＋「（累計 8 / 18 小時）」（`tabular-nums`）。
  - 第 3 行（`text-meta text-text-secondary`、`line-clamp-2`＋`title`）：最新動態摘要。
- **不得**用共用 `Row` 元件：`Row` 沒有 `className` 與 `aria-pressed` 參數（實測 `apps/web/src/components/ui/Card.tsx`），為了選中態去改 `Row` 會影響其他頁面（硬規則 16）。請以相同 token 自寫 `<button>`。
- 鍵盤：Tab 依序通過；選中後焦點留在該列（不得跳到頁首）。
- 390px：選中學生後自動捲到詳情卡，並把焦點移到詳情標題（`tabIndex={-1}`＋`focus()`），避免使用者不知道下方已換人。

### 4.4 學生詳情卡

由上而下（`Card`，`grid gap-4`）：

1. 標題列（`flex flex-wrap items-start justify-between gap-2`）：左＝`Chip`（類別）＋ `text-h2 font-bold`「林佳穎：Arduino 教室溫溼度自動記錄器」（`break-words`）；右＝`StatusPill tone="neutral"`「累計 8 / 18 小時」。
2. 「最新學生動態」區塊（`rounded-tile border border-border-subtle bg-surface-panel p-3`）：`text-title font-bold` 標題＋ 內文（最新每週紀錄摘要，或「已提交 18 週計畫書草稿…」；`break-words`）。
3. 計畫書摘要（待審核時必顯示）：主題、動機、4 階段（唯讀，與學生端同一個階段顯示元件，不得出現編輯控制項）。
4. 一鍵點撥片語（§4.5）。
5. 自由回饋（§4.6）。
6. 主要動作（§4.6）。
7. 「已送出指導回饋（N）」清單：每筆「• 文字」＋ 時間（`MM/DD HH:mm`）；空時顯示「尚未送出指導意見。」

### 4.5 一鍵點撥片語

- 標題：`text-title font-bold`「一鍵點撥片語（點擊直接送出回覆）」。
- 4 顆按鈕（文字固定，順序固定，內容放 `lib/learning-blocks-labels.ts` 的 `GUIDANCE_PHRASES`）：
  1. `方向可行，核准執行`
  2. `建議縮小主題範圍`
  3. `請補上實作照片紀錄`
  4. `反思很具體，已確認進度`
- 樣式：`AppButton variant="secondary"`、`min-h-12`、`flex-wrap`。
- 行為：
  - 第 2–4 顆：點擊**立即送出**（真的省時是核心價值）→ Toast「已點撥 林佳穎：建議縮小主題範圍」＋`aria-live="polite"` 宣告＋「已送出指導回饋」清單更新。
  - 第 1 顆：開核准確認彈窗（§4.6），**不直接送出**（核准是狀態變更）。
- 送出中：`aria-busy="true"`，按鈕 `disabled`；失敗顯示 `role="alert"` 訊息＋重試，**不得**重複送出。

### 4.6 核准與回饋

- **自由回饋**：`<label for>`「給學生的具體回饋」＋ `<textarea rows={3}>`，placeholder「寫下你看到的亮點或下一步建議…」＋ `AppButton variant="outline"`「送出回饋」。文字框可留空，但按「送出回饋」時必填（1–500 字），空字串以驗證訊息擋下「請填寫回饋內容」。成功 Toast「已送出回饋給 林佳穎」；回饋會寫入該生的調整紀錄（學生端看得到）。
- **核准計畫書**（`status === 'pending_approval'` 時才渲染主要動作）：
  - `AppButton variant="primary" role="teacher"`「核准計畫書（進入執行階段）」→ `Modal`（標題「核准計畫書」、說明「核准後學生可以開始每週微紀錄與期中微調。」）。
  - 內容：計畫書摘要（唯讀）＋ 選填「給學生的話」（`<textarea rows={2}>`，上限 500 字；留空時後端會用預設理由「教師已核准計畫書」寫入調整紀錄）。
  - 頁尾：`AppButton variant="primary" role="teacher"`「核准計畫書」＋ `variant="ghost"`「取消」。
  - 成功：Toast「已核准 林佳穎 的自主學習計畫」；該生狀態 → 進行順利；4 顆膠囊數字更新（`aria-live` 宣告）；焦點回到觸發鈕。
- **解除卡關**：契約目前沒有對應端點（計畫 §3.1 教師端只有查詢、核准、回饋）。**端點不存在時不渲染任何解除卡關按鈕**（硬規則 13）。若 `t6` 補上端點，UI 規格為：`AppButton variant="outline"`「確認已協助解除卡關」→ `Modal` 確認（說明「解除後這位學生會移到「進行順利」。」）→ 成功 Toast「已更新 林佳穎 狀態為進行順利」。本項列 §12 待確認 2。

### 4.7 三態與 disabled

| 情況 | 畫面 |
| --- | --- |
| 載入中 | 名單與詳情各 `Skeleton rows={3}` |
| 載入失敗 | `ErrorState`＋重試 |
| 篩選無結果 | `EmptyState`（`title="目前沒有符合此狀態的學生"`、`description="切換其他狀態膠囊即可檢視名單。"`） |
| 沒有指導學生 | `EmptyState`（`title="目前沒有需要指導的學生"`、`description="學生送出計畫書後會出現在這裡。"`） |
| 送出中 | 對應按鈕 `disabled`＋`aria-busy` |
| 已核准 | 主要動作改為 `disabled`「已核准計畫書 ✓」＋`aria-describedby`「這份計畫書已經核准」 |

### 4.8 教師端邊界與隱私

- 教師只看得到自己指導的學生（由 API 決定）；不得看到非自己授課班級的學生。
- 教師端**不得**出現：學生的錯題本內容、錯因、自我評測分數與作答明細、家長端資料、學生聯絡方式、班級排名。
- 教師端不得提供「代學生填寫每週紀錄」的入口。

---

## 5. 學生端 `/student/error-notebook`

### 5.1 路由、外殼、導覽、旗標與分區頁籤

- 路由：`/student/error-notebook`（`App.tsx` 新增一條，元素為 `StudentErrorNotebookPage`）。
- 外殼：`<RoleShell>`（學生空間）。
- 導覽：`spaceChips(role='student', space='space')` 新增 `{ label: '錯題本與自測', href: '/student/error-notebook' }`，**僅在 `flags.selfAssessmentErrorlog` 為真時渲染**。`spaceForPath` 補明確判斷 → `'space'`。
- 旗標：整頁受 `ModuleGate flag="selfAssessmentErrorlog"`；頁內「逐步提示助教」與「變式練習」受 `ModuleGate flag="aiTutor"`。
- 分區頁籤（`role="tablist"`＋`aria-label="錯題本與自測分區"`）：`我的錯題本`｜`單元自我評測`；`role="tab"`＋`aria-selected`＋左右方向鍵；`role="tabpanel"`。頁籤列在 390px 必須 `flex-wrap` 或兩顆等寬（`grid-cols-2`），不得水平捲動。
- 頁首：`PageTitleCard`（`role="student"`、`badge="我的學習"`、`title="錯題本與自測"`、`description="依段考範圍自主篩選；預設遮蔽詳解，先自己重算再核對。"`）。

### 5.2 篩選列與今日回顧建議

- 篩選列放在畫布層（`bg-surface-canvas`），`grid gap-3`：
  1. **科目膠囊**（`role="group"`＋`aria-label="科目篩選"`）：`全部科目`＋各科目；單選 `aria-pressed`；class 見 §2.3 第 5 點（學生色）。科目清單來自 API（學生的錯題與課程），**不得**寫死「數學／物理／英文」。
  2. **單元選單**：`<label for>`「單元」＋ `<select class="min-h-12 w-full …">`（`aria-label="選擇單元"`），選項依目前科目過濾；預設「全部單元」。
  3. **錯因膠囊**（`role="group"`＋`aria-label="錯因篩選"`）：`全部錯因`＋5 顆（`觀念模糊`／`計算粗心`／`題意誤解`／`公式忘記`／`時間不夠`），**單選** `aria-pressed`（契約的錯因篩選參數只接受一個值；要多選時請用科目與單元縮小範圍）；文字與收錄彈窗同一份（`lib/learning-blocks-labels.ts` 的 `ERROR_CAUSES`）。
  4. **今日回顧建議**（次要）：`StatusPill tone="neutral"`＋`AppIcon CalendarClock`「建議今日回顧 3 題」。整顆是可按的 `<button type="button">`（`min-h-12`、`aria-pressed`），按下＝切換「只顯示今日建議回顧」。下方一行說明（`text-meta text-text-secondary`）：「建議僅供參考；段考範圍請用上方科目與單元篩選。」（體現計畫 §0.2 第 7 點：演算法退居輔助）
     - 「只顯示今日建議回顧」的範圍＝還沒複習過的題目，加上已經到期的題目；寫對的題目 7 天後才會再提醒，還要再練的題目隔天再提醒。開啟時在篩選列下方補一行說明：「包含還沒複習過的題目，以及今天該複習的題目。」
  5. **依目前範圍組卷抽考**：`AppButton variant="secondary"`＋`AppIcon Zap`「依目前範圍組卷抽考」→ 切到「單元自我評測」分區並帶入目前科目／單元（若沒有對應題組，顯示 `EmptyState`「目前範圍沒有自我評測題組」＋說明「可以先從錯題本開始複習。」）。
- 計數：篩選結果筆數以 `aria-live="polite"` 宣告（「符合條件 5 題」）。
- 390px：膠囊 `flex-wrap` 成多列，每顆仍 `min-h-12`；單元選單 `w-full`。

### 5.3 題目卡

- 版面：`>= 900px` 與助教並排 `grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4`；`< 900px` 單欄（題目卡在上、助教在下）。
- 每張卡是 `Card`（**不可點**；整張可點會與卡內按鈕衝突），由上而下：
  1. 頂列（`flex flex-wrap items-center justify-between gap-2`）：左＝`Chip`「數學｜多項式與三角比」＋ 錯因 `StatusPill tone="neutral"` × N；右＝`StatusPill tone="live"`「已克服 1 次」（數字來自 API，**不得**寫死分母）。
  2. 標題（`text-h2 font-bold text-text-primary break-words`）。
  3. 題目照片（僅安全檢查通過時渲染）：
     - 容器 `rounded-tile border border-border-subtle bg-surface-panel p-3`。
     - `<img class="mx-auto max-w-full h-auto rounded-tile" alt="數學 多項式與三角比 錯題照片">`；旋轉以 `transform: rotate(<θ>deg)` 套在圖片上，`transform-origin: center center`，`transition: transform 0.28s var(--ease-spring)`。
     - 照片以短效簽名 URL 載入（先向後端取得下載網址再放進 `src`）；**不得**把網址印在畫面、Toast 或 `title`，**不得**快取或重用（換題或重新整理要重新取得）。
     - 工具列（`role="toolbar"`＋`aria-label="題目照片檢視工具"`、`flex flex-wrap gap-2`）：`AppButton variant="secondary"`＋`AppIcon RotateCw`「旋轉 90°」（`aria-label="旋轉照片 90 度"`，`min-h-12 min-w-12`）；旋轉值只允許 `0/90/180/270`（重用 `lib/annotation-math.ts` 的 `rotateRight`＋`normalizeRotation`），**不得**送累加後的角度；旋轉後以 `aria-live="polite"` 宣告「已旋轉至 90 度」。
     - 未通過檢查前：顯示「安全檢查中…」（`aria-busy`）；隔離或失敗顯示對應訊息且**不得**顯示任何圖片內容。
  4. 詳解區（**預設遮蔽**）：
     - 遮蔽態容器：`rounded-tile border border-dashed border-border-control bg-surface-panel p-3 grid gap-3`：
       - 說明（`text-body text-text-secondary`）：「為避免只看解答產生「以為學會」的錯覺，預設先遮蔽詳解。」
       - 按鈕列（`flex flex-wrap gap-2`）：`AppButton variant="primary" role="student"`「我已自己重算，核對解法」＋ `AppButton variant="outline"`「向助教要逐步提示」。
       - 展開按鈕必備 `aria-expanded`＋`aria-controls`；展開後焦點**留在按鈕**（不得跳走），並以 `aria-live="polite"` 宣告「已展開詳解」。
     - 展開態容器：`rounded-tile border border-border-subtle bg-surface-elevated p-3 grid gap-3`：
       - 標題「正確解法與自我筆記」＋ 解法文字（`break-words`）。
       - 自我筆記（選填）：`<label for>`「我的解題筆記（選填）」＋ `<textarea rows={2}>`＋ `AppButton variant="ghost"`「儲存筆記」；成功 Toast「已儲存筆記」。
       - 結果按鈕：`AppButton variant="primary" role="student"`「這次自己寫對了（已克服 +1）」＋ `AppButton variant="outline"`「還需要再練一次」。按下後：前者累計已克服次數並更新膠囊（Toast「太棒了！已克服次數更新 ✓」）；後者把詳解收回遮蔽態（Toast「已保留在考前衝刺清單中」）。
  5. 隱私：錯題卡只給本人；不得出現他人資料或班級比較。
- 空狀態：`EmptyState`（`title="還沒有錯題"`、`description="按「10 秒拍題收錄錯題」，拍一張考卷照片就能開始。"`、`action`＝`AppButton variant="primary" role="student"`「10 秒拍題收錄錯題」）。篩選無結果時：`EmptyState`（`title="沒有符合篩選條件的錯題"`、`description="放寬科目、單元或錯因篩選即可看到更多題目。"`）。

### 5.4 逐步提示助教

- 容器：`Card`（`<aside>`，右欄；`< 900px` 單欄時在題目卡之後）。整塊受 `ModuleGate flag="aiTutor"`。
- 標題列：`SectionHeader`（`title="逐步提示助教"`、`action={<StatusPill tone="neutral">只給方向・不直接給答案</StatusPill>}`）。
- 說明（`text-body text-text-secondary`）：「針對目前選取的錯題提供最多 3 階引導問題，確認你真正動手算出來。」
- 目前題目（`rounded-tile border border-border-subtle bg-surface-panel p-3`、`break-words`）：「目前題目：餘式定理求二次多項式餘式」。
- 輸入框（選填）：`<label for>`「說說你卡在哪裡（選填）」＋ `<textarea rows={2}>`（上限 500 字）。未填時前端送出固定句「我需要下一步提示」（契約要求訊息至少 1 字）。
- 提示步驟（`grid gap-2`）：每階一塊 `rounded-tile border border-border-subtle bg-surface-panel p-3`，開頭粗體「第 N 階提示：」。**最多 3 階**；每次按鈕只取一階，前端把已取得的階數累積顯示。
- 按鈕列（`flex flex-wrap gap-2`）：
  - `AppButton variant="primary" role="student"`「給我下一步提示（第 2 / 3 階）」；第 3 階給完後改 `disabled`＋`aria-describedby`「已提供最多 3 階提示，請先動手算算看。」
  - `AppButton variant="outline"`＋`AppIcon RefreshCw`「換數字再練一題」（§5.5）。
- 降級（未設定模型或呼叫失敗）：區塊內 `role="status"`「目前未啟用 AI 模型，請先依課本或老師的提示自己推導。」並顯示後端提供的固定 3 階自檢問句（實測由後端 `buildFallbackHint` 產生）；**前端不得自造提示內容**、不得顯示錯誤代碼或模型名稱。
- 回應中的安全標記、分類與模式欄位**一律不得顯示**（它們是後端內部欄位，不是給學生看的）。
- **0 洩答（驗收必查）**：
  1. 提示區塊**不得**出現任何答案欄位或「直接看答案」按鈕。
  2. 提示文字由後端安全閘門把關；前端另以測試斷言「提示區塊文字不得包含該題解法文字」。
  3. 提示紀錄由後端留存；前端**不得**顯示任何稽核字眼。
- 切換題目：按題目卡的「向助教要逐步提示」→ 助教面板換題並把階數歸零（`aria-live="polite"` 宣告「已切換提示題目：<標題>」）。

### 5.5 變式練習

- 位置：助教卡內，按鈕下方。
- 容器：`rounded-tile border border-dashed border-border-control bg-surface-panel p-3`（AI 區塊中性色）。
- 內容：標題「同概念變式練習題」＋ 題目文字（`break-words`）＋ 說明「請在紙上或筆記本算一次，再回頭核對原題解法。」
- **不得**附答案；**不得**提供「看解答」按鈕。
- 「再換一題」：`AppButton variant="ghost"`＋`AppIcon RefreshCw`（實測變式端點可重複呼叫，按鈕直接渲染）；`loading` 時文字換成「處理中…」，成功後以 `aria-live="polite"` 宣告「已換一題」。

### 5.6 10 秒拍題收錄彈窗

- 入口：錯題本分區右上 `AppButton variant="primary" role="student"`＋`AppIcon Camera`「10 秒拍題收錄錯題」。
- 容器：既有 `Modal`（`wide`；標題「10 秒拍題收錄（零手打公式）」、說明「只選科目與單元、點 1–2 顆錯因晶片、拍一張題目照片就好。」）。
- 由上而下：
  1. 科目＋單元（`grid gap-3 min-[900px]:grid-cols-2`）：`<label for>`「科目」＋ `<select>`（選項來自 API，不得寫死；必填）；`<label for>`「對應單元」＋ `<input type="text">`（必填，1–120 字，錯誤訊息「請填寫對應單元」）。
  2. `<label for>`「一句話寫題目關鍵字」＋ `<input type="text">`（**必填**，1–200 字，契約要求；錯誤訊息「請填寫題目關鍵字」）。
  3. 錯因晶片：`role="group"`＋`aria-label="錯因"`，5 顆多選 `aria-pressed`；**至少 1 顆、最多 5 顆**（契約上限 5，UI 不得比契約更嚴），標籤文字寫「這題當時卡在哪裡？（建議點 1–2 顆）」。已選 5 顆時其餘 `disabled`＋`aria-describedby`「最多選 5 個錯因」；未選時送出以驗證訊息擋下（「請至少選擇 1 個錯因」）。**不得預設選中**。
  4. 照片（必填）：共用 `LearningBlocksPhotoUploader`（§10.3），狀態表同 §3.7。通過檢查後才顯示照片預覽。
  5. 旋轉：`AppButton variant="secondary"`＋`AppIcon RotateCw`「旋轉 90°」（`aria-label="旋轉照片 90 度"`、`min-h-12 min-w-12`）；正規化 `0/90/180/270`；`aria-live` 宣告目前角度。
  6. 頁尾：`AppButton variant="primary" role="student"`「存進我的錯題本」＋ `variant="ghost"`「取消」。照片未通過安全檢查時 primary `disabled`＋`aria-describedby`「照片安全檢查完成後才能儲存」。
- 成功：Toast「已收錄錯題到你的錯題本 ✓」；清單刷新；焦點移到新卡片標題（`tabIndex={-1}`＋`focus()`）；彈窗關閉。
- 10 秒目標的設計護欄：必填只有 5 項（科目、單元、題目關鍵字、錯因、照片），題目內容與解題筆記全部選填；欄位順序不得調整。

### 5.7 紙本複習卷預覽與下載

- 入口：錯題本分區 `AppButton variant="secondary"`＋`AppIcon Printer`「匯出紙本複習卷（題解分離）」。
- 容器：`Modal`（`wide`；標題「紙本段考複習卷（題目與詳解自動分頁）」、說明「配合學校與大考紙筆手感，匯出後可直接雙面列印寫在紙上，背面或末頁才看詳解。」）。
- 內容（摘要式預覽，**不嵌入 PDF 檢視器**）：
  - 「第 1 頁｜段考衝刺練習題（共 N 題・無答案版）」：每題一行「1. [數學・多項式與三角比] 餘式定理求二次多項式餘式」。
  - 分隔線。
  - 「第 2 頁｜詳解附錄（獨立頁，寫完再翻）」：每題一行解法摘要。
  - 範圍說明：匯出範圍＝目前篩選結果（科目／單元／錯因／今日建議），預覽開頭以 `StatusPill tone="neutral"` 顯示「匯出範圍：數學｜多項式與三角比・共 5 題」。
- 匯出範圍與上限：送出目前篩選結果的題目編號（一次最多 100 題）；超過時在彈窗顯示「一次最多匯出 100 題，請先縮小範圍」並 `disabled` 匯出按鈕。範圍內 0 題時不開彈窗，改顯示 `EmptyState`「目前範圍沒有可匯出的錯題」。
- 匯出狀態與下載：輪詢紙本匯出紀錄端點（`lib/use-export-polling.ts`），狀態表與下載規則同 §3.10 第 6–7 點；按鈕文字「下載紙本複習卷（PDF）」。**紙本複習卷沒有 4 MB 檢核**（契約沒有這個欄位），只顯示檔案大小。
- 頁尾：`AppButton variant="ghost"`「關閉」。
- 隱私：匯出內容只含本人錯題；不得含他人資料、不得含錯因統計或班級資訊。

### 5.8 三態與 disabled

| 情況 | 畫面 |
| --- | --- |
| 載入中 | `Skeleton rows={3}`＋`label="錯題資料載入中"` |
| 載入失敗 | `ErrorState`＋重試 |
| 無錯題／篩選無結果 | §5.3 的兩個 `EmptyState` |
| 提示已 3 階 | 按鈕 `disabled`＋`aria-describedby` |
| 照片檢查中 | 儲存鈕 `disabled`＋`aria-describedby` |
| 匯出處理中 | `aria-busy`＋「彙整中…」 |
| `aiTutor` 關閉 | 助教與變式練習**整塊不渲染**；題目卡的「向助教要逐步提示」按鈕也**不渲染**（不是 disabled） |

### 5.9 隱私紅線（驗收必查）

DOM 不得出現：他人姓名／學號／ID、班級排名、教師端控制項、匿名熱點統計、自我評測分數（除本人）、下載 URL、雜湊值、ISO 時間字串、稽核字眼。

---

## 6. 單元自我評測與班級匿名概念熱點

### 6.1 學生端：作答與答錯一鍵轉錯題

- 位置：`/student/error-notebook` 的第二個分區「單元自我評測」（不新增路由，與導覽晶片「錯題本與自測」一致）。
- 標題列：`SectionHeader`（`title="單元自我評測"`、`action={<StatusPill tone="neutral">個人練習・不計入正式成績</StatusPill>}`）。
- 說明（`text-body text-text-secondary`）：「這份練習只給你自己看，不會計入成績，也不會讓家長或老師看到你的每一題。」
- 題組清單：每張卡（`Card`）＝ `Chip`「高二數學｜多項式」＋ 標題（`text-title font-bold`）＋ 題數＋ 狀態 `StatusPill`（`尚未作答` neutral／`已作答・答對 2 / 3 題（僅自己可見）` neutral）。整張卡是 `<button type="button">`（`min-h-12`、`focus-ring`、`aria-pressed`）。
- 作答：
  - 每題一塊 `rounded-tile border border-border-subtle bg-surface-panel p-3`：`text-title font-bold` 題幹＋ `<fieldset>`＋`<legend class="sr-only">`＋ 選項 radio（每個選項列 `min-h-12` 整列可點；`<label>` 包住 `<input type="radio">`）。
  - **不得預設勾選**（§1.3 第 20 項）。
  - 送出：`AppButton variant="primary" role="student"`「送出自我評測」；未答完時 `disabled`＋`aria-describedby`「還有 N 題沒有作答」。
- 結果（`rounded-tile border border-border-subtle bg-surface-elevated p-3`，`role="status"`）：
  - 標題「自我檢核完成：答對 2 / 3 題（本結果不計入正式成績）」。
  - 建議文案：有錯題時「建議把答錯觀念一鍵收進錯題本，考前直接從科目與單元篩選複習。」；全對時「觀念掌握穩定！可把剩餘難題加入錯題本衝刺。」
  - `AppButton variant="secondary"`「把答錯題目一鍵收進我的錯題本」（**僅有錯題時渲染**）；成功 Toast「已把答錯題目收進「我的錯題本」✓」＋ 按鈕改 `disabled`「已收進錯題本 ✓」＋ `aria-live` 宣告。
- 隱私：結果只顯示給本人；**不得**顯示班級平均、排名、他人作答、匿名熱點。
- 三態：載入 `Skeleton`；失敗 `ErrorState`＋重試；無題組 `EmptyState`（`title="目前沒有自我評測題組"`、`description="老師建立題組後會出現在這裡。"`）。

### 6.2 教師端：建立與查看

- 掛載：`/teacher/courses` 既有內容之後新增一區塊 `TeacherSelfAssessmentPanel`（不新增路由），整塊受 `ModuleGate flag="selfAssessmentErrorlog"`。
- 標題：`SectionHeader`（`title="概念自我評測與班級匿名熱點"`）＋ 說明「老師看得到全班哪個觀念最易卡關，但永遠看不到個人單題錯誤。」
- 課程選擇：沿用既有篩選膠囊（教師色），選中後才渲染下方內容；未選課程時 `EmptyState`（`title="請先選擇班級"`、`description="選一個班級就能建立自我評測或查看匿名熱點。"`）。
- 建立：`AppButton variant="outline"`「＋ 新增自我評測」→ `Modal`（`wide`；標題「新增概念自我評測」）：
  1. 科目（`<input>`，必填）、單元（`<input>`，必填）、標題（`<input>`，必填）、階段（`role="radiogroup"`：`課前`／`課後`／`練習`）。
  2. 題目清單：每題一塊 `rounded-tile border border-border-subtle bg-surface-panel p-3`：
     - 題幹（`<textarea rows={2}>`，必填）。
     - 選項 2–4 個（`<input>`，必填）＋ 正解（radio 選取，必填；`aria-label="第 N 題正解"`）。
     - 概念標籤（`<input>`，必填；說明「概念標籤會用來彙整班級匿名熱點」）。
     - 詳解（`<textarea rows={2}>`，選填）。
     - `AppButton variant="ghost"`「移除題目」（需 `Modal` 確認）。
     - `AppButton variant="outline"`「＋ 新增題目」。
  3. 頁尾：`AppButton variant="primary" role="teacher"`「建立自我評測」＋ `variant="ghost"`「取消」；驗證未過時 primary `disabled`＋`aria-describedby` 說明缺哪一項。
  4. 成功：Toast「已建立自我評測，學生作答後才會出現匿名熱點」。
- 查看（唯讀）：題組清單（每張卡：科目｜單元、標題、題數、已作答人數）＋ 選中題組的匿名熱點（§6.3）。
- 教師端**不得**看到：任何學生的作答明細、單題對錯、個人分數、學生姓名對應的錯誤概念。

### 6.3 匿名門檻的呈現（`< 5` 人遮蔽）

- 資料來源：後端回傳的隱私門檻旗標與統計陣列；**不得**前端依人數自行判斷。
- **達門檻**（作答人數 >= 5）：
  - 頂端 `StatusPill tone="live"`「已練習 24 人（達匿名門檻 ✓）」＋ 說明「可作為講解參考」。
  - 熱點列表（`grid gap-2`）：每列一塊 `rounded-tile border border-border-subtle bg-surface-panel p-3`：
    - 概念標籤（`text-title font-bold`）＋ 錯誤率（`tabular-nums`「62%」）。
    - 迷你條（`h-2`、`role="progressbar"`、`aria-label="<概念> 錯誤率"`）。
    - 錯因分布文字：「錯因集中：觀念模糊 62%」（`text-body text-text-secondary`）。
  - 排序固定由高到低；**不得**顯示學生姓名、學號、ID。
- **未達門檻**（作答人數 < 5）：
  - 頂端 `StatusPill tone="lock"`「作答人數未滿 5 人：暫不顯示班級概念分布」＋ 說明「人數達 5 人以上才會呈現，避免從統計猜到個人。」
  - **整塊熱點列表不渲染**（不是空狀態、不是 0%、不是「暫無資料」）。
  - `role="status"`（不是 `role="alert"`）。
- 不得提供「匯出熱點」「下載統計」之類的入口（避免把匿名統計帶出系統）。

### 6.4 三態與 disabled

| 情況 | 畫面 |
| --- | --- |
| 載入中 | `Skeleton rows={2}` |
| 載入失敗 | `ErrorState`＋重試 |
| 無題組 | `EmptyState`（`title="還沒有自我評測題組"`、`description="按「＋ 新增自我評測」建立第一份。"`） |
| 未達匿名門檻 | §6.3 的門檻說明（不是錯誤） |
| 建立表單驗證未過 | primary `disabled`＋`aria-describedby` |

### 6.5 隱私紅線（驗收必查）

- 學生端 DOM 不得出現：班級平均、排名、他人作答、匿名熱點、教師端控制項。
- 教師端 DOM 不得出現：學生單題對錯、個人自測分數、姓名與錯誤概念的對應。
- 家長端不得出現任何自我評測資料。

---

## 7. 家長端 `/parent/reports` 正向自主進度摘要卡

- 位置：`ParentReportsPage` 既有「孩子作業與評量進度」之後新增一區塊 `ParentLearningBlocksPanel`（不新增路由）。
- **三個條件同時成立才渲染**：`parentDigest` 開啟（`ModuleGate flag="parentDigest"`）＋ 已選取孩子 ＋ 親子綁定狀態為已核准。未核准時沿用既有 `EmptyState`（「尚無已核准的親子綁定」），**不得**顯示任何自主學習資料。
- 版面（390px 手機優先）：
  1. `Card`：標題「孩子自主學習與複習進度」＋ 說明「只呈現投入與正向進度；不顯示每一題對錯、成績與班級排名。」＋ `StatusPill tone="lock"`「已核准親子綁定 ✓」。
  2. 自主學習時數（`rounded-tile border border-border-subtle bg-surface-panel p-3`）：
     - `Stat`「12 / 18 小時」（`tabular-nums`）＋ 標籤「自主學習累計時數」。
     - 迷你進度條（`role="progressbar"`、`aria-label="自主學習時數"`）。
     - 一行文字：`StatusPill tone="live"`「本週已有紀錄」或 `StatusPill tone="neutral"`「本週尚未紀錄」。**不得**用 `warn`、不得加催促語氣、不得提供按鈕。
  3. 錯題自主複習（`rounded-tile border border-border-subtle bg-surface-panel p-3`）：
     - `Stat`「8 題」＋ 標籤「本週自主複習題數」；`Stat`「5 題」＋ 標籤「本週已克服題數」。
     - 一行文字：`StatusPill tone="neutral"`「複習紀錄只呈現題數，不顯示題目內容。」
- 只呈現這四個數字（累計時數、目標時數、本週有無紀錄、本週複習題數與已克服題數），全部來自 API；**不得**前端自算。
- 三態：載入 `Skeleton rows={2}`；失敗 `ErrorState`＋重試；無資料 `EmptyState`（`title="還沒有自主學習紀錄"`、`description="孩子開始每週紀錄後，這裡會顯示投入進度。"`）。
- 隱私（驗收必查）：不得出現單題錯題、錯因、自我評測分數、老師回饋全文、班級排名、班級平均、其他同學、下載或匯出入口、教師端控制項。
- 不得提供「催繳」「提醒老師」「聯絡老師」之類的動作（避免家長端產生未定義的後端行為）。

---

## 8. 響應式規格（1440×900 / 1180×820 / 390×844）與零水平溢位

### 8.1 斷點策略

- 一律用 **viewport media query**（Tailwind v4 預設 `sm 640`／`md 768`／`lg 1024`／`xl 1280`），不用 container query。
- 雙欄與並排另需 `900px` 門檻：Tailwind 無此斷點，用任意變體 `min-[900px]:`／`max-[899px]:`（尺寸不是色碼，不觸紅線）。

### 8.2 三載具配置

| 載具 | 驗收尺寸 | 導覽 | `/student/self-directed` | `/student/error-notebook` | `/teacher/self-directed` | 家長端 |
| --- | --- | --- | --- | --- | --- | --- |
| 桌機 | `1440×900` | 72px Icon Rail | 雙欄 `minmax(0,1.05fr) minmax(0,1fr)`、`gap-4`；主卡按鈕與標題同列 | 雙欄 `minmax(0,1.3fr) minmax(0,1fr)`；篩選列單列 | 雙欄 `minmax(0,1fr) minmax(0,1.05fr)` | 既有側邊欄＋單欄 |
| 平板橫向 | `1180×820` | 72px Icon Rail | **雙欄維持**（里程碑左、微紀錄右），兩欄各自 `min-w-0`；主卡按鈕換行到標題下方 | **雙欄維持**（題目卡左、助教右）；助教欄較窄，提示文字 `break-words`；篩選膠囊 `flex-wrap` 兩列 | **雙欄維持**（名單左、詳情右）；點撥片語 `flex-wrap` | 單欄 |
| 手機 | `390×844` | 底部 Tab Bar（66px＋safe-area） | **單欄堆疊**（主卡 → 里程碑 → 微紀錄）；主卡按鈕 `w-full` 堆疊；週次與時數改單欄；送出鈕改底部固定動作列；彈窗自動為底部滑出卡 | **單欄堆疊**（題目卡 → 助教）；篩選膠囊多列；單元選單 `w-full`；彈窗自動為底部滑出卡 | **單欄堆疊**（名單 → 詳情）；選中學生後捲到詳情並移焦點；點撥片語 `flex-wrap` | 單欄 |

- 底部固定動作列（僅 `< 900px`，只用於微紀錄送出）：`sticky bottom-[var(--tabbar-height)]`＋`pb-[calc(env(safe-area-inset-bottom)+0.5rem)]`＋`bg-surface-elevated`＋上邊框；不得遮住 Tab Bar、不得遮住內容最後一列。
- 次導覽晶片列在學生空間會從 8 顆變 10 顆（新增「自主學習」「錯題本與自測」）；`SpaceChips` 已是 `flex-wrap`，390px 會排成 3–4 行，**不得**改成橫向捲動，也不得因此造成頁面水平溢位。

### 8.3 零水平溢位規則（每頁必做）

沿用 M8.5-A §7.3 全部 9 條，本規格再補 6 條：

1. 所有 flex／grid 子項加 `min-w-0`。
2. 文字容器 `break-words`；長字串（計畫標題、單元名、題目標題、檔名、摘要、提示文字、片語）用 `truncate` 或 `line-clamp-2/3`，並以 `title`／`aria-label` 提供完整文字。
3. 禁止固定寬度（`w-[360px]` 這類）；改用 `w-full max-w-*` 或 `minmax(0,1fr)`。
4. 圖示、色點、縮圖、徽章用 `shrink-0`。
5. 表格 `table-layout: fixed`＋`w-full`（本規格預期沒有表格；若實作需要表格，`< 900px` 一律改卡片）。
6. 工具列、篩選膠囊、錯因晶片、點撥片語、附件列一律 `flex-wrap`。
7. 照片與縮圖一律 `max-w-full h-auto`；旋轉 90°／270° 後仍不得溢出容器（容器需 `overflow` 不設 `hidden` 來掩蓋，改以 `max-w-full` 與容器寬度自然裁切；必要時外層允許內部捲動僅限 `lg:` 以上）。
8. **不得**嵌入 PDF 檢視器（`iframe`／`object`／`embed`）；預覽一律摘要式。
9. 彈窗內容在 390px 以底部滑出卡呈現，內部捲動由 `BottomSheet` 既有 `max-h-[86dvh] overflow-y-auto` 處理；不得再加一層水平捲動。
10. 週次選單與時數輸入在 390px 必須單欄堆疊（`grid-cols-1`），不得並排。
11. 進度條、迷你條一律 `w-full`，不得寫固定寬度。
12. 驗收：`document.documentElement.scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`（390／1180／1440）；**不得**用 `overflow-x: hidden` 過關，也不得在 `html`／`body`／外殼容器加 `overflow: hidden`。

---

## 9. 無障礙（WCAG 2.1 AA）

1. **對比度**：全部沿用 §2.4 實算表；文字 >= 4.5:1、控制項邊框與焦點環 >= 3:1。已知不可用的組合（`--accent-lock`／`--accent-live` 配自己的淡底、`--border-subtle` 當控制項邊框）一律禁用。
2. **鍵盤**：每頁第一個 Tab 目標是「跳至主要內容」（`AppShell` 既有）；焦點順序依視覺順序；不得用 `tabindex > 0`；整張可點的卡用 `<button>`／`<a>`（不得 `<div onClick>`）。
3. **焦點可見**：焦點環一律 3px `outline-accent-primary`＋2px 偏移（`AppButton`／`focus-ring` 既有）；篩選膠囊、錯因晶片、旋轉鈕、radio 選項列、週次選單都必須有可見焦點環。
4. **對話框**：用既有 `Modal`（`role="dialog"`＋`aria-modal`＋`aria-labelledby`、開啟時焦點移入、Tab 循環、`Esc` 關閉、關閉後焦點回到觸發鈕）。五個彈窗都適用。
5. **頁籤**：`/student/error-notebook` 的分區頁籤用 `role="tablist"`／`role="tab"`／`role="tabpanel"`＋`aria-selected`＋左右方向鍵。
6. **開關**：本規格沒有 `role="switch"` 控制項；若實作需要（例如「只顯示今日建議回顧」改用開關），一律 `role="switch"`＋`aria-checked`＋`aria-labelledby`。
7. **群組**：狀態晶片、錯因晶片、科目膠囊、起步範本一律 `role="group"`＋`aria-label`＋每顆 `aria-pressed`；選中不得只靠顏色（另有框線色與字重）。
8. **熱區**：所有互動元素 `getBoundingClientRect()` 寬高 >= 48px（含旋轉鈕、晶片、radio 標籤列、週次選單、時數輸入、移除階段鈕）。
9. **色彩非唯一載體**：狀態＝`StatusPill`（色點＋文字）；階段＝文字＋迷你進度條；選中＝框線＋字重＋`aria-pressed`。
10. **即時宣告**：上傳與安全檢查狀態、匯出狀態、篩選筆數與膠囊數字變化、提示階數、旋轉角度、Toast 用 `aria-live="polite"`；錯誤用 `role="alert"`。宣告只播報摘要，不整頁重播。
11. **非錯誤不得用 `role="alert"`**：卡關、兩週未紀錄、超過 4 MB、未達匿名門檻、空狀態、完成狀態一律不用 `role="alert"`。
12. **減少動態**：`prefers-reduced-motion` 時停用旋轉、進度條與展開補間（走既有 `springTransition(true)` 或 `transition: none`）。
13. **表單**：每個輸入框有 `<label for>` 或 `aria-label`；錯誤訊息以 `aria-describedby` 關聯並設 `aria-invalid="true"`；必填欄位在標籤寫「（必填）」或以 `aria-required="true"` 宣告。
14. **進度**：`role="progressbar"`＋`aria-valuemin`／`aria-valuemax`／`aria-valuenow`＋`aria-valuetext`；旁邊必有文字數值。
15. **遮蔽詳解**：展開鈕 `aria-expanded`＋`aria-controls`；展開後焦點留在按鈕；內容區不得用 `aria-hidden` 殘留。
16. **圖片**：題目照片與實作照片的 `alt` 需含科目／單元／週次與內容描述（例：「數學 多項式與三角比 錯題照片」「第 12 週實作照片」）；裝飾圖 `alt=""`。
17. **語意與圖示**：`lang="zh-Hant"`（既有）；圖示一律 `aria-hidden`（`AppIcon`）；不得用 emoji 當圖示。
18. **焦點管理**：切換篩選、切換學生、新增錯題、核准後，焦點必須落在使用者下一步會操作的位置（不得跳回頁首、不得消失）。
19. **表格**：本規格預期沒有表格；若實作需要，`scope="col"`／`scope="row"` 必備。
20. **鍵盤替代**：旋轉、展開、提示階數、錯因多選都必須能用鍵盤完成；不得要求拖曳或長按。

---

## 10. 元件清單與檔名建議（給 `minimax-m3.1`，對應計畫 §5 Task 8）

### 10.1 重用（不得另寫一套）

| 既有元件／模組 | 本規格的用途 | 注意事項 |
| --- | --- | --- |
| `Card`（`components/ui/Card.tsx`） | 計畫主卡、里程碑卡、微紀錄卡、題目卡、助教卡、題組卡、家長摘要卡 | 需要自訂內距時用 `flush`，不要傳 `p-0` |
| `SectionHeader` | 每個區塊的標題列（右側放 `Chip`／`StatusPill`） | 標題用 `text-h2`，不要自寫 `<h2>` 樣式 |
| `PageTitleCard` | 三個新頁面的頁首（`role` 依角色） | 學生 `role="student"`、教師 `role="teacher"`、家長沿用既有 |
| `Row` | 每週紀錄清單列、家長端數據列（**唯讀**列） | `Row` 沒有 `className` 與 `aria-pressed`；需要選中態時自寫 `<button>`（§4.3），**不得**改 `Row` |
| `Tile` | 只有「可點入口磚」可用（例：題組卡若做成入口） | 里程碑、提示步驟、變式題、遮蔽詳解等**不可點**區塊**不得**用 `Tile`（它是 `<button>`／`<Link>`），改用同 token 的 `div` |
| `Stat` | 家長端數字、教師端統計數字 | 數字用 `tabular-nums` |
| `AppButton` | 全部按鈕 | 每畫面最多一個 `primary`；`primary` 要帶 `role`；icon-only 要給 `aria-label`；`loading` 文字為「處理中…」 |
| `Chip` | 中性膠囊（類別、科目｜單元、「4 階段進度・可隨時微調」） | 不得用 `Chip` 表示狀態 |
| `RoleBadge` | 需要角色徽章時（頁首已由 `PageTitleCard` 提供，通常不需要） | — |
| `StatusPill` | 全部狀態（`live`／`lock`／`warn`／`neutral`） | 淡底文字維持 `--text-primary`；不得自刻狀態膠囊 |
| `CountBadge` | 本規格不需要（錯題本不用未讀數） | — |
| `Modal`／`BottomSheet` | 五個彈窗（新增計畫書、期中微調、成果報告預覽、拍題收錄、紙本複習卷預覽）＋ 核准確認＋ 建立自我評測 | `< 768px` 自動為底部滑出卡；內容較寬用 `wide`；不得自刻遮罩 |
| `EmptyState` | 各頁空狀態 | 最多 2 顆按鈕；說明要寫「為什麼空＋下一步」 |
| `Skeleton` | 各頁載入 | `label` 要寫實際載入什麼（例：「錯題資料載入中」） |
| `ErrorState` | 各頁錯誤 | 已有 `role="alert"`＋重試鈕；不得自刻錯誤卡 |
| `ModuleGate`／`useModuleFlags` | 5 個旗標（`selfDirectedPlan`／`selfAssessmentErrorlog`／`aiTutor`／`portfolioDraft`／`parentDigest`） | 旗標關閉＝子層不存在 |
| `AppIcon`＋`lucide-react` | 全部圖示 | 一律 `aria-hidden`；不得用 emoji；建議圖示：`Camera`、`Upload`、`RotateCw`、`Sparkles`、`CalendarClock`、`FileDown`、`Printer`、`Zap`、`CheckCircle2`、`LifeBuoy`、`Filter`、`ChevronDown`、`EyeOff`、`Eye`、`Lightbulb`、`BookOpen`、`Users`、`ShieldCheck`、`Clock`、`AlertCircle`、`Plus`、`Trash2`、`Save`、`RefreshCw`、`FileText`、`Target` |
| `roleTheme` | 角色色 class（`frame`／`strong`／`soft`／`solid`／`onSolid`） | 不得寫死色碼 |
| `lib/module-flags.ts` | 旗標名與預設 | 不得另開一份旗標對照 |
| `lib/nav-items.ts` | 導覽晶片與 `spaceForPath` | 新增晶片要跟著旗標過濾（§10.5） |
| `lib/annotation-math.ts` | 錯題照片旋轉（`rotateRight`／`normalizeRotation`／`RotationDeg`） | **不得**另寫旋轉正規化 |
| `lib/assignment-labels.ts` | 日期（`formatDateTime`）與檔案大小（`formatFileSize`）格式 | 直接 import，**不得**複製一份 |
| `apiClient`＋`getToken` | 所有 API 呼叫 | 不得另寫 fetch 封裝 |
| `@comclass/ui` 的 `useToast()` | 全部 Toast | 不得自刻 Toast |
| 既有篩選膠囊 class（`SchedulePageView`／`CourseModuleFlagsPanel`） | 篩選膠囊、狀態晶片、錯因晶片、起步範本 | 只換角色色；不得另寫一套 |

### 10.2 新增頁面

| 檔案 | 路由 |
| --- | --- |
| `apps/web/src/pages/student/StudentSelfDirectedPage.tsx` | `/student/self-directed` |
| `apps/web/src/pages/student/StudentErrorNotebookPage.tsx` | `/student/error-notebook` |
| `apps/web/src/pages/teacher/TeacherSelfDirectedPage.tsx` | `/teacher/self-directed` |

家長端與教師端自我評測不新增頁面：`ParentReportsPage` 掛 `ParentLearningBlocksPanel`；`TeacherCoursesPage` 掛 `TeacherSelfAssessmentPanel`。

### 10.3 新增元件（`apps/web/src/components/learning-blocks/`）

**共用**：`LearningBlocksPhotoUploader.tsx`（照片上傳＋安全檢查輪詢＋旋轉，微紀錄與拍題收錄共用）、`MilestoneList.tsx`（階段唯讀顯示，學生端與教師端共用）、`MilestoneEditor.tsx`（階段可編輯，新增計畫書與期中微調共用）、`ExportStatusPanel.tsx`（匯出狀態＋下載，成果報告與紙本複習卷共用）、`CauseChips.tsx`（錯因晶片，篩選與收錄共用）。

**學生端自主學習**：`SelfDirectedPlanCard.tsx`、`HoursProgress.tsx`、`RevisionHistory.tsx`、`WeeklyLogForm.tsx`、`WeeklyLogList.tsx`、`NewPlanModal.tsx`、`PlanRevisionModal.tsx`、`PlanExportModal.tsx`。

**教師端**：`GuidanceRadarFilters.tsx`、`GuidanceStudentList.tsx`、`GuidanceStudentDetail.tsx`、`GuidancePhraseButtons.tsx`、`ApprovePlanModal.tsx`、`TeacherSelfAssessmentPanel.tsx`、`SelfAssessmentEditorModal.tsx`、`ConceptHotspotList.tsx`。

**學生端錯題本與自測**：`ErrorNotebookFilters.tsx`、`ErrorEntryCard.tsx`、`SolutionReveal.tsx`、`StepHintPanel.tsx`、`VariantPracticeBox.tsx`、`CaptureErrorModal.tsx`、`PrintExportModal.tsx`、`SelfAssessmentList.tsx`、`SelfAssessmentRunner.tsx`、`SelfAssessmentResult.tsx`。

**家長端**：`ParentLearningBlocksPanel.tsx`。

### 10.4 新增 lib

| 檔案 | 內容 |
| --- | --- |
| `apps/web/src/lib/learning-blocks-labels.ts` | 單一真相：每週紀錄狀態標籤與 tone、計畫狀態標籤、教師雷達狀態標籤、錯因清單（5 顆）、起步範本（4 類）、點撥片語（4 顆）、類別標籤、禁用字眼清單（供測試斷言）。各元件不得各自硬寫。 |
| `apps/web/src/lib/use-export-polling.ts` | 匯出輪詢 hook（單一 `setTimeout` 遞迴、每 3 秒、上限 60 秒、卸載清除），成果報告與紙本複習卷共用。 |

### 10.5 掛載點

- `apps/web/src/lib/nav-items.ts`：
  - 學生 space 晶片新增 `{ label: '自主學習', href: '/student/self-directed' }`（`flags.selfDirectedPlan` 為真才渲染）與 `{ label: '錯題本與自測', href: '/student/error-notebook' }`（`flags.selfAssessmentErrorlog` 為真才渲染）。
  - 教師 space 晶片新增 `{ label: '自主學習指導', href: '/teacher/self-directed' }`（`flags.selfDirectedPlan` 為真才渲染）。
  - `spaceForPath` 補三條明確判斷（三條都回傳 `'space'`），避免日後被改壞。
  - 既有 `recordingMakeup` 的過濾行為**不得**改動。
- `apps/web/src/App.tsx`：三條路由（沿用既有 lazy／`RoleShell` 包法）。
- `apps/web/src/pages/parent/ParentReportsPage.tsx`：新增自主學習與複習進度區塊。
- `apps/web/src/pages/teacher/TeacherCoursesPage.tsx`：新增概念自我評測與匿名熱點區塊。
- `packages/design-tokens/src/tokens.css` 與 `apps/web/src/styles/app.css`：**不需修改**（本規格不新增 token）。

### 10.6 建議實作順序

1. `lib/learning-blocks-labels.ts`（含測試）→ `lib/use-export-polling.ts`（含測試）。
2. 共用元件：`LearningBlocksPhotoUploader`、`MilestoneList`、`MilestoneEditor`、`ExportStatusPanel`、`CauseChips`。
3. 學生端自主學習：主卡 → 里程碑 → 微紀錄表單 → 每週紀錄清單 → 三個彈窗。
4. 教師端雷達：篩選膠囊 → 名單 → 詳情 → 點撥片語 → 核准彈窗。
5. 學生端錯題本：篩選列 → 題目卡（含遮蔽詳解）→ 拍題收錄彈窗 → 助教與變式 → 紙本複習卷彈窗。
6. 自我評測：學生端分區 → 教師端建立與匿名熱點。
7. 家長端區塊。
8. RTL 測試（>= 24 cases，計畫 Task 8）＋ 三載具零溢位截圖檢查。

---

## 11. 驗收 checklist

### 11.1 視覺與響應式

- [ ] `390×844`、`1180×820`、`1440×900` 三載具 `scrollWidth <= clientWidth`，且未使用 `overflow-x: hidden`。
- [ ] `1180×820` 三個新頁面維持雙欄；`390×844` 單欄堆疊。
- [ ] 週次選單與時數輸入在 390px 為單欄；篩選膠囊、錯因晶片、點撥片語在 390px 換行且每顆 `min-h-12`。
- [ ] 學生空間晶片列變 10 顆後，390px 仍無水平溢位。
- [ ] 照片旋轉 90°／270° 後不溢出容器；照片一律 `max-w-full h-auto`。
- [ ] 畫面上沒有任何 PDF 檢視器（`iframe`／`object`／`embed`）。

### 11.2 色彩與對比

- [ ] TSX 與 CSS 無硬編碼色碼（ESLint `comclass/no-hardcoded-color` 零違規）。
- [ ] 未新增 token、未新增色相；未使用 `--tag-*` 表示狀態／錯因／角色／AI；未使用 `--role-*` 表示非角色語意。
- [ ] 淡底上的文字一律 `--text-primary`＋色點；未使用 `--accent-lock`／`--accent-live` 當淡底文字色。
- [ ] 狀態 tone 與 §2.3 的對照一致（卡關＝`lock`、兩週未紀錄＝`lock`、超過 4 MB＝`lock`、未達匿名門檻＝`lock`；`warn` 只出現在真的失敗）。
- [ ] 無 `linear` 緩動（ESLint `comclass/no-linear-easing` 零違規；CSS 人工確認用 `--ease-spring`）；無 `transition-all`。

### 11.3 互動與熱區

- [ ] 所有互動元素 `getBoundingClientRect()` 寬高 >= 48px（含旋轉鈕、晶片、radio 標籤列、週次選單、時數輸入、移除階段鈕）。
- [ ] 旋轉只產生 `0/90/180/270`；送出值符合契約。
- [ ] 每週紀錄狀態、錯因、起步範本皆未預設選中；送出前以驗證訊息擋下。
- [ ] 提示最多 3 階，第 4 次按鈕 `disabled`＋`aria-describedby`。
- [ ] 詳解預設遮蔽；展開後焦點留在按鈕。
- [ ] 照片未通過安全檢查前：不可送出、不可儲存、不可預覽。
- [ ] 匯出未完成前：下載鈕不渲染或 `disabled`；後端未完成時回 404 的情境有白話訊息。

### 11.4 角色與隱私

- [ ] 學生端與家長端 DOM 無教師端控制項（核准、點撥片語、解除卡關、建立自我評測、匿名熱點）。
- [ ] 學生端 DOM 無班級排名、他人資料、匿名熱點、自我評測的班級統計。
- [ ] 教師端 DOM 無學生單題錯題、錯因、自我評測分數、姓名與錯誤概念的對應。
- [ ] 自我評測作答人數 `< 5` 時，教師端熱點列表整塊不渲染（不是 0%、不是空圖表）。
- [ ] 家長端只在 `parentDigest` 開啟且親子綁定已核准時渲染，且只出現四個數字。
- [ ] 旗標關閉時對應功能不渲染（`selfDirectedPlan`／`selfAssessmentErrorlog`／`aiTutor`／`portfolioDraft`／`parentDigest`）。
- [ ] 沒有後端契約的按鈕不渲染（解除卡關）。

### 11.5 文案

- [ ] 前端可見字串無 `self_directed_plan`、`self_assessment_errorlog`、`ClamAV`、`EXIF`、`RLS`、`Socratic`、`Spaced Repetition`、`M8.5`、`M8A`、`Rubric`、`RAG`、`SHA-256`、`不可否認`、`peer_review` 等字眼（完整清單見 §1.4）。
- [ ] 無簡體字（`pnpm check:zh-hant` 通過）；無 emoji 當圖示。
- [ ] 下列字串逐字一致：`每週 30 秒微紀錄（隨手記・不補寫）`、`進行順利`、`卡關求助`、`微調方向`、`檔案已安全上傳 ✓`、`安全檢查中…`、`我已自己重算，核對解法`、`逐步提示助教`、`換數字再練一題`、`10 秒拍題收錄（零手打公式）`、`紙本段考複習卷（題目與詳解自動分頁）`、`個人練習・不計入正式成績`、`作答人數未滿 5 人：暫不顯示班級概念分布`、`孩子自主學習與複習進度`。
- [ ] 統一寫「台灣」，未混用「臺灣」；時間格式為 `MM/DD HH:mm`，無 ISO 字串。
- [ ] 畫面未宣稱未實作的功能（無「已自動去陰影」之類字眼）。

---

## 12. 待確認事項（給 `t6`／業主）

1. **解除卡關端點**：原型有「確認進度並解除卡關警示」，但計畫 §3.1 的教師端只有查詢、核准、回饋三個端點。本規格預設**不渲染**該按鈕。要不要補端點？若補，回饋端點是否帶一個「解除卡關」旗標？
2. **里程碑階段數上限**：計畫寫「4 階段」，但 `milestones` 是 JSON 陣列、沒有硬上限。UI 預設 4 階段並可增減，上限要定幾個？
3. **週次上限**：契約允許 1–36 週，計畫書以 18 週為主。UI 依計畫週數產生選單；計畫週數上限是否就是 36？
4. **已克服次數的目標**：原型寫「已克服 1 / 2 次」，契約沒有目標欄位。要不要顯示目標次數？若要，需契約提供（例如「連續兩次自己寫對算克服」）。
5. **每週紀錄可否同週多筆**：契約沒有 `(plan_id, week_no)` 唯一約束，本規格允許同週多筆並在選單加註「（已紀錄 N 小時）」。是否要改成同週只能一筆？
6. **照片是否必填**：拍題收錄彈窗本規格定為必填（科目、單元、錯因、照片）。若要允許純文字收錄，需要另開入口或放寬驗證。
7. **照片未通過安全檢查前是否可先送出文字紀錄**：本規格定為不可送出（避免照片被隔離卻已計時數）。若要允許「先送出文字、照片後補」，需要補一個掛照片的端點。
8. **4 MB 超限時是否仍可下載**：本規格定為仍可下載並以 `lock` 提醒（學校平台上限是 4 MB，不是系統限制）。是否要改成阻擋？
9. **家長端是否顯示本週複習的「已克服」題數**：計畫 §3.1 的家長摘要欄位包含本週複習題數與已克服題數，本規格兩個都顯示。是否只要其中一個？
10. **教師端自我評測掛載位置**：本規格掛在 `/teacher/courses` 的新區塊。是否要改成獨立路由（例：`/teacher/self-assessments`）並加導覽晶片？
11. **變式練習可否重複生成**：契約的變式端點是否允許同一題多次呼叫？若不允許，「再換一題」按鈕不渲染。
12. **AI 降級的固定 3 階自檢問句由誰提供**：計畫 §3.1 說無金鑰時降級為固定 3 階自檢問句。本規格要求由後端提供，前端不得自造題目；請確認後端會回傳。

---

## 附錄 A：可見文案與 `aria-label` 對照（實作直接取用）

| 位置 | 文案 |
| --- | --- |
| 學生頁標題 | 自主學習計畫／我的學習 |
| 學生頁說明 | 18 週計畫、每週 30 秒微紀錄與成果彙整都在這裡。 |
| 主卡按鈕 | 申請微調計畫／彙整成果報告 |
| 空狀態（無計畫） | 還沒有自主學習計畫／選一個起步範本，3 分鐘就能送出第一份計畫書。／`＋ 新增計畫書（3 分鐘範本）` |
| 時數 | 累計執行時數：12 / 18 小時／再完成 6 小時即可達標，彙整上傳學習歷程多元表現／已達 18 小時目標 ✓ 可隨時彙整成果報告 |
| 進度條 aria-label | 自主學習時數進度／`aria-valuetext="累計 12 小時，目標 18 小時"` |
| 里程碑 | 第 1–18 週階段里程碑／4 階段進度・可隨時微調／已完成・3 小時／進行中・3 / 5 小時／待進行・預計 4 小時／本階段 3 / 5 小時 |
| 微調 | 申請期中計畫微調（保留原版紀錄）／108 課綱重視學習調整過程，修改理由也會成為成果報告中的亮點。／為什麼需要調整原定進度或目標？／請填寫調整原因／保留原版並提交調整／期中計畫微調紀錄（保留歷次對照）／調整前／調整後／查看全部微調紀錄（共 N 筆） |
| 微紀錄 | 每週 30 秒微紀錄（隨手記・不補寫）／目前第 12 週／本週執行狀態／進行順利／卡關求助／微調方向／週次／本次時數（小時）／請輸入 0.5 到 12 之間的時數（以 0.5 小時為單位）／一句話記錄本週完成或卡住的地方／請填寫一句話紀錄／上傳實作照片（手機直傳）／圖片或文件不可超過 25MB／送出本週紀錄並累計時數／照片安全檢查完成後才能送出／每週紀錄只有你和指導老師看得到。 |
| 每週紀錄清單 | 最近每週紀錄／第 11 週・2 小時／附實作照片 ✓／老師已看過 ✓／查看全部每週紀錄（共 N 筆）／還沒有每週紀錄／填好上方表單，按「送出本週紀錄並累計時數」就完成。 |
| 新增計畫書 | 新增 18 週自主學習計畫書／選一個起步範本，改成自己的題目，3 分鐘就能送出。／起步範本／程式實作／語言自學／自然探究／人文田野／學習主題名稱／請填寫學習主題名稱／我想解決什麼問題／學習動機／請填寫學習動機／AI 幫我把點子拆成 18 週進度／草稿僅供參考，送出前可自由改寫每一階段。／目前未啟用 AI 模型，請直接編輯下方 4 階段模板／送出後將請指導老師審閱可行性與安全事項／送出計畫書給老師審核 |
| 階段編輯器 | 週次區間／目標／預計時數／`＋ 新增階段`／`aria-label="移除階段三"` |
| 成果報告 | 學習歷程多元表現報告預覽／單檔整合計畫書＋每週紀錄＋調整紀錄＋反思／檔案大小 1.8 MB（符合上傳 4 MB 限制 ✓）／檔案大小 5.2 MB（超過 4 MB 上限）／學校學習歷程平台的上限是 4 MB。建議減少照片張數或壓縮後再彙整；這個檔案仍然可以下載。／跨週自我反思／一、自主學習計畫書與期中微調對照／二、執行歷程與每週證據照片摘要／三、跨週自我反思與指導老師認證／產生成果報告／彙整中…／成果報告已準備好 ✓／下載成果報告（PDF）／加入學習歷程草稿／已加入學習歷程草稿 ✓／成果報告產生失敗，請再試一次／成果報告還沒準備好，請稍後再試 |
| 教師頁標題 | 自主學習指導／班級管理／先看卡關求助與待審核計畫書，用一鍵短語精準點撥，不當催繳機器。 |
| 雷達膠囊 | 全部（N）／待審核計畫書（N）／卡關／兩週未紀錄（N）／進行順利（N）／超過 14 天沒有新紀錄的學生也會出現在「卡關／兩週未紀錄」。 |
| 雷達名單 | 班級學生進度名單／待審核計畫書／卡關求助／兩週未紀錄／進行順利／累計 8 / 18 小時 |
| 雷達詳情 | 最新學生動態／一鍵點撥片語（點擊直接送出回覆）／方向可行，核准執行／建議縮小主題範圍／請補上實作照片紀錄／反思很具體，已確認進度／給學生的具體回饋（選填）／送出回饋／已送出指導回饋（N）／尚未送出指導意見。 |
| 核准 | 核准計畫書（進入執行階段）／核准計畫書／核准後學生可以開始每週微紀錄與期中微調。／給學生的話／已核准計畫書 ✓／這份計畫書已經核准 |
| 錯題本頁 | 錯題本與自測／我的學習／依段考範圍自主篩選；預設遮蔽詳解，先自己重算再核對。／我的錯題本／單元自我評測 |
| 篩選 | 全部科目／全部單元／單元／錯因篩選／觀念模糊／計算粗心／題意誤解／公式忘記／時間不夠／建議今日回顧 3 題／建議僅供參考；段考範圍請用上方科目與單元篩選。／依目前範圍組卷抽考／符合條件 5 題 |
| 題目卡 | 已克服 1 次／為避免只看解答產生「以為學會」的錯覺，預設先遮蔽詳解。／我已自己重算，核對解法／向助教要逐步提示／正確解法與自我筆記／我的解題筆記（選填）／儲存筆記／這次自己寫對了（已克服 +1）／還需要再練一次／旋轉 90°／`aria-label="旋轉照片 90 度"`／題目照片檢視工具／已旋轉至 90 度 |
| 助教 | 逐步提示助教／只給方向・不直接給答案／針對目前選取的錯題提供最多 3 階引導問題，確認你真正動手算出來。／目前題目：<標題>／第 N 階提示：／給我下一步提示（第 2 / 3 階）／已提供最多 3 階提示，請先動手算算看。／目前未啟用 AI 模型，請先依課本或老師的提示自己推導。／已切換提示題目：<標題> |
| 變式 | 換數字再練一題／同概念變式練習題／請在紙上或筆記本算一次，再回頭核對原題解法。／再換一題 |
| 拍題收錄 | 10 秒拍題收錄錯題／10 秒拍題收錄（零手打公式）／只選科目與單元、點 1–2 顆錯因晶片、拍一張題目照片就好。／科目／對應單元／請填寫對應單元／一句話寫題目關鍵字（可省）／這題當時卡在哪裡？（點 1–2 顆）／請至少選擇 1 個錯因／最多選 2 個錯因／存進我的錯題本／照片安全檢查完成後才能儲存 |
| 紙本複習卷 | 匯出紙本複習卷（題解分離）／紙本段考複習卷（題目與詳解自動分頁）／配合學校與大考紙筆手感，匯出後可直接雙面列印寫在紙上，背面或末頁才看詳解。／匯出範圍：<科目｜單元>・共 N 題／第 1 頁｜段考衝刺練習題（共 N 題・無答案版）／第 2 頁｜詳解附錄（獨立頁，寫完再翻）／下載紙本複習卷（PDF） |
| 自我評測（學生） | 單元自我評測／個人練習・不計入正式成績／這份練習只給你自己看，不會計入成績，也不會讓家長或老師看到你的每一題。／尚未作答／已作答・答對 2 / 3 題（僅自己可見）／送出自我評測／還有 N 題沒有作答／自我檢核完成：答對 2 / 3 題（本結果不計入正式成績）／把答錯題目一鍵收進我的錯題本／已收進錯題本 ✓ |
| 自我評測（教師） | 概念自我評測與班級匿名熱點／老師看得到全班哪個觀念最易卡關，但永遠看不到個人單題錯誤。／請先選擇班級／`＋ 新增自我評測`／新增概念自我評測／課前／課後／練習／概念標籤／概念標籤會用來彙整班級匿名熱點／`aria-label="第 N 題正解"`／建立自我評測／已建立自我評測，學生作答後才會出現匿名熱點 |
| 匿名熱點 | 已練習 24 人（達匿名門檻 ✓）／可作為講解參考／作答人數未滿 5 人：暫不顯示班級概念分布／人數達 5 人以上才會呈現，避免從統計猜到個人。／錯因集中：觀念模糊 62% |
| 家長端 | 孩子自主學習與複習進度／只呈現投入與正向進度；不顯示每一題對錯、成績與班級排名。／已核准親子綁定 ✓／自主學習累計時數／本週已有紀錄／本週尚未紀錄／本週自主複習題數／本週已克服題數／複習紀錄只呈現題數，不顯示題目內容。／還沒有自主學習紀錄／孩子開始每週紀錄後，這裡會顯示投入進度。 |
| 上傳狀態（共用） | 上傳中…／安全檢查中…／檔案已安全上傳 ✓／檔案處理失敗，請重新上傳／未通過安全檢查，已隔離／請確認檔案內容後重新上傳／檔案已移除，請重新上傳／檔案安全檢查中 |

---

## 附錄 B：原型數值 → 實作 token 對照

| 原型 | 實作 |
| --- | --- |
| `.card` `border-radius: 20px`、`box-shadow: var(--shadow-card)` | `rounded-card`、`shadow-card`（沿用 `Card`） |
| `.tile` `border-radius: 16px`、`background: var(--surface-panel)` | `rounded-tile`（18px）、`bg-surface-panel` |
| `.h1` `font-size: 22px` | `text-h1`（24px） |
| `.h2` `font-size: 17px` | `text-h2`（20px） |
| `.muted` `font-size: 14px` | `text-body`（14px） |
| `.pill` `font-size: 13px` | `text-meta`（12px；不得用 `text-[13px]`） |
| `.btn` `min-height: 48px`、`border-radius: 14px` | `min-h-12`、`rounded-control`（沿用 `AppButton`） |
| `.chip-btn` `min-height: 48px` | `min-h-12`＋既有篩選膠囊 class |
| `.input`／`.select`／`.textarea` `min-height: 48px`、`font-size: 16px` | `min-h-12`、`text-title`（16px） |
| `.progress-track` `height: 12px` | `h-3`＋`role="progressbar"` |
| `.progress-fill` `transition: width 0.35s var(--ease-spring)` | 沿用；`prefers-reduced-motion` 時 `transition: none` |
| `.list-item` `min-height: 60px` | `min-h-16`（64px） |
| `.photo-box` `border: 1.5px dashed`、`min-height: 170px` | `border border-dashed border-border-control`、`min-h-[170px]`；內容改為真實上傳狀態 |
| `.sheet-mock` `max-width: 360px` | 不實作假考卷；真實照片 `max-w-full h-auto` |
| `.modal-card` `max-width: 680px`、`max-height: 88vh` | 既有 `Modal`＋`wide`（720px、`max-h-[86dvh]`） |
| `.toast` 自刻 | `@comclass/ui` `useToast()` |
| `.blur-solution` 虛線框 | `rounded-tile border border-dashed border-border-control bg-surface-panel p-3` |
| `.container` `max-width: 1180px` | `max-w-content`（1280px，沿用外殼） |
| `.two-col` `minmax(0,1.05fr) minmax(0,1fr)` | 自主學習沿用；錯題本改 `minmax(0,1.3fr) minmax(0,1fr)`；雷達改 `minmax(0,1fr) minmax(0,1.05fr)` |
| 原型 rotation 累加 | `lib/annotation-math.ts` 的 `rotateRight`＋`normalizeRotation`（0/90/180/270） |
| 原型時數 `max=6` | `max=12`（契約上限） |
| 原型「已克服 N / 2 次」 | 「已克服 N 次」（不寫死分母） |
| 原型「已自動去陰影」 | 移除（後端無此處理） |
