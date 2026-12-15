# 班聯網（ComClass）M8A 學習歷程視覺規格（2026-12-15）

> **文件定位**：M8A 四頁（教師審核、家長手機端、學生個人歷程、學校治理）的版面、資訊層級、狀態色、空狀態、互動與無障礙規格。
> **權威順序（衝突時由上而下）**：
> 1. [2026-12-15-ui-ux-ssot.md](./2026-12-15-ui-ux-ssot.md)（全站淺色日間模式、角色識別、權限裁切＝唯一權威）
> 2. **本文件**（M8A 逐頁視覺與互動細節）
> 3. [2026-12-15-r1-visual-spec.md](./2026-12-15-r1-visual-spec.md)（既有 Token、外殼與共用元件）
> 4. [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)（使用者可見文案）
> **後端契約依據**：`packages/contracts/src/m8a.ts`、`apps/api/src/modules/artifacts/routes.ts`
> **分支**：`feat/m8a-frontend`（base `d3f628e`）｜**日期**：2026-12-15

---

## 0. 硬規則

1. **全淺色日間模式**：M8A 四頁一律使用 `surface-canvas`／`surface-elevated`／`surface-panel` 等淺色語意 Token；全站唯一深色仍為線上教室 `[data-theme="online"]`，M8A 頁面不得掛載 `data-theme`。
2. **色碼只存在 design tokens**：元件與頁面只使用 Tailwind Token 工具類；ESLint `comclass/no-hardcoded-color` 必須零違規。
3. **禁 linear 緩動**：如使用動效一律 `SPRING_DEFAULT`（`{ type: 'spring', stiffness: 120, damping: 20 }`）；ESLint `comclass/no-linear-easing` 零違規。
4. **熱區 >= 48px**：所有按鈕、孩子切換鈕、選擇課堂下拉、輸入框、checkbox 標籤列皆 `min-h-12`（48px）。
5. **角色裁切是不渲染**：教師審核頁僅 `TEACHER_ROLES` 可進入；家長報告頁僅家長；學生個人歷程僅學生；學校治理頁僅 `super_admin`／`org_admin`。
6. **模組開關**：`parent_digest` 關閉時家長頁不載入報告、不顯示報告內容；`portfolio_draft` 關閉時學生頁不渲染個人歷程內容。兩旗標預設 `false`。
7. **零水平溢位**：五載具 `390 / 680 / 820 / 1180 / 1440` 皆 `documentElement.scrollWidth <= clientWidth` 且 `body.scrollWidth <= clientWidth`，不得以 `overflow-x: hidden` 掩蓋。
8. **文案禁評價性詞彙**：家長端與學生端所有可見文字不得含 `EVALUATIVE_TERMS`（依賴、沉迷、成癮、偷懶、不用功、優秀、糟糕、排名、倒數、落後、笨、懶惰）；透明度僅陳述事實與次數。
9. **透明度隱藏＝整卡不存在**：家長報告無 `transparency` 鍵時，頁面 DOM 不得出現「AI 協作透明度」卡片、空卡或「已隱藏」字樣。

---

## 1. 教師審核頁 `/teacher/portfolios`（淺色 Light Studio／教師青綠）

### 1.1 版面骨架

```
┌───────────────────────────────────────────────────────────────┐
│ RoleShell（教師空間：Top Bar＋88px Icon Rail／底部 Tab Bar）  │
│ 次導覽晶片：我的班級｜課堂管理｜班級學生｜學習歷程審核         │
├───────────────────────────────────────────────────────────────┤
│ PageTitleCard（role=teacher，青綠左框）：學習歷程審核          │
├───────────────────────────────────────────────────────────────┤
│ Card：選擇課堂                                                 │
│   [下拉：教案・班級・狀態（已結束優先排在最前）]                │
│   狀態／結束時間  [重新產生草稿]（僅已結束課堂可用）            │
├───────────────────────────────────────────────────────────────┤
│ 學生草稿（依學生分組）                                         │
│  Card：學生姓名（h3）                                          │
│   grid lg:grid-cols-3：                                       │
│   ┌─ article 學習歷程草稿 ─┬─ article AI 規準評量草稿 ─┬─ 家長白話報告草稿 ─┐
│   │ 狀態徽章＋範本提示      │                            │ 狀態徽章＋切換開關  │
│   │ 內容摘要／探究主題      │ 摘要                       │ 孩子／主題／亮點    │
│   │ [核准][編輯][匯出×4]    │ [核准][編輯][匯出×4]       │ [核准][編輯][匯出×4]│
│   └────────────────────────┴────────────────────────────┴────────────────────┘
└───────────────────────────────────────────────────────────────┘
```

### 1.2 資訊層級與元件

- **PageTitleCard**：標題「學習歷程審核」，一行說明教師核准後才會發布給家長與學生。
- **課堂選擇**：`<select aria-label="選擇課堂">` 選項文字為「教案・班級・狀態」；已結束課堂排在前面，預設選第一個已結束課堂。
- **重新產生草稿**：`AppButton` 變體 `outline`；課堂非 `ended` 時停用並以文字說明「課堂結束後才能重新產生草稿。」；成功後以 `role="status"` 顯示「已送出重新產生草稿請求…」。
- **學生分組**：每位學生一個 `<section aria-label="學生 {姓名}">`，內含三個 `<article aria-label="{類型}">`：
  - 學習歷程草稿／AI 規準評量草稿／家長白話報告草稿。
- **狀態徽章**（`StatusPill`，色點＋文字，不只靠顏色）：
  | 狀態 | 標籤 | Tone |
  | --- | --- | --- |
  | `draft` | 草稿 | neutral（`surface-panel`） |
  | `teacher_approved` | 待發布（已核准） | lock（`accent-lock-soft` 琥珀淡底） |
  | `published` | 已發布 | live（`accent-live-soft` 綠色淡底） |
- **範本降級提示**：`generationMode === 'template_fallback'` 顯示淺琥珀提示「AI 暫時無法使用，已用範本產生草稿」（僅教師端）。
- **透明度區塊**：`transparency` 存在時顯示「AI 協作透明度」小卡：對話次數／被引導次數／自主修改次數＋三句白話說明（`explanations`）。
- **家長報告透明度開關**：`parent_report` 非 `published` 時提供 checkbox 標籤列「隱藏透明度指標」（48px 高）；`published` 顯示目前顯示／隱藏狀態文字，不可切換。

### 1.3 操作與狀態機

| 目前狀態 | 主要動作 | 次要動作 | 禁止／隱藏說明 |
| --- | --- | --- | --- |
| 草稿 `draft` | 核准（primary） | 編輯、隱藏透明度、匯出四格式、匯出紀錄 | — |
| 待發布 `teacher_approved` | 發布（primary） | 編輯、退回（附選填原因）、隱藏透明度、匯出 | 編輯表單明示「儲存後將退回草稿重新核准」 |
| 已發布 `published` | 匯出四格式、匯出紀錄 | — | 不渲染編輯／退回／核准／發布按鈕；明示「已發布內容為固定版本，不可再編輯或退回。」 |

- **編輯表單**（inline 展開，不另開 alert／dialog）：
  - `parent_report`：孩子顯示名稱、期間標籤、本週探究主題、探究主題（每行一項）、進步亮點（每行一項）。
  - `portfolio_draft`：摘要、探究主題（每行一項）。
  - `rubric_assessment`：摘要。
  - 送出完整合規 `content`（保留原代表作品、反思、補課、透明度等欄位）；400 驗證錯誤以 `ErrorState`（`role="alert"`）顯示後端訊息，表單保持開啟。
- **匯出**：PDF／Markdown／圖片包／教育部摘要四顆 ghost 按鈕；匯出紀錄按鈕重新取得列表，狀態顯示排隊中／處理中／可下載／失敗；`ready` 顯示「下載」按鈕，按下取得短效簽名 URL 後開啟新視窗。
- **回饋**：成功訊息 `role="status"`；失敗訊息 `ErrorState`（`role="alert"`）；不使用瀏覽器 `alert()`。

### 1.4 空狀態與載入

- 無課堂：`EmptyState`「尚無可審核的課堂」＋說明先完成一堂課並下課。
- 課堂無草稿：`EmptyState`「此課堂尚未產生草稿」＋提示確認模組開關後重新產生。
- 載入中：`Skeleton`（`aria-busy`＋`.sr-only` 載入中）；錯誤：`ErrorState` 可重試。

---

## 2. 家長手機端 `/parent/reports`（390px 手機優先／暖琥珀）

### 2.1 版面骨架（390px）

```
┌──────────────────────────────┐
│ RoleShell（家長既有側邊欄外殼，手機可開啟抽屜）│
├──────────────────────────────┤
│ PageTitleCard（role=parent）：學習報告        │
│ 孩子：[王小明] [林小美]（至少一位仍顯示姓名）  │
├──────────────────────────────┤
│ Card：報告卡（單欄、可換行）                   │
│  教案標題・發布日期                            │
│  本週探究主題                                  │
│    weekTheme                                   │
│    • 探究主題一  • 探究主題二                  │
│  代表作品                                      │
│    [標題] （whiteboard_export 標示「課堂共用作品」）│
│    摘錄文字（break-words）                     │
│  進步亮點                                      │
│    • 亮點一  • 亮點二                          │
│  AI 協作透明度（僅 transparency 存在時整卡出現）│
│    對話次數／被引導次數／自主修改次數           │
│    三句白話說明                                │
└──────────────────────────────┘
```

### 2.2 資訊層級與互動

- **孩子切換**：`role="group" aria-label="選擇孩子"`；每顆按鈕 `min-h-12`、`aria-pressed`；選中態使用 `role-parent-soft` 淡底＋`role-parent-strong` 文字＋2px `role-parent` 框線。
- **報告欄位**：僅使用投影 DTO 公開欄位（`lessonTitle`、`publishedAt`、`weekTheme`、`inquiryTopics`、`representativeWorks`、`growthHighlights`、`transparency`）。
- **代表作品**：`kind === 'whiteboard_export'` 顯示「課堂共用作品」膠囊，標明非個人作品。
- **透明度卡**：僅在 `report.transparency` 存在時渲染 `<section aria-label="AI 協作透明度">`；三項數字使用 `text-num`＋白話說明；不得出現「已隱藏」或空卡。
- **模組開關**：`useModuleFlags().parentDigest === false` 時不呼叫 `/parent/overview` 與 `/parent/reports`，只顯示輕量 Card「家長報告尚未開啟」。
- **空狀態**：無已核准孩子顯示「尚無已核准的親子綁定」；無報告顯示「尚無教師已發布的報告」。

---

## 3. 學生端 `/student/portfolio`（淺色／深海藍）

### 3.1 版面骨架

```
┌──────────────────────────────┐
│ RoleShell（學生空間）＋次導覽晶片                 │
│ PageTitleCard（role=student）：個人學習歷程        │
├──────────────────────────────┤
│ Card：已發布學習歷程（每堂課一張）                 │
│  content.title（h2）・lessonTitle・發布日期        │
│  summary                                           │
│  探究主題（清單）                                  │
│  代表作品（標題＋摘錄）                            │
│  課堂共用作品（sharedClassWorks：標題＋說明）      │
│  反思摘錄（清單）                                  │
│  補課完成度（影片標題＋狀態＋已觀看／需求秒數）    │
│  規準評量（rubric：summary＋criteria 清單）        │
│    label／descriptiveLevel（初探／發展中／精熟）／evidence │
│  匯出下載（ready 顯示下載按鈕；其他顯示狀態）      │
└──────────────────────────────┘
```

### 3.2 規則

- **ModuleGate 行為**：`useModuleFlags().portfolioDraft === false` 時不呼叫 `/me/portfolio`、不渲染任何歷程內容，只顯示輕量 Card「個人學習歷程尚未開啟」。
- **只顯示已發布**：來源為 `GET /api/v1/me/portfolio`（僅 `ai_artifacts_published` 視圖），草稿與已核准未發布不會出現。
- **匯出下載**：載入後自動查每個已發布歷程的匯出檔；`ready` 提供「下載」按鈕（取得簽名 URL 後開啟）；可「重新整理匯出檔」。
- **狀態與載入**：`Skeleton`／`EmptyState`「尚無已發布的學習歷程」／`ErrorState`（可重試）。

---

## 4. 學校治理 `/school/portfolios`（淺色／石板灰）

### 4.1 版面骨架

```
┌──────────────────────────────┐
│ RoleShell（學校行政側邊欄：學習歷程治理）          │
│ PageTitleCard（role=school）：學習歷程治理         │
│   action：前往學習歷程審核（Link → /teacher/portfolios）│
├──────────────────────────────┤
│ Card：歷程狀態統計（role="group" aria-label="歷程狀態統計"）│
│  [草稿 N]  [已核准待發布 N]  [已發布 N]            │
├──────────────────────────────┤
│ section aria-label="課堂清單"                      │
│  Card：lessonTitle／courseName／結束時間           │
│        草稿 N・已核准待發布 N・已發布 N・待審 N 件 │
└──────────────────────────────┘
```

### 4.2 規則

- 統計色塊沿用狀態語意：草稿 `surface-panel`、已核准待發布 `accent-lock-soft`、已發布 `accent-live-soft`；數字與文字並存，不只靠顏色。
- 無資料：`EmptyState`「尚無課堂學習歷程」；載入 `Skeleton`；錯誤 `ErrorState`。
- 移除舊版直接列出全部 sessions 的實作，改為 `GET /api/v1/admin/portfolios/overview`。

---

## 5. 無障礙與驗收

- **語意**：頁面區塊使用 `<section aria-label>`、草案卡使用 `<article aria-label>`；狀態訊息 `role="status"`、錯誤 `role="alert"`。
- **鍵盤**：所有互動元素保留可見焦點環（`.focus-visible:outline-3` 或共用 `focus-ring`）；選擇課堂下拉與 checkbox 有對應 `<label>` 或 `aria-label`。
- **對比**：沿用淺色 Token（`text-primary`／`text-secondary`／`text-on-accent`／角色 strong 文字）；E2E 逐文字節點掃描 WCAG 2.1 AA 需 0 違規。
- **五載具**：教師、家長、學生、學校四頁 × `390 / 680 / 820 / 1180 / 1440` 共 20 張截圖存 `docs/design/m8a-screenshots/`，零水平溢位。
