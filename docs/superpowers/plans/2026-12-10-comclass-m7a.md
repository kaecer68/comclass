# M7A 遠距參與後端切片實作計畫

日期：2026-12-10｜分支：`feat/20261210-m7a-backend`｜範圍：後端切片（不含 Web UI、部署、LiveKit/影音串流）

## 0. 範圍與邊界

- 只做遠距參與後端：名冊綁定邀請、等候室、教師核准、出席區間、教師覆核、發言權。
- 不建影音串流、不接 LiveKit/TURN、不改 PRD 與 AI 模組。
- 租戶隔離沿用既有 FORCE RLS 與 `withTenantContext`；跨機構查無資料。
- 所有 mutation 寫入 `session_events`（既有表），不寫任何 token 明文。

## 1. 資料模型（migration 0020）

### 1.1 `session_remote_invites`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | uuid PK | |
| `org_id` | uuid NOT NULL | FK organizations，租戶隔離 |
| `session_id` | uuid NOT NULL | FK sessions，ON DELETE CASCADE |
| `user_id` | uuid NOT NULL | FK users，被邀請的學生 |
| `token_hash` | text NOT NULL UNIQUE | sha256(raw token) hex；raw token 只在建立回應出現一次 |
| `status` | text NOT NULL | `pending` / `used` / `revoked` |
| `expires_at` | timestamptz NOT NULL | 建立時間 + 30 分鐘 |
| `created_by` | uuid NOT NULL | 發出邀請的教師 |
| `created_at` | timestamptz NOT NULL DEFAULT now() | |
| `used_at` | timestamptz | 核准後寫入 |

索引：`(session_id, user_id, status)`。RLS：`tenant_isolation_session_remote_invites`。

### 1.2 `session_waiting_room`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | uuid PK | 回應中的 `waitingId` |
| `org_id` | uuid NOT NULL | |
| `session_id` | uuid NOT NULL | FK sessions |
| `invite_id` | uuid NOT NULL UNIQUE | FK session_remote_invites；保證同一邀請只建立一筆等候 |
| `user_id` | uuid NOT NULL | FK users |
| `display_name` | text NOT NULL | 學生顯示名稱 |
| `status` | text NOT NULL | `waiting` / `admitted` / `rejected` |
| `requested_at` | timestamptz NOT NULL DEFAULT now() | |
| `decided_at` | timestamptz | |
| `decided_by` | uuid | 教師 |

索引：`(session_id, status)`。RLS。

### 1.3 `session_attendance`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | uuid PK | |
| `org_id` | uuid NOT NULL | |
| `session_id` | uuid NOT NULL | FK sessions |
| `user_id` | uuid NOT NULL | FK users |
| `mode` | text NOT NULL | `present` / `remote` / `absent` / `excused` |
| `reason` | text | 缺席／請假事由（僅教師與本人可見） |
| `first_joined_at` | timestamptz | |
| `last_left_at` | timestamptz | |
| `minutes` | integer NOT NULL DEFAULT 0 | 由區間加總（向下取整） |
| `source` | text NOT NULL | `auto` / `teacher` |
| `review_status` | text NOT NULL | `pending` / `approved` |
| `reviewed_by` | uuid | |
| `reviewed_at` | timestamptz | |

唯一鍵：`(session_id, user_id)`。RLS。

### 1.4 `session_attendance_intervals`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `id` | uuid PK | |
| `org_id` | uuid NOT NULL | |
| `session_id` | uuid NOT NULL | |
| `user_id` | uuid NOT NULL | |
| `joined_at` | timestamptz NOT NULL DEFAULT now() | |
| `left_at` | timestamptz | NULL＝仍在線 |
| `source` | text NOT NULL | `auto` / `teacher` |

索引：`(session_id, user_id, joined_at)`。RLS。

### 1.5 `session_participants` 增欄

- `speaking_allowed boolean NOT NULL DEFAULT false`
- `speaking_requested boolean NOT NULL DEFAULT false`

## 2. API 端點（`apps/api/src/modules/remote/`）

| 方法 | 路徑 | 權限 | 行為 |
| --- | --- | --- | --- |
| POST | `/api/v1/sessions/:id/remote-invites` | 教師 `canManageSession` | body `{userIds: uuid[1..100]}`；逐一驗證同 org 且為 session 所屬班級的 `student`；整批成功或失敗；撤銷同 user 舊 `pending`；回 `{userId, inviteId, token, expiresAt}`；token 32 bytes base64url、DB 只存 sha256、TTL 30 分 |
| POST | `/api/v1/remote/join` | 登入學生 | body `{token}`；以 hash `FOR UPDATE` 查 invite；驗 pending／未過期／本人；建立或取回 waiting；回 `{waitingId, sessionId, status}` |
| GET | `/api/v1/remote/waiting/:waitingId` | 登入學生本人 | 回 status；`admitted` 時回 `participantId` 與 `wsToken`（claims 同 `/sessions/join`，`inPhysicalRoom=false`）；`rejected` 回狀態 |
| GET | `/api/v1/sessions/:id/remote/waiting` | 教師 | 列出 waiting/admitted/rejected |
| POST | `/api/v1/sessions/:id/remote/waiting/:waitingId/admit` | 教師 | 建 participant（student、`isGuest=false`、`inPhysicalRoom=false`、alias 由既有 `studentAlias` 規則）、invite→used、waiting→admitted、attendance(auto/remote)、開區間、簽 wsToken；重複呼叫 idempotent |
| POST | `/api/v1/sessions/:id/remote/waiting/:waitingId/reject` | 教師 | waiting→rejected、decided_by/at |
| POST | `/api/v1/remote/leave` | 登入學生 | body `{sessionId}`；關閉自己 open interval、更新 last_left_at/minutes；無 open interval no-op |
| GET | `/api/v1/sessions/:id/attendance` | 教師 | 每位學生 participant 的 mode/first/last/minutes（open 區間以 `min(now, session.endedAt)` 計算）／source/review_status/reason；尚無出席紀錄時 mode 為 null；不得跨班 |
| PATCH | `/api/v1/sessions/:id/attendance/:userId` | 教師 | body `{mode, reason?}`；設 source=teacher、review_status=approved、reviewed_by/at；僅本班 |
| POST | `/api/v1/remote/speaking/request` | 學生 | body `{sessionId}`；設自己 `speaking_requested=true` |
| GET | `/api/v1/sessions/:id/speaking` | 教師 | 列出 pending（requested）與 allowed |
| POST | `/api/v1/sessions/:id/speaking/:participantId` | 教師 | body `{allowed:boolean}`；設 `speaking_allowed`；allowed=true 時 `requested=false` |

錯誤碼：
- 未登入 401；角色不符 403；跨班／跨租戶／非本人 404；狀態衝突（重放、已使用、已拒絕）409；邀請過期 401。

## 3. 狀態機

```text
invite:  pending ──admit──▶ used
            │
            └─revoke（同 user 重發）─▶ revoked

waiting: waiting ──admit──▶ admitted
            └──reject──▶ rejected
（admitted 再 admit 為 idempotent；rejected 不可再 admit，回 409）

attendance interval: open(left_at NULL) ──leave/session end／admit 重設──▶ closed
attendance: 自動來源 auto/pending → 教師 PATCH → teacher/approved
speaking: requested=true ──grant──▶ allowed=true & requested=false；revoke⇒allowed=false
```

## 4. 權限矩陣

| 動作 | student | lead/co_teacher | org_admin |
| --- | --- | --- | --- |
| 建立邀請 | ✗ | ✓（本班） | ✓ |
| join／看自己等候 | ✓（本人 token） | ✗ | ✗ |
| 看等候名單／核准／拒絕 | ✗ | ✓（本班） | ✓ |
| leave | ✓（自己） | ✗ | ✗ |
| 看／改出席 | ✗ | ✓（本班） | ✓ |
| 發言請求 | ✓（自己） | ✗ | ✗ |
| 發言授權 | ✗ | ✓（本班） | ✓ |

WS 指令：`control.set_speaking` 僅 lead/co_teacher；`student.request_speaking` 僅 student/field。

## 5. Realtime

- `InternalParticipantSchema` 增 `speakingAllowed`、`speakingRequested`（default false；舊資料相容）。
- `ProjectedParticipantSchema` 增同兩欄位（default false）。
- `session-loader` 從 `session_participants` 讀入兩欄位。
- `projection` 將兩欄位帶給 viewer（教師看全部、學生看本人）。
- `ws-gateway` 連線 fallback viewer 預設 false。
- `room-actor`：新指令更新 participant、`version+1`、事件 verb `set_speaking` / `request_speaking`。

## 6. Gate（M7A）

- 名冊綁定：非本班／跨機構 0 部分成功。
- 邀請：重複撤舊、重放、過期、他人 token 全部拒絕且不建立 waiting。
- 等候室：admit 後 wsToken 可解出正確 claims、`inPhysicalRoom=false`；reject 後不可進場。
- 出席：區間分鐘正確；教師覆核覆寫 auto 值。
- 發言權：request→grant→revoke 狀態正確；權限錯誤回 403。
- 租戶：跨班／跨機構 404；未登入 401；學生呼叫教師端點 403。
- migration 重跑 exit 0。

## 7. 測試矩陣

| 類別 | 檔案 | 案例 |
| --- | --- | --- |
| API 整合 | `apps/api/src/__tests__/m7a-remote.integration.test.ts` | 名冊綁定（非本班／跨機構／0 部分成功）、邀請重複與撤舊、重放／過期／他人 token、join→admit→wsToken claims、reject、重複 admit idempotent、attendance 分鐘與教師覆核、speaking request/grant/revoke、跨班 404、未登入 401、學生呼叫教師端點 403 |
| Realtime 單元 | `apps/realtime/src/__tests__/projection-and-actor.test.ts`（擴充） | schema 預設 false、lead/co_teacher 可 `set_speaking`、學生不可、student 可 `request_speaking`、教師不可、狀態與事件 verb |
| Contracts 單元 | `packages/contracts/src/__tests__/contracts.test.ts`（擴充） | 新 DTO／WS 指令 schema 驗證與預設值 |
| Migration | 手動 psql 重跑 | 0020 連跑兩次 exit 0 |

## 8. 驗證指令

`pnpm check:licenses`、`pnpm typecheck`、`pnpm lint`、`pnpm test --force`、`pnpm build`、`pnpm check:zh-hant`、`pnpm check:env-contract`。

本機測試 DB 需先手動套用 `packages/db/migrations/0020_session_remote_participation.sql`。
