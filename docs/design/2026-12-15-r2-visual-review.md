# 班聯網（ComClass）M7.8 R2 前端視覺實拍與驗收報告（2026-12-15）

> **分支**：`feat/m7.8-r2-frontend`（獨立 worktree `/Users/kaecer/workspace-2/.comclass-m7.8-r2-frontend`）
> **對應規格**：[2026-12-15-r2-visual-spec.md](./2026-12-15-r2-visual-spec.md)｜[UI/UX SSOT](./2026-12-15-ui-ux-ssot.md)
> **後端基準**：`bbc5b65`（`feat/m7.8-r2-classrooms` 合入契約與唯讀附件放行）
> **執行者**：R2 前端實作 worker（`kimi-coding/kimi-for-coding`）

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
