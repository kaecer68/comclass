# 班聯網（ComClass）M7.8 R2 前端視覺實拍與驗收報告（2026-12-15）

> **分支**：`feat/m7.8-r2-frontend`（獨立 worktree `/Users/kaecer/workspace-2/.comclass-m7.8-r2-frontend`）
> **對應規格**：[2026-12-15-r2-visual-spec.md](./2026-12-15-r2-visual-spec.md)｜[UI/UX SSOT](./2026-12-15-ui-ux-ssot.md)
> **後端基準**：`bbc5b65`（`feat/m7.8-r2-classrooms` 合入契約與唯讀附件放行）
> **執行者**：R2 前端實作 worker（`kimi-coding/kimi-for-coding`）
> **本輪追加**：版面收口修補（3 P1＋1 P2）於分支 `fix/m7.8-r2-polish`（worktree `/Users/kaecer/workspace-2/.comclass-m7.8-r2-polish`，base `332864d`），詳見 [§9](#9-版面收口修補3-p1＋1-p2)。

---

## 1. 品質閘門執行結果

| 閘門 | 指令 | 結果 |
| --- | --- | --- |
| 授權白名單 | `pnpm check:licenses` | **PASS**（942 套件；新增 `jspdf@^4.2.1` 為 MIT，無 `tldraw`） |
| 繁體中文 | `pnpm check:zh-hant` | **PASS**（0 簡體字） |
| 部署環境契約 | `pnpm check:env-contract` | **PASS** |
| 型別檢查 | `pnpm typecheck` | **PASS**（全 workspace 0 error） |
| ESLint（含視覺紅線） | `pnpm lint` | **PASS**（0 硬編碼色碼、0 linear 緩動） |
| 單元／整合測試 | `pnpm test --force` | 見 §1.1（0 cached 全量重跑） |
| 前端 Production Build | `pnpm --filter @comclass/web build` | **PASS**（主入口 **110.76 KB**，最大單一 chunk **701.35 KB**，全部 < 1 MiB） |
| Playwright E2E | `pnpm test:e2e` | **20/20 PASS**（既有 16 項 + 新增 R2 4 項；Chromium + WebKit） |

### 1.1 `pnpm test --force` 各套件結果

| 套件 | 測試檔 | 通過 / 總數 |
| --- | --- | --- |
| `@comclass/contracts` | 8 | 41 / 41 |
| `@comclass/ui` | 1 | 3 / 3 |
| `@comclass/offline-sync` | 1 | 6 / 6 |
| `@comclass/whiteboard-sync` | 1 | 8 / 8 |
| `@comclass/db` | 3 | 9 / 9 |
| `@comclass/realtime` | 14 | 33 通過、2 skipped（Redis 雙副本選配） |
| `@comclass/web` | 21 | **156 / 156**（含新增 `m78-r2-classrooms.test.tsx` 7 項） |
| `@comclass/worker` | 8 | 36 / 36 |
| `@comclass/api` | 32 | 129 / 129 |
| **Turbo 總計** | **89** | **16/16 tasks successful（0 cached）** |

> 註：本機同時背景執行 Playwright 伺服器與 worker 時，共用 `comclass_test` DB／Redis 曾造成整合測試連線競爭；停止背景伺服器後單獨重跑全綠。CI 無背景服務競爭。

---

## 2. PWA Code Splitting（第 0 項硬前置）驗收

### 2.1 實作要點

1. `apps/web/src/App.tsx`：保留 `/`（`LandingPage`）與 `/login`（`LoginPage`）為 eager，其餘 **28 個頁面元件**（含 `LeadConsolePage`、`LessonEditorPage`、`StudentSessionPage`、`ProjectorPage`、`FieldPage`、`RemoteJoinPage`、`AuditSessionPage` 及全部校務／教師／學生／家長頁）全面改為 `React.lazy()` + `<Suspense>`；未授權訪客由 eager 的 `RoleGuard` 直接攔截，不會下載受保護頁面 chunk。
2. `LazyMediaRoomPanel.tsx`：`livekit-client` 延遲到真正掛載視訊面板才載入。
3. `apps/web/vite.config.ts`：
   - `manualChunks` 拆分 `react-vendor`、`livekit`、`hls`、`yjs`（含 `@hocuspocus/provider`、`lib0`）、`motion`、`zod`、`excalidraw-core`、`excalidraw-ui`。
   - `jspdf` 僅在使用者點擊「匯出 PDF」時動態 `import('jspdf')`。
   - 以 `enforce: 'pre'` 的 Vite 外掛將 `@excalidraw/excalidraw` 僅供內建圖片匯出嵌入字型用的 `subset-shared.chunk.js`（**1,823.63 KB** HarfBuzz WASM base64）替換為 0.34 KB stub；因 R2 使用自有白板多頁 Canvas 匯出器，並已在 `UIOptions.canvasActions` 關閉 Excalidraw 內建圖片匯出選單，該 WASM 不會被觸發。

### 2.2 主要 Chunk 大小表（最終 Production Build）

| Chunk | 大小（minified） | Gzip | 載入時機 |
| --- | --- | --- | --- |
| **主入口 `index-*.js`** | **110.76 KB**（< 800 KB 門檻） | 33.35 KB | 首屏 eager |
| `react-vendor-*.js` | 264.24 KB | 83.97 KB | 首屏 eager（React / Router） |
| `index-*.css` | 41.20 KB | 8.70 KB | 首屏 eager |
| `WhiteboardPanel-*.css`（Excalidraw CSS） | 145.58 KB | 23.01 KB | 開啟白板時 |
| `LeadConsolePage-*.js` | 59.99 KB | 17.06 KB | 進入授課畫面 |
| `StudentSessionPage-*.js` | 25.88 KB | 6.68 KB | 進入學生課堂 |
| `WhiteboardPanel-*.js` | 22.38 KB | 8.60 KB | 開啟白板時 |
| `AuditSessionPage-*.js` | 6.12 KB | 2.64 KB | 進入旁聽教室 |
| `zod-*.js` | 96.42 KB | 27.37 KB | 共用契約驗證 |
| `yjs-*.js` | 124.01 KB | 36.43 KB | 白板即時協作 |
| `motion-*.js` | 128.97 KB | 42.40 KB | Framer Motion |
| `jspdf.es.min-*.js` | 390.84 KB | 128.85 KB | 僅點擊「匯出 PDF」 |
| `excalidraw-core-*.js` | 562.80 KB | 193.04 KB | 開啟白板時 |
| `excalidraw-ui-*.js` | 589.20 KB | 185.77 KB | 開啟白板時 |
| `hls-*.js` | 598.94 KB | 187.01 KB | 播放補課錄影 |
| `livekit-*.js` | 619.95 KB | 164.56 KB | 掛載課堂視訊 |
| `index-*.js`（mermaid core，Excalidraw 內部動態載入） | **701.35 KB**（全專案最大 chunk，< 1 MiB） | 171.98 KB | 僅使用文字轉圖表 |
| `_comclass-excalidraw-font-subset-stub-*.js` | 0.34 KB（原 1,823.63 KB） | 0.19 KB | 不會在正常使用觸發 |

- **冷啟動 FCP 實測**：Chromium **124–579ms**；WebKit（iPad Mini 模擬）**177ms–1974ms**，皆通過 `< 2000ms` 門檻。

---

## 3. R2 五大交付驗收對照

| # | 交付項目 | 實作結果 | 驗證證據 |
| --- | --- | --- | --- |
| 1 | `deliveryMode`／`auditPolicy` 端到端串接；學生翻轉開課屏蔽教課計畫 | `StartClassDialog` 改為兩階段：教師選一般／線上教室 → 選教案、班級、開課方式；線上教室可選 `enrolled_only`／`public`／`code_required`，一般教室固定 `enrolled_only` 且不渲染旁聽設定。建立後寫入 `comclass.lead.${id}` 並直入 `/lead`。學生視角 DOM 無「制定教課計畫／選教案」。 | E2E #16–#19；單元測試 `m78-r2-classrooms.test.tsx` |
| 2 | 雙教室徹底分家 | **一般教室**：淺色 Light Studio，頂部 LMS 控制列＋大面積廣播主畫布（`min-h-[48dvh]`）＋右下角「遠距 N 人」可展開氣泡（未開啟視訊前不載入 LiveKit，加入視訊後以浮動小窗呈現，不拉全員視訊牆）。**線上教室**：全站唯一 `[data-theme="online"]` 深色 Dark Focus，主視訊舞台＋底部居中圓形 Meet Dock＋右側單一抽屜（流程與 AI／點名催叫／班與人聯）。 | 截圖 `general-*.png`、`online-*.png` |
| 3 | 頂部列右側同位置唯一【班班相聯】 | 兩類教室皆在頂部列右側、「下課／離開」左側渲染唯一按鈕；彈窗顯示真實課堂代碼（教師另見投影配對碼與旁聽碼），並以琥珀色點明示「跨校即時橋接即將推出…尚未建立跨校橋接連線」，無偽造連線狀態。 | E2E 斷言按鈕數 = 1 且 `classLink.x < leave.x` |
| 4 | 共用 Excalidraw 電子白板覆蓋層 | 兩類教室工具列皆可開關；6 色畫筆、3 段粗細、幾何／文字便利貼、雷射筆（`activeTool='laser'`，數秒淡出且不寫入 Yjs）；多頁切換串接 `listWhiteboardPages`／`addWhiteboardPage`／`getActiveWhiteboardPageId`／`setActiveWhiteboardPageId`，學生／投影／旁聽即時跟隨；自有 Canvas 渲染器匯出 PNG／多頁 PDF，經 `POST /media/uploads`（`purpose='whiteboard_export'`）＋ finalize 歸檔，並可讀取 `GET /sessions/:id/whiteboard-exports` 下載；學生「歷史紀錄與錄影」亦可下載板書。 | E2E #16 實測手繪 → 新增第 2 頁 → 雷射筆 → 匯出 PNG → 歸檔成功提示 |
| 5 | 線上旁聽唯讀教室＋學生進班／推薦公開課 | 新增 `/sessions/:id/audit`：`wsToken` 存於獨立 `comclass.audit.${sessionId}`，**不覆蓋 `comclass.token`**；`LandingPage` 公開課卡移除佔位提示，僅 `auditRequired===true` 彈 6 碼框，`false` 直接 `/audit` 直入；旁聽教室無任何互動控制，白板唯讀，貼圖遇 403 自動隱藏不顯破圖；學生推薦公開課接 `GET /me/recommended-lessons`，已修課走 `/enter` 直入，依 `liveSession.auditRequired` 決定彈碼或直入。 | E2E #17、#18；單元測試驗證 `comclass.token` 不被覆蓋 |

---

## 4. 五載具 × 五場景實拍與零水平溢位矩陣

> 判準：`document.documentElement.scrollWidth <= clientWidth` 且 `document.body.scrollWidth <= clientWidth`（未使用 `overflow-x: hidden` 掩蓋）。
> 截圖目錄：`docs/design/r2-screenshots/`

| 場景 | 390px | 680px | 820px | 1180px | 1440px |
| --- | --- | --- | --- | --- | --- |
| 一般教室（教師） | [general-390.png](./r2-screenshots/general-390.png) ✅ | [general-680.png](./r2-screenshots/general-680.png) ✅ | [general-820.png](./r2-screenshots/general-820.png) ✅ | [general-1180.png](./r2-screenshots/general-1180.png) ✅ | [general-1440.png](./r2-screenshots/general-1440.png) ✅ |
| 線上教室（教師） | [online-390.png](./r2-screenshots/online-390.png) ✅ | [online-680.png](./r2-screenshots/online-680.png) ✅ | [online-820.png](./r2-screenshots/online-820.png) ✅ | [online-1180.png](./r2-screenshots/online-1180.png) ✅ | [online-1440.png](./r2-screenshots/online-1440.png) ✅ |
| 共用白板覆蓋層（線上教室開啟） | [whiteboard-390.png](./r2-screenshots/whiteboard-390.png) ✅ | [whiteboard-680.png](./r2-screenshots/whiteboard-680.png) ✅ | [whiteboard-820.png](./r2-screenshots/whiteboard-820.png) ✅ | [whiteboard-1180.png](./r2-screenshots/whiteboard-1180.png) ✅ | [whiteboard-1440.png](./r2-screenshots/whiteboard-1440.png) ✅ |
| 旁聽教室（訪客唯讀） | [audit-390.png](./r2-screenshots/audit-390.png) ✅ | [audit-680.png](./r2-screenshots/audit-680.png) ✅ | [audit-820.png](./r2-screenshots/audit-820.png) ✅ | [audit-1180.png](./r2-screenshots/audit-1180.png) ✅ | [audit-1440.png](./r2-screenshots/audit-1440.png) ✅ |
| 學生推薦公開課 | [recommended-390.png](./r2-screenshots/recommended-390.png) ✅ | [recommended-680.png](./r2-screenshots/recommended-680.png) ✅ | [recommended-820.png](./r2-screenshots/recommended-820.png) ✅ | [recommended-1180.png](./r2-screenshots/recommended-1180.png) ✅ | [recommended-1440.png](./r2-screenshots/recommended-1440.png) ✅ |

**實測結果**：25 / 25 組合 `scrollWidth === clientWidth`，**0 水平溢位**。

---

## 5. WCAG 2.1 AA 無障礙檢核

### 5.1 深色線上教室（`[data-theme='online']`）Token 對比實算

| 前景 / 背景 | 對比值 | WCAG 2.1 AA |
| --- | --- | --- |
| `--text-primary`（`#f1f5f9`）/ `--surface-canvas`（`#0b141a`） | 16.98:1 | AAA |
| `--text-primary` / `--surface-elevated`（`#13202a`） | 15.12:1 | AAA |
| `--text-secondary`（`#b6c6d4`）/ `--surface-elevated` | 9.48:1 | AAA |
| `--text-secondary` / `--surface-panel`（`#1c2f3d`） | 7.89:1 | AAA |
| `--on-accent`（`#0b141a`）/ `--role-teacher`（`#2dd4bf`） | 9.99:1 | AAA |
| `--on-accent` / `--role-student`（`#38bdf8`） | 8.68:1 | AAA |
| `--on-accent` / `--accent-warn`（`#f87171`） | 6.72:1 | AA |
| `--role-teacher-strong`（`#5eead4`）/ `--role-teacher-soft`（疊於 elevated） | 7.96:1 | AAA |
| `--border-control`（`#5b7a8f`）/ `--surface-elevated` | 3.65:1 | 非文字 >= 3:1 通過 |
| `--accent-primary` 焦點環（`#2dd4bf`）/ `--surface-canvas` | 9.99:1 | 通過 |

### 5.2 瀏覽器端逐文字節點對比掃描

- E2E 在 25 組畫面逐一走訪可見文字節點，依 WCAG 相對亮度公式計算合成後的前／背景對比（一般文字 >= 4.5:1，大字 >= 3:1）。
- **首輪掃描發現**：Excalidraw 原廠工具列快捷鍵角標（`.ToolIcon__keybinding`）與畫布提示（`.HintViewer`，`--color-gray-40`）在白底上僅 **1.98:1**。
- **修正**：於 `app.css` 以 `--wb-ui-text-secondary`（`#4c6272`，白底 **6.37:1**）覆寫，不影響深色外框。
- **最終掃描結果**：**25 / 25 組畫面 0 項對比違規**，並已納入 `pnpm test:e2e` 硬斷言。

### 5.3 熱區、鍵盤與語意

- 所有按鈕、頁籤、色票、Dock 圓鈕皆 >= `48px × 48px`（`min-h-12 min-w-12`）。
- 對話框（開課設定、班班相聯、旁聽碼、共用白板）具備 `role="dialog"`、`aria-modal="true"`、焦點移入／鎖定、`Esc` 關閉與焦點返回。
- 頁籤（授課分區、白板多頁、右側抽屜）支援方向鍵切換與 `aria-selected`；狀態膠囊皆為「色點＋文字」，不只依賴顏色。

---

## 6. 實拍迴圈中發現並修復的問題

1. **線上教室 390px 頂部列水平溢位（494px > 390px）**：頁首右側動作容器設了 `shrink-0`，4 顆按鈕內在寬度撐破手機版。已移除 `shrink-0`，並在 `<480px` 將返回鈕可見文案縮為「返回」（保留完整 `aria-label="返回教師工作台"`）。
2. **Meet Dock 與白板覆蓋層 Portal 逃出深色主題（深淺混雜）**：`OnlineClassroomDock` 原為 `SessionShell` 的兄弟節點、`WhiteboardOverlay` 使用 `createPortal(document.body)`，導致兩者吃到 `:root` 淺色 token。已將 `data-theme="online"` 提升至線上教室最外層容器，並讓 `WhiteboardOverlay` 接收 `theme` 套用到 Portal 根節點。
3. **底部 Dock 遮擋投影狀態列**：將線上教室的 `ProjectorStatusPanel` 移至視訊舞台上方，舞台與一般教室底部預留 `pb-24`，確保浮動 Dock／遠距氣泡不遮住操作按鈕。
4. **CI 無 S3 服務的相容性**：CI 的 E2E job 未啟動 S3；R2 E2E 在 `beforeAll` 偵測 `127.0.0.1:3900` 可達性，本機有 Garage 時走真實上傳，無 S3 時僅對 `PUT :3900` 做 200 stub，確保 CI 穩定。

---

## 7. 已知邊界與未解決風險（誠實回報）

1. **跨校即時影音橋接（M8.5）**：尚未實作。【班班相聯】彈窗僅提供課堂代碼邀請與說明，明示「即將推出」，無假連線狀態。
2. **旁聽者課堂視訊（LiveKit）**：後端 `POST /api/v1/sessions/:id/livekit-token` 呼叫 `requireSessionAuth` 時未帶 `allowObserver: true`，旁聽 token 會回 403。因此旁聽教室現階段提供簡報、測驗題目與共用白板即時跟隨，未掛載視訊面板；若產品需要旁聽者觀看講師視訊，需後端放行 observer 的唯讀 LiveKit token（`canPublish=false`）。
3. **課中「一鍵翻轉組長」**：後端 WS 協議尚無 `set_group_leader`／課中晉升 `co_teacher` 指令。線上教室 Dock 的「翻轉」按鈕提供「開放學生發言（翻轉展示）」與匿名投影分享引導，不偽造角色變更。
4. **白板匯出渲染範圍**：自有 Canvas 匯出器支援手繪、矩形、橢圓、菱形、直線、箭頭、文字與已載入貼圖（白底）；Excalidraw 特殊筆觸（roughness 抖動）以平滑路徑近似，雷射筆軌跡不會匯出（符合預期）。
5. **WebKit FCP 餘裕**：Chromium FCP 穩定在 130–580ms；WebKit 在高負載並行測試時曾測得 1974ms（門檻 2000ms），單獨重跑為 177ms–964ms，建議持續觀察 CI WebKit 效能波動。

---

## 8. 主控獨立複驗紀錄（2026-12-15，整合至 `feat/m7.8-r2-classrooms`）

- **整合方式**：`feat/m7.8-r2-classrooms`（`bbc5b65`）fast-forward 合入 `feat/m7.8-r2-frontend`（`4e354ea`），無衝突。
- **主控親自重跑**（非沿用 worker 回報數字）：
  - `pnpm install`＋`check:licenses`（942 套件）＋`check:zh-hant`＋`check:env-contract`＋`typecheck`＋`lint`：**全數 PASS**。
  - `pnpm test --force`：**16/16 tasks PASS**（web 156、api 129、worker 36、realtime 33+2 skip、contracts 41、db 9、whiteboard-sync 8 等）。
  - `pnpm --filter @comclass/web build`：**PASS**；主入口 `110.76 KB`（< 800 KB），最大單一 chunk `701.35 KB`（< 1 MiB），與 §2.2 一致。
  - `pnpm test:e2e`（本機啟動 Garage `:3900` 走真實 S3 上傳）：**20/20 PASS**；WebKit 冷啟動 FCP **182ms**；`R2_VISUAL_METRICS` 25/25 組合 `scrollWidth === clientWidth` 且 `contrastViolations: []`。
  - **視覺抽查**：主控以影像檢視 `general-1440`、`online-1440`、`whiteboard-1440`、`audit-1440`、`recommended-1440`、`online-390`、`whiteboard-390`，確認一般教室淺色 LMS、線上教室唯一深色 Dark Focus、白板覆蓋層 `data-theme` 跟隨所在教室、兩類教室頂部右側唯一【班班相聯】位置一致、推薦公開課「需旁聽碼／公開直入」分流正確。
- **隱私邊界裁示**：旁聽者不開放 LiveKit 訂閱（維持 403）。若直接發放整個 Room 的 subscribe token，外網旁聽者將可看到班內學生鏡頭；未來若需開放講師視訊旁聽，須先具備講師單人 track 白名單／隱私隔離設計，再另行評估。

> **CI 複驗修補（2026-12-15）**：首輪 PR CI「生產依賴漏洞掃描」攔截 `jspdf@3.0.4` 已知漏洞（2 critical／6 high／2 moderate）；已升級至 **`jspdf@^4.2.1`**，`pnpm audit --prod --audit-level=moderate` 回報 **No known vulnerabilities found**，`check:licenses`（942 套件）、web 156 項測試與 production build 複驗通過。

---

## 9. 版面收口修補（3 P1＋1 P2）

> **分支**：`fix/m7.8-r2-polish`（worktree `/Users/kaecer/workspace-2/.comclass-m7.8-r2-polish`，base `332864d`）
> **範圍**：僅前端版面；未修改後端、未動 `ComClass_PRD_v3.md`、未引入 `tldraw`。
> **狀態**：本節數字為本輪 worker 實測；**待 M4 視覺複核**確認新截圖。

### 9.1 修補項目與作法

| # | 等級 | 問題（主控實拍） | 作法 | 影響檔案 |
| --- | --- | --- | --- | --- |
| 1 | P1 | 一般教室底部重複的「課堂視訊精簡列」外框，右下角「遠距 N 人」氣泡壓住「加入視訊」按鈕；手機版氣泡壓住「1 板書導入」按鈕右半邊 | ①一般教室底部重複視訊列**移除**；視訊掛載點改置於分頁列上方，未加入視訊且不在「課堂視訊」分頁時以 `hidden` 隱藏（**不卸載**，切換分區不中斷連線），視訊進行中改以輕量狀態列＋浮動小窗呈現。②「遠距 N 人」氣泡於 `< 640px` 改為主區內靜態列（不再浮動壓住授課按鈕），`>= 640px` 維持右下角浮動。 | `LeadConsolePage.tsx`、`RemoteAttendanceBubble.tsx` |
| 2 | P1 | 線上教室右側抽屜內「教學時間軸」被雙欄網格擠成直排斷字；`< 1024px` 抽屜預設展開遮住視訊舞台；Dock 橫跨壓在抽屜上 | ①抽屜情境的 `teaching`／`students` 面板改**單欄垂直堆疊**（教學時間軸在上、目前內容在下），一般教室寬版雙欄不變。②`drawerOpen` 預設值改為 `< 1024px` 收合（`matchMedia`＋SSR／測試環境防護）。③抽屜遮罩 `z-[55]`、抽屜本體 `z-[60]`，高於 Dock 的 `z-50`，展開時不被覆蓋。④Dock 接收 `drawerOpen`，`lg` 以上抽屜展開時置中於左側主視訊舞台（讓出 `lg:w-80`／`xl:w-[360px]`）。 | `LeadConsolePage.tsx`、`OnlineClassroomDrawer.tsx`、`OnlineClassroomDock.tsx` |
| 3 | P1 | 兩類教室頂部右側按鈕順序不一致 | 線上教室「抽屜」按鈕移到 `<ClassLinkButton />` **左側**，兩類教室頂部右側最後三顆按鈕完全一致：`[班班相聯] [返回教師工作台] [下課]`。 | `LeadConsolePage.tsx` |
| 4 | P2 | `StudentSessionPage.tsx` 兩分支重複貼上約 260 行活動作答 JSX | 抽成共用變數 `activityContent`（兩個分支共用），縮排修正；行為、欄位與測試斷言不變。檔案由 942 行降到 688 行。 | `StudentSessionPage.tsx` |

### 9.2 驗證結果（本輪實測）

| 項目 | 指令 | 結果 |
| --- | --- | --- |
| 授權白名單 | `pnpm check:licenses` | **PASS**（942 套件） |
| 繁體中文 | `pnpm check:zh-hant` | **PASS**（0 簡體字） |
| 部署環境契約 | `pnpm check:env-contract` | **PASS** |
| 型別檢查 | `pnpm --filter @comclass/web typecheck` | **PASS**（0 error） |
| ESLint（含視覺紅線） | `pnpm lint` | **PASS**（0 硬編碼色碼、0 linear 緩動） |
| 單元測試 | `pnpm --filter @comclass/web test` | **PASS**（21 檔 / **159 項全數通過**；含新增 3 項：頂部按鈕順序、`<1024px` 抽屜預設收合、一般教室視訊精簡列顯示切換） |
| Production Build | `pnpm --filter @comclass/web build` | **PASS**；主入口 `index-CGN9Zj_Z.js` **701.35 KB**（< 800 KB），最大單一 chunk `cynefin-*.js` **690.87 KB**（< 1 MiB），全部 chunk < 1 MiB |
| Playwright E2E | `pnpm exec playwright test tests/e2e/m7.8-r2-classrooms.spec.ts --project=chromium` | **4/4 PASS**；`R2_VISUAL_METRICS` **25/25** 組合 `scrollWidth === clientWidth`（0 水平溢位）且 `contrastViolations: []`；`docs/design/r2-screenshots/` 重新產出 **25 張**截圖 |

> 本機無 S3（`:3900`）時 E2E 自動 stub `PUT :3900`，與前輪一致。

### 9.3 新增／更新單元測試

- `lead-console-tabs.test.tsx`
  - 「視訊區放在分區之外，切換分區不會卸載視訊連線」：視訊區塊隱藏時以 `hidden: true` 取得按鈕，仍驗證**同一個 DOM 節點**（未被卸載重建）。
  - 新增「未加入視訊時不顯示底部視訊精簡列，切到課堂視訊分頁才出現」：預設 `hidden` 且 `not.toBeVisible()`，切到「課堂視訊」分頁後可見。
- `m78-r2-classrooms.test.tsx`
  - 新增「線上教室抽屜：`< 1024px` 預設收合、`>= 1024px` 預設展開」（以 `matchMedia` stub 驗證）。
  - 新增「兩類教室頂部右側按鈕順序一致」：一般教室 `[班班相聯][返回][下課]`；線上教室 `[抽屜][班班相聯][返回][下課]`，最後三顆完全一致。
  - 更新「線上教室…右側單一抽屜」：小螢幕預設收合，按【抽屜】才展開。

### 9.4 取捨與待複核事項

1. **一般教室視訊掛載點改為「隱藏而非卸載」**：切換分區時連線中斷的風險降為零（`MediaRoomPanel` 卸載會 `disconnect()` LiveKit 房間），代價是未加入視訊時 DOM 內仍有一個隱藏的視訊掛載點。
2. **一般教室不再顯示內建視訊控制列**（改由「課堂視訊」分頁的麥克風／攝影機／離開視訊鈕接手）：避免固定在視窗底部的控制列蓋住右下角「遠距 N 人」氣泡；線上教室仍由 Meet Dock 接手，未重複顯示。
3. **「遠距 N 人」氣泡於 `< 640px` 改為主區內靜態列**：解決手機版浮動氣泡壓住授課操作按鈕；`>= 640px` 版面與行為不變。
4. **線上教室 390px 頁首高度**：因頂部右側多一顆【抽屜】按鈕，`< 480px` 時頁首動作列會多佔一列（標題與狀態徽章仍完整顯示，不會被擠成直排）。已嘗試將抽屜鈕改為僅圖示，但會讓頁首左側狀態徽章被壓成直排，故維持文字標籤。
5. **待 M4 視覺複核**：請以 `docs/design/r2-screenshots/` 新截圖複核一般教室（氣泡不再壓住按鈕、底部不再有重複視訊列）、線上教室（`< 1024px` 首屏為視訊舞台、`>= 1024px` Dock 置中於左側主舞台、抽屜單欄）與兩類教室頂部右側按鈕順序。


---

## 10. 實作後視覺複核紀錄（2026-12-15，含 M4 阻擋如實聲明與替代驗證）

### 10.1 M4 複核派遣實況（未產出 M4 審查結論，絕不假造）

| 時間（UTC） | 子代理／模型 | 結果 | 供應商原始錯誤 |
| --- | --- | --- | --- |
| 2026-12-15 03:31 | `r2-m4-review`（`minimax-cn/MiniMax-M4`，sub-9671eb66） | **失敗**（讀取 20 次工具後生成階段被攔） | `invalid_request_error: output new_sensitive (1027)` |
| 2026-12-15 03:33 | `r2-m4-review`（縮短輸出重試） | **失敗** | `invalid_request_error: output new_sensitive (1027)` |
| 2026-12-15 03:35 | `r2-m4-recheck`（全新精簡上下文 `minimax-cn/MiniMax-M4`，sub-8957b5fe） | **失敗**（重試 3 次） | `429: Token Plan 用量上限（錯誤碼 2056）` |

- 因 MiniMax M4 先觸發供應商輸出過濾、隨後 Token Plan 5h 額度再度用盡，**本節不填寫任何冒充 M4 的審查結論**。
- 依既定 **MiniMax 429 fallback** 紀律，改以「Playwright 五載具實拍＋瀏覽器端 WCAG 2.1 AA 對比掃描＋主控逐張影像檢視」作為替代驗證；若業主堅持須由 M4 簽核方可合併，待下一個 5h 窗口重置後可補跑 M4 複核。

### 10.2 本輪 3 P1＋1 P2 修補複驗結果（M3.1 `34d5719`，主控獨立重跑）

| 修補項 | 複驗結果 | 證據 |
| --- | --- | --- |
| P1 一般教室移除重複視訊列、消除氣泡遮擋 | **PASS** | `general-390.png` 改為主區靜態列，不遮擋「1 板書導入」；`general-1180.png`／`general-1440.png` 底部重複視訊列已移除，「遠距 0 人」氣泡懸於留白區，不遮擋任何按鈕；視訊採隱藏不卸載，切換分頁 LiveKit 連線不中斷（`lead-console-tabs.test.tsx` 通過）。 |
| P1 線上教室抽屜單欄、<1024px 預設收合、Dock 避讓 | **PASS** | `online-390.png`／`online-680.png`／`online-820.png` 首屏直接顯示視訊舞台；抽屜遮罩 `z-[55]`、抽屜 `z-[60]` 高於 Dock `z-50`；`online-1180.png`／`online-1440.png` 底部 Meet Dock 置中於左側主舞台，不橫跨右側抽屜；抽屜內「教學時間軸」為單欄橫排，無直排斷字。 |
| P1 頂部右側【班班相聯】位置 100% 一致 | **PASS** | 線上教室「抽屜」鈕移至【班班相聯】左側；兩類教室最後三鈕皆為 `[班班相聯] [返回教師工作台] [下課]`（`m78-r2-classrooms.test.tsx` 斷言通過）。 |
| P2 `StudentSessionPage.tsx` 重複 JSX 抽取 | **PASS** | 重複活動作答區抽為共用 `activityContent`（942 → 688 行，chunk 25.88 → 18.84 KB），行為與測試斷言不變。 |
| 全量閘門與測試 | **PASS** | `check:licenses`（942）／`check:zh-hant`／`check:env-contract`／`typecheck`／`lint`／`test --force`（web 159）全綠；`build` 主入口 110.76 KB、最大 chunk 701.35 KB；`pnpm test:e2e` **20/20 PASS**（WebKit FCP 229ms）。 |
| 25 組五載具零溢位＋WCAG 2.1 AA | **PASS** | `R2_VISUAL_METRICS`：25/25 組合 `scrollWidth === clientWidth` 且 `contrastViolations: []`。 |
