# 班聯網（ComClass）R2 視覺與樣式規格（M7.8-B）

> **文件定位**：R2（M7.8-B 第二波）雙教室、共用電子白板覆蓋層、【班班相聯】抽屜、線上旁聽教室、開課／進班對話框與學生推薦公開課的**逐頁視覺、Token、互動與無障礙規格**。
> **權威順序（衝突時由上而下）**：
> 1. [2026-12-15-ui-ux-ssot.md](./2026-12-15-ui-ux-ssot.md)（角色、權限、深淺邊界＝唯一權威）
> 2. **本文件**（R2 視覺與樣式細節）
> 3. [2026-12-15-r1-visual-spec.md](./2026-12-15-r1-visual-spec.md)（R1 既有 Token、外殼與共用元件）
> 4. [2026-12-14-ui-ia-overhaul.md](./2026-12-14-ui-ia-overhaul.md)（v5 平板優先架構）
> 5. [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)（使用者可見文案唯一真相檔）
> **後端契約依據**：[2026-12-15-m7-8-r2-backend.md](../progress/2026-12-15-m7-8-r2-backend.md)（`0dc57e8`、`bbc5b65`）
> **分支**：`feat/m7.8-r2-frontend`（worktree `/Users/kaecer/workspace-2/.comclass-m7.8-r2-frontend`）｜**日期**：2026-12-15

---

## 0. R2 十條硬規則

1. **深淺徹底分家**：一般教室（`deliveryMode='general'`）與旁聽教室一律 **Light Studio（淺色）**；**只有線上教室（`deliveryMode='online'`）是 Dark Focus（深色）**，透過根節點 `data-theme="online"` 切換整套語意 Token。任何頁面不得同時出現淺色卡片配深色頁首的混雜。
2. **色碼只准出現在 `packages/design-tokens`**：元件與頁面一律使用 Tailwind Token 工具類或 `var(--token)`；ESLint `comclass/no-hardcoded-color` 必須零違規。Excalidraw 內建色票只透過 `appState` 的 Token 對應值或 Excalidraw 內建 API 設定，不在元件內寫死 hex/rgb。
3. **熱區 >= 48px**：所有按鈕、圖示鈕、頁籤、色票、Dock 按鈕一律 `min-h-12 min-w-12`（48×48px）；白板覆蓋層內的筆刷粗細與色票同樣 >= 48px。
4. **去文字化，無障礙語意完整**：可見文案只留「圖示＋2–4 字動詞」；完整情境說明放進 `aria-label`、`aria-describedby` 與 `.sr-only`。
5. **每個畫面只有一個視覺主角**：一般教室的主角是「廣播主畫布」；線上教室的主角是「視訊舞台／分享畫面」；白板覆蓋層的主角是「畫布」。
6. **角色裁切是「不渲染」**：學生翻轉開課沒有「制定教課計畫／選教案」；旁聽者（`observer`）DOM 內不得存在任何互動控制（鎖定、計時、作答、舉手、開麥、白板編輯、匯出按鈕）。
7. **【班班相聯】唯一位置**：一般教室與線上教室的頂部列右側，在「離開／下課」按鈕左側的**完全相同位置**只渲染一顆【班班相聯】按鈕；控制列、Dock、右側抽屜不得重複出現第二顆同名主按鈕。
8. **誠實標示能力邊界**：跨校聯邦橋接屬 M8.5（即將推出），【班班相聯】彈窗只呈現本班真實代碼與對聯說明，**不得偽造已連線成功**；無資料時顯示空狀態，不放假資料。
9. **五載具零溢位**：`390 / 680 / 820 / 1180 / 1440` 五個寬度全部 `document.documentElement.scrollWidth <= clientWidth`，禁止用 `overflow-x: hidden` 掩蓋。
10. **動效只用 `SPRING_DEFAULT`**：`{ type: 'spring', stiffness: 120, damping: 20 }`，支援 `prefers-reduced-motion`；雷射筆淡出由 Excalidraw 內建 `@excalidraw/laser-pointer` 處理（不寫入 Yjs 文件）。

---

## 1. R2 Design Tokens（深淺邊界）

### 1.1 新增線上教室主題 `[data-theme='online']`

加在 `packages/design-tokens/src/tokens.css` 的 `[data-theme='online']` 區塊，**覆寫既有語意變數**，讓所有既有 Tailwind 工具類（`bg-surface-elevated`、`text-text-primary`、`border-border-control` 等）在深色教室內自動切換，不另造一套 `meet-*` 元件類別名稱，避免雙軌維護。

| Token | 值 | 用途 |
| --- | --- | --- |
| `color-scheme` | `dark` | 原生捲軸、表單控制項深色 |
| `--surface-canvas` | `#0b141a` | 線上教室主背景（深海墨，SSOT §2） |
| `--surface-elevated` | `#13202a` | 頂部列、Dock、右側抽屜、彈窗、卡片（SSOT §2） |
| `--surface-panel` | `#1c2f3d` | 次要按鈕底、輸入框底、視訊格底 |
| `--surface-glass` | `rgba(19, 32, 42, 0.86)` | 浮動 Dock／氣泡毛玻璃 |
| `--surface-glass-strong` | `rgba(11, 20, 26, 0.92)` | 固定頂部列毛玻璃 |
| `--border-subtle` | `#2f4656` | 裝飾性分隔線（非控制項邊框） |
| `--border-control` | `#5b7a8f` | 輸入框、選單、勾選框邊框（>= 3:1） |
| `--text-primary` | `#f1f5f9` | 主要文字 |
| `--text-secondary` | `#b6c6d4` | 次要文字 |
| `--on-accent` | `#0b141a` | 亮色實心按鈕上的深色文字（對比遠高於白字） |
| `--overlay-scrim` | `rgba(2, 6, 10, 0.72)` | 彈窗與抽屜背後遮罩 |
| `--accent-primary` | `#2dd4bf` | 焦點環、連結、教師主色（深色下提高明度） |
| `--accent-live` | `#4ade80` | 上課中／直播中色點與狀態 |
| `--accent-live-soft` | `rgba(74, 222, 128, 0.16)` | 上課中狀態膠囊淡底 |
| `--accent-lock` | `#fbbf24` | 鎖定／需旁聽碼色點 |
| `--accent-lock-soft` | `rgba(251, 191, 36, 0.16)` | 鎖定狀態淡底 |
| `--accent-warn` | `#f87171` | 危險／掛斷／錯誤 |
| `--accent-warn-soft` | `rgba(248, 113, 113, 0.16)` | 錯誤狀態淡底 |
| `--role-teacher` | `#2dd4bf` | 深色下教師框線、頭像底、主按鈕 |
| `--role-teacher-soft` | `rgba(45, 212, 191, 0.16)` | 教師淡底 |
| `--role-teacher-strong` | `#5eead4` | 教師淡底上的文字 |
| `--role-student` | `#38bdf8` | 深色下學生框線、頭像底 |
| `--role-student-soft` | `rgba(56, 189, 248, 0.16)` | 學生淡底 |
| `--role-student-strong` | `#7dd3fc` | 學生淡底上的文字 |
| `--shadow-card` | `0 2px 10px rgba(0, 0, 0, 0.28)` | 深色卡片陰影 |
| `--shadow-raised` | `0 12px 32px rgba(0, 0, 0, 0.38)` | 浮動元素陰影 |
| `--shadow-overlay` | `0 20px 48px rgba(0, 0, 0, 0.52)` | 彈窗、Dock、抽屜陰影 |

> **邊界不變量**：
> - `[data-theme='projector']`（投影畫面）與 `[data-theme='field']`（外景採集）維持原樣，不套用 `[data-theme='online']`。
> - 一般教室、登入前後首頁、旁聽教室**不得**掛上 `data-theme="online"`。
> - 既有 `projector` 主題在線上教室的預覽小窗中仍維持其投影外觀（內容預覽屬教材畫面）。

### 1.2 WCAG 2.1 AA 對比驗算（實算值）

| 前景 / 背景（`[data-theme='online']`） | 對比 | 判定 |
| --- | --- | --- |
| `--text-primary` / `--surface-canvas` | 16.98:1 | 通過（AAA） |
| `--text-primary` / `--surface-elevated` | 15.12:1 | 通過（AAA） |
| `--text-primary` / `--surface-panel` | 12.58:1 | 通過（AAA） |
| `--text-secondary` / `--surface-elevated` | 9.48:1 | 通過（AAA） |
| `--text-secondary` / `--surface-panel` | 7.89:1 | 通過（AAA） |
| `--text-secondary` / `--surface-canvas` | 10.64:1 | 通過（AAA） |
| `--border-control` / `--surface-elevated` | 3.65:1 | 通過（非文字 >= 3:1） |
| `--border-control` / `--surface-canvas` | 4.10:1 | 通過（非文字 >= 3:1） |
| `--border-subtle` / `--surface-elevated` | 1.68:1 | 僅作裝飾分隔線 |
| `--accent-primary` 焦點環 / `--surface-canvas` | 9.99:1 | 通過 |
| `--accent-primary` 焦點環 / `--surface-elevated` | 8.90:1 | 通過 |
| `--on-accent`（`#0b141a`）/ `--role-teacher`（`#2dd4bf`） | 9.99:1 | 通過（AAA） |
| `--on-accent`（`#0b141a`）/ `--role-student`（`#38bdf8`） | 8.68:1 | 通過（AAA） |
| `--on-accent`（`#0b141a`）/ `--accent-warn`（`#f87171`） | 6.72:1 | 通過（AA） |
| `--role-teacher-strong` / `--role-teacher-soft`（疊於 elevated） | 7.96:1 | 通過（AAA） |
| `--role-student-strong` / `--role-student-soft`（疊於 elevated） | 7.29:1 | 通過（AAA） |
| `--text-primary` / `--accent-live-soft` | 10.68:1 | 通過（AAA） |
| `--text-primary` / `--accent-lock-soft` | 10.74:1 | 通過（AAA） |
| `--text-primary` / `--accent-warn-soft` | 12.02:1 | 通過（AAA） |

### 1.3 共用電子白板覆蓋層的深淺處理

- **畫布本體**：Excalidraw 畫布維持**純白底**（教材屬性，與簡報投影一致），確保筆色在螢幕與匯出的 PNG／PDF 完全一致，且列印清晰。
- **外框與工具列**：覆蓋層的頂部標題列、多頁頁籤列、快捷筆色／粗細列、匯出列一律使用所在教室的語意 Token（一般教室＝白底霧灰邊；線上教室＝`#13202a` 深海墨底＋`#2f4656` 邊框），絕不把淺色外殼套進深色線上教室。
- **投影與旁聽**：投影畫面與旁聽教室載入白板時同樣以白底唯讀畫布呈現。

---

## 2. 開課／進班對話框（`StartClassDialog`）

### 2.1 入口與角色裁切

- **教師（`role='teacher'`）**：點擊首頁【立即開課】開啟兩階段對話框：
  1. **第一階段：選教室類型**
     - `一般教室`（`deliveryMode='general'`）：軟體廣播＋LMS，副標「現場投影廣播、測驗與鎖定學生畫面」。
     - `線上教室`（`deliveryMode='online'`，受 `module_flags.remote_video` 控制，關閉時不渲染）：多方視訊會議，副標「深色視訊舞台、遠距共學與公開旁聽」。
     - `制定教課計畫・選教案`：導向 `/teacher/lessons`。
  2. **第二階段：開課設定**（選一般或線上教室後進入，可返回）
     - **選擇教案**（必填，`aria-label="選擇教案"`）：列出我的教案（`GET /api/v1/lessons`）；若無教案，顯示空狀態＋「前往建立教案」。
     - **選擇班級**（選填，`aria-label="選擇班級"`）：`不綁定班級` 或我的班級（`GET /api/v1/courses`）。
     - **開課方式**：`立即上課`（`live`）／`課前預習`（`pre_class`）／`排定課堂`（`scheduled`）。
     - **旁聽設定**（**僅線上教室渲染**；一般教室固定 `auditPolicy='enrolled_only'` 且不渲染此欄位，避免後端 `僅線上教室可開放旁聽` 400 錯誤）：
       - `僅已修課學生`（`enrolled_only`）
       - `公開旁聽（免旁聽碼）`（`public`）
       - `需旁聽碼`（`code_required`，建立後由後端簽發 6 位數旁聽碼）
     - **主行動**：`建立並進入教室`（56px，教師青綠實心）。
- **學生（`role='student'`，翻轉小老師）**：
  - **嚴格屏蔽「制定教課計畫／選教案」**，DOM 內不得存在該節點或相關字樣。
  - 只見 `小組教室投影展示` 與 `發起同學線上討論室` 兩個選項，以及現有「你的帳號目前無法開課，翻轉小老師功能即將推出」降級說明卡與「回到我的學習」按鈕。

### 2.2 建立成功後的狀態保存與導向

1. 呼叫 `apiClient.createSession({ lessonId, courseId?, startMode, deliveryMode, auditPolicy })`。
2. 將回傳的 `{ sessionId, participantId, token: wsToken, joinCode, pairingCode, deliveryMode, auditPolicy, auditCode }` 寫入 `sessionStorage['comclass.lead.' + sessionId]`。
3. 關閉對話框並 `navigate('/sessions/' + sessionId + '/lead')`。
4. 若 `auditCode` 存在，授課畫面的頂部資訊列與【班班相聯】彈窗會顯示「旁聽碼 XXXXXX」供教師分享。

---

## 3. 一般教室（`deliveryMode='general'`・淺色 Light Studio）

### 3.1 適用對象與版面骨架（>= 1024px）

```
┌──────────────────────────────────────────────────────────────────────────┐
│ 頂部列 64px（淺色毛玻璃）                                                  │
│ [← 返回] 班級・教案  [教師] [已連線] [課堂代碼 ABC234]   [班班相聯] [下課] │
├──────────────────────────────────────────────────────────────────────────┤
│ 頂部 LMS 控制列（>= 48px 熱區，可換行不橫捲）                               │
│ [鎖定學生畫面] [匿名顯示作品] [開白板] [計時 1/3/5 分] [開始上課/暫停投影]  │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  廣播主畫布（約 90% 視覺權重，白底 Card，min-h-[56dvh]）                   │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │ 目前教學活動標題                            [上課中] [觀課 N 人]   │   │
│  │ 簡報內容／全班共用白板／測驗題目／學生作品匿名投影對比              │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                          │
│  [教學活動時間軸（橫向緊湊列或可收合）]  [作答與作品（匿名投影分享）]      │
│                                                     ┌──────────────────┐ │
│                                                     │ 遠距 2 人 ▴ 氣泡 │ │
│                                                     └──────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

- **頂部 LMS 控制列**：直接置於頂部列下方，`bg-surface-elevated border-b border-border-subtle`；左側為高頻教學控制（鎖定學生畫面、匿名顯示作品、開白板、計時、開始上課）；右側顯示狀態膠囊、投影配對碼與課堂代碼。
- **廣播主畫布**：佔據主視覺區（`min-h-[56dvh]`），不拉全員視訊格。
- **教師次級工具**：教學活動切換、測驗統計、作答列表、教師備註、AI 助教設定、錄影管理、外景指揮收在主畫布下方的可切換分區（沿用 `SessionTabs` 語意，但移除佔據右欄的固定視訊欄）。
- **角落輕量「遠距 N 人」氣泡**：
  - 固定在主畫布右下角（`position: fixed; right: 16px; bottom: 16px; z-40`，避開手機底部安全區）。
  - 收合態：48px 高膠囊按鈕 `遠距 N 人`（`Users` 圖示＋人數；若有學生申請發言，顯示琥珀色圓點＋`aria-label="遠距 N 人，M 人申請發言"`）。
  - 展開態：`w-full max-w-[360px]` 卡片（手機置中貼底），顯示遠距學生清單（姓名、連線狀態、發言權開關）、等候室核准（沿用 `RemoteParticipationPanel`），以及「開啟課堂視訊」次要按鈕（點擊才掛載 `LazyMediaRoomPanel`，未開啟前**完全不載入 LiveKit**）。

### 3.2 學生端一般教室（`/sessions/:id/student`）

- 同樣淺色 Light Studio，主畫布顯示教師目前廣播的教學活動（簡報／測驗作答／全班白板）。
- 頂部列右側同位置放置【班班相聯】按鈕（學生點擊僅見本班課堂資訊與說明，無教師管理控制）。
- 右下角保留「舉手求助」與「申請開麥發言」48px 按鈕；不顯示全員視訊格。

---

## 4. 線上教室（`deliveryMode='online'`・唯一深色 Dark Focus）

### 4.1 版面骨架（>= 1024px）

```
<div data-theme="online" class="min-h-screen bg-surface-canvas text-text-primary">
┌──────────────────────────────────────────────────────────────────────────┐
│ 頂部列 64px（#0b141a 毛玻璃）                                              │
│ [← 返回] 班級・教案  [教師] [已連線] [課堂代碼 ABC234]   [班班相聯] [下課] │
├───────────────────────────────────────────────────────────┬──────────────┤
│ 視訊舞台（主區）                                            │ 右側單一抽屜  │
│ ┌───────────────────────────────────────────────────────┐ │ （可收合）    │
│ │ 講師／分享螢幕大畫面（16:9 或填滿）                      │ │ [點名催叫]    │
│ │  ┌────────┐                                           │ │ [班與人聯]    │
│ │  │學生視訊│  格狀／並排／浮窗切換                       │ │ [流程與 AI]   │
│ │  └────────┘                                           │ │ （班班相聯狀態│ │
│ │                                                       │ │  僅唯讀摘要） │ │
│ └───────────────────────────────────────────────────────┘ │              │
│                                                           │              │
│        ╭─────────────────────────────────────────────╮    │              │
│        │ 🎤麥克風 📷攝影機 🖥分享 📝白板 👥翻轉 🔒鎖定 ⏱ │    │              │
│        │ ⏺錄影 📞掛斷（底部居中圓形 Meet Dock，>=48px）│    │              │
│        ╰─────────────────────────────────────────────╯    │              │
└───────────────────────────────────────────────────────────┴──────────────┘
```

- **頂部列右側**：與一般教室**完全相同順序與位置**：`[班班相聯]`（次要膠囊按鈕，`Network` 圖示＋「班班相聯」）→ `[下課／離開]`（危險色按鈕）。全頁只有這一顆【班班相聯】按鈕。
- **多方視訊舞台**：
  - 支援純舞台（講師／分享畫面為主）、並排、浮窗、格狀四種檢視；未加入視訊時顯示深色預備檢查卡（`PreJoinLobby`）與「加入視訊」主按鈕。
  - 若教師分享螢幕或切換至教材廣播，主舞台顯示分享畫面／教材內容。
- **底部居中圓形 Meet Dock**：
  - `fixed bottom-4 left-1/2 -translate-x-1/2 z-50`，`rounded-full bg-surface-glass-strong border border-border-subtle shadow-overlay backdrop-blur-[20px]`，`px-3 py-2`。
  - 按鈕為 48×48px 圓形圖示鈕（`rounded-full`），下方或內側配 12px 短標；手機寬度（390px）改為可換行或精簡高頻鈕＋「更多」展開，**不得水平溢出**。
  - 教師 Dock 項目：麥克風、攝影機、分享螢幕、**開白板**、一鍵翻轉組長、鎖定學生畫面、暫停投影、錄影、計時、掛斷。
  - 學生 Dock 項目：麥克風（未授權時為「申請開麥」）、攝影機、**看白板**、舉手求助、離開課堂。
- **右側單一抽屜**（寬 `320px`，`>= 1280px` 可常駐或收合；`< 1280px` 為右側滑出覆蓋抽屜；`< 768px` 為底部全寬滑出卡）：
  - 單一 `role="tablist"` 切換三個分頁：
    1. **點名催叫**（出席名單、一鍵催叫未進班學生、等候室審核、發言權）
    2. **班與人聯**（班級交流訊息摘要、課堂公告）
    3. **流程與 AI**（教學活動時間軸切換、計時、AI 助教開關與提示上限）
  - 抽屜內**不重複放置【班班相聯】主按鈕**；如需顯示對聯狀態，僅以唯讀文字列呈現並提供「開啟頂部班班相聯」提示。

### 4.2 學生端線上教室

- 同樣掛載 `data-theme="online"`，全頁深色。
- 頂部列右側同位置為唯一【班班相聯】按鈕＋「離開課堂」。
- 主舞台為教師視訊／分享畫面；底部居中 Meet Dock；右側抽屜僅見「班與人聯」（課堂資訊）與「教學活動」（唯讀時間軸），不見點名催叫與 AI 管理控制。

---

## 5. 【班班相聯】按鈕與對聯彈窗（`ClassLinkDialog`）

### 5.1 按鈕規格

- 位置：一般教室與線上教室頂部列右側，緊鄰「下課／離開」按鈕左側。
- 樣式：`min-h-12 px-4 rounded-control border border-border-control bg-surface-elevated text-text-primary`，圖示 `Network`（20px）＋文字「班班相聯」；窄屏（`< 480px`）保留圖示＋「對聯」或完整文字換行，不截斷熱區。
- 無障礙：`aria-haspopup="dialog"`、`aria-label="班班相聯：跨班跨校對聯共學"`。

### 5.2 彈窗內容（`Modal`，手機為底部滑出卡）

1. **本班課堂資訊**（真實資料）：
   - 課堂名稱、課堂狀態（`SESSION_STATUS_LABELS`）。
   - 教師視角：可複製的「課堂代碼」（6 碼）與「投影配對碼」（6 碼），以及線上教室的「旁聽碼」（若 `auditPolicy='code_required'`）；學生視角不顯示投影配對碼。
2. **對聯方式說明**：
   - 同校班級：邀請對方教師以「課堂代碼」進入本課共同授課。
   - 跨校班級：對方教師登入後輸入課堂代碼加入，兩班各自保留自己的教學活動進度。
3. **跨校即時影音橋接狀態卡**（`bg-accent-lock-soft` + 8px 琥珀色點 + `text-text-primary`）：
   - 標題：`跨校即時橋接即將推出`
   - 說明：`目前可透過課堂代碼邀請跨班教師共同授課；跨校多班即時影音橋接與斷線自動續課將於後續版本開放，尚未建立跨校橋接連線。`
   - **嚴禁**顯示「已連線」「橋接成功」或假的連線狀態燈。

---

## 6. 共用 Excalidraw 電子白板覆蓋層（`WhiteboardOverlay`）

### 6.1 開啟與文件選擇

- 從一般教室頂部 LMS 控制列或線上教室 Meet Dock 點擊【開白板】，以全螢幕覆蓋層（`role="dialog" aria-modal="true" aria-label="共用電子白板"`）開啟；再按【收合白板】或 `Esc` 關閉（不刪除內容，Yjs 持續同步）。
- 文件來源：呼叫 `GET /api/v1/sessions/:id/whiteboards`（帶課堂 `wsToken`）：
  - 優先選取 `scope='class'` 且對應目前全班白板教學活動的文件；若教案無全班白板區塊，使用後端自動補上的保留文件 `blockId='session'`（`SESSION_WHITEBOARD_BLOCK_ID`）。
  - 連線使用 `@hocuspocus/provider` + `buildWhiteboardSocketPath(documentName)`。

### 6.2 工具列與多頁切換

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [收合] 共用電子白板  │ 第 1 頁 │ 第 2 頁 │ [＋新增頁] │ [匯出 PNG] [匯出 PDF] [紀錄] │
├──────────────────────────────────────────────────────────────────────────┤
│ 快捷列（>=48px）：筆色 ● ● ● ● ● ● │ 粗細 細/中/粗 │ [雷射筆] [插入圖片]     │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│                   Excalidraw 畫布（白底，隨頁切換）                        │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

- **多色畫筆／粗細／幾何／便利貼**：沿用 Excalidraw 工具列（選取、矩形、菱形、橢圓、箭頭、直線、手繪筆、文字、便利貼背景色），並在頂部快捷列提供 6 色筆色（黑、紅、藍、綠、琥珀、紫，取自 Token／Excalidraw `open-color` 對應）與 3 段粗細（1 / 2 / 4px），點擊同步更新 Excalidraw `appState.currentItemStrokeColor` / `currentItemStrokeWidth`。
- **雷射筆（Laser Pointer）**：
  - 點擊【雷射筆】切換 `appState.activeTool = { type: 'laser' }`；再點【選取】或按 `V` 返回選取。
  - 雷射軌跡由 Excalidraw 內建 `@excalidraw/laser-pointer` 繪製，**數秒自動淡出，不進入 `elements`、不寫入 Yjs、不殘留版面，也不會出現在匯出的 PNG／PDF**。
- **多頁切換（對齊 `@comclass/whiteboard-sync`）**：
  - 頁籤列：`listWhiteboardPages(doc)` 渲染 `第 1 頁`、`第 2 頁`…（每顆 `min-h-12 min-w-12 px-4`，`role="tab"`、`aria-selected`）。
  - 新增頁：教師／協同教師可點【＋新增頁】呼叫 `addWhiteboardPage(doc)`，並立即 `setActiveWhiteboardPageId(doc, newPage.id)`。
  - 切換頁：呼叫 `setActiveWhiteboardPageId(doc, pageId)`；所有觀看者（學生、投影、旁聽）透過觀察 `doc.getMap('meta')` 與 `doc.getArray('pages')` 即時跟隨目前頁籤。
  - 元素讀寫：以 `getActiveWhiteboardPageId(doc)` 作為 `readWhiteboardState(doc, pageId)`、`applyWhiteboardElements(doc, elements, pageId)`、`reorderWhiteboardElements(doc, ids, pageId)` 的參數；切頁時重置場景簽章並重新載入該頁圖片，嚴禁跨頁污染。

### 6.3 匯出 PNG／PDF 並歸檔本堂紀錄

- **自有 Canvas 多頁渲染器**（`apps/web/src/lib/whiteboard-export.ts`）：
  - 依 `listWhiteboardPages` 逐頁讀取元素與已載入圖片，計算內容邊界（含 32px 留白，最小 1280×720），繪製白底、手繪線條、幾何圖形、文字與貼圖。
  - **PNG**：匯出目前頁（若只有一頁）或各頁 PNG；**PDF**：使用 MIT 授權 `jspdf`（已通過 `pnpm check:licenses`）將所有非空頁依序放入 A4 橫向頁面，產生單一多頁 PDF。
- **上傳歸檔**：
  1. `POST /api/v1/media/uploads`：`{ sessionId, fileName, mimeType: 'image/png' | 'application/pdf', sizeBytes, purpose: 'whiteboard_export', caption: '第 1–N 頁板書 PDF' }`。
  2. `PUT ticket.uploadUrl`（`content-type` 對應 MIME）。
  3. `POST /api/v1/media/:assetId/finalize`。
  4. 完成後重新整理 `GET /api/v1/sessions/:id/whiteboard-exports`，在【板書紀錄】列表顯示標題、時間、大小與「下載」連結（使用短效 `downloadUrl`）。
- **權限**：僅教師／協同教師顯示【匯出 PNG】【匯出 PDF】；學生與旁聽者不渲染匯出按鈕。

### 6.4 貼圖載入與旁聽 Graceful Fallback

- 元素中的圖片以 `customData.assetId` 記錄，載入時呼叫 `GET /api/v1/media/:assetId`（帶目前課堂 `wsToken`）。
- 旁聽者（`observer`）僅能讀取同課堂 `ready + approved + purpose='attachment'` 的圖片；若後端回 `403`（未審核或非附件，例如教師匯出的板書 PNG/PDF）或 `404`：
  - **不得顯示破圖圖示**；直接略過該圖片檔案注入，並在白板角落以 `.sr-only`／低調文字提示「部分圖片未開放旁聽檢視」，不阻斷白板連線。

---

## 7. 線上旁聽唯讀教室（`/sessions/:id/audit`）

### 7.1 憑證保存與進入流程

- 訪客在登入前首頁（`/`）點選公開課卡：
  - `auditRequired === false`（`auditPolicy='public'`）：直接呼叫 `POST /api/v1/sessions/:id/audit`（不彈碼框）。
  - `auditRequired === true`（`auditPolicy='code_required'`）：彈出 6 位數旁聽碼輸入框，驗證成功後才進入。
- 後端回傳 `{ sessionId, participantId, nodeRole: 'observer', anonAlias, wsToken }`：
  - 存入獨立 key `sessionStorage['comclass.audit.' + sessionId]`（JSON：`{ sessionId, token: wsToken, anonAlias }`）。
  - **嚴禁寫入或覆蓋 `comclass.token`**（訪客仍維持未登入狀態；已登入教師／學生旁聽時也不污染其帳號 JWT）。
  - 成功後 `navigate('/sessions/' + sessionId + '/audit')`。

### 7.2 旁聽教室版面（淺色 Light Studio）

```
┌──────────────────────────────────────────────────────────────────────────┐
│ 頂部列：[← 返回首頁] 公開課標題  [旁聽・匿名代號] [已連線]  [班班相聯] [離開旁聽] │
├──────────────────────────────────────────────────────────────────────────┤
│ 唯讀提示列：你正在旁聽線上即時教學，畫面與教學活動會跟隨教師同步。           │
├──────────────────────────────────────────────────────────────────────────┤
│ 主舞台（唯讀）：                                                          │
│  - 簡報／測驗題目（不含正確答案）／全班共用白板（唯讀，跟隨教師切頁）         │
│  - 講師視訊（若教師開啟線上視訊，旁聽者以唯讀模式觀看，無麥克風／攝影機按鈕）│
└──────────────────────────────────────────────────────────────────────────┘
```

- **隱藏全部互動控制**：DOM 內不得出現鎖定學生、匿名開關、計時、開始上課、測驗選項輸入、提交答案、舉手、申請開麥、白板編輯、插入圖片、匯出板書等按鈕。
- **離開旁聽**：關閉 WS 連線並導回 `/`（若為已登入使用者則導回其工作台）。

---

## 8. 學生進班與 AI 推薦公開課（`ScheduleWall`）

- **已修課一鍵直入**：今日課表與常用教室點擊「進入課堂」直接呼叫 `POST /api/v1/sessions/:id/enter`，存入 `comclass.student.${sessionId}` 並導向 `/sessions/:id/student`，**零 6 碼攔截**。
- **AI 自適應推薦公開課分頁**（受 `module_flags.ai_tutor` 控制）：
  - 資料：`GET /api/v1/me/recommended-lessons?limit=6`（帶登入 JWT）。
  - 卡片內容：來源膠囊（`matchLabel`，如「同學科推薦・物理」「同年級推薦・高一」「公開精選」）＋教案標題＋科目・學段＋授課教師・學校＋授權標籤。
  - 動作按鈕（>= 48px）：
    1. 若該教案已有進行中的已修課堂（比對 `listSessions`）→ 顯示 `進入課堂`，直接 `/enter` 直入。
    2. 否則若 `liveSession` 存在且 `liveSession.auditRequired === true` → 顯示 `輸入旁聽碼`，點擊彈出 6 碼旁聽框，驗證後存入 `comclass.audit.${sessionId}` 並進入 `/sessions/:id/audit`。
    3. 若 `liveSession` 存在且 `liveSession.auditRequired === false` → 顯示 `直接旁聽`，點擊直接呼叫 `/audit` 進入旁聽教室（不彈碼框）。
    4. 若 `liveSession === null` → 顯示中性狀態膠囊 `尚未開課`（不提供假按鈕）。
  - `ai_tutor` 關閉時整個分頁不渲染；無推薦時顯示空狀態「目前沒有推薦課程」。

---

## 9. 五載具自適應與無障礙規格

### 9.1 五載具斷點對照

| 載具 | 寬度 | 一般教室 | 線上教室 | 白板覆蓋層 | 右側抽屜／彈窗 |
| --- | --- | --- | --- | --- | --- |
| 手機 | `390px` | 頂部列換行；LMS 控制列 2–3 欄換行；主畫布單欄；遠距氣泡置底全寬 | Dock 精簡 5 鈕＋更多（換行不橫溢）；視訊格 1–2 欄 | 頁籤可換行；快捷色票 48px 換行；畫布填滿剩餘高度 | 底部全寬滑出卡（`max-h-[86dvh]`） |
| 摺疊機 | `680px` | 雙欄保留 `gap-6`（24px 避摺痕） | 上方舞台＋下方視訊列；Dock 換行置中 | 頁籤＋快捷列上下兩列 | 底部全寬滑出卡 |
| 平板直向 | `820px` | 主畫布＋下方緊湊活動列；遠距氣泡右下角 | 主舞台置中；Dock 圓形單列／雙列 | 頁籤列與快捷列並排 | 右側覆蓋抽屜（寬 `min(360px, 90vw)`） |
| 平板橫向（基準） | `1180px` | 90% 廣播主畫布＋頂部 LMS 列＋右下遠距氣泡 | 左主舞台＋右 320px 單一抽屜＋底部居中 Meet Dock | 完整頁籤列＋快捷列＋匯出列 | 右側 320px 抽屜 |
| 桌機寬屏 | `1440px` | 主內容 `max-w-[1600px]` 置中 | 主舞台＋右側 320–360px 抽屜 | 完整工具列 | 右側 360px 抽屜 |

### 9.2 無障礙（WCAG 2.1 AA）檢核點

1. **對比度**：淺色頁沿用 R1 §1.3 實算表；深色線上教室使用 §1.2 實算表（全部 >= 4.5:1 文字、>= 3:1 控制項邊框與焦點環）。狀態一律「色點＋文字」，不只靠顏色。
2. **鍵盤與焦點**：
   - 所有對話框（開課設定、班班相聯、旁聽碼、白板覆蓋層）具備 `role="dialog"`、`aria-modal="true"`、開啟時焦點移入、Tab 循環、`Esc` 關閉、關閉後焦點回到觸發鈕。
   - 頁籤（白板多頁、右側抽屜）支援左右方向鍵切換與 `aria-selected`。
   - 焦點環一律 3px `outline-accent-primary` + 2px 偏移。
3. **熱區**：所有互動元素 `getBoundingClientRect()` 寬高 >= 48px。
4. **即時宣告**：連線狀態、匯出進度與結果、旁聽錯誤使用 `aria-live="polite"` 或 `role="alert"`。
5. **減少動態**：`prefers-reduced-motion` 時停用進場位移與呼吸燈；雷射筆僅在使用者主動繪製時短暫顯示並自動淡出。

---

## 10. R2 可見文案與 `aria-label` 對照

| 位置 | 可見文案 | `aria-label`／說明 |
| --- | --- | --- |
| 開課彈窗（教師） | 一般教室／線上教室／制定教課計畫・選教案 | 選擇這一堂課的教室類型 |
| 開課設定 | 選擇教案／選擇班級／立即上課／課前預習／排定課堂 | 表單標籤與控制項以 `label` 關聯 |
| 旁聽設定（僅線上） | 僅已修課學生／公開旁聽／需旁聽碼 | 誰可以旁聽這堂線上課 |
| 頂部列右側 | 班班相聯 | 班班相聯：跨班跨校對聯共學 |
| 班班相聯彈窗 | 本班課堂資訊／複製課堂代碼／跨校即時橋接即將推出 | 複製課堂代碼；不顯示已連線假狀態 |
| 一般教室控制列 | 鎖定學生畫面／解除鎖定／匿名顯示作品／開白板／收合白板 | 同可見文字 |
| 遠距氣泡 | 遠距 N 人 | 遠距 N 人（M 人申請發言時一併宣告） |
| 線上教室 Dock | 麥克風／攝影機／分享螢幕／開白板／翻轉組長／鎖定畫面／暫停投影／錄影／計時／掛斷 | 每顆圓鈕附完整動作 `aria-label` 與 `aria-pressed` |
| 白板覆蓋層 | 共用電子白板／第 N 頁／新增頁／雷射筆／插入圖片／匯出 PNG／匯出 PDF／板書紀錄 | 切換到第 N 頁；新增空白頁；雷射筆（數秒自動淡出） |
| 旁聽教室 | 旁聽／離開旁聽／你正在旁聽線上即時教學 | 唯讀旁聽，無互動控制 |
| 推薦公開課 | 進入課堂／直接旁聽／輸入旁聽碼／尚未開課 | 依 `auditRequired` 與修課狀態顯示唯一對應動作 |
