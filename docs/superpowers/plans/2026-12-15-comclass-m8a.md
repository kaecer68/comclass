# ComClass M8A 實作計畫：學習歷程草稿、教師硬審核與家長白話報告（2026-12-15）

> **依據**：`ComClass_PRD_v3.md` 第 147–150 行（課堂即歷程＋硬審核閘門＋家長白話成長雷達）、第 180 行（匿名課堂碼不產生跨堂歷程與家長報告）；`docs/roadmap.md` §2 M8 列、§5 M8A 列、§6.2 M8A；`docs/architecture.md`（`ai_artifacts` 表、`/parent`、`/parent/reports`、`/student/portfolio`、`/school/portfolios`、worker 歷程打包、原則 4）；`docs/ADR.md` ADR-007／ADR-021。
> **本檔狀態**：計畫已於 2026-12-15 經主控審查與業主核可（§13 全部拍板）；施工中（切片 1：Tasks 1–6）。計畫檔隨第一個實作 PR 進入 feat 分支。

---

## 0. 範圍與邊界

**交付（對應需求 A–H）**

- **A** 歷程事件彙整（`session_events`＋外景素材＋影片補課完成＋作答／反思）→ 課後 3 分鐘內產出草稿（worker job、事件流、不等 STT）。
- **B** `ai_artifacts` migration 0030＋FORCE RLS＋`draft → teacher_approved → published` 硬狀態機（API＋DB 雙閘門；未經 `teacher_approved` 100% 不可對家長／學生讀取；不存在自動發布路徑）。
- **C** AI 規準評量草稿＋家長白話報告草稿（復用 M6 registry／`LlmClient`／safety；描述性 AI 協作透明度指標，無評價性標籤，教師可隱藏）。
- **D** 教師審核 UI（核准／編輯／退回／隱藏透明度指標／匯出）。
- **E** 家長手機端 `/parent/reports`（僅見已核准發布；本週探究主題／代表作品／進步亮點）。
- **F** 匯出 PDF／Markdown／圖片包＋教育部「高級中等學校學生學習歷程中央資料庫」摘要匯出包（不建官方送審封存庫）。
- **G** `module_flags` 歷程模組開關（`portfolio_draft`／`parent_digest`）；匿名學生不產生跨堂歷程與家長報告。
- **H** 學校端 `/school/portfolios` 治理總覽（主切片為最小治理總覽；完整統計列可選派生切片 H2）。

**Non-goals（不做）**

- M8.5：非同步作業／繳交／批改／成績冊／單元／行事曆／通知／SIS 邊界／評測錯題本／同儕互評／班班相聯聯邦橋接。
- M9：LTI 1.3／xAPI／BYOS 歸檔／多模態吸收／教育雲正式接線。
- 不建教育部官方送審封存庫、不自動上傳中央資料庫；僅提供可下載的摘要匯出包。
- 不依賴 STT：草稿產生不讀 `video_captions`／`transcript_key`，不呼叫 STT 服務。
- 不把影片觀看分鐘數當能力評分；影片僅呈現「補課完成度」等事實。
- 不做跨堂課程地圖、學習分析 BI、家長端即時通知推播（列後續）。

---

## 1. 既有底座盤點（2026-12-15 實查）

| 底座 | 現況 | M8A 用法／缺口 |
| --- | --- | --- |
| `session_events` | `packages/db/src/schema.ts` L426；append-only xAPI 形狀；已有 `goto_block`、`submit_quiz`、`set_speaking`、`request_speaking`、`toggle_hand`、`field.asset_sent` 等 | 作為事件流主要來源；以 `actor_participant_id` 對應 `session_participants`（僅 `user_id IS NOT NULL`） |
| 學生作答／反思 | `StudentSessionPage.tsx` 所有作答（含 `reflection` 區塊 `reflection-{i}` 鍵）都經 `student.submit_quiz` → `quiz_submissions`＋`session_events(verb='submit_quiz')` | 取 latest submission per block 作代表作品／規準證據 |
| `lesson_snapshot_json`／`lessons.ast_json` | 開課凍結快照；`reflection` 區塊有 `includeInPortfolio` | 取標題、型別、`curriculumCodes`、反思 prompts 與 `includeInPortfolio` |
| `media_assets` | `origin`（`whiteboard`｜`field`）、`purpose`（`attachment`｜`whiteboard_export`，0029）、`moderation_status`、`status='ready'`、`caption`、`uploader_participant_id` | 外景素材（`origin='field'`、ready＋approved）與白板匯出（`purpose='whiteboard_export'`）列代表作品；只存引用 ID，簽名 URL 於讀取時生成 |
| `video_recordings`／`video_makeup_assignments` | 補課指派狀態 `assigned｜watched｜completed`、`watched_seconds`／`required_seconds`／`completed_at`；`/api/v1/videos/:id/progress` 冪等更新 | 產出「補課完成」事實（不換算能力分數）；一般（非補課）播放目前無事件表（列開放決策） |
| `ai_audit_events` | `org_id`, `user_id`, `event_type`, `task_key`, `model`, `decision`, `reason`, `input_hash`, `output_hash`, `created_at`（0018，FORCE RLS）；**無 `session_id`** | 0030 加 `session_id uuid`（nullable）＋索引；`tutorChat` 寫入；僅新資料可用於按堂統計 |
| M6 AI 治理 | `resolveModel(db,{taskKey,stage})`（fail closed）、`LlmClient.chatWithModel()`、`safety.ts`、`docs/seed/ai-registry.sql` 僅 `tutor_socratic` | M8A 新增 taskKey 種子列與 report prompt／postcheck；LLM 不可用時降級模板 |
| `module_flags` | migration 0027；`DEFAULT_MODULE_FLAGS` 已含 `portfolio_draft: false`、`parent_digest: false`；查詢 API `/api/v1/me/module-flags`、`/api/v1/module-flags/effective`、`/api/v1/courses/:id/module-flags`；前端 `ModuleGate` | 直接沿用兩個旗標；需抽出有效旗標 helper 供 worker／API 共用 |
| `parent_student_links`／`/api/v1/parent/overview` | 僅 `status='approved'` 家長可見孩子；`ParentOverviewSchema` 已有孩子／近期課堂摘要 | 家長報告 API 以 approved link 為唯一可見性依據 |
| Worker | BullMQ 佇列 `comclass-media`／`comclass-import`／`comclass-impact`＋video ingest／deletion；`impact.ts` 用 `/usr/bin/soffice --headless --convert-to pdf`；`worker.Dockerfile` 已裝 `libreoffice`＋`poppler-utils`＋`font-noto-cjk`；`MediaObjectStore.putObject` 可上傳 S3 | 新增 `comclass-artifacts` 佇列；PDF 以 HTML→soffice；圖片以 `sharp`；worker 測試使用 `TEST_DATABASE_URL` |
| 前端佔位頁 | `ParentReportsPage.tsx`（17 行）、`StudentPortfolioPage.tsx`（17 行）、`SchoolPortfoliosPage.tsx`（50 行，僅列 sessions） | 本計畫充實為正式頁面 |
| 課堂結束落庫 | API `POST /api/v1/sessions/:id/end`；realtime `session-loader.ts` 收到 `end_session` 會 `UPDATE sessions SET status='ended', ended_at` | worker 掃描 `sessions.status='ended'` 做補償，確保 3 分鐘 SLA 不受中控／WS 路徑差異影響 |

**查出缺口（需在實作處理）**

1. `ai_artifacts` 尚未建立（僅 architecture 文件規格）→ migration 0030。
2. `ai_audit_events` 無 `session_id` → 0030 ALTER，並由 `tutorChat` 寫入（舊資料不回填）。
3. `ai_task_registry` 無 M8A taskKey → 種子 SQL 新增（待業主核可模型與學段）。
4. 無匯出表 → 新增 `ai_artifact_exports` 或使用既有媒體表；本計畫採新表。
5. worker 無歷程彙整 reusable helper → 新建 `apps/worker/src/artifacts.ts`（含純函式彙整與 LLM 呼叫）。
6. `readOrgDefaultFlags`／`readCourseFlags` 目前是 `apps/api/src/modules/m7-8/routes.ts` 私有函式 → 抽出 `apps/api/src/modules/m7-8/flags.ts`（不改行為）供 M8A 與 worker 共用。

---

## 2. 切片總表

| 切片 | 內容 | Gate（可量測） |
| --- | --- | --- |
| **M8A-0 契約與 DB 底座** | `packages/contracts/src/m8a.ts`；migration 0030（`ai_artifacts`、`ai_artifact_exports`、`ai_audit_events.session_id`、trigger／view／RLS／grant）；Drizzle schema；`docs/seed/ai-registry.sql` | RLS 跨租戶 0 列；trigger 拒絕 draft→published；published 無核准人不可存在 |
| **M8A-1 事件彙整與草稿 worker** | `comclass-artifacts` job、`apps/worker/src/artifacts.ts`、API end-session enqueue＋worker 補償掃描；3 分鐘 SLA | 合成 1 堂結束課堂：≤180 秒內產生所有合格學生 `draft`；`STT_BASE_URL` 未設定仍完成 |
| **M8A-2 AI 內容與透明度** | 規準評量草稿＋家長報告草稿 prompt／postcheck／降級模板；透明度指標計算（確定性） | LLM 關閉仍產 `template_fallback`；輸出含評價性詞彙時被攔截換模板 |
| **M8A-3 硬閘門 API** | artifacts 狀態轉換端點、家長／學生讀取端點、學校總覽端點、匯出端點（先 API） | 未核准（draft／teacher_approved）對家長／學生 0 洩漏；published 可由家長與學生讀取 |
| **M8A-4 教師審核 UI** | `/teacher/portfolios` 頁與 `api-client`、導覽列入口、核准／編輯／退回／隱藏透明度／發布／匯出操作 | 教師完成「檢視草稿→編輯→核准→發布」全流程；學生／家長看到已發布內容 |
| **M8A-5 家長手機端** | `/parent/reports`：孩子切換、探究主題／代表作品／進步亮點／透明度（可隱藏）；Responsive 390px | 未核准不出現；隱藏透明度時欄位完全消失；390px 零溢位 |
| **M8A-6 匯出包** | PDF、Markdown、圖片包（ZIP）、教育部摘要匯出包（PDF＋JSON） | 產出檔案可下載；格式與欄位通過 schema 測試；家長僅能下載已發布報告的匯出 |
| **M8A-7 模組開關與匿名排除** | `portfolio_draft`／`parent_digest` 生效於 worker、API、前端；匿名（guest）排除 | 旗標關閉：學生端 0 顯示、API 0 回傳、worker 不生成；匿名 participant 0 artifacts |
| **M8A-8 學校治理與驗收** | `/school/portfolios` 最小治理總覽（狀態統計＋待審清單）；完整 E2E、五載具實拍、WCAG；PR／CI；**部署需業主核可** | 全 gates 綠；E2E 全綠；25 組實拍 0 溢位＋0 WCAG 違規 |

---

## 3. 資料模型（migration 0030：`packages/db/migrations/0030_m8a_portfolio_artifacts.sql`）

### 3.1 `ai_artifacts`

```sql
CREATE TABLE IF NOT EXISTS ai_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE SET NULL,
  student_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  artifact_type text NOT NULL CHECK (artifact_type IN ('portfolio_draft', 'rubric_assessment', 'parent_report')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'teacher_approved', 'published')),
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  transparency_json jsonb,
  transparency_hidden boolean NOT NULL DEFAULT false,
  generation_mode text NOT NULL DEFAULT 'template_fallback' CHECK (generation_mode IN ('ai', 'template_fallback')),
  model text,
  prompt_version text,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_artifacts_published_requires_approval CHECK (
    status = 'draft' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CONSTRAINT ai_artifacts_published_requires_publish CHECK (
    status <> 'published' OR (published_by IS NOT NULL AND published_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_artifacts_session_student_type_uq
  ON ai_artifacts (session_id, student_user_id, artifact_type);
CREATE INDEX IF NOT EXISTS ai_artifacts_org_student_idx
  ON ai_artifacts (org_id, student_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_artifacts_session_type_status_idx
  ON ai_artifacts (session_id, artifact_type, status);
```

**硬狀態機 trigger（DB 層第二道閘門）**

- `BEFORE INSERT`：`status` 必須為 `'draft'`，且 `approved_by/approved_at/published_by/published_at` 必須為 NULL；否則 raise exception（`ai_artifacts 必須由 draft 開始`）。
- `BEFORE UPDATE`：
  - 允許：`draft → draft`、`draft → teacher_approved`（需帶 `approved_by`／`approved_at`）、`teacher_approved → teacher_approved`、`teacher_approved → draft`（退回，清空核准欄）、`teacher_approved → published`（需帶 `published_by`／`published_at`）。
  - 禁止：`draft → published`、`published → 任何其他狀態`、`published` 的任何 `content_json`／`transparency_json` 修改（published 為不可變快照）。
  - 若在 `teacher_approved` 修改 `content_json` 而未同時把 `status` 設回 `draft`，raise exception（強制重新核准）。
  - `org_id`／`session_id`／`student_user_id`／`artifact_type` 不可更新。
- 觸發器不可由一般路徑繞過；worker 僅做 `INSERT ... ON CONFLICT DO NOTHING`（永不寫 status > draft）。

**RLS／grants**

```sql
ALTER TABLE ai_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_ai_artifacts ON ai_artifacts
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON ai_artifacts TO comclass_app;
```

- 另建 `ai_artifacts_published` view（`WITH (security_invoker = true)`）：只暴露 `status='published' AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND published_by IS NOT NULL AND published_at IS NOT NULL` 的列，僅含 `id, org_id, session_id, course_id, student_user_id, artifact_type, content_json, transparency_json, transparency_hidden, approved_at, published_at`。家長／學生 API 端點只查此 view，不直接查 `ai_artifacts`。

### 3.2 `ai_audit_events` 增欄

```sql
ALTER TABLE ai_audit_events ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES sessions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ai_audit_events_session_user_idx
  ON ai_audit_events (org_id, session_id, user_id, event_type);
```

- 舊資料 `session_id` 為 NULL，不回填；M8A 起 `tutorChat` 寫入時帶入 `sessionId`。

### 3.3 `ai_artifact_exports`

```sql
CREATE TABLE IF NOT EXISTS ai_artifact_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  artifact_id uuid NOT NULL REFERENCES ai_artifacts(id) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('pdf', 'markdown', 'image_pack', 'moe_summary')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'ready', 'failed')),
  s3_key text,
  sha256 text,
  size_bytes bigint NOT NULL DEFAULT 0,
  error text,
  requested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_artifact_exports_artifact_idx ON ai_artifact_exports (artifact_id, created_at DESC);
-- FORCE RLS + tenant_isolation_ai_artifact_exports；GRANT SELECT, INSERT, UPDATE, DELETE TO comclass_app
```

### 3.4 契約型別（`packages/contracts/src/m8a.ts`）

- `AiArtifactTypeSchema = z.enum(['portfolio_draft','rubric_assessment','parent_report'])`
- `AiArtifactStatusSchema = z.enum(['draft','teacher_approved','published'])`
- `AiArtifactGenerationModeSchema = z.enum(['ai','template_fallback'])`
- `TransparencyMetricsSchema`（唯描述性，見 §6.2）
- `PortfolioDraftContentSchema`：`{ title, lessonTitle, subject, gradeBand, curriculumCodes: string[], summary: string, themes: string[], representativeWorks: Array<{ kind: 'quiz'|'reflection'|'field_asset'|'whiteboard_export'; blockId?; title: string; excerpt: string; assetId?: string }>, reflectionExcerpts: string[], makeupCompletion: Array<{ recordingId, title, status, watchedSeconds, requiredSeconds, completedAt }> }`
- `RubricAssessmentContentSchema`：`{ criteria: Array<{ code?: string; label: string; evidence: string; descriptiveLevel: 'emerging'|'developing'|'proficient' }>, summary: string }`
- `ParentReportContentSchema`：`{ childDisplayName, periodLabel, weekTheme: string, inquiryTopics: string[], representativeWorks: Array<{ title, excerpt, kind }>, growthHighlights: string[], transparency?: TransparencyMetrics }`（注意：`transparency` 依 `transparency_hidden` 與旗標決定是否序列化）
- `ArtifactListItemSchema`、`ArtifactDetailSchema`、`ArtifactExportSchema`、`MoeSummaryExportSchema`、`ParentReportsResponseSchema`、`StudentPortfolioResponseSchema`、`SchoolPortfolioOverviewSchema`。

---

## 4. 硬審核狀態機與雙層閘門（B）

```text
(worker INSERT only)      (teacher)                 (teacher)               (teacher)
       draft ──────────────→ teacher_approved ───────→ published（不可變）
        ↑                         │
        └────── 退回／編輯 ────────┘
```

- **唯讀規則**：家長／學生所有端點只讀 `ai_artifacts_published` view；狀態非 `published` 或任一核准／發布欄為 NULL → API 一律 403（角色不符）或 404（不可見，防枚舉），絕不回傳內容或 metadata。
- **寫入規則**：`approve` 只接受 `draft`；`publish` 只接受 `teacher_approved`；`edit` 若目前為 `teacher_approved` 必須在同一交易內把 status 設回 `draft` 並清空 `approved_by/approved_at/published_by/published_at`；`return` 只接受 `teacher_approved`（或 `draft` 僅寫審核備註）。
- **不存在自動發布路徑**：worker 與 API 生成路徑只 INSERT `draft`；`status` 變更只能由教師端點觸發；DB trigger 拒絕 `draft → published` 與任何 `published` 突變。
- **稽核**：每次狀態變更與編輯寫入 `audit_logs`：`artifact.approved`／`artifact.returned`／`artifact.published`／`artifact.edited`／`artifact.transparency_hidden`／`artifact.export_requested`；欄位含 `actorUserId`、`targetType='ai_artifact'`、`targetId`、`metaJson`（含前後狀態，不含敏感內容）。
- **整合測試必測**（`apps/api/src/__tests__/m8a-artifacts.integration.test.ts`）：
  1. parent／student 呼叫所有讀取端點對 `draft` 與 `teacher_approved` 回 404（或空清單）；response body 不含 artifact id／content。
  2. 直接 SQL `UPDATE ai_artifacts SET status='published' ...`（無 approved_by／published_by）→ CHECK／trigger 錯誤；`draft → published` 帶齊欄位 → trigger 錯誤。
  3. `INSERT INTO ai_artifacts (... status='published')` → trigger 錯誤。
  4. `teacher_approved` 改 `content_json` 不重置 → trigger 錯誤。
  5. `published` 列更新 → trigger 錯誤。
  6. 跨租戶（Org B parent／teacher 查 Org A artifact）→ 404／0 列。
  7. `ai_artifacts_published` view 只回 published 列。

---

## 5. 事件彙整與 3 分鐘草稿管線（A）

### 5.1 觸發與補償

- **即時觸發**：`apps/api/src/modules/sessions/routes.ts` 的 `POST /api/v1/sessions/:id/end` 在更新 `sessions.status='ended'` 後呼叫 `artifactsQueue.add('generate', { orgId, sessionId })`（API `server.ts` 已有 `new Queue(IMPORT_QUEUE...)` 模式，照抄建立 `ARTIFACTS_QUEUE`）。
- **補償掃描**：realtime 走 `control.end_session` 時由 `session-loader.ts` 直接寫 DB，不經 API → worker 啟動一個每 30 秒的 reconcile timer（BullMQ 或 `setInterval`＋單次防重入），查詢 `sessions WHERE status='ended' AND ended_at >= now() - interval '24 hours'` 且尚未有 `ai_artifacts`（或 `COUNT` 少於合格學生數 × 類型數）的課堂，送入同一 queue（jobId 冪等：`generate:${sessionId}`）。
- **SLA 保證**：兩個路徑合計，最遲 30 秒內入列；worker 完成後 `completedAt - endedAt <= 180s`。AI 呼叫單次逾時沿用 `LlmClient` 的 35 秒、無人模型或回傳無效即模板降級（無重試拖延）。

### 5.2 `apps/worker/src/artifacts.ts` 彙整流程（純函式＋DB）

1. 讀 `sessions`（含 `lesson_snapshot_json`、`ended_at`、`course_id`）與 `lessons`（grade_band、curriculum_codes）；若 `status <> 'ended'` 直接結束（不產草稿）。
2. 讀 `session_participants WHERE session_id = ? AND node_role = 'student' AND user_id IS NOT NULL AND is_guest = false`（**匿名／guest 一律排除**）。
3. 讀 `session_events`（該 session，`actor_participant_id` 屬於上述學生）彙整每學生計數：`submit_quiz`、`request_speaking`、`toggle_hand`、`set_speaking`、`goto_block` 等；不讀取其他 participant 事件。
4. 讀 `quiz_submissions`：每位學生每個 `block_id` 取最新一筆（`submitted_at DESC`）；用 lesson snapshot 的 block 定義分類：`quiz`（題目答案摘要，不顯示正解）、`reflection`（`includeInPortfolio` 才納入）、`presentation`／`inquiry_task`／`media_intro` 等保留塊標題。
5. 讀 `media_assets WHERE session_id = ? AND status='ready' AND moderation_status='approved' AND origin='field'`（以 `uploader_participant_id` 對應學生）；`purpose='whiteboard_export'` 且教師匯出者列為課堂共用代表作品（可選、列開放決策）；只存 asset id 與 caption／mime，不寫入長時間簽名 URL。
6. 讀 `video_makeup_assignments JOIN video_recordings ON recording.session_id = ?`：每學生列出 `{ recordingId, title, status, watchedSeconds, requiredSeconds, completedAt }`；若無補課指派則空陣列。
7. **透明度原始計數**（確定性；不呼叫 LLM）：
   - 讀 `ai_audit_events WHERE org_id = ? AND session_id = ? AND user_id = ? AND event_type = 'ai_tutor_chat'` → `ai_dialogue_count = rowCount`；`guided_count` 依決策定義（預設 `decision='allowed'`，開放決策第 3 項）。
   - `self_revision_count`：對每位學生，`submit_quiz` 事件依 `payload.blockId` 分組，取 `sum(max(0, count_block - 1))`；或改用 `quiz_submissions` 同 block 多列計算（開放決策第 3 項）。
8. **有效模組旗標**：讀 `module_flags`（scope='org' 與 scope='course'）合併 `DEFAULT_MODULE_FLAGS` → `effectiveFlags`。
   - `portfolio_draft=false`：不產生 `portfolio_draft` 與 `rubric_assessment`。
   - `parent_digest=false`：不產生 `parent_report`。
9. **草稿生成**：每位合格學生、每種啟用類型：
   - 先建確定性模板內容（`template_fallback` 基線），確保即使 LLM 全掛也有完整可讀草稿。
   - 若 `llm` 可用且 registry 對該學段找到 approved 模型（`taskKey = 'portfolio_draft'`／`'parent_digest'`），呼叫 `llm.chatWithModel(model, messages)` 取得結構化 JSON；驗證契約 schema 與安全 postcheck（§6.1）：通過→`generation_mode='ai'`；任一失敗→保留模板、`generation_mode='template_fallback'`、寫 `ai_audit_events decision='blocked' or 'fallback'`。
   - `INSERT INTO ai_artifacts (..., status='draft', content_json, transparency_json, ...) ON CONFLICT (session_id, student_user_id, artifact_type) DO NOTHING`（不覆寫教師已編輯／已核准內容；重新生成由教師端點顯式處理、僅限 `draft`）。
10. 每堂 job 完成後寫 log（不含學生內容），可觀測：`sessionId`、學生數、產出數、耗時、`generation_mode` 分佈。

### 5.3 SLA 與「不依賴 STT」驗證設計

- Worker 單元／整合測試（`apps/worker/src/__tests__/artifacts.test.ts`）：
  - 在測試 DB 建立 1 間學校、1 堂 `ended` 且 `ended_at = now()` 的課堂（2 位實名學生＋1 匿名 guest）、1 份作業／反思 submission、1 筆 field asset、1 筆補課完成、1 筆 tutor 稽核；呼叫 `runArtifactGeneration(db, { sessionId })`（stub LLM 或無 LLM）；斷言 `ai_artifacts` 每位實名學生各有 `draft` 列、guest 0 列、耗時（`Date.now()` 差值）< 180_000ms。
  - 環境設 `STT_BASE_URL=''` 仍成功（證明不依賴 STT）；並以原始碼檢查（或將 transcript 查詢置於不可達分支）確認不讀 `video_captions.transcript_key`。
  - 重跑 job 兩次 → `ai_artifacts` 列數不變（冪等）。
- 實測驗收（staging／本機）：計時從 `sessions.ended_at` 到所有合格學生草稿存在（SQL `SELECT max(created_at) - ended_at`）必須 ≤ 3 分鐘（p95）。

---

## 6. AI 內容、規準評量與透明度指標（C）

### 6.1 Prompt 與安全閘門（復用 M6）

- 檔案：`apps/api/src/modules/ai/safety.ts` 擴充（或新建 `apps/api/src/modules/ai/artifacts-safety.ts`，但保持 exports 集中）：
  - `buildPortfolioSystemPrompt({ stage, subject, gradeBand, curriculumCodes })`
  - `buildRubricSystemPrompt({ stage, subject, blocks })`
  - `buildParentDigestSystemPrompt({ stage, subject, lessonTitle })`
  - `postcheckArtifactContent(type, content)`：① Zod schema 驗證；② 禁用詞檢查（須列於計畫：`依賴`、`沉迷`、`成癮`、`偷懶`、`不用功`、`優秀`、`糟糕`、`排名`、`倒數`、`落後`、`笨`、`懶惰` 等；實際清單放入 `packages/contracts/src/m8a.ts` 常數 `EVALUATIVE_TERMS` 供前後端與測試共用）；③ 長度上限（例如 summary <= 600 字、每項 <= 120 字）；失敗回 `{ ok: false, reason }`。
  - `buildTransparencyText(metrics)`：純確定性繁體中文白話句型（不含評價性字詞）；例：「本堂課與 AI 助教對話 3 次，其中 2 次由 AI 引導思考步驟；你自主修改答案 1 次。」
- **Registry 種子**（`docs/seed/ai-registry.sql`，可重複套用）：
  - `portfolio_draft`：`minimax`/`MiniMax-M3.1-Flash`（或實際 LiteLLM 名稱，依 M6 既有種子格式），`junior`–`high`，`approved`，`cost_tier='medium'`（開放決策第 5 項：學段白名單與模型）。
  - `parent_digest`：同上。
  - 若國小不在核准範圍，`resolveModel` 回 null → 模板降級（與 M6 tutor 同 fail-closed 原則）。
- `ai_audit_events` 新事件：`portfolio_generated`、`parent_digest_generated`（`decision`：`allowed`／`blocked`／`fallback`之一，`reason`：`template_fallback`／`postcheck:<reason>`／`no_approved_model:<stage>`／`llm_unavailable`；`input_hash`／`output_hash` 為 sha16；不存全文）。由 worker 直接寫入（租戶上下文）或呼叫 API 內部函式。

### 6.2 描述性 AI 協作透明度指標

- 欄位（`TransparencyMetricsSchema`）：
  - `aiDialogueCount: number`（AI 對話次數）
  - `guidedCount: number`（被引導次數）
  - `selfRevisionCount: number`（自主修改次數）
  - `explanations: { dialogue: string; guided: string; revision: string }`（白話說明，確定性模板）
  - `policyVersion: string`（例如 `transparency-v1`）
- **禁止評價性標籤**：不加 `依賴度`／`依賴`／`獨立性分數`／任何分級排名；`explanations` 只陳述事實與次數。
- **教師隱藏**：`PATCH /api/v1/artifacts/:id` 傳 `{ transparencyHidden: true }`（或專用子端點 `PATCH /api/v1/artifacts/:id/transparency`）→ 寫 `ai_artifacts.transparency_hidden=true` ＋ `audit_logs`；家長 API 序列化時若 `transparency_hidden=true`，回傳 `ParentReportContent` **不含 `transparency` 鍵**（測試以 `expect(json).not.toHaveProperty('transparency')` 與全文不含 `AI` 透明指標字樣核對）。
- **可重現性**：同一課堂重新計算透明度，數值一致（純 SQL 聚合）。

---

## 7. 匯出格式與教育部摘要匯出包（F）

### 7.1 匯出類型（`ai_artifact_exports.format`）

| format | 內容 | 生成 |
| --- | --- | --- |
| `markdown` | UTF-8 `.md`：標題、基本資料（學生顯示名、課名、科目、學段、課綱碼）、探究主題、代表作品、反思摘錄、補課完成度、透明度（教師可關） | 純 TS renderer，立即寫入 S3 |
| `pdf` | 上述 Markdown 對應 HTML → `soffice --headless --convert-to pdf`→ PDF（沿用 `impact.ts` 同款流程；worker 映像已含 LibreOffice＋Noto CJK） | worker 非同步 |
| `image_pack` | ZIP：`manifest.json`＋代表作品 PNG（白板匯出 PNG、外景已核准照片以 `sharp` 縮圖／轉 PNG；不重寫 EXIF，來源已去 EXIF；使用 `fflate`（MIT，待核可）或 Node 內建 `zlib` 手寫 ZIP store-only） | worker 非同步 |
| `moe_summary` | 教育部「高級中等學校學生學習歷程中央資料庫」上傳規範摘要匯出包：`summary.pdf`（＋可選 `summary.json` 同捆 ZIP） | worker 非同步；**欄位對應待業主核可（開放決策第 1 項）**；先以 `MoeSummaryExportSchema v0` 草案呈現，不建官方送審封存庫 |

### 7.2 流程與 API

- `POST /api/v1/artifacts/:id/exports`（body `{ format }`；教師／該作品所屬學生（僅 published）／家長（僅 published 且 approved link））：插入 `ai_artifact_exports(status='queued')` 並 enqueue `comclass-artifacts` `action='export'`（job id `export:${exportId}`）。回 202 `{ exportId, status:'queued' }`。
- Worker：`action='export'` 載入 artifact、驗證 `status='published'`（家長／學生請求）或教師（可為任何狀態？——見下）；產生檔案 → `MediaObjectStore.putObject({ key: 'artifacts/<orgId>/<artifactId>/<exportId>.<ext>', body, mimeType })` → 更新 `s3_key/sha256/size_bytes/status='ready'`；失敗 `status='failed', error`。
  - **教師匯出**：允許對 `draft`／`teacher_approved`／`published` 匯出（供審核與存檔）；**家長／學生匯出**：僅限 `published` artifact（API 檢查；worker 再驗一次）。
- `GET /api/v1/artifacts/:id/exports`（教師／已發布對象）：回列表與短效簽名下載 URL（沿用 `MediaService.createDownload` 或 `MediaObjectStore` 簽 URL；TTL 5 分鐘；不回傳未完成 export 的 URL）。
- `GET /api/v1/artifact-exports/:id/download`：驗權後 302 或 JSON `{ url }`；已撤回／未發布一律 404／403。
- **隱私**：匯出內容不包含其他學生資料、不包含分數排名、不包含學生 email／ID；外景 GPS 沿用 `media_assets.coarse_gps_json`（若包含位置，只用粗略值；預設不輸出 GPS 經緯度）。

---

## 8. API 邊界（完整清單）

> 所有端點：`requireAuth`（`requireSessionAuth` 僅用於既有課堂 wsToken 端點；M8A 全為登入 JWT）＋ `withTenantContext` ＋ 角色與資源檢查；錯誤結構沿用 `createApiError`。

### 8.1 教師／管理員（`apps/api/src/modules/artifacts/routes.ts`）

- `GET /api/v1/sessions/:id/artifacts`：列出該課堂所有 `ai_artifacts`（含 `draft`／`teacher_approved`／`published`），依學生分組；需 `canManageSession`（教師／主控／協同教師／org_admin）。
- `POST /api/v1/sessions/:id/portfolio/generate`：教師手動補產草稿（idempotent；不覆寫既有非 draft；回 202）。用於 worker 失敗或補救。
- `GET /api/v1/artifacts/:id`：單一 artifact 詳情（教師）。
- `PATCH /api/v1/artifacts/:id`：教師編輯（`contentJson`、`transparencyHidden`）：
  - `draft`：可直接改。
  - `teacher_approved`：改 `contentJson` 時必須把狀態重置為 `draft`（API 同一交易執行，並清空核准／發布欄）；只改 `transparencyHidden` 可維持 `teacher_approved`。
  - `published`：403（不可編輯）。
- `POST /api/v1/artifacts/:id/approve`：`draft → teacher_approved`（設 `approved_by=auth.sub`, `approved_at=now()`）。
- `POST /api/v1/artifacts/:id/return`：`teacher_approved → draft`（可帶 `note` 記錄在 `audit_logs.metaJson`）；`draft` 時只寫備註。
- `POST /api/v1/artifacts/:id/publish`：`teacher_approved → published`（設 `published_by=auth.sub`, `published_at=now()`）。
- `GET/POST /api/v1/artifacts/:id/exports`（見 §7.2）。

### 8.2 家長（`/api/v1/parent/reports`，於新 `routes.ts` 或 `parents/routes.ts` 增段）

- `GET /api/v1/parent/reports?studentUserId=<uuid>`：
  - `requireAuth` 且 `auth.role === 'parent'`；
  - 必須存在 `parent_student_links`（`org_id=auth.orgId`, `parent_user_id=auth.sub`, `student_user_id=studentUserId`, `status='approved'`），否則 403／404；
  - 讀 `ai_artifacts_published` 且 `artifact_type='parent_report'`；依 `published_at DESC`；
  - 套用 `parent_digest` 有效旗標（依該報告所屬課程／org；關閉→回 `{ items: [], enabled: false }` 或 404，待定，見開放決策）。
- `GET /api/v1/parent/reports/:id`：同上，僅 published。

### 8.3 學生

- `GET /api/v1/me/portfolio`：
  - `requireAuth` 且 `auth.role === 'student'`；
  - 檢查 `portfolio_draft` 有效旗標（org×course；全部關閉→`{ enabled: false, items: [] }`）；
  - 讀 `ai_artifacts_published` 且 `student_user_id = auth.sub`；回 `portfolio_draft`（附件 `rubric_assessment` 摘要）與可用匯出（published only）。
- `GET /api/v1/artifacts/:id/exports`（學生自讀）：只允許 `published` 且 `student_user_id = auth.sub`。

### 8.4 學校治理

- `GET /api/v1/admin/portfolios/overview`（`org_admin`／`super_admin`）：以 org 為範圍的會話清單與狀態統計（見 §10）。

---

## 9. 前端頁面與 UI 切片（D／E／H）

> UI 全站採淺色日間模式（SSOT §2）；一律使用 design tokens（禁硬編碼色碼）、`SPRING_DEFAULT`（禁 linear）、互動熱區 `>=48px`、臺灣正體中文（`docs/ux-glossary-zh-tw.md`）。

### 9.1 教師審核 UI（D）

- 路由：`/teacher/portfolios`（`TeacherPortfoliosPage.tsx`；`RoleGuard` 限 TEACHER_ROLES；`RoleShell` 導覽新增「學習歷程審核」）。
  - **清單模式**：已結束課堂卡片（課程、教案、結束時間、待審草案數／已核准／已發布），可選課堂→進入學生列表。
  - **學生草案卡**：每位學生三張／分頁：`學習歷程草稿`、`AI 規準評量草稿`、`家長白話報告草稿`；狀態徽章（草稿／待發布（已核准）／已發布）；內容可編輯（textarea/inline form 或 dialog）。
  - **操作**：`核准`（draft→teacher_approved）、`發布`（teacher_approved→published）、`退回`（教師可填原因）、`編輯`（儲存；若已核准需提示「重新核准」）、`隱藏透明度指標`（switch/toggle）、`匯出 PDF／Markdown／圖片包／教育部摘要` 按鈕與下載列表。
  - `generation_mode='template_fallback'` 顯示小提示（「AI 暫時無法使用，已用範本產生草稿」）；家長／學生端不顯示此技術標記。
- 可從 `LeadConsolePage`／`TeacherSessionsPage` 在課堂結束後提供「看歷程草稿」連結（可選，非必須）。

### 9.2 家長手機端 `/parent/reports`（E）

- 改寫 `ParentReportsPage.tsx`：手機優先（390px 為基準）；頂部孩子切換（來自 `GET /api/v1/parent/overview` 的已核准孩子）。
- 報告卡：`本週探究主題`（lesson title／subject／themes）、`代表作品`（標題＋摘錄＋縮圖如可用）、`進步亮點`（非評價性描述）；若 `transparency` 存在且未被教師隱藏，顯示 `AI 協作透明度` 小卡（對話次數／被引導次數／自主修改次數＋白話說明）。教師隱藏時該卡完全不存在。
- 空狀態：「尚無教師已發布的報告」；模組關閉（`parent_digest` off）不顯示入口／空清單；錯誤與 loading 狀態。
- 禁止出現「依賴」、「沉迷」、「優秀」等評價性字樣（前端與測試雙重防線）。

### 9.3 學生端 `/student/portfolio`（E／G）

- 改寫 `StudentPortfolioPage.tsx`：以 `ModuleGate flag="portfolio_draft"`（或 `useModuleFlags`）控制；關閉時頁面不渲染內容（或導向首頁，依現有 ModuleGate 慣例）。
- 顯示已發布的 `portfolio_draft`（與所附 `rubric_assessment`）：主題摘要、代表作品、反思摘錄、補課完成度；提供已發布匯出下載。

### 9.4 學校端 `/school/portfolios`（H）

- 改寫 `SchoolPortfoliosPage.tsx`：`org_admin`／`super_admin` 可見：
  - 統計卡：各狀態 artifact 數（草稿／已核准未發布／已發布）；待審（draft／teacher_approved）清單（課程／課堂／教師／學生數）；最近發布列表；連結至教師審核頁。
  - **H2（可選後續）**：跨學期趨勢、下載匯出、按課程／科目篩選圖表——因需新分析查詢且 M8A gate 不要求，先列可選切片（理由：先確保核心硬審核與隱私閘門穩定，避免範圍膨脹）。

---

## 10. 模組開關與匿名排除（G）

### 10.1 旗標行為矩陣（有效旗標＝org 預設→course 覆寫）

| `portfolio_draft` | `parent_digest` | Worker | 教師端 | 學生端 `/student/portfolio` | 家長端 `/parent/reports` |
| --- | --- | --- | --- | --- | --- |
| ON | ON | 產 `portfolio_draft`＋`rubric_assessment`＋`parent_report` | 全部可見可審 | 顯示已發布歷程 | 顯示已發布報告 |
| ON | OFF | 不產 `parent_report` | 家長報告分頁顯示「此班未開啟家長報告」 | 顯示已發布歷程 | 空清單／入口不顯示 |
| OFF | ON | 不產 `portfolio_draft`／`rubric_assessment`（是否仍產家長報告：見開放決策第 4 項；預設不產） | 顯示「未開啟歷程模組」 | 介面隱藏／不渲染 | 空清單／入口不顯示 |
| OFF | OFF | 不產任何 artifact | 提示模組未開啟 | 隱藏 | 隱藏 |

- 抽出的 helper：`apps/api/src/modules/m7-8/flags.ts`（`readEffectiveModuleFlags(tx, orgId, courseId?)`）；worker 內複用同一合併邏輯（可直接 import 契約 `DEFAULT_MODULE_FLAGS`＋自寫 SQL，避免跨 app import）。
- 既有 `DEFAULT_MODULE_FLAGS` 兩者預設 `false`，故新學校需在 `/school` 模組開關開啟才會生成與顯示（是否改預設列開放決策第 4 項）。

### 10.2 匿名學生排除

- Worker 彙整只選 `session_participants.node_role = 'student' AND user_id IS NOT NULL AND is_guest = false`。
- 匿名 guest（`user_id IS NULL`／`is_guest=true`）不產生任何 `ai_artifacts`、不出現在 `parent_report`、不計入 `portfolio_draft`。
- 既有匿名參與紀錄 30 天保留由 `retention.ts` 維持，不在本計畫改動。
- 整合測試：建立 1 位實名＋1 位匿名學生，跑 generation → 只有實名學生有 artifacts；匿名 participant 查 `GET /api/v1/sessions/:id/artifacts` 不列出其列（學生列表僅列實名）。

---

## 11. Task 分解與 TDD 步驟

> 所有 Task 皆先寫失敗測試（Red）→ 最小實作（Green）→ 重構（Refactor）→ 全套 gates。檔案路徑為預定落點，可依現有結構微調但不擴大範圍。

### Task 1：契約與 Zod schemas（`packages/contracts`）

- 檔案：`packages/contracts/src/m8a.ts`、`packages/contracts/src/index.ts`（export）、`packages/contracts/src/__tests__/m8a.test.ts`。
- TDD：
  1. 寫 schema 測試（artifact status 列舉、published 檢查、`TransparencyMetricsSchema`、`ParentReportContentSchema` 禁含評價詞驗證輔助等）→ `pnpm --filter @comclass/contracts test` 預期失敗。
  2. 實作 schemas 與 `EVALUATIVE_TERMS`、`z` 型別 export。
  3. 重新跑測試通過；`pnpm --filter @comclass/contracts typecheck`。

### Task 2：Migration 0030、Drizzle schema 與 DB 整合測試

- 檔案：`packages/db/migrations/0030_m8a_portfolio_artifacts.sql`、`packages/db/src/schema.ts`（`aiArtifacts`、`aiArtifactExports`、`aiAuditEvents.sessionId`）、`packages/db/src/index.ts`、`packages/db/src/__tests__/m8a-artifacts.integration.test.ts`。
- TDD：
  1. 寫 DB 測試（RLS 跨租戶、trigger draft→published 拒絕、INSERT published 拒絕、CHECK 核准欄必填、`published` 不可變、published view、`ai_audit_events.session_id`）→ 先套用 migration 到本地 `comclass_test`（`psql postgres://kaecer@127.0.0.1:5432/comclass_test -v ON_ERROR_STOP=1 -f ...`），跑 `pnpm --filter @comclass/db test` 預期失敗。
  2. 完成 migration SQL（含 trigger function、RLS、view、grants）與 Drizzle schema。
  3. 重跑 DB 測試通過；`pnpm typecheck`。

### Task 3：AI 內容安全、prompt 與 registry 種子

- 檔案：`packages/contracts/src/m8a.ts`（`EVALUATIVE_TERMS`）、`apps/api/src/modules/ai/safety.ts`、`apps/api/src/modules/ai/tutor.ts`（audit 帶 `sessionId`）、`docs/seed/ai-registry.sql`、`apps/api/src/__tests__/m8a-ai-content.test.ts`。
- TDD：
  1. 測試：`postcheckArtifactContent` 拒絕含禁詞／壞 schema、接受合規 JSON；`buildParentDigestSystemPrompt` 含規則關鍵字；`buildTransparencyText` 不含禁詞；`tutorChat` 寫入 `ai_audit_events.session_id`（擴充現有 m6 測試）→ 預期失敗。
  2. 實作 prompt builders、postcheck、transparency text 生成器；更新 `tutorChat` 的 `writeAudit` 傳 `sessionId`；seed 新增 `portfolio_draft`、`parent_digest` 列（`ON CONFLICT DO UPDATE`）。
  3. 測試通過；`pnpm --filter @comclass/api test -- --run src/__tests__/m8a-ai-content.test.ts`。

### Task 4：Worker 事件彙整、草稿生成、queue 與補償

- 檔案：`apps/worker/src/artifacts.ts`（新）、`apps/worker/src/queue.ts`（`ARTIFACTS_QUEUE`、`startArtifactsWorker`）、`apps/worker/src/index.ts`（啟動 worker）、`apps/api/src/modules/sessions/routes.ts`（end 端點 enqueue；不改 response 結構以免破現有測試）、`apps/api/src/server.ts`（建立 artifacts queue 注入）、`apps/worker/src/__tests__/artifacts.test.ts`、`apps/api/src/__tests__/m8a-artifacts.integration.test.ts`（end → enqueue stub 測試）。
- TDD：
  1. 寫 worker 整合測試（建 session/participants/events/quiz/media/makeup/ai_audit、跑 `runArtifactGeneration`、斷言 artifacts 為 draft、guest 0、冪等、耗時 < 180s、`template_fallback`）→ 預期失敗。
  2. 實作彙整純函式＋DB 寫入＋LLM 呼叫（透過 `LlmClient` 注入；worker 需建立 `createLlmClient`？目前 worker 沒有 llm；實作詳見備註：可將 `LlmClient` 介面移入 `packages/contracts` 或 worker 直接使用 fetch 封裝＋ `resolveModel` 查詢；最省事為將 `resolveModel` 查詢以 SQL 複製或 move 至 `packages/db`，但須保持行為一致。**實作前需決定共享位置**，見開放決策第 13 項）。
  3. 實作 queue worker＋reconcile timer（每 30 秒掃描補償；測試以直接呼叫函式驗證，不依賴真實 timer）。
  4. 實作 end 端點 enqueue（deps 增加可選 `artifactsQueue`／`enqueueArtifacts`，測試以 stub）。
  5. 跑 `pnpm --filter @comclass/worker test`、`pnpm --filter @comclass/api test`。

### Task 5：Artifacts API 與雙層硬閘門

- 檔案：`apps/api/src/modules/artifacts/routes.ts`（新）、`apps/api/src/modules/m7-8/flags.ts`（抽出）、`apps/api/src/app.ts`（註冊路由）、`apps/api/src/__tests__/m8a-artifacts.integration.test.ts`。
- 端點：§8.1–8.4 全部（export 端點可先 stub enqueue，Task 6 接 worker）。
- TDD：
  1. 寫整合測試：教師 create/approve/publish/return/edit；學生／家長對 draft／teacher_approved 0 洩漏（404）；published 可見；跨租戶 404；wrong role 403；`PATCH` 已核准改內容重置為 draft；`published` 不可編輯；`module_flags` off → 空／隱藏；匿名學生不出現；`audit_logs` 有紀錄 → 預期失敗。
  2. 實作 `routes.ts`＋`flags.ts`＋`canManageSession` 驗權＋`ai_artifacts_published` 查詢。
  3. 測試全綠；`pnpm --filter @comclass/api test`。

### Task 6：匯出管線（PDF／Markdown／圖片包／教育部摘要）

- 檔案：`apps/worker/src/artifact-exports.ts`（新）、`apps/worker/src/artifacts.ts`（queue `action='export'` 分支）、`apps/api/src/modules/artifacts/routes.ts`（exports 端點）、`apps/worker/src/__tests__/artifact-exports.test.ts`、`apps/api/src/__tests__/m8a-exports.integration.test.ts`。
- 依賴：若採 `fflate`（MIT）需確認 `pnpm check:licenses` 通過；PDF 用現有 `/usr/bin/soffice`（測試環境若無 soffice：renderer 單測＋轉檔函式可注入 stub；worker 容器實測 smoke）。
- TDD：
  1. 寫 renderer 測試（Markdown 章節齊全、PDF HTML 含學生／課程／作品摘要、ZIP manifest、MOE summary schema）→ 預期失敗。
  2. 實作 renderer＋S3 上傳＋export row 狀態流（queued→processing→ready/failed）＋簽名下載 URL。
  3. API 測試：教師對 draft 可匯出；家長／學生對未發布 403/404；對 published 可匯出；跨租戶 404。
  4. 跑 worker／api 測試；`pnpm check:licenses`。

### Task 7：教師審核 UI（`TeacherPortfoliosPage`）與 api-client

- 檔案：`apps/web/src/pages/teacher/TeacherPortfoliosPage.tsx`（新）、`apps/web/src/App.tsx`（lazy route）、`apps/web/src/lib/nav-items.ts`（導覽）、`apps/web/src/lib/api-client.ts`（M8A 方法）、`apps/web/src/__tests__/m8a-teacher-portfolios.test.tsx`、`tests/e2e/m8a-portfolio-review.spec.ts`。
- TDD：
  1. RTL 測試：列表、狀態徽章、核准→發布流程、編輯、退回、隱藏透明度、匯出按鈕 → 預期失敗。
  2. 實作頁面與 api-client；符合 48px/無硬編碼色/繁中。
  3. `pnpm --filter @comclass/web test -- --run src/__tests__/m8a-teacher-portfolios.test.tsx`。

### Task 8：家長手機端 `/parent/reports`

- 檔案：`apps/web/src/pages/parent/ParentReportsPage.tsx`（改寫）、`apps/web/src/__tests__/m8a-parent-reports.test.tsx`、`tests/e2e/m8a-parent-reports.spec.ts`。
- TDD：孩子切換、卡片欄位、隱藏透明度時欄位不出現、無評價詞、`parent_digest` off 時不顯示、390px 無溢位 → 實作 → 測試通過。

### Task 9：學生端 `/student/portfolio`

- 檔案：`apps/web/src/pages/student/StudentPortfolioPage.tsx`（改寫）、`apps/web/src/__tests__/m8a-student-portfolio.test.tsx`。
- TDD：`ModuleGate` off 不渲染；published 才顯示；匯出下載入口；`pnpm --filter @comclass/web test`。

### Task 10：學校治理總覽 `/school/portfolios`

- 檔案：`apps/web/src/pages/school/SchoolPortfoliosPage.tsx`（改寫）、`apps/web/src/__tests__/m8a-school-portfolios.test.tsx`、API `GET /api/v1/admin/portfolios/overview`。
- TDD：狀態統計／待審清單／角色限制；`org_admin` 可讀、teacher 403；測試通過。

### Task 11：模組開關與匿名排除的整合測試收斂

- 檔案：`apps/api/src/__tests__/m8a-artifacts.integration.test.ts`（擴增）、`apps/worker/src/__tests__/artifacts.test.ts`（擴增）。
- 驗證：`portfolio_draft`／`parent_digest` 四種開關組合 × worker 產出 × API 回傳；匿名學生 0 產出；`module_flags` 兩層覆蓋（org ON + course OFF）。

### Task 12：全量 E2E、截圖與視覺／無障礙複核

- Playwright：`/teacher/portfolios`（核准→發布）、`/parent/reports`（僅見已發布、透明度隱藏）、`/student/portfolio`（旗標 off 隱藏）、`/school/portfolios`；五載具 390/680/820/1180/1440 實拍零溢位與 WCAG 2.1 AA（沿用 `tests/e2e/m7.8-r2-classrooms.spec.ts` 的 metrics 掃描方式）。
- 視覺規格／實作後審查依專案模型分工（M4 若 429 依規定如實記錄並以實拍＋對比替代，不假造）。
- 更新 `docs/design/2026-12-15-m8a-visual-review.md`（或對應命名）與 `docs/progress/2026-12-15-m8a-progress.md`。

### Task 13：PR、CI、部署（部署需業主核可）

- 全量 gates＋E2E 綠 → push feat 分支 → 開 PR（DCO 提交）→ CI 3/3 綠 → 回報 t1p 等待業主核可 squash merge。
- 部署：Mac Mini `git pull --ff-only origin main` → 先運行 `docker compose run --rm migrate` 套用 **0030** → `deploy-local.sh` → 三層驗證（不於生產機跑測試套件）。

---

## 12. 驗收閘門與指令

| 閘門 | 判準 | 驗證方式 |
| --- | --- | --- |
| **G1 草稿 ≤ 3 分鐘** | 課堂結束（`sessions.ended_at`）到所有合格學生 `ai_artifacts` 草稿存在 ≤ 180 秒；不依賴 STT | worker 整合測試（`artifacts.test.ts`）＋ staging 實測計時；`STT_BASE_URL` 未設仍成功；原始碼不讀 `video_captions` |
| **G2 未核准 0 洩漏** | `draft` 與 `teacher_approved` 對家長／學生 API 0 列／404；`ai_artifacts_published` view 只含 published | `m8a-artifacts.integration.test.ts`（API＋SQL view）；DB trigger 拒絕 draft→published；`INSERT published` 拒絕 |
| **G3 家長無評價性 AI 標籤** | 家長報告 JSON 與前端文字不含 `EVALUATIVE_TERMS`（`依賴`、`沉迷`、`優秀`、`糟糕`、`排名`…）；教師隱藏透明度時 `transparency` 鍵不存在 | contracts 單測＋API 整合測試＋RTL 測試＋E2E 文字斷言 |
| **G4 跨租戶 0 洩漏** | Org B 無法讀／核准 Org A artifact；`ai_artifacts`／`ai_artifact_exports` RLS FORCE＋查詢測試 0 列 | `m8a-artifacts.integration.test.ts`＋DB 整合測試 |
| **G5 匿名不產生歷程** | guest participant 0 `ai_artifacts`；家長報告不含匿名學生 | worker 整合測試＋API 教師清單測試 |
| **G6 模組開關** | `portfolio_draft`／`parent_digest` 關閉：學生端不顯示、API 空／禁用、worker 不生成 | 整合測試（worker＋api）＋ RTL／ModuleGate 測試 |
| **G7 匯出可用** | PDF／Markdown／圖片包／教育部摘要可產生並下載；家長／學生僅 published 可下載 | worker export 測試＋API 整合測試（含 403／404） |
| **G8 品質閘門** | `pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm check:env-contract`、`pnpm typecheck`、`pnpm lint`、`pnpm test --force`、`pnpm --filter @comclass/web build`（主入口 < 800 KB、單 chunk < 1 MiB）、`pnpm test:e2e` 全綠 | 本機與 CI；不在 Mac Mini 生產機跑測試套件 |
| **G9 視覺與無障礙** | 家長／教師／學校頁 5 載具 390/680/820/1180/1440 零水平溢位；WCAG 2.1 AA 對比 0 違規；熱區 >=48px；淺色日間模式（全站唯一深色仍為線上教室） | Playwright 實拍＋掃描＋ `docs/design/*-visual-review.md` |

**常用指令**

```bash
pnpm check:licenses && pnpm check:zh-hant && pnpm check:env-contract
pnpm typecheck && pnpm lint
pnpm test --force
pnpm --filter @comclass/contracts test
pnpm --filter @comclass/db test
pnpm --filter @comclass/api test
pnpm --filter @comclass/worker test
pnpm --filter @comclass/web test
pnpm --filter @comclass/web build
pnpm test:e2e
```

---

## 13. 已核可決策紀錄（2026-12-15 業主核可＋主控技術裁決）

> 以下 14 項已於 2026-12-15 拍板，施工照此執行；後續若有變更須另行留痕。

1. **教育部摘要匯出包（已核可）**：逐堂報告；`ai_artifacts` unique key `(session_id, student_user_id, artifact_type)` 照計畫；MOE 摘要包採 `v0` 草案欄位（基本資料／課程學習成果／多元表現／反思），輸出 **PDF＋JSON**；schema 預留 `version` 欄供日後依官方欄位定 v1；不建官方送審封存庫。
2. **模組開關（已核可）**：`portfolio_draft` 與 `parent_digest` 維持預設 `false`、兩旗標獨立；任一為 OFF 時 worker **不生成**對應 artifacts、前端不顯示、API 不回傳（「OFF＝不生成＋隱藏」）。
3. **透明度口徑（已核可）**：
   - `aiDialogueCount`＝該堂 `ai_audit_events`（`event_type='ai_tutor_chat'`、`session_id`、`user_id`）**全部事件（含 blocked）**；
   - `guidedCount`＝其中 `decision='allowed'` 的次數；
   - `selfRevisionCount`＝`sum(max(0, 同 blockId 重送次數 − 1))`（由 `session_events` 的 `submit_quiz` 事件計算）；
   - 課前預習不計；舊資料無 `session_id` 不回填。
4. **AI 模型與學段（已核可）**：`portfolio_draft` 與 `parent_digest` 兩個 taskKey 皆使用 **`MiniMax-M3.1-Flash`**、`min_stage='junior'`、`max_stage='high'`、`approval_status='approved'`、`enabled=true`、`cost_tier='medium'`；**國小（elementary）fail closed，僅使用模板降級**；種子寫入 `docs/seed/ai-registry.sql`（照 M6 `ON CONFLICT DO UPDATE` 格式）。
5. **編輯／退回規則（已核可）**：教師編輯 `teacher_approved` 的 `content_json` → **同一交易強制重置為 `draft` 並清空 `approved_by/approved_at/published_by/published_at`**；退回（`return`）的 `note` 選填；`published` 不可變（編輯一律 403／DB trigger 拒絕）。
6. **代表作品與媒體範圍（已核可）**：家長端可看已核准外景照片／作品縮圖；家長可下載已發布匯出包；**班級共用白板匯出列為「課堂共用作品」（不歸屬個人）**。
7. **影片事件範圍（已核可）**：只用 `video_makeup_assignments` 的補課完成度（assigned／watched／completed、watchedSeconds／requiredSeconds）；一般（非補課）播放事件不納入 M8A；影片分鐘不得當能力評分。
8. **學校端治理範圍（已核可）**：M8A 採最小治理切片（狀態統計＋待審清單）；H2 跨學期圖表列後續。
9. **`ai_audit_events.session_id`（已核可）**：舊資料不回填；`tutorChat` 寫入 `sessionId` 為 M8A 硬前置。
10. **匯出檔保留（已核可）**：沿用現有媒體 retention 政策（不另建永久保存）。
11. **ZIP 套件（已核可）**：使用 **`fflate`（MIT）**，必須通過 `pnpm check:licenses`；若白名單不允許則改 Node 內建 store-only ZIP，不新增依賴。
12. **共用模組（已核可）**：將 `resolveModel`／`LlmClient` 抽至 `packages/*` 共用（小幅重構，現有 api 測試必須保持綠）；若重構超出預期（> 5 檔或需改行為）先停下回報 `t1p`，可退回 worker SQL＋fetch 方案。
13. **家長 API 投影（已核可）**：家長 API 採**投影 DTO**，只回報告公開欄位，不外洩 `generation_mode`／`model`／`prompt_version`。
14. **回報地址（已核可）**：施工回報一律至 `t1p`（原 `t1` 為誤植）。

---

## 14. 施工順序與紀律

1. 先由主控審查本計畫＋業主核可 §13 開放決策，再開 feat 分支 `feat/m8a-portfolio`（DCO `git commit -s`）。
2. 施工順序：Task 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13（先後端／worker／契約，後前端；視覺規格與審查依專案模型分工派工；不得以未核准模型或假造審查替代）。
3. 每個 Task 完成後更新 `docs/progress/2026-12-15-m8a-progress.md`，遭遇開放決策未定時先停在最小可逆設計並回報。
4. 不在 Mac Mini 生產機跑測試套件；部署一律等業主核可；部署前必須先套用 migration `0030_m8a_portfolio_artifacts.sql`。
