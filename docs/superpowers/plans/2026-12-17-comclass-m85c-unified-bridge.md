# M8.5-C「統一課堂底座 × 班班相聯（2～6 班同校與跨校翻轉共學）」架構規格與實作計畫

- **計畫日期**：2026-12-17
- **前置基準**：`main`（`f3084cd`，已部署並通過 Wave 1 課堂微核＋Wave 2 網路韌性底座三層生產煙測）
- **權威設計依據**：
  - [SSOT §5.3 多教室班班相聯鐵律](../../design/2026-12-15-ui-ux-ssot.md#53-多教室班班相聯實體翻轉共學26-班同校與跨校鐵律)
  - 凍結互動樣本：
    - [主講教師統一中控台](../../design/m85c-samples/01-lead-console.html)
    - [協同教師本班助教台](../../design/m85c-samples/02-co-teacher-console.html)
    - [教室大屏純公播畫布](../../design/m85c-samples/03-classroom-projector.html)
    - [學生翻轉學習畫布](../../design/m85c-samples/04-student-tablet.html)
- **紅線遵守**：AGPL-3.0-only＋授權白名單、`pnpm check:zh-hant`、禁止硬編碼色碼／linear 緩動、熱區 >= 48px、全表 `ENABLE/FORCE ROW LEVEL SECURITY`、伺服器端雙維投影、不更動 `ComClass_PRD_v3.md`、所有 commit 必帶 DCO `git commit -s`。

---

## 一、核心架構目標：打通連貫性，補齊兩塊最後底座拼圖

本階段不另造割裂的「第二套班班相聯頁面」，而是將既有單班課堂升級為原生支援 `N = 1..6` 班的**統一翻轉共學底座**：
- **`N = 1` 單班**：乾淨啟動（無班級群組雜訊、無教師耳語），保留三欄教學流程（左教案時間軸｜中主舞台＆九宮格｜右本班學生舉手與發言）。
- **`N = 2..6` 班班相聯**：由頂部唯一【班班相聯】加入同校／跨校班級後，**原地平滑擴展**右欄為「班級與排他發言｜教師私密耳語」、中欄九宮格納入跨校匿名小組（支援一鍵匿名投射全體大屏）、退出全部聯網班級後自動收合回 `N = 1`。

為確保未來改動任何操作介面都不會「牽一髮動全身」，必須優先落實最後兩塊底座拼圖：
1. **拼圖 A（後端多班群組狀態機＋雙維匿名投影）**：把 `RoomActor`、`projection.ts` 與 DB 升級為群組原生結構（`N = 1` 是 `ClassGroups.length === 1` 的特例），在伺服器端鎖死同校／跨校隱私與防嘯叫排他機制。
2. **拼圖 B（前端無頭控制器 `useClassroomController`）**：消除 `LeadClassroomLayout` 的 35 個 props 傳遞黏合，將所有業務狀態與指令收斂至純無 UI Hook，讓四角色五載具畫面成為純呈現薄殼。

---

## 二、資料庫結構設計（Migration `0034_m85c_classroom_bridge.sql`）

延續 `0033_m85b_learning_blocks.sql`，所有新表一律包含 `org_id`、`ENABLE ROW LEVEL SECURITY`、`FORCE ROW LEVEL SECURITY`、`tenant_isolation` policy 及 `GRANT SELECT, INSERT, UPDATE, DELETE TO comclass_app`：

1. **`session_class_groups`**（每個聯網房內的班級群組快照，`N = 1..6`）
   - `id UUID PRIMARY KEY`
   - `org_id UUID NOT NULL`（主課堂所屬機構，供 RLS 租戶稽核）
   - `session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`
   - `member_org_id UUID NOT NULL`（實際入聯班級所屬機構；`member_org_id = org_id` 視為同校，`!==` 視為跨校）
   - `course_id UUID REFERENCES courses(id) ON DELETE SET NULL`
   - `class_label TEXT NOT NULL`（顯示名稱，例如「花蓮鳳林高中 一年忠班」）
   - `scope TEXT NOT NULL CHECK (scope IN ('same_school', 'cross_school'))`
   - `role_in_bridge TEXT NOT NULL DEFAULT 'co_class' CHECK (role_in_bridge IN ('origin_host', 'co_class'))`
   - `is_current_lead BOOLEAN NOT NULL DEFAULT false`（單一真相約束：`CREATE UNIQUE INDEX uq_bridge_single_lead ON session_class_groups (session_id) WHERE is_current_lead = true;` 從資料庫層防雙主講）
   - `local_practice_paused BOOLEAN NOT NULL DEFAULT false`（協同班是否暫切本班獨立練習）
   - `students_locked BOOLEAN NOT NULL DEFAULT false`（該班協同教師對本班學生平板之獨立鎖定）
   - `joined_at TIMESTAMPTZ NOT NULL DEFAULT now()`
   - `left_at TIMESTAMPTZ`（單班退出聯網時記錄時間，不影響其餘班級繼續）

2. **`session_bridge_invites`**（班班相聯邀請碼與同校直連授權）
   - `id UUID PRIMARY KEY`
   - `org_id UUID NOT NULL`
   - `session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`
   - `invite_code VARCHAR(12) NOT NULL UNIQUE`（6–8 碼英數大寫）
   - `allowed_scope TEXT NOT NULL DEFAULT 'both' CHECK (allowed_scope IN ('same_school', 'cross_school', 'both'))`
   - `max_classes INT NOT NULL DEFAULT 6 CHECK (max_classes BETWEEN 2 AND 6)`
   - `created_by UUID NOT NULL`
   - `expires_at TIMESTAMPTZ NOT NULL`
   - `revoked_at TIMESTAMPTZ`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

3. **`session_teacher_whispers`**（教師私密耳語，僅教師角色可見，大屏／學生永遠不可讀）
   - `id UUID PRIMARY KEY`
   - `org_id UUID NOT NULL`
   - `session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`
   - `sender_user_id UUID NOT NULL`
   - `sender_class_group_id UUID REFERENCES session_class_groups(id) ON DELETE SET NULL`
   - `sender_label TEXT NOT NULL`（例：「花蓮鳳林 陳志明老師」）
   - `message TEXT NOT NULL`
   - `is_quick_alert BOOLEAN NOT NULL DEFAULT false`
   - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`

4. **既有資料表向後相容擴充**：
   - `session_participants` 新增可空欄位 `class_group_id UUID REFERENCES session_class_groups(id) ON DELETE SET NULL` 與 `member_org_id UUID`（舊單班課堂自動對應 `origin_host` 預設群組或 `null` fallback，零破壞既有資料）。

> **跨校存取控制規則**：跨校協同教師持有經該房驗證之聯網 `sessionToken`（帶有 `sessionId`＋`classGroupId`＋`memberOrgId`），僅可讀取該場聯網投影狀態與寫入「自己所屬 `classGroupId`」之點名、舉手初篩、鎖定與耳語；**絕不允許跨機構查詢對方校務個資或直接 SQL 繞過組織界線**（受限端點依 `classGroupId` 與伺服器端投影雙重檢核）。

---

## 三、Zod 共享契約（`@comclass/contracts`）

於 `packages/contracts/src/ws-protocol.ts` 與新增 `packages/contracts/src/classroom-bridge.ts` 定義：

1. **班級群組與狀態擴充（向後相容既有測試）**：
   - `BridgeClassGroupSchema`：`classGroupId`、`memberOrgId`、`classLabel`、`scope: 'same_school' | 'cross_school'`、`isCurrentLead`、`isOriginHost`、`micActive`、`speakRequested`、`localPracticePaused`、`studentsLocked`、`connectedCount`。
   - `GroupWorkCardSchema`（九宮格／六宮格監看卡片）：`groupId`、`classGroupId`、`displayLabel`（跨校時強制為 `學校・匿名小組 #H2`）、`progressPct`、`stuck`、`summary`、`updatedAtMs`。
   - `ProjectedRoomState` 新增可選欄位：`bridgeActive: boolean`、`classGroups?: BridgeClassGroup[]`、`leadClassGroupId?: string`、`activeSpeakerClassGroupId?: string | null`、`projectedGroupWork?: GroupWorkCard | null`、`groupProgressGrid?: GroupWorkCard[]`、`whispers?: ProjectedWhisper[]`（僅 `lead`/`co_teacher` 投影可得，對 `student`/`projector`/`observer`/`field` 永遠省略）。
2. **新增 WS 指令與 HTTP DTO**：
   - HTTP（`apps/api/src/modules/sessions/bridge-routes.ts`）：
     - `POST /sessions/:id/bridge/invites`（主講產生聯網邀請碼／連結；同校可免碼選班邀請）
     - `GET /sessions/:id/bridge`（取得目前聯網 `classGroups` 與有效邀請碼）
     - `POST /sessions/bridge/join`（他校／他班教師以邀請碼加入聯網，上限 6 班；回傳協同 `wsToken`＋綁定該班 `classGroupId`）
     - `POST /sessions/:id/bridge/leave`（單班退出聯網，不中斷其他班；原主講中斷全部聯網時自動將 `isCurrentLead` 收歸原主講並收斂為 `N=1`）
     - `DELETE /sessions/:id/bridge/invites/:inviteId`（撤銷邀請碼）
   - WS（`apps/realtime/src/room-actor.ts` ＋ `ws-gateway.ts`）：
     - `bridge.handoff_lead` / `bridge.reclaim_lead`（確保單一 `leadClassGroupId`，移交與一鍵收回絕無雙主講）
     - `bridge.request_speak` / `bridge.cancel_speak`（協同端第一段：舉手申請發言，不打斷主講）
     - `bridge.grant_speak`（主講授權某班或收回，**強制執行單一教室排他鎖：開啟 A 班時自動將 B～F 班設為靜音防嘯叫**）
     - `bridge.emergency_interrupt`（協同端二次確認後之緊急插話：寫入稽核標記並強制切換麥克風鎖）
     - `bridge.toggle_local_practice`（協同班暫切本班討論 ↔ 回到聯網，僅影響該班與該班學生大屏）
     - `bridge.set_class_lock`（單班或全場鎖定學生平板）
     - `bridge.project_group_work` / `bridge.clear_group_projection`（主講從九宮格一鍵匿名投射某組白板至全體大屏）
     - `bridge.send_whisper`（教師私密耳語，即時推送僅送達房內 `lead`＋`co_teacher`）
     - `bridge.forward_hand`（協同教師將本班舉手學生以匿名代號 `#H08` 轉送主講佇列，或標記本班私下處理）

---

## 四、核心引擎與前端底座設計

### 1. 後端雙維角色投影（`apps/realtime/src/projection.ts`）
對每位連線者 `(viewer.role, viewer.memberOrgId, viewer.classGroupId)` 執行嚴格純函式裁切：
- **原主講／協同教師**：
  - 看到「同校（`participant.memberOrgId === viewer.memberOrgId`）」學生真實姓名與本班完整舉手／點名資訊；
  - 看到「跨校（`!==`）」學生與小組時，**一律替換為匿名代號**（`花蓮鳳林・學生 #H08`／`匿名小組 #H2`）；
  - 僅在 `N >= 2` 且角色為教師時接收 `whispers`。
- **大屏（`projector`）**：
  - 永遠不回傳 `whispers`、`teacherOnlyNotes`、任何學生真實姓名、個人分數與點名清單；
  - 大屏訂閱的進度條直接連動 `state.activeBlockId`＋`state.blocksSummary`；收到 `projectedGroupWork` 時全畫布匿名展示該組白板；收到所屬 `classGroup.localPracticePaused = true` 時自動顯示「本班獨立討論中」。
- **學生（`student`）**：
  - 永遠不回傳 `whispers` 與他校學生資訊；投票與小組白板跨校投射皆保持匿名。

### 2. 前端無頭控制器（`apps/web/src/lib/classroom/use-classroom-controller.ts`）
把分散在 `LeadConsoleView` / `StudentSessionPage` / `ProjectorPage` 的業務狀態與指令徹底抽離進純邏輯 Hook（零 JSX），對外只提供清楚領域物件：
- `session`（`status`, `deliveryMode`, `activeBlock`, `blocksSummary`, `linkedClassCount`, `isLinked`, `isCurrentLead`, `canReclaimLead`, `localPracticePaused`, `screenLocked`）
- `classGroups`（依 `N=1` 或 `N>=2` 自動整理之班級清單、目前唯一主講、目前發言班級）
- `stage`（`mode: 'lesson' | 'grid'`, `projectedGroup`, `groupProgressGrid`）
- `students` / `handRaises` / `whispers`（依權限已由後端裁切好之安全資料）
- `media`（直接橋接 Wave 1/2 的 `useClassroomMedia`，並針對 `inPhysicalRoom: true` 的教室內學生自動傳入 **`receiveVideo: false`**，徹底省下 95% 教室 Wi-Fi 頻寬）
- `actions`（`gotoBlock`, `linkClass`, `leaveBridge`, `handoffLead`, `reclaimLead`, `grantSpeak`, `requestSpeak`, `emergencyInterrupt`, `toggleClassLock`, `toggleLocalPractice`, `projectGroup`, `sendWhisper`, `forwardHand`）

### 3. 四角色五載具 UI 實作重點（對齊 4 份凍結樣本）
- **共用電子白板引擎**：沿用既有 `Excalidraw + Yjs（Hocuspocus）` 封裝元件（`WhiteboardPanel`），**取代樣本中的原生 `<canvas>`**，自動解決平板直橫屏旋轉變形與多端即時共筆同步問題。
- **統一 `LeadClassroomLayout`（一般／翻轉共學亮色三欄）**：對齊 `SessionShell` 頁首（`麥克風`、`鎖定學生畫面`〔隨班數即時同步文案〕、`收回主講權`〔僅移交後顯現〕、`連線健康燈`、`【班班相聯】`、`【返回教師工作台】`、`【下課】`）；`>=1100px` 三欄、`700–1099px` 上方橫滑時間軸＋62/38 雙欄、`<700px` 三段單手切換。
- **協同教師視角（自動投影切換）**：`LeadConsolePage`（與 `BridgeJoinPage`）透過 `state.viewerRole === 'co_teacher'` 無縫切換呈現本班助教台（65% 本班舉手初篩＋六宮格進度｜35% 小主講縮圖＋耳語＋點名；兩段式發言申請＋二次確認緊急插話）。
- **大屏（`ProjectorPage`）**：亮色 82% / 18%（`<1160px` 收斂為頂部純資訊列）、0 按鈕、右邊條進度直訂 `activeBlockId`＋`blocksSummary`、支援 `projectedGroupWork` 匿名全螢幕作品展示。
- **學生（`StudentSessionPage`）**：廢除白板彈窗，依 `activeBlock.type` 自動展開單一沉浸任務流（共筆白板階段直接內嵌全畫面 Excalidraw＋頂部可收折題目條）；右下角常駐「蘇格拉底 AI 助教（附自由提問輸入框＋鷹架快捷題）」與「舉手」。

---

## 四、開發分工與 TDD 任務拆解

依已核定之跨模型分工執行：
1. **階段一（`t6` 主控模型）— 底座與後端契約**：
   - **Task 1（DB Migration `0034`）**：建表 `session_class_groups`、`session_bridge_invites`、`session_teacher_whispers`、擴充 `session_participants`、補全 `FORCE RLS` 與 `comclass_app` 權限＋DB 整合測試（含單一主講唯一索引實測）。
   - **Task 2（Contracts）**：擴充 `ws-protocol.ts`＋新增 `classroom-bridge.ts`（Zod schemas ＋ unit tests）。
   - **Task 3（Realtime 核心）**：`RoomActor`（單一主講＋收回、排他發言鎖、兩段式申請＋緊急插話、本班練習隔離、耳語、匿名投射）、`projection.ts`（`role × org` 雙維投影）與單測（含跨校實名零外洩、大屏／學生耳語零外洩）。
   - **Task 4（API 端點＋整合測試）**：`bridge-routes.ts`（建碼／查房／加入上限 6 班／單班退出／撤碼＋`N=1..6` 跨租戶與授權整合測試）。
   - **Task 5（前端無頭控制器）**：新增 `useClassroomController`＋與 `useClassroomMedia`（`receiveVideo: false` 教室省流）接線＋單元測試。
2. **階段二（`minimax-m4` 視覺規格 → `minimax-m3.1` 實作 → `minimax-m4` 實作後審查）— 四角色五載具統一前端**：
   - 先由 `minimax-m4` 產出與 SSOT §5.3 及 4 份凍結樣本完全對齊之視覺規格 `docs/design/2026-12-17-m85c-visual-spec.md`。
   - 再由 `minimax-m3.1` 依 `useClassroomController` 實作統一課堂三欄主控台、協同助教台、`ProjectorPage` 82/18 無按鈕公播、以及 `StudentSessionPage` 單一沉浸白板＋蘇格拉底 AI 自由提問抽屜，並補齊 RTL 測試（含 `01` 移交/收回單一主講、`lockAllBtn` 文案同步、`02` 兩段式發言、`04` AI 輸入框）。
   - 產出後交由 `minimax-m4` 進行五載具（`390×844`、`712×1138`、`820×1180`、`1180×820`、`1440×900`＋大屏 `1024×768`/`1920×1080`）實拍審查與修復。
   - **特別注意**：`OnlineClassroomDock.tsx` 維持純線上視訊會議相容，不進實體翻轉課堂。
3. **階段三（`t6` E2E、多網段彩排與部署驗收）**：
   - 新增 Playwright 多終端 E2E（主講 `N=1 → N=4` 同校＋跨校加入 → 移交/收回主講 → 協同初篩匿名轉送 → 大屏零真名＆匿名投射 → 學生無彈窗白板與自由問 AI → 單班退出與鎖屏文案同步）。
   - 跑通全量本地閘門＋CI 3/3＋Mac Mini 部署＋三層生產煙測＋實機跨網段（手機熱點×Wi-Fi×雙機防嘯叫）15 分鐘彩排檢核清單。

---

## 五、總驗收閘門

1. **自動化測試與規範閘門**：`check:licenses`、`check:zh-hant`、`check:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`web build`、全量 Playwright E2E（零跳過、零失敗）＋ GitHub CI 3/3 全綠。
2. **安全與隱私不變量**：跨校大屏／他校師生實名外洩數 `0`；學生／大屏／觀察者耳語外洩數 `0`；同時僅允許 1 班主講與 1 班開麥（除主講端外預設靜音）。
3. **多載具與無障礙**：5 載具＋2 投影尺寸全數零水平溢位、互動按鈕 >= 48px、大屏 0 顆按鈕且標題 >= 48px、WCAG AA 零違規。
