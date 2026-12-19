# ComClass 系統架構設計規格（Architecture Spec v1.0）

- 對應文件：[ComClass_PRD_v3.md](../ComClass_PRD_v3.md) | [PRD 審查報告](./review/2026-12-08-prd-v3-review.md) | [ADR.md](./ADR.md) | [roadmap.md](./roadmap.md)
- 授權：`AGPL-3.0-only` + DCO 1.1
- 目標讀者：人類系統架構師與自主實作 Agent（如 OpenCode）

---

## 1. 系統總覽與核心邊界

ComClass 是一套以**六節點即時教室房間（Session Room）**為核心的泛在融合式教學中控與學習生態平台。系統設計遵循四大不變原則：

1. **伺服器權威與角色投影（Server-Authoritative & Role Projection）**：所有課堂狀態遷移只在 `apps/realtime` 執行；伺服器依連線節點角色（`lead` / `co_teacher` / `projector` / `student` / `field` / `observer`）即時投影不同的資料視圖，**前端永遠不會收到該角色不該看見的欄位**（例如大屏與觀察者收不到學生真實姓名與成績）。
2. **雙軌零差異（Single Artifact, Dual Production）**：自架（Docker Compose）與雲端 SaaS（Kubernetes/Helm）執行完全相同的容器映像與程式碼路徑，僅透過環境變數與外部基礎設施轉接器切換。
3. **契約優先（Contracts-First）**：`packages/contracts` 以 Zod 定義全部資料模型、REST API 請求/回應、WebSocket 訊息與教案 AST，前後端與測試共用同一份型別。
4. **AI 人類在迴路（Human-in-the-Loop）**：所有 AI 產出的評等、評語、家長報告、歷程草稿強制走 `draft -> teacher_approved -> published` 狀態機，不存在自動對家長或學生發布的程式碼路徑。

### 1.1 系統分層架構圖

```mermaid
flowchart TB
  subgraph Clients["終端呈現層: apps/web React 19 + Vite PWA"]
    C1["主控節點 Lead - 三欄中控台"]
    C2["協同節點 Co-Teacher - 本班監看與雙師私訊"]
    C3["公播節點 Projector - 無邊框大屏與單一音訊"]
    C4["互動節點 Student - 課前課中課後與 AI 助教"]
    C5["外景節點 Field - 手機單手與 Dexie 加 tus"]
    C6["觀察節點 Observer - 隱形唯讀與時間軸筆記"]
    C7["非同步端 - 備課工坊 / 家長報告 / 機構管理"]
  end

  subgraph Edge["入口與網路層: Caddy / K8s Ingress + TURN/TLS 443"]
    Proxy["HTTPS / WSS 路由 - Session Sticky Routing"]
    Turn["LiveKit TURN over TLS 443"]
  end

  subgraph Services["核心服務層: 全 TypeScript 容器"]
    API["apps/api Fastify - 認證 / 教案 / 評量 / AI 路由 / 開放標準"]
    HUB["apps/hub-api Fastify - Learn Hub 獨立 API / 中央策展 / 橋接"]
    RT["apps/realtime Room Server - 六節點狀態機 / 角色投影 / 廣播"]
    WB["apps/realtime Hocuspocus - Yjs CRDT 白板同步"]
    Worker["apps/worker BullMQ - 舊教案解析 / 歷程封裝 / 媒體去 EXIF"]
    SFU["LiveKit SFU - WebRTC 音視訊與權限強制"]
  end

  subgraph Data["資料與儲存層"]
    PG[("PostgreSQL 16 + pgvector + RLS")]
    HPG[("PostgreSQL 16 comclass_hub 獨立 DB / role")]
    Redis[("Redis 7 Pub/Sub + Lease + BullMQ")]
    S3[("S3 相容儲存: 自架 Garage / 雲端 R2")]
  end

  Clients --> Edge
  Proxy --> API
  Proxy --> HUB
  Proxy --> RT
  Proxy --> WB
  Turn --> SFU

  API --> PG
  API --> Redis
  HUB --> HPG
  API --> S3
  RT --> PG
  RT --> Redis
  WB --> PG
  WB --> S3
  Worker --> PG
  Worker --> Redis
  Worker --> S3
```

---

## 2. Monorepo 目錄結構與依賴規則

採用 `pnpm@9` + `Turborepo`，明確劃分領域與依賴方向（禁止循環依賴）：

```text
comclass/
├── LICENSE                         # GNU AGPL-3.0-only 原文
├── CONTRIBUTING.md                 # DCO 1.1 貢獻規範
├── AGENTS.md                       # 給 AI Agent 的精簡專案導航與禁令
├── package.json                    # pnpm scripts + engines (Node >= 22)
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── eslint.config.mjs               # 含禁止硬編碼顏色、禁止 linear 動畫等規則
├── packages/                       # 現行 7 packages
│   ├── contracts/                  # [零業務依賴] Zod schemas: AST, WS protocol, API DTO, errors, CORS
│   ├── design-tokens/              # [零業務依賴] 60-30-10 色系、字級、熱區>=48px、Spring 常數
│   ├── ui/                         # Shadcn/ui + Framer Motion 共用元件（強制引用 design-tokens）
│   ├── db/                         # 校內 Drizzle ORM schema、RLS helper、migrations、seed
│   ├── hub-db/                     # Learn Hub 獨立 DB schema、migrations、seed（不依賴 db）
│   ├── whiteboard-sync/            # Excalidraw <-> Yjs Adapter + 圖片外置 S3 橋接
│   └── offline-sync/               # Dexie outbox + tus client + 前景機會式同步引擎
├── apps/                           # 現行 5 apps
│   ├── api/                        # Fastify 校內 REST API、OIDC、教案 CRUD、AI Task Registry、橋接
│   ├── hub-api/                    # Learn Hub 獨立 Fastify API（獨立 JWT／DB／S3，不依賴 db）
│   ├── realtime/                   # 單房權威狀態機 (RoomActor) + WS Gateway + Hocuspocus
│   ├── worker/                     # BullMQ 背景工作（PPTX 解析、歷程打包、ClamAV 掃描、EXIF 清除）
│   └── web/                        # React 19 + Vite PWA（校內工作台 + Learn Hub 公開前台）
├── deploy/
│   ├── self-hosted/                # 一鍵自架正式版（docker-compose.yml + Caddyfile + 備份腳本）
│   ├── cloud/                      # 雲端 SaaS 正式版（Helm chart + HPA + Sticky Ingress）
│   └── docker/                     # 多階段 Dockerfile（web / api / realtime / worker）
├── tests/
│   ├── e2e/                        # Playwright 跨角色多瀏覽器 Context E2E 測試
│   ├── load/                       # k6 WebSocket / 壓測腳本
│   └── eval/                       # [M6/M8] AI 評測資料集（含 30 題核心誘導防洩答集）
└── docs/
    ├── ADR.md
    ├── architecture.md
    ├── roadmap.md
    ├── opencode-handoff.md
    ├── review/
    └── superpowers/plans/
```

**套件依賴規則（不可違反）**：
- `contracts`、`design-tokens` 不得依賴任何內部套件。
- `db` 僅可依賴 `contracts`。
- `ui` 僅可依賴 `design-tokens`（可獨立發佈的共享積木邊界）。
- `@comclass/contracts`、`@comclass/design-tokens`、`@comclass/ui` 禁止依賴 `apps/*`、`@comclass/db`、`@comclass/hub-db`。
- `apps/hub-api` 與 `packages/hub-db` 禁止依賴 `@comclass/db`（ADR-020／ADR-024 物理與資料隔離）。
- `apps/*` 不得互相直接 import，跨服務共享型別與錯誤碼一律走 `packages/contracts`。
- 以上邊界由 `packages/contracts/src/__tests__/dependency-boundaries.test.ts` 自動守衛並納入 `pnpm test`。

---

## 3. 核心領域模型與教案積木 AST

### 3.1 名詞定義（Ubiquitous Language）

| 名詞 | 定義 |
| --- | --- |
| **Organization（機構/學校）** | 租戶隔離邊界（`org_id`），對應一所學校或獨立自架實例。 |
| **PLC / Course（教學社群/課程）** | 跨科共備與常態班級容器，歸屬單一機構。 |
| **Lesson（教案）** | 可版本化、可 Fork 的結構化教學藍圖，內含 `LessonAST`。 |
| **Block（積木）** | 教案中最小可獨立執行與推播的教學單元。 |
| **Session（課堂會話）** | 某份教案（快照版本）的一次具體開課實例，具備獨立房間與生命週期。 |
| **Participant（參與者）** | 進入 Session 的一個節點身分（實名或匿名訪客），具單一 `NodeRole`。 |
| **RoomActor（房間執行體）** | `apps/realtime` 中負責單一 Session 狀態遷移的記憶體 Actor。 |
| **Projection（角色投影）** | 伺服器針對特定 `NodeRole` 裁剪與去識別化後的房間視圖狀態。 |

### 3.2 教案積木 AST（`packages/contracts/src/lesson-ast.ts`）

因應審查報告 P1-10，正式支援 **8 種標準積木**，每種積木皆標記三階段生命週期（`pre_class` / `in_class` / `post_class`）：

| `type` | 名稱 | 用途 | 核心 payload 欄位 |
| --- | --- | --- | --- |
| `presentation` | 講述投影 | 概念投影片、圖片、大屏主講 | `slides[]` (title, markdown, mediaAssetId), `speakerNotes`（僅教師可見） |
| `media_intro` | 前導影音 | 課前/課中影音與重點引導 | `mediaUrl` / `assetId`, `provider` (youtube/upload), `checkpoints[]` |
| `inquiry_task` | 探究任務 | 任務說明 + 三階差異化鷹架 | `prompt`, `tiers: { scaffold, standard, challenge }`, `rubricId?` |
| `whiteboard` | 共筆白板 | Excalidraw + Yjs 協作畫布 | `templateAssetId?`, `mode: 'class' \| 'group' \| 'individual'` |
| `field_mission` | 外景任務 | 戶外採集指令與地圖回傳 | `instructions`, `requireGps: boolean`, `allowedMedia[]` |
| `quiz` | 即時測驗 | 隨堂診斷與選擇/簡答回收 | `questions[]` (`single_choice` \| `multi_choice` \| `short_text`), `showResultAfterSubmit` |
| `external_embed` | 外部嵌入 | 白名單 iframe（PhET、因材網等） | `url`（受白名單驗證）, `fallbackLink` |
| `reflection` | 反思總結 | 學習歷程反思與 AI 伴讀收斂 | `prompts[]`, `aiSocraticEnabled: boolean`, `includeInPortfolio: boolean` |

所有積木共通欄位：
- `id: string` (UUIDv7)
- `phase: 'pre_class' | 'in_class' | 'post_class'`
- `order: number`
- `title: string`
- `durationMinutes?: number`
- `curriculumCodes: string[]`（108 課綱編碼，如 `自-J-A1`）
- `teacherOnlyNotes?: string`（**伺服器投影必對 `projector` / `student` / `field` 角色剝離**）

---

## 4. 六節點教室狀態機與角色投影協議

### 4.1 Session 生命週期狀態機

```mermaid
stateDiagram-v2
  [*] --> scheduled: 建立課堂並凍結教案快照
  scheduled --> pre_class: 開放課前預習
  pre_class --> live: 主控教師開課
  scheduled --> live: 直接開課
  live --> paused: 暫停或全域鎖屏
  paused --> live: 解除暫停
  live --> ended: 下課並封存狀態
  ended --> review: 自動轉為課後唯讀複習模式
```

### 4.2 進行中房間狀態（`InternalRoomState` — 僅存於 `RoomActor` 內部）

```ts
export interface InternalParticipant {
  participantId: string;
  userId: string | null;
  displayName: string;
  anonAlias: string;          // 例如 "S-01"，進班即分配
  role: NodeRole;             // 'lead' | 'co_teacher' | 'projector' | 'student' | 'field' | 'observer'
  inPhysicalRoom: boolean;    // 透過教室大屏進班碼進入，決定自動靜音
  connected: boolean;
  handRaised: boolean;
  lastSeenAtMs: number;
}

export interface InternalSubmission {
  submissionId: string;
  blockId: string;
  participantId: string;
  answers: Record<string, unknown>;
  submittedAtMs: number;
}

export interface InternalRoomState {
  sessionId: string;
  orgId: string;
  status: 'scheduled' | 'pre_class' | 'live' | 'paused' | 'ended';
  version: number;                        // 單調遞增序號，防亂序覆蓋
  activeBlockId: string;
  blocks: LessonBlock[];                  // 凍結自 lesson_snapshot_json
  screenLocked: boolean;                  // 全域鎖屏 (Eyes on Me)
  projectorAnonymous: boolean;            // 大屏匿名遮罩（預設 true）
  projectorView: 'block' | 'spotlight' | 'field_stream' | 'field_map';
  spotlightSubmissionId: string | null;   // 正在大屏廣播的單一作品
  timer: { endsAtMs: number; running: boolean } | null;
  pairingCode: string;                    // 6 碼大屏配對碼（10 分鐘效期）
  joinCode: string;                       // 6 碼學生進班碼
  observerCount: number;                  // 揭露用（審查報告 P1-2）
  participants: Record<string, InternalParticipant>;
  submissionsByBlock: Record<string, Record<string, InternalSubmission>>;
  seenMutationIds: Record<string, number>; // 冪等鍵去重視窗
}
```

### 4.3 伺服器端角色投影矩陣（Privacy-by-Default 硬保證）

`projectStateForRole(state: InternalRoomState, viewer: InternalParticipant)` 為純函式（100% 單元測試覆蓋），強制保證以下裁剪規則：

| 資料欄位 | `lead` | `co_teacher` | `projector` | `student` | `field` | `observer` |
| --- | --- | --- | --- | --- | --- | --- |
| `activeBlock` 主內容 | 完整 | 完整 | 完整 | 完整 | 完整 | 完整 |
| `block.teacherOnlyNotes` 與 `speakerNotes` | 可見 | 可見 | **強制移除** | **強制移除** | **強制移除** | 可見（教案共備資訊） |
| 學生真實姓名/學號 | 全班 | 本班 | **永不傳送**（僅傳 `anonAlias`） | 僅自己 + 同組公開名 | 僅自己 | **強制替換為 `anonAlias`**（`S-01`） |
| 學生個人分數/批改評語 | 全班 | 本班 | **永不傳送** | 僅自己已核准項目 | **永不傳送** | **永不傳送** |
| 雙師私訊頻道 | 可見 | 可見 | **永不傳送** | **永不傳送** | **永不傳送** | **永不傳送** |
| `observerCount`（觀課人數） | 可見 | 可見 | 預設可見（P1-2） | **不顯示**（避免干擾） | **不顯示** | 可見 |
| 舉手/卡關預警列表 | 全班 | 本班 | **永不傳送** | 僅自身 `handRaised` | 僅自身狀態 | 僅聚合統計數 |
| 寫入權限（Commands） | 全部控制指令 | 本班輔助、私訊、廣播作品 | 無房態寫入 | 作答、舉手、白板、AI | 空投素材、回報位置 | **僅限寫入個人觀課筆記**（禁止任何房態變更） |

### 4.4 WebSocket 通訊協定（`packages/contracts/src/ws-protocol.ts`）

所有雙向訊息均經 Zod 驗證，格式統一為：

- **Client -> Server（Command）**：
  `{ type: string, requestId: string, clientMutationId?: string, payload: unknown }`
  - M1 核心指令：
    - `session.heartbeat`（任意已認證節點）
    - `state.resync`（客戶端偵測版本斷層時請求完整投影）
    - `control.goto_block`（僅 `lead`）
    - `control.set_lock`（僅 `lead`）
    - `control.set_anonymous`（僅 `lead`）
    - `control.set_timer`（僅 `lead`）
    - `control.spotlight`（`lead` / `co_teacher`）
    - `control.end_session`（僅 `lead`）
    - `student.submit_quiz`（`student`，須帶 `clientMutationId`）
    - `student.toggle_hand`（`student`）
- **Server -> Client（Event）**：
  - `state.snapshot`（初次連線、版本斷層或角色投影重算後下發完整 `ProjectedRoomState`）
  - `ack`（`{ type: 'ack', requestId, ok: true, version }` 或標準錯誤 `{ type: 'ack', requestId, ok: false, error: ApiError }`）

**斷線重連保證**：
- 客戶端實作指數退避重連（500ms -> 1s -> 2s -> 4s + jitter）。
- 重連時攜帶最後已知 `lastVersion` 與暫存未 ACK 的 `clientMutationId` 佇列；伺服器以冪等表去重並補發最新 `state.snapshot`，學生未送出草稿自動靜默保留於 `sessionStorage`（M4 擴展至 IndexedDB）。

---

## 5. 資料庫設計與多租戶隔離（PostgreSQL 16 + RLS）

### 5.1 核心資料表（M0–M10 完整藍圖，M1 先落地標記 `[M1]` 者）

1. **`organizations`** `[M1]`：`id`, `slug`, `name`, `plan` (`self_hosted` | `free_edu` | `hosted_ai`), `settings_json`, `created_at`
2. **`users`** `[M1]`：`id`, `org_id`, `email`, `password_hash` (自架/開發模式用, nullable), `display_name`, `role` (`super_admin` | `org_admin` | `teacher` | `student` | `parent`), `oidc_provider`, `oidc_sub`, `created_at`
3. **`lessons`** `[M1]`：`id`, `org_id`, `author_id`, `title`, `subject`, `grade_band`, `ast_json` (JSONB), `version`, `visibility` (`private` | `org_plc` | `public`), `content_license` (`cc_by` | `cc_by_sa` | `cc_by_nc_sa` | `all_rights_reserved`), `forked_from_id`, `created_at`, `updated_at`
4. **`sessions`** `[M1]` `[M3.5]`: `id`, `org_id`, `lesson_id`, `course_id` (nullable FK `[M3.5]`), `scheduled_at` (nullable timestamptz `[M3.5]`), `lesson_snapshot_json` (JSONB，開課即凍結), `lead_teacher_id`, `status`, `join_code`, `pairing_code`, `pairing_expires_at`, `active_block_id`, `started_at`, `ended_at`
5. **`session_participants`** `[M1]`：`id`, `session_id`, `org_id`, `user_id` (nullable for guest), `display_name`, `anon_alias` (`S-01` 等，建立時生成), `node_role`, `in_physical_room` (boolean), `is_guest`, `expires_at`（匿名訪客預設 +30 天）, `joined_at`
6. **`session_events`** `[M1]`（append-only Event Log / xAPI 形狀）：`id`, `session_id`, `org_id`, `version`, `actor_participant_id`, `verb`, `object_type`, `object_id`, `payload_json`, `created_at`
7. **`quiz_submissions`** `[M1]`：`id`, `session_id`, `org_id`, `block_id`, `participant_id`, `answers_json`, `client_mutation_id` (UNIQUE 冪等鍵), `submitted_at`
8. **`audit_logs`** `[M1]`：`id`, `org_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `meta_json`, `created_at`
9. **`whiteboard_docs`** `[M2]`：`id`, `session_id`, `org_id`, `block_id`, `group_id`, `yjs_state` (BYTEA), `updated_at`
10. **`media_assets`** `[M2/M4]`：`id`, `org_id`, `session_id`, `uploader_participant_id`, `s3_key`, `mime_type`, `size_bytes`, `exif_stripped` (boolean), `coarse_gps_json`, `created_at`
11. **`observer_notes`** `[M7]`：`id`, `session_id`, `org_id`, `observer_participant_id`, `block_id`, `session_offset_sec`, `content`, `created_at`
12. **`curriculum_embeddings`** `[M5]`：`id`, `code`, `stage`, `domain`, `description`, `embedding` (`vector(1536)`)
13. **`ai_artifacts`** `[M6/M8]`（評語、家長報告、歷程草稿）：`id`, `org_id`, `session_id`, `student_user_id`, `artifact_type`, `status` (`draft` | `teacher_approved` | `published`), `content_json`, `approved_by`, `approved_at`
14. **`org_api_keys`** `[M6]`（BYOK 信封加密）：`id`, `org_id`, `provider`, `encrypted_dek`, `ciphertext`, `iv`, `auth_tag`, `created_by`, `revoked_at`
15. **`courses`** `[M3.5]`（班級／課程骨幹）：`id`, `org_id`, `name`, `subject`, `grade_band`, `academic_term`, `enroll_code` (`org_id + enroll_code` 唯一), `created_by`, `archived_at`, `created_at`, `updated_at`
16. **`course_enrollments`** `[M3.5]`（班級師生名冊）：`id`, `org_id`, `course_id`, `user_id`, `course_role` (`teacher` | `co_teacher` | `student`), `enrolled_at`
17. **`parent_student_links`** `[M3.5]`（親子綁定與機構核准）：`id`, `org_id`, `parent_user_id`, `student_user_id`, `status` (`pending` | `approved` | `revoked`), `approved_by`, `approved_at`, `created_at`

### 5.2 Row-Level Security（RLS）強制機制

- `apps/api`、`apps/realtime`、`apps/worker` 透過共用 helper `withTenantContext(db, { orgId, userId }, fn)` 執行查詢：
  ```sql
  SET LOCAL app.current_org_id = '<orgId>';
  SET LOCAL app.current_user_id = '<userId>';
  ```
- 所有帶 `org_id` 的資料表強制啟用 `ENABLE ROW LEVEL SECURITY` 與 `FORCE ROW LEVEL SECURITY`，Policy 為：
  `org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid`
- **跨校聯邦（M7 同實例跨租戶）**：不繞過 RLS，而是在 `session_federated_orgs` 授權表建立顯式 JOIN Policy，僅開放受邀班級讀寫該特定 `session_id` 之資料。

---

## 6. 雙軌正式部署架構（Self-Hosted & Cloud SaaS）

兩者共用完全相同的應用映像：`comclass-web`、`comclass-api`、`comclass-realtime`、`comclass-worker` 與 `comclass-hub-api`（現行 5 apps；Hub API 為條件式部署，開源學校自架預設可只接入中央 `HUB_API_URL=https://learn.comclass.org`）。

| 維度 | 自架正式版（`deploy/self-hosted/`） | 雲端 SaaS 正式版（`deploy/cloud/helm/`） |
| --- | --- | --- |
| **編排工具** | `docker compose`（單一指令啟動） | Kubernetes Helm Chart（推薦台灣區域 `asia-east1`） |
| **反向代理與 TLS** | Caddy（自動 ACME Let's Encrypt 或校內自簽憑證） | Ingress Controller（NGINX / Envoy）+ cert-manager |
| **資料庫** | `pgvector/pgvector:pg16` + `scripts/backup.sh` | 託管 PostgreSQL 16 (HA + PITR) |
| **快取與佇列** | Redis 7（AOF 持久化） | 託管 Redis / Valkey（主從 HA） |
| **物件儲存** | **Garage（AGPL）**（預設）或 SeaweedFS（選配） | Cloudflare R2 或任一 S3 相容服務 |
| **WebRTC SFU** | LiveKit 容器（M7 啟用，含 TURN/TLS 443） | LiveKit Cluster（專屬節點池 + 443 LB） |
| **Learn Hub／媒體掃描** | 條件式 `hub-api` + 獨立 `comclass_hub` DB；ClamAV 強制掃描 | Helm `hubApi.enabled` 條件式 Deployment／Ingress；ClamAV Deployment／Service |
| **Realtime 擴充** | 1–N 個容器；Caddy `uri_hash` 依 session path sticky；多 replica 時 Redis Pub/Sub | 多節點 HPA + Sticky Session by `sessionId` + Redis Pub/Sub |
| **可觀測性** | `/healthz` `/readyz` + 結構化 JSON log | OpenTelemetry + Prometheus + Grafana + 告警規則 |
| **資料主權與備份** | `scripts/backup.sh` / `restore.sh` 一鍵備份還原 | 每日加密快照 + 機構一鍵匯出（BYOS） |

### 6.1 自架 realtime 多 replica

自架 Compose 以 `REALTIME_REPLICAS` 控制 realtime 容器數（預設 1）。Caddy 的 `/ws/sessions/*` 使用 `lb_policy query session`（client 帶 `session=<sessionId>`），`/ws/whiteboard/*` 使用 `lb_policy uri_hash`，兩者都透過 `dynamic a realtime 3002 { refresh 1s }` 取得 Compose DNS 的所有 replica；`lb_try_duration 5s` 與 passive health check 負責 replica 消失時的重試。

- 單一 replica：`WHITEBOARD_REDIS_ENABLED=false`，避免多一層 Redis pub/sub。
- 兩個以上 replica：`WHITEBOARD_REDIS_ENABLED=true`，由 Hocuspocus Redis extension 做跨節點 Yjs 同步與 store lock。
- 變更 replica 數後必須確認 Caddy 的 dynamic upstream 已刷新（`refresh 1s`）；WebSocket client 會由 Hocuspocus provider 自動重連。

### 6.2 統一環境變數契約（`EnvSchema`）

所有服務啟動時以 `@comclass/contracts` 的 `EnvSchema` 驗證環境變數，缺漏或格式錯誤即刻 fail-fast 退出（嚴禁 fallback 到預設密鑰）。所有密鑰一律從 `.env`（自架）或 Kubernetes Secret（SaaS）注入，永不進入 Git。

### 6.3 媒體安全、教室微核與弱網韌性

- **ClamAV 強制掃描與去 EXIF 管線**：所有上傳媒體（含 Learn Hub 音檔／圖片與校內外景素材）先寫入隔離原始鍵，再由 `apps/worker` 的 ClamAV 掃描；未通過即隔離並刪除原鍵，通過後才處理去 EXIF／重新編碼、寫入 clean 物件並更新狀態為 `ready`。production 環境缺少 `CLAMAV_HOST` 時 worker 啟動即 fail-fast，不得靜默跳過掃描。
- **Wave 1（教室微核＋媒體適配層）**：`ClassroomMediaPort` 隔離 SFU 實作，唯一直接 import `livekit-client` 的檔案為 `apps/web/src/lib/media-transport/livekit-adapter.ts`；`MediaRoomPanel` 保持純 UI，`ClassroomToolPlugin` 以 registry 管理可插拔工具（核心上限 4、釘選 3、danger 隔離）。
- **Wave 2（弱網降級＋TURN/TLS 架構）**：LiveKit 支援獨立 `turn.<domain>:443` 與 5349/TLS 設定，弱網時 `DEGRADE_AFTER_MS=5000`／`RECOVER_AFTER_MS=10000` 降級為語音簡報並自動重連（重連前先換 fresh JWT）；token 僅回 `turnTlsEnabled`，預檢不阻擋加入；smoke／預設自架不因缺少 TURN 憑證而失敗。

---

## 7. 前端架構與視覺體驗規範（Visual & UX Standards）

前端 `apps/web` 嚴格遵循全域視覺規範與 PRD 第五部分要求：

1. **設計代幣系統（`packages/design-tokens`）**：
   - **60-30-10 配色原則**：
     - 60% 主背景與畫布表面（`--surface-canvas`, `--surface-elevated`）
     - 30% 導覽與結構區隔（`--surface-panel`, `--border-subtle`, `--text-primary`）
     - 10% 關鍵行動與狀態強調（`--accent-primary`, `--accent-lock`, `--accent-live`, `--accent-warn`, `--accent-danger`, `--accent-success`；後兩者為對應主題色票的語意別名）
   - **三套內建主題 Scope**：`theme-classroom`（預設中控/學生）、`theme-projector`（大屏高對比、主標題 `>= 48px`、內文 `>= 32px`）、`theme-field`（外景戶外強光超高對比）。
   - **禁止 Hard-code 顏色**：元件內一律透過語意 token class 與 CSS Variables 讀取，由 ESLint 強制攔截任何 `#hex`、`rgb()`、`hsl()`。
2. **動畫系統（Framer Motion）**：
   - 全站統一 Spring 物理參數：`SPRING_DEFAULT = { type: 'spring', stiffness: 120, damping: 20 }`（定義於 `packages/ui/src/motion/presets.ts`）。
   - **嚴禁 Linear 緩動曲線**（由 ESLint 靜態檢查攔截）。
   - 支援 `prefers-reduced-motion` 自動降為無位移淡入淡出。
3. **版面與觸控規範**：
   - **Mobile First**：所有互動按鈕熱區嚴格 **>= 48×48px**（`min-h-12 min-w-12`），統一覆寫 PRD 的 44px 以對齊全域規範。
   - **Glassmorphism**：中控台頂部懸浮控制列（Eyes on Me 鎖屏、匿名開關、倒數計時）、大屏狀態列與學生右下角助教懸浮球統一採用 `backdrop-filter: blur(20px)` 搭配半透明語意表面 token。
   - **3 秒法則**：教師中控台高頻操作（上/下積木、全域鎖屏、匿名切換、廣播作品）皆在頂部常駐列或鍵盤快捷鍵（`ArrowLeft`/`ArrowRight`/`l`/`a`）<= 1–2 次點擊完成。
4. **錯誤回饋**：
   - 後端統一回傳標準 JSON 錯誤結構：`{ error: { code: string, message: string, details?: unknown, requestId: string } }`。
   - 前端統一透過 `ToastProvider` 呈現操作回饋與可恢復錯誤（斷線重連中、權限不足、儲存成功）。

### 7.1 多角色資訊架構與路由分流（Role Gateway & App Shell，`[M3.5]`）

為避免所有使用者被導向單一編輯器，前端採「**公共分流門面 + 四大角色工作台（App Shell）+ 無干擾即時課堂終端**」三層路由架構：

1. **公共門面與統一登入分流**：
   - `/`（`LandingPage`）：角色導向首頁，提供教師／學校登入、學生進班（首頁單行 6 碼迷你輸入 → `/join?code=` 帶入，或實名登入）、教室大屏配對、家長登入四大入口。
   - `/login`（`LoginPage`）：統一登入與 OIDC 回跳後，透過 `GET /api/v1/auth/me` 取得機構與角色並自動導流：`super_admin` / `org_admin` → `/school`、`teacher` → `/teacher`、`student` → `/student`、`parent` → `/parent`。
2. **四大角色工作台（共用 `RoleShell` 與 `RoleGuard` 路由守門）**：
   - **學校端 `/school/*`**：`/school`（機構總覽）、`/school/courses`（開班與指派師生）、`/school/users`（人員／角色／親子綁定核准）、`/school/portfolios`（全校課堂與歷程治理總覽）。
   - **教師端 `/teacher/*`**：`/teacher`（今日排課與進行中課堂）、`/teacher/courses`（我的班級與學生名冊）、`/teacher/lessons`（教案庫管理）、`/teacher/lessons/new` 與 `/teacher/lessons/:id/edit`（積木備課工坊）、`/teacher/sessions`（課堂管理與一鍵開課）、`/teacher/students`（班級學情與課前雷達）。
   - **學生端 `/student/*`**：`/student`（今日課堂一鍵簽到進入）、`/student/courses`（我的班級與輸入班級碼加入）、`/student/pre-class`（翻轉學習待預習清單）、`/student/review`（課後唯讀回放清單）、`/student/portfolio`（個人學習足跡）。
   - **家長端 `/parent/*`**：`/parent`（已核准孩子切換器與近期上課摘要）、`/parent/reports`（教師核准報告區；未經核准草稿 0 洩漏）。
3. **無干擾即時課堂終端與相容轉導**：
   - `/sessions/:id/lead`、`/projector`、`/sessions/:id/projector`、`/join`、`/sessions/:id/student` 維持無側邊欄全螢幕專注模式，僅在頂部補充「返回對應工作台」按鈕；舊路徑 `/admin` → `/school`、`/lessons/new` → `/teacher/lessons/new` 保留相容轉導。

---

## 8. 安全性、隱私與品質保證設計

1. **輸入驗證**：API 層以 Fastify + Zod 驗證所有 params/query/body；WebSocket 層每個封包先經過 Zod `safeParse`，非法封包直接回傳標準錯誤並計入速率限制。
2. **安全標頭與隔離**：
   - `external_embed` iframe 採嚴格網域白名單（預設允許 `youtube-nocookie.com`, `phet.colorado.edu`, `adl.edu.tw`）+ `sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"`。
   - 上傳圖片由 `apps/worker` 使用 `sharp` 重新編碼以 100% 清除 EXIF（含相機 GPS 與裝置資訊）；外景 GPS 若經教師開啟，僅存小數點後 3 位（約 100 公尺粗略精度）並存於獨立欄位。
3. **AI 安全護欄（M6 起）**：
   - System prompt 與使用者輸入結構分離 + Prompt Injection 檢測前置過濾 + 兒少安全分類過濾。
   - 蘇格拉底助教透過評測集（`tests/eval/socratic-30.json` + 200 題擴展集）納入 CI 品質閘門：總洩答率 `< 5%` 且 30 題核心誘導題 `0` 洩漏。
4. **四層測試金字塔**：
   - **Unit（Vitest）**：`packages/contracts` schema、教案 AST 驗證、`RoomActor` 狀態機、**`projectStateForRole` 角色隱私隔離測試**。
   - **Integration（Vitest + PostgreSQL + Redis）**：API 路由、PostgreSQL RLS 跨租戶隔離測試、WebSocket 斷線重連與冪等作答測試。
   - **E2E（Playwright）**：啟動多個獨立 Browser Context（教師 + 大屏 + 學生 A + 學生 B），驗證完整單教室閉環、斷網重連與大屏零個資洩漏。
   - **Load & Eval（k6 + Eval Runner）**：驗證 120 連線單房延遲 `p95 < 300ms`、30% 斷線重連恢復無遺失，以及 M6/M8 AI 評測基準。
