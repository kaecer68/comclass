# ComClass M8.5-C N=1 單班一般教室統一三欄精修進度

日期：2026-12-17
分支：`refactor/m85c-n1-unified-layout`（基底 `main b5e901f`）
範圍：純前端精修＋測試；不動 DB Schema、後端 API、深色線上教室（`isOnline === true`）。

## 一、統一一般教室三欄骨幹

- `LeadClassroomLayout.tsx`：`!isOnline` 全部改由 `LeadBridgeLayout.tsx` 承接（N=1 與 N>=2 共用同一元件），移除原一般教室重複版面分支；線上教室分支維持不動。
- `LeadBridgeLayout.tsx` 改為統一一般教室主控台，並由 `useClassroomController` 驅動 N=1..6：
  - 三欄比例：`min-[1160px]:grid-cols-[minmax(0,18fr)_minmax(0,56fr)_minmax(0,26fr)]`。
  - 左欄：教學時間軸（含「教案流程時間軸」副標），N=1 與 N>=2 一律顯示；按鈕以 `actions.gotoBlock` 驅動並保留 `${index + 1} ${block.title}` 的 `aria-label` 與視覺語意。
  - 中欄：授課主舞台，保留 `ProjectorStatusPanel` 與 `SessionTabs`（授課／學生／課堂視訊／錄影／外景）；授課分頁下原地顯示「本班小組九宮格」與匿名投射，N=1 亦有卡片。
  - 右欄：
    - N=1（`!isBridge`）：顯示「本班即時動態」與「跨班共學提示」；嚴格不出現「班級與發言」。
    - N>=2（`isBridge`）：原地展開「班級與發言」／「教師耳語（N）」雙分頁與外置發言視訊。
  - 單一 `MediaRoomPanel` 掛載點固定在右欄；`!isBridge && !generalVideoVisible` 時以 `hidden` 隱藏，切換分頁或 N=1→N>=2 不重掛載。
- `TeachingStagePanel.tsx`：新增 `hideTimeline?: boolean`（預設 `false`）；一般教室由 `LeadConsolePanels` 傳 `true`，避免雙時間軸；線上教室抽屜沿用預設 `false`。
- `LeadConsolePanels.tsx`：N>=2 的學生／待協助名單對「非本班群組」學生顯示匿名代號，保留既有匿名轉送零實名 E2E 斷言，N=1 維持顯示真實姓名。

## 二、窄版與視覺細節收口

- `LeadLmsControls.tsx`：核心控制（鎖定／匿名開關／開白板）與次要控制（計時、狀態、配對碼、課堂代碼、AI 助教）分區換行，維持全部按鈕 `min-h-12` 與既有文案／正則格式。
- `RemoteAttendanceBubble.tsx`：浮動斷點由 `sm:` 上移至 `lg:`（1024px）；手機／摺疊機／直向平板採流內靜態列，>=1024px 浮動右下角並保留底部安全間距。
- `StudentSessionPage.tsx`：行動版「舉手求助」改為流內底部黏貼避讓（`sticky bottom-3 ml-auto mt-3 w-fit max-lg:static lg:fixed lg:bottom-4 lg:right-4`），避免遮擋白板或 AI 卡片，維持 `min-h-12`、`aria-describedby="student-hand-hint"` 與按鈕文字。
- `SessionShell.tsx`：<480px 頁首改為上下堆疊、標籤 `whitespace-nowrap`，修正 390 寬度標題截斷與「學生 0 人」換行堆疊。

## 三、測試與視覺自審

- RTL：`apps/web/src/__tests__/m85c-controller-wiring.test.tsx` 新增 N=1 與 N>=2 同由統一三欄元件＋`useClassroomController` 驅動的驗證；N=1 不含「班級與發言」，N>=2 保留「外景」「錄影」「作答與作品」。
- E2E：`tests/e2e/m85c-responsive.spec.ts` 新增 `lead-n1` 五載具（390×844／712×1138／820×1180／1180×820／1440×900）截圖與量測；`lead`／`co-teacher`／`student`／`projector` 全數重拍。
- 量測結果：`lead-n1`、`lead`、`co-teacher`、`student`、`projector` 全部零水平溢位、零小於 48px 按鈕、WCAG AA 零違規；大屏 1024／1920 零按鈕且標題 48px。
- `deepseek-v4.1-flash-1214` 視覺自審：
  - 初審：確認 1180×820 右欄足夠、RemoteAttendanceBubble 不遮擋卡片／按鈕；指出 390 頁首標籤換行堆疊、學生版直向行動裝置「舉手求助」仍遮擋白板／AI 卡片邊緣，以及部分非臺灣慣用語（「大屏」等為本案既有規格用語，保留）。
  - 修正後複審：390×844 的 lead-n1／lead／co-teacher／student 四張截圖，模型確認標題與標籤完整顯示、無換行堆疊、學生版「舉手求助」位於 AI 卡片下方不遮擋、遠距膠囊不遮擋操作區，P0/P1 無；學生五載具複審確認 390/712/820 皆未遮擋白板或 AI 卡片；大屏兩尺寸維持可收斂。
- 視覺截圖與量測：`docs/design/m85c-screenshots/`（含 `lead-n1-*.png` 與更新後 `visual-metrics.json`）。

## 四、本地驗證

- 本地全量閘門：`check:licenses`（942 packages）、`check:zh-hant`、`check:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`@comclass/web build` 全部通過。
  - 測試統計：contracts 70、db 23、api 174、realtime 46（2 skipped）、worker 60、web 312、whiteboard-sync 8、ui 3、offline-sync 6。
- 全量 Playwright E2E：27 passed（chromium 26 ＋ webkit-fcp 1），零失敗零跳過（3.6m）。

## 五、合併與 Mac Mini 生產部署驗證（2026-12-17）

- PR #144（`b847af7`）已 Squash Merge 至 `main`：`9ee4fda`，遠端分支已刪除。
- 本機與 Mac Mini `~/workspace/comclass` 已同步至 `9ee4fda`。
- 部署指令（沿用既有 `.env` 與 `--profile scan`，未輸出／未改動密鑰；本次無新增 DB migration）：
  `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
- 部署結果：exit 0；`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`。

### 容器層（部署後實測）

```
comclass-api-1|Up 28 seconds (healthy)
comclass-caddy-1|Up 22 seconds (healthy)
comclass-clamav-1|Up 37 hours (healthy)
comclass-egress-1|Up 2 days
comclass-garage-1|Up 2 days (healthy)
comclass-livekit-1|Up 8 hours
comclass-postgres-1|Up 2 days (healthy)
comclass-realtime-1|Up 28 seconds (healthy)
comclass-realtime-2|Up 28 seconds (healthy)
comclass-redis-1|Up 2 days (healthy)
comclass-web-1|Up 31 seconds (healthy)
comclass-worker-1|Up 28 seconds
/comclass-worker-1|running|RestartCount=0
/comclass-livekit-1|running|health=none
livekit error/fatal/panic log count: 0
```

### 前端 bundle 與路由驗證

- 生產 `/` 載入 `index-T_4j1csi.js`，與本機 build 一致。
- 生產 `LeadConsolePage-C4QYTklx.js` 200，內含新版字串「本班即時動態」「跨班共學提示」，確認新前端 bundle 已上線。
- 路由實測全部 200：

```
/ -> 200
/login -> 200
/bridge/join -> 200
/sessions/:id/lead -> 200
/sessions/:id/student -> 200
```

### N=1 單班一般教室實頁驗證（Playwright）

以隔離暫存教師／教案／課堂在生產環境開啟 `/sessions/:id/lead`，實測：

```json
{
  "threeColumns": true,
  "hasN1Dynamics": true,
  "hasHint": true,
  "hasGroupGrid": true,
  "hasClassSpeechTab": false,
  "bodyContainsClassSpeech": false,
  "hasRequiredTabs": true,
  "gridClass": "grid min-w-0 gap-3 min-[1160px]:grid-cols-[minmax(0,18fr)_minmax(0,56fr)_minmax(0,26fr)]"
}
```

### 暫存資料清理（逐表 remaining=0）

```
users|0
audit_logs|0
sessions|0
session_participants|0
session_class_groups|0
session_bridge_invites|0
session_teacher_whispers|0
session_events|0
lessons|0
```

結論：PR #144 已部署 Mac Mini 生產環境，容器 healthy／worker RestartCount=0／livekit 無異常；新版前端 bundle 上線，N=1 單班一般教室呈現統一三欄且不含「班級與發言」，所有指定路由 200，暫存資料清理為 0。
