# ComClass Wave 1：課堂微核＋媒體傳輸適配層＋LMS 工具插件槽位重構（2026-12-17）

- 分支：`refactor/wave1-classroom-core`（自 main `c4ebecf`）
- 範圍：模塊 B（媒體傳輸抽象層）、模塊 C（統一課堂即時連線 Hook）、模塊 D（課堂微核＋LMS 工具插件註冊表＋拆解上帝元件）
- 紀律：不改 DB Schema、不改後端 API、不更動既有路由與按鈕既有 `aria-label`；純前端底盤重構與零回歸測試
- 狀態：本地全量閘門與 E2E 全通過；尚未開 PR、未合併、未部署（待開 PR 與 GitHub CI 3/3）

## 模塊 B：媒體傳輸抽象層（隔離 LiveKit）

- 新增 `apps/web/src/lib/media-transport/types.ts`：
  - `MediaQualityLevel`（`unknown`／`excellent`／`good`／`poor`／`lost`）
  - `MediaDegradeMode`（`normal`／`audio_priority`）
  - `MediaJoinOptions`（含 Wave 2 預留的 `degradeMode`、`fallbackTransports`、`reconnectAttempts`）
  - `MediaTransportSnapshot`、`ClassroomMediaPort`
- 新增 `apps/web/src/lib/media-transport/livekit-adapter.ts`：
  - 全前端唯一直接 `import 'livekit-client'` 的檔案。
  - `LiveKitMediaAdapter implements ClassroomMediaPort`：接管 `Room` 生命週期、軌道訂閱、參與者／教師存在狀態、權限同步（撤銷時關閉麥克風／攝影機／螢幕分享）、裝置切換、品質與降級模式快照。
- 新增 `apps/web/src/lib/media-transport/use-classroom-media.ts`：
  - React Hook 暴露 `{ status, participants, devices, activeDevices, actions }`。
  - 收斂 token 取得、預檢區開關、加入／離開、麥克風／攝影機／螢幕分享、裝置切換與錯誤狀態。
- 重構 `apps/web/src/components/MediaRoomPanel.tsx`：
  - 762 行 → 297 行。
  - 完全移除 `livekit-client` 直接依賴，只保留預檢區、舞台、控制列與狀態文案的 UI 呈現；對外 props 與 `LazyMediaRoomPanel` 延遲載入維持相容。
- 新增靜態架構守衛測試：掃描 `apps/web/src/`（排除 `livekit-adapter.ts` 與測試），斷言除 adapter 外零直接引用 `livekit-client`。

## 模塊 C：統一課堂即時連線 Hook

- 新增 `apps/web/src/lib/use-session-ws.ts`：
  - 收斂 `SessionWsClient` 建立、`state` 接收、連線狀態、token 變更與卸載清理。
  - 回傳 `{ state, connection, connected, client, clientRef, send, close }`。
- 已改寫五個頁面改用 `useSessionWs`：
  - `apps/web/src/pages/LeadConsolePage.tsx`
  - `apps/web/src/pages/StudentSessionPage.tsx`
  - `apps/web/src/pages/ProjectorPage.tsx`
  - `apps/web/src/pages/AuditSessionPage.tsx`
  - `apps/web/src/pages/FieldPage.tsx`
- 頁面不再各自複製 `useEffect` 連線與 cleanup 樣板。

## 模塊 D：課堂微核＋LMS 工具插件註冊表＋拆解上帝元件

### 工具插件註冊表
- 新增 `apps/web/src/components/classroom/tool-registry.ts`：
  - `ClassroomToolPlugin`：`id`、`tier`（`core`／`contextual`／`pinnable`）、`roles`、`deliveryModes`、`moduleFlag?`、`danger?`，附顯示與動作欄位供 Dock 使用。
  - `ClassroomToolRegistry`：
    - 角色、deliveryMode、`module_flags` 過濾。
    - 依 `id` 自動去重。
    - 三層分級：核心列嚴格上限 4（`MAX_CORE_TOOLS`）、`danger` 高風險獨立隔離。
    - 個人釘選 0–3 顆（`MAX_PINNED_TOOLS`）、核心工具不重複釘選、底部／右側停靠偏好。
    - `localStorage` 持久化（`comclass.classroom.toolPreferences`）。
    - 預留 `ClassroomToolPreferenceSync` 後端偏好同步介面與 `loadRemotePreference`／`saveRemotePreference`。

### OnlineClassroomDock 升級
- 支援由 `ClassroomToolRegistry` 驅動三層按鈕渲染；未提供 registry 時沿用既有 `primaryActions`／`secondaryActions`，向後相容。
- 新增「自訂捷徑」彈出面板：可釘選／取消釘選（最多 3 顆）、底部／右側停靠切換、Esc 收合；按鈕熱區至少 48px、沿用既有設計 token 與 WCAG AA 對比。
- 既有 `primaryActions`／`secondaryActions`／`hangupAction`／`drawerOpen` props 保持相容。

### LeadConsolePage 拆解
- `apps/web/src/pages/LeadConsolePage.tsx`：1,594 行 → 104 行，回歸純組裝層（連線、白板、課前摘要與 `LeadConsoleView` 接線）。
- 新增至 `apps/web/src/components/classroom/`：
  - `QuizStatisticsPanel.tsx`
  - `FieldCommandPanel.tsx`
  - `TeachingStagePanel.tsx`
  - `ClassroomStageSlot.tsx`（槽位切換只改 `hidden`，不銷毀內容與狀態）
  - `LeadConsoleView.tsx`（課堂畫面組裝）
  - `LeadWhiteboardMonitor.tsx`（白板與分組監看，支援上述拆解）
- `LeadConsoleView` 的線上教室 Dock 已由 `ClassroomToolRegistry` 驅動（核心 4 顆、情境 4 顆、可釘選 2 顆）。

## 測試與驗證

### 新增 4 組單元／RTL 測試（共 13 cases）
- `apps/web/src/__tests__/livekit-media-adapter.test.tsx`（2）：Adapter 狀態機＋`livekit-client` 隔離守衛。
- `apps/web/src/__tests__/use-session-ws.test.tsx`（3）：連線、狀態、斷線、token 變更與卸載清理。
- `apps/web/src/__tests__/classroom-tool-registry.test.tsx`（5）：角色／`module_flags` 過濾、去重、核心上限、高風險隔離、釘選上限 3、持久化、後端同步介面與 `ClassroomStageSlot` 狀態保留。
- `apps/web/src/__tests__/online-classroom-dock-wave1.test.tsx`（3）：自訂捷徑面板、釘選上限、停靠切換、Esc 收合、localStorage 重載與舊 props 相容。

### 本地全量閘門
- `pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm check:env-contract`：全通過。
- `pnpm typecheck`、`pnpm lint`：全通過。
- `pnpm test --force`：contracts 68、db 21、api 170、realtime 36（2 skip）、worker 60、web 285、whiteboard-sync 8、ui 3、offline-sync 6，全通過。
- `pnpm --filter @comclass/web build`：成功（precache 231 entries）。
- 全量 Playwright E2E：24 passed（3.0m），既有 24 項零回歸。

## t1 審查回饋收口（PR #138 第二輪）

- P0 註冊表狀態轉傳：`ClassroomToolPlugin` 補 `active?`／`disabled?`；`LeadClassroomLayout` 的 `dockActionPlugin()` 完整轉傳；`OnlineClassroomDock.pluginToAction()` 改讀 `Boolean(plugin.active)`／`Boolean(plugin.disabled)`；補回歸測試（開麥 `aria-pressed=true`、唯讀停用按鈕 `disabled`）。
- P1 右側停靠避讓與文字色：`OnlineClassroomDock` 在 `dockPosition === 'right'` 且 `drawerOpen` 時加 `lg:right-[21rem] xl:right-[376px]`；釘選鈕與停靠切換鈕移除 base `text-text-primary`，改為選中 `bg-role-teacher text-on-accent`／未選 `bg-surface-panel text-text-primary` 互斥；補測試。
- P1 再拆分與 moduleFlags 接入：抽出 `LeadLmsControls.tsx`、`LeadClassroomDialogs.tsx`、`LeadConsolePanels.tsx`、`LeadClassroomLayout.tsx`；`LeadConsoleView.tsx` 977 → 337 行；`LeadConsoleView` 以 `useModuleFlags()`＋`useMemo` 建 `toolContext`（含 `moduleFlags`）並傳入 Dock。
- 新增測試共 15 cases（Adapter 2、useSessionWs 3、ToolRegistry 5、Dock 5）；web 測試 39 檔 287 tests 全通過；其餘套件與 E2E 維持零回歸。

## 待辦
- 推回 PR #138 並等待 GitHub CI 3/3 全綠後回報 t1；先不合併、先不部署 Mac Mini。
