# ComClass（班聯網）M8.5-A 實作計畫：非同步作業、4 級制評分規準、雙盲互評與平時成績冊

> **狀態**：草案待業主核可（核可前不派工、不寫業務程式碼）
> **原型與設計定稿依據**：[M8.5 UX 互動原型 v3](file:///Users/kaecer/workspace-2/comclass/docs/design/m85-lms-blocks-ux-prototype.html)、[Roadmap M8.5](file:///Users/kaecer/workspace-2/comclass/docs/roadmap.md#L70-L136)
> **對齊原則**：台灣 K12 教學實務（108 課綱探究／跨班／分組／手寫拍照批改）＋ 8 項業主拍板 UX 決策 ＋ ComClass 8 項不可違背紅線

---

## §0 核心設計決策與紅線對齊

### 0.1 已拍板定稿之 UX 與台灣現場語彙規範

1. **切片順序**：**M8.5-A（本計畫）** 先落地「非同步作業與跨班／分組派發 ＋ 4 級制評分規準（含 AI 課綱減負草擬／初評草稿）＋ 雙盲同儕互評 ＋ 平時成績冊與校務 CSV 匯出」；**M8.5-B**（108 課綱自主學習計畫 ＋ 個人錯題本與自我評測）另立計畫於 M8.5-A 上線後展開。
2. **禁止工程味與內部代號外露（全站靜態＋E2E 檢查）**：
   - 前端介面一律使用台灣師生習慣用語，**禁止出現** `Rubric`、`ClamAV`、`M8A`、`M8.5`、`peer_review`、`不可否認回執` 等字眼：
     - 按鈕／標題：教師端統一稱「**評分規準**」（僅提示小字必要時補充說明），學生與家長端統一稱「**評分標準**」。
     - 新增作業 CTA：`＋ 指派新作業`。
     - 上傳安全掃描通過：`檔案已安全上傳 ✓`。
     - 學生繳交證明：`繳交證明（已收件）`（後端留存 SHA-256 雜湊、時間戳與版本號稽核）。
     - 轉入學習歷程按鈕：`加入學習歷程草稿`（連動既有 `portfolio_draft` 旗標）。
     - 退回訂正按鈕：`退回訂正`（保留歷次版本說明放小字）。
3. **原型 v3 已驗證之 4 項實戰邊界修正（全部納入正式實作）**：
   - **指派前可預覽與微調 AI 規準**：選擇「4 級制評分規準」或觸發 `✨ AI 依 108 課綱幫我草擬任務與評分規準` 時，第二層直接展開可編輯的 3 向度×4 級制表格讓老師微調後才派發。
   - **「退回訂正」與「待批改歸零」狀態分離**：批改篩選條固定 5 顆數字膠囊（`全部`｜`待批改`｜`已批改`｜`已退回`｜`缺交`）；退回訂正立即移出「待批改」進入「已退回」；學生訂正重交並完成安全掃描後，該筆才自動回到「待批改」；「待批改」歸零時顯示「🎉 本次作業已全數批改完成」引導統一發布。
   - **成績冊與缺交／分組組員完整展開**：成績冊與校務 CSV 匯出必須以 `course_enrollments`（排除退選，含全班學生）為主表 `LEFT JOIN`，缺交學生標示「未交」，分組作業每位組員各自擁有獨立 `grade_entries` 與 `individual_adjustment` 微調欄位。
   - **手寫照片旋轉與紅圈標記相對座標**：前端標記層必須包在受旋轉與縮放變換影響的圖片紙張容器（`.preview-sheet`）內部，並儲存紙張局部百分比座標 `xPct` / `yPct`（0–100），使旋轉（0/90/180/270°）與縮放後紅圈標記完全不跑位；標記文字標籤可反向旋轉保持水平可讀。

### 0.2 ComClass 8 項不可違背紅線

1. **AGPL-3.0-only ＋ 授權白名單**：`pnpm check:licenses` 必須維持全綠，不引入相衝突授權套件。
2. **禁止硬編碼色碼**：所有新增元件與樣式一律沿用 CSS design tokens（ESLint `comclass/no-hardcoded-color`）。
3. **禁止 linear 緩動**：所有過渡動畫使用 `SPRING_DEFAULT`（ESLint `comclass/no-linear-easing`）。
4. **互動熱區 >= 48px**：所有點擊按鈕／等第卡片／紅圈標記控制項保持 `min-h-12 min-w-12` 或等價 `48px` 熱區。
5. **伺服器端角色投影**：學生端與家長端永遠不得拿到 `ai_pregrade_draft`、`teacherComment`（發布前）與他人身份資訊（雙盲互評）。
6. **PostgreSQL `ENABLE` ＋ `FORCE ROW LEVEL SECURITY`**：所有新增 12 張表皆含 `org_id` 與租戶 RLS 政策，API 透過 `withTenantContext` 存取。
7. **不寫入密鑰**：AI 呼叫沿用 `env.AI_BASE_URL` / `env.AI_API_KEY` / `env.LLM_MODEL`，未設定時優雅降級。
8. **不修改 `ComClass_PRD_v3.md`**；所有 commit 必帶 `git commit -s`（DCO）。

---

## §1 Google Gemini 參考 Schema／契約之核實評估報告

已對照現有程式碼庫（[packages/db/src/schema.ts](file:///Users/kaecer/workspace-2/comclass/packages/db/src/schema.ts)、[packages/db/migrations/0031_m78r3_m82_community.sql](file:///Users/kaecer/workspace-2/comclass/packages/db/migrations/0031_m78r3_m82_community.sql)、[packages/contracts/src/m7-8.ts](file:///Users/kaecer/workspace-2/comclass/packages/contracts/src/m7-8.ts)、[apps/api/src/modules/ai/llm.ts](file:///Users/kaecer/workspace-2/comclass/apps/api/src/modules/ai/llm.ts)、[apps/worker/src/community.ts](file:///Users/kaecer/workspace-2/comclass/apps/worker/src/community.ts)）完成核實。

### 1.1 直接採納的 4 項架構原則

| # | 採納項目 | 理由與價值 |
|---|---|---|
| 1 | `assignments` 與 `assignment_distributions` 拆表 | 台灣老師同時派發多個班級，但各班因課表進度／段考／放假，截止時間（`due_at`）、`allow_late` 與 `grades_published_at` 各自獨立，避免重複建題或互相牽動。 |
| 2 | `rubric_templates` 與 `assignments.rubric_snapshot` 分離 | 教師日後編修範本庫描述或配分時，不污染已派發或已批改之歷史作業紀錄。 |
| 3 | `submissions` 與 `grade_entries` 解耦並強制每位學生一筆 | 缺交生無繳交紀錄但必須出現在成績冊與 CSV；分組作業只交一份檔，但成績需展開至每位組員以支援「套用全組＋個別 ±1 微調」。 |
| 4 | `ai_pregrade_draft` 與 `submission_versions.annotations` 獨立儲存 | AI 初評維持草稿邊界不自動計分曝光；照片標記以 `0–100` 相對百分比＋`rotation_deg` 儲存避免旋轉跑位。 |

### 1.2 針對 ComClass 現有架構必須修正與補強的 8 項關鍵缺口

| # | Gemini 參考稿之缺口或差異 | ComClass 正式實作修正與補強方案 |
|---|---|---|
| 1 | **資料表命名與外鍵不相容**：參考稿寫 `class_id`、`class_enrollments`，且缺少 FK。 | ComClass 現有班級表為 `courses(id)`、修課名單為 `course_enrollments(course_id, user_id, course_role)`（`teacher` / `co_teacher` / `student`），教案為 `lessons(id)`、使用者為 `users(id)`。全部改用 `course_id` 並補齊 FK。 |
| 2 | **缺乏多租戶 `org_id` 與 `FORCE RLS`**：參考稿僅 2 張表帶 `org_id`，無任何 RLS 或 role grant。 | 依 ComClass 紅線 #6 與 `0031` 慣例，**全部 12 張新表**一律帶 `org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`、`ENABLE ROW LEVEL SECURITY`、`FORCE ROW LEVEL SECURITY`、`tenant_isolation_*` policy 及 `GRANT ... TO comclass_app`。 |
| 3 | **檔案直接存公開 `file_url`、缺少掃毒與去 EXIF**：學生手寫拍照含 GPS EXIF，且未掃描可能夾帶惡意檔案。 | `submission_versions` 與作業參考附件統一比照 `community_attachments` 模式：S3 預簽名上傳 → `original_key` → Worker ClamAV 掃描＋JPEG/PNG 去 EXIF → 寫入 `s3_key` 並刪 `original_key`；`scan_status` (`pending`/`scanning`/`ready`/`failed`/`quarantined`/`deleted`) **非 `ready` 前下載一律 404**，且禁止在確定繳交或查看前綁定異常物件。 |
| 4 | **缺乏雙盲同儕互評資料模型與防猜測護欄**：參考稿只留了 `peer_review_enabled` 布林旗標，沒有分配與評量表。 | 新增 `peer_review_assignments` 與 `peer_reviews` 兩張強制 RLS 表；伺服器端投影固定為匿名代號（`作品 #A1`），絕不輸出原作者姓名／ID；班級有效參與繳交人數 `< 5` 時不個別公開分數來源，且教師可標記 `is_excluded` 剔除敷衍評分。 |
| 5 | **缺乏缺交催繳追蹤與防重複轟炸機制**：無法記錄哪幾位學生已被催繳。 | 新增 `assignment_reminders` 表，紀錄每次教師針對缺交名單觸發催繳的 `target_student_ids`、時間與關聯通知，UI 與 API 皆可顯示「已於 MM/DD HH:mm 催繳」並設定冷卻節流（例如同一派發 10 分鐘內不重複重複連發）。 |
| 6 | **「退回訂正 → 重交回流」與「教師發布成績」狀態機未閉環**：參考稿缺 `returned` 重交觸發邏輯，且未保護學生重交時覆蓋教師批改痕跡。 | `submission_versions` 新增版本號與 SHA-256 `content_sha256`；教師按「退回訂正」將 `submissions.status = 'returned'`；學生上傳訂正新版本並掃描 `ready` 後自動插入 `version_no + 1`、`submissions.status` 重置為 `'submitted'`，並將原本 `'draft'` 改為 `'ungraded'`（移出「已退回」、回流「待批改」），舊版批改與紅圈保留於前一版唯讀查閱。 |
| 7 | **契約路徑與 LLM 輸出驗證方式不一致**：參考稿引用 `packages/shared/src/schemas/assignment.ts` 與 Vercel AI SDK `generateObject`。 | ComClass 共享契約包為 `packages/contracts/src/assignments.ts`（經 `@comclass/contracts` re-export）；AI 層採用 `apps/api/src/modules/ai/llm.ts` 的 `createLlmClient`（OpenAI 相容 `/chat/completions`），必須搭配嚴格 JSON 擷取＋Zod `safeParse` 與 `aiAuditEvents` 稽核紀錄，**未設 AI 金鑰或關閉 `ai_tutor` 時優雅停用或回傳明確降級提示**。 |
| 8 | **成績稽核未串接全站 `audit_logs` 且缺學生家長跨端投影契約**：參考稿只有獨立 `grade_audit_logs`。 | 保留 `grade_audit_logs` 供成績冊快速讀取歷次分數修改原因，同時雙寫一筆事件進既有 `audit_logs`（不可竄改合規追蹤）；另明確定義 `ParentAssignmentOverview`（透過既有 `parentStudentLinks` 授權、`status === 'approved'` 才可讀）與 `StudentAssignmentListItem` 投影 DTO。 |

---

## §2 資料庫 Schema 設計（Migration `0032_m85a_lms_assignments.sql`）

檔案位置：`packages/db/migrations/0032_m85a_lms_assignments.sql`（並同步於 `packages/db/src/schema.ts` 與 `packages/db/src/migrations.test`／相關測試對齊）。

### 2.1 共用 RLS 樣板（12 張表強制套用）

每張表均執行：
```sql
ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <table_name> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_<table_name> ON <table_name>
  USING (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid)
  WITH CHECK (org_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid);
```
檔尾統一加上既有角色權限檢查授權：
```sql
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      rubric_templates, assignments, assignment_distributions,
      assignment_groups, assignment_group_members,
      submissions, submission_versions,
      grade_entries, grade_audit_logs,
      peer_review_assignments, peer_reviews, assignment_reminders
    TO comclass_app;
  END IF;
END $$;
```

### 2.2 12 張資料表核心欄位規格

1. **`rubric_templates`**（評分規準範本庫）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations(id) ON DELETE CASCADE`, `owner_id uuid NOT NULL FK users(id)`
   - `title text NOT NULL`, `visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','school','public'))`
   - `criteria jsonb NOT NULL`（Zod 驗證 4 級制向度）
   - `usage_count integer NOT NULL DEFAULT 0`, `created_at`, `updated_at`
   - *額外 RLS 考量*：本表以同 `org_id` 隔離；`public` 範本若跨校瀏覽，參照 `0030` 教案庫設計在後續或同套 policy 加 `visibility = 'public'` 唯讀；M8.5-A 先以同校內 `owner_id = current_user_id OR visibility IN ('school','public')` 檢視控制＋租戶 RLS。
2. **`assignments`**（作業主表＋不可變規準快照）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `teacher_id uuid NOT NULL FK users(id)`, `lesson_id uuid FK lessons(id) ON DELETE SET NULL`
   - `title text NOT NULL`, `unit_name text`, `description text NOT NULL DEFAULT ''`
   - `attachments jsonb NOT NULL DEFAULT '[]'::jsonb`（教師附件：`[{ attachmentId, name, mimeType, s3Key, originalKey, scanStatus, sizeBytes }]`）
   - `competency_tags jsonb NOT NULL DEFAULT '[]'::jsonb`（經教師勾選確認之 108 課綱素養標籤）
   - `submission_mode text NOT NULL DEFAULT 'individual' CHECK (submission_mode IN ('individual','group'))`
   - `grading_mode text NOT NULL DEFAULT 'four_level' CHECK (grading_mode IN ('none','points','four_level'))`
   - `max_score numeric(6,2) NOT NULL DEFAULT 30`
   - `rubric_snapshot jsonb`（派發鎖定之 4 級制規準快照）
   - `show_rubric_to_students boolean NOT NULL DEFAULT true`
   - `peer_review_enabled boolean NOT NULL DEFAULT false`
   - `peer_review_count integer NOT NULL DEFAULT 2 CHECK (peer_review_count BETWEEN 1 AND 5)`（每位學生互評份數）
   - `created_at`, `updated_at`
3. **`assignment_distributions`**（跨班派發表 — 一題多班獨立截止／遲交／發布）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `assignment_id uuid NOT NULL FK assignments(id) ON DELETE CASCADE`, `course_id uuid NOT NULL FK courses(id) ON DELETE CASCADE`
   - `due_at timestamptz NOT NULL`, `allow_late boolean NOT NULL DEFAULT true`
   - `grades_published_at timestamptz`（`NULL` 未發布；有時間戳才對學生／家長曝光成績與評語）
   - `peer_review_due_at timestamptz`（選填：同儕互評截止時間）
   - `created_at`
   - `UNIQUE (assignment_id, course_id)`；索引 `(org_id, course_id, due_at DESC)`。
4. **`assignment_groups`**（分組作業組別快照）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `distribution_id uuid NOT NULL FK assignment_distributions(id) ON DELETE CASCADE`
   - `group_name text NOT NULL`, `created_at`
   - `UNIQUE (distribution_id, group_name)`
5. **`assignment_group_members`**（分組組員快照）
   - `org_id uuid NOT NULL FK organizations`, `group_id uuid NOT NULL FK assignment_groups(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `is_representative boolean NOT NULL DEFAULT false`
   - `PRIMARY KEY (group_id, student_id)`
6. **`submissions`**（作業繳交主表 — 個人／分組互斥）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `distribution_id uuid NOT NULL FK assignment_distributions(id) ON DELETE CASCADE`
   - `student_id uuid FK users(id) ON DELETE CASCADE`, `group_id uuid FK assignment_groups(id) ON DELETE CASCADE`
   - `current_version_no integer NOT NULL DEFAULT 1`
   - `status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','returned'))`
   - `is_late boolean NOT NULL DEFAULT false`, `submitted_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - `CONSTRAINT chk_submission_owner CHECK ((student_id IS NOT NULL AND group_id IS NULL) OR (student_id IS NULL AND group_id IS NOT NULL))`
   - 部分唯一索引：`uq_submissions_individual (distribution_id, student_id) WHERE student_id IS NOT NULL`；`uq_submissions_group (distribution_id, group_id) WHERE group_id IS NOT NULL`。
7. **`submission_versions`**（繳交歷史版本＋掃毒去 EXIF＋手寫旋轉與相對百分比標記）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `submission_id uuid NOT NULL FK submissions(id) ON DELETE CASCADE`
   - `version_no integer NOT NULL`, `uploaded_by uuid NOT NULL FK users(id)`
   - `file_name text NOT NULL`, `mime_type text NOT NULL`, `file_size_bytes bigint NOT NULL`
   - `original_key text`, `s3_key text`, `content_sha256 text`（已驗證檔案雜湊與收件時間戳構成不可否認稽核）
   - `scan_status text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','scanning','ready','failed','quarantined','deleted'))`, `scanned_at timestamptz`
   - `preview_text text`（PDF 文字／選用摘要供 AI 初評）, `student_note text`
   - `rotation_deg integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0,90,180,270))`
   - `annotations jsonb NOT NULL DEFAULT '[]'::jsonb`（`[{ id, xPct, yPct, text }]`，相對於紙張 `0–100%`）
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (submission_id, version_no)`
8. **`grade_entries`**（平時成績冊 — 全班每位學生獨立一筆）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `distribution_id uuid NOT NULL FK assignment_distributions(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `submission_id uuid FK submissions(id) ON DELETE SET NULL`
   - `rubric_selections jsonb NOT NULL DEFAULT '{}'::jsonb`
   - `base_score numeric(6,2)`, `individual_adjustment numeric(6,2) NOT NULL DEFAULT 0`, `final_score numeric(6,2)`
   - `teacher_comment text NOT NULL DEFAULT ''`
   - `ai_pregrade_draft jsonb`（永遠不進入學生／家長 DTO）
   - `grading_status text NOT NULL DEFAULT 'ungraded' CHECK (grading_status IN ('ungraded','draft','published'))`
   - `graded_by uuid FK users(id)`, `graded_at timestamptz`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (distribution_id, student_id)`；索引 `(org_id, distribution_id, grading_status)`。
9. **`grade_audit_logs`**（成績修改稽核日誌 Append-Only）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `grade_entry_id uuid NOT NULL FK grade_entries(id) ON DELETE CASCADE`, `actor_id uuid NOT NULL FK users(id)`
   - `before_score numeric(6,2)`, `after_score numeric(6,2)`, `reason text NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`
10. **`peer_review_assignments`**（雙盲互評配對任務）
    - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `distribution_id uuid NOT NULL FK assignment_distributions(id) ON DELETE CASCADE`
    - `reviewer_student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`, `target_submission_id uuid NOT NULL FK submissions(id) ON DELETE CASCADE`
    - `blind_label text NOT NULL`（例如 `'作品 #A1'`，後端生成，前端永遠不拿作者身份）
    - `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed'))`
    - `assigned_at timestamptz NOT NULL DEFAULT now()`
    - `UNIQUE (reviewer_student_id, target_submission_id)`
11. **`peer_reviews`**（雙盲互評提交紀錄與品質排除）
    - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `peer_review_assignment_id uuid NOT NULL UNIQUE FK peer_review_assignments(id) ON DELETE CASCADE`
    - `rubric_selections jsonb NOT NULL DEFAULT '{}'::jsonb`, `comment text NOT NULL DEFAULT ''`, `submitted_at timestamptz NOT NULL DEFAULT now()`
    - `is_outlier_flagged boolean NOT NULL DEFAULT false`（同儕評分高度敷衍／顯著離群自動標記警示教師）
    - `is_excluded boolean NOT NULL DEFAULT false`, `excluded_reason text`, `excluded_by uuid FK users(id)`
12. **`assignment_reminders`**（缺交名單一鍵催繳紀錄）
    - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `distribution_id uuid NOT NULL FK assignment_distributions(id) ON DELETE CASCADE`
    - `sent_by uuid NOT NULL FK users(id)`, `target_student_ids jsonb NOT NULL`, `message text NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`

---

## §3 `@comclass/contracts` 共享 Zod 契約設計

檔案：`packages/contracts/src/assignments.ts`（並於 `packages/contracts/src/index.ts` re-export）。

### 3.1 核心 Schema 清單

- `RubricLevelKeySchema = z.enum(['excellent', 'proficient', 'basic', 'needs_improvement'])`
- `RubricLevelSchema`：`key`, `label`（預設 `優良`／`精熟`／`基礎`／`待加強`）, `score`（`>= 0`）, `description`（`1..300` 字）
- `RubricCriterionSchema`：`id`, `title`（`1..80` 字）, `levels`（固定 `.length(4)`）
- `RubricSnapshotSchema`：`showScoreToStudents`, `criteria`（`1..8` 個向度）
- `CreateAssignmentInputSchema`：
  - 基本必填：`title`, `courseIds`（`z.array(z.string().uuid()).min(1)` 支援跨班同時指派）, `dueAt`（預設共用截止時間；選填 `perCourseDueAt?: Record<courseId, { dueAt, allowLate }>` 支援各班不同節次微調）, `allowLate`, `description`, `attachments`, `competencyTags`
  - 進階設定：`unitName`, `lessonId?`, `submissionMode`（`individual`/`group`）, `groupsByCourse?`（若選分組，支援沿用課堂分組或指定分組成員快照）, `gradingMode`（`none`/`points`/`four_level`）, `maxScore`, `rubricSnapshot`, `showRubricToStudents`, `peerReviewEnabled`, `peerReviewCount`
- `UploadAssignmentSubmissionInitSchema` & `FinalizeSubmissionVersionSchema`：
  - `distributionId`, `fileName`, `mimeType`（限制 PDF／JPEG／PNG／DOCX／PPTX）, `fileSizeBytes`（上限例如 `25MB`）, `studentNote?`
  - `FinalizeSubmissionVersionSchema`：`versionId`, `contentSha256`（選填檢核）
- `AnnotationPinSchema`：`id`, `xPct`（`0..100`）, `yPct`（`0..100`）, `text`（`1..100` 字）
- `UpdatePreviewMarkupSchema`：`versionId`, `rotationDeg`（`0|90|180|270`）, `annotations`
- `RubricSelectionMapSchema`：`z.record(z.string(), z.object({ levelKey: RubricLevelKeySchema, score: z.number().min(0) }))`
- `AiDraftAssignmentInputSchema` / `AiDraftAssignmentOutputSchema`：教師輸入 `unitName`＋年段／科目＋補充說明，AI 產出 `suggestedTitle`, `suggestedDescription`, `competencyTags`, `rubricSnapshot`（嚴格 4 級制）。
- `AiPregradeDraftSchema`：`suggestedSelections`, `suggestedComment`, `confidenceNote?`, `generatedAt`
- `SaveGradeDraftInputSchema`：`distributionId`, `targetType`（`'student' | 'group'`）, `targetId`, `rubricSelections`, `baseScore`, `teacherComment`, `memberAdjustments?`
- `OverrideScoreWithAuditSchema`：`gradeEntryId`, `newFinalScore`, `reason`（`min(2).max(200)`）
- `SubmitPeerReviewSchema`：`peerReviewAssignmentId`, `rubricSelections`, `comment`（`min(5).max(500)`）
- `CourseGradebookResponseSchema` & `StudentAssignmentDetailSchema` & `ParentAssignmentSummarySchema`：明確定義學生、教師、家長三種投影欄位（學生與家長端型別結構完全不含 `aiPregradeDraft` 與未發布草稿分數）。

### 3.2 `ModuleFlags` 整合對齊

`packages/contracts/src/m7-8.ts` 中的 `MODULE_FLAG_KEYS`（14 鍵）**已內含**：
- `peer_review`（控制是否開放雙盲同儕互評 UI 與分配／提交 API）
- `ai_tutor`（控制 AI 課綱草擬規準與 AI 初評草稿功能）
- `portfolio_draft`（控制「加入學習歷程草稿」按鈕與轉入 API）
- `parent_digest`（控制家長端作業成績與進度摘要顯示）

無須更改 14 鍵旗標名稱；後端均透過 `readEffectiveModuleFlags(tx, orgId, courseId)` 強制檢查（關閉時對應能力回傳 `404` 或優雅停用）。

---

## §4 API、Worker 與關鍵業務邏輯（Backend）

### 4.1 API 模組：`apps/api/src/modules/assignments/`

於 `apps/api/src/app.ts` 註冊 `registerAssignmentRoutes`，所有路由在 `withTenantContext` 內執行：

1. **範本庫與 AI 課綱草擬**
   - `GET /rubric-templates` / `POST /rubric-templates` / `PATCH /rubric-templates/:id` / `DELETE /rubric-templates/:id`
   - `POST /assignments/ai-draft`：需為教師且該課程 `ai_tutor === true`；使用 `resolveModel`＋`createLlmClient` 呼叫 OpenAI 相容端點，以 `AiDraftAssignmentOutputSchema.safeParse` 解析並寫入 `aiAuditEvents`；**若未設定 `AI_BASE_URL`／模型或回應失敗，回傳 `{ mode: 'fallback', message: '目前未啟用 AI 模型，請直接編輯下方標準模板', draft: ...預設可編輯 3 向度草稿 }'**，絕不阻塞教師出題。
2. **作業派發與跨班分組**
   - `POST /assignments`：教師角色驗證對每個 `courseId` 具授課權（`courseEnrollments` 中 `teacher`/`co_teacher` 或 `courses.createdBy`）→ Transaction 寫入 `assignments`（鎖定 `rubricSnapshot`）、批次建 `assignment_distributions`、若 `submissionMode === 'group'` 同步快照建立 `assignment_groups`＋`assignment_group_members`、並為每位在籍學生建立初始 `grade_entries`（`grading_status = 'ungraded'`, `submission_id = NULL`）或於查詢時保證展開。
   - `GET /teacher/assignments?courseId=...`、`GET /teacher/distributions/:distId`：回傳 `filterCounts`（`all`、`pending`、`graded`、`returned`、`missing`）與完整學生／分組批改清單。
3. **安全上傳、掃毒去 EXIF 與預覽（比照 `community_attachments`）**
   - `POST /student/distributions/:distId/submissions/init-upload`：檢查為該班學生（或分組代表／組員）；驗檔名／MIME／大小；簽發 S3 預簽名上傳 URL 至 `original_key`；寫入 `submission_versions(scan_status='pending')` 並回傳 `versionId`＋`uploadUrl`。
   - `POST /student/submission-versions/:versionId/finalize`：確認目前狀態為 `pending`，轉 `scanning` 並推入 BullMQ `assignment-scan`（`apps/worker/src/assignments.ts`）。
   - **Worker 處理（`apps/worker/src/assignments.ts`）**：
     - 開發/無 ClamAV 時依 `CLAMAV_HOST` policy（production `CLAMAV_HOST` 必設，沿用 `apps/worker/src/community.ts` fail-fast 規範）；
     - 掃毒通過後，對 JPEG/PNG 執行去 EXIF（去除 GPS／拍攝裝置標籤），將安全檔案寫回 `s3_key`、計算 `content_sha256`、刪除 `original_key`、更新 `scan_status = 'ready'`；
     - **自動更新繳交主表狀態**：若該 `submission` 原為 `status = 'returned'`（退回訂正重交），在標記 `ready` 的同一 Transaction 內，更新 `submissions.current_version_no = version_no`、`submissions.status = 'submitted'`、`submissions.is_late = (now() > due_at)`，並將該生／該組未發布之 `grade_entries.grading_status` 重置為 `'ungraded'`，使其自然離開「已退回」、回流教師端「待批改」。
   - `GET /submission-versions/:versionId/download`：必須權限驗證（授課教師、同組／本人學生、或經雙盲檢查之合法 `peer_review_assignments` 互評者）且 **`scan_status === 'ready'` 才簽發短效預簽名讀取 URL；`pending`/`scanning`/`failed`/`quarantined` 一律回 `404`**。雙盲互評生下載時透過 `Content-Disposition` 去除真實檔名內含之學號／姓名（改為 `作品_A1.pdf` 等匿名檔名）。
4. **教師批改工作台（AI 初評、手寫標記、退回訂正、統一發布）**
   - `PATCH /teacher/submission-versions/:versionId/markup`：儲存 `rotation_deg` 與 `annotations`（`xPct`/`yPct` 相對百分比座標）。
   - `POST /teacher/distributions/:distId/ai-pregrade`：針對某學生／某組之最新 `ready` 版本（擷取文字／圖片說明＋作業 `rubricSnapshot`）請 AI 產出建議等第與評語草稿，存入 `grade_entries.ai_pregrade_draft`，**絕不寫入 `rubric_selections`／`base_score`／`final_score`／`teacher_comment`**；若 `ai_tutor === false` 回 404，無金鑰回清晰降級提示。
   - `POST /teacher/distributions/:distId/grades/draft`：
     - **分組原子 Transaction**：`targetType === 'group'` 時查出 `assignment_group_members` 全組員，對每名組員 `UPSERT grade_entries`，套用相同 `rubric_selections`、`base_score`、`teacher_comment`，各自保留或更新 `individual_adjustment`，並重算 `final_score = GREATEST(0, base_score + individual_adjustment)`；狀態設為 `'draft'`。
   - `POST /teacher/distributions/:distId/submissions/:submissionId/return`：教師按「退回訂正」（必填簡短訂正說明）→ 設 `submissions.status = 'returned'`、`submissions.updated_at = now()`，立即移出「待批改」進入「已退回」。
   - `POST /teacher/distributions/:distId/remind-missing`：查出目前無 `submissions` 之缺交學生，寫入 `assignment_reminders` 並觸發學生通知／交流群提醒（10 分鐘冷卻防連發）。
   - `POST /teacher/distributions/:distId/publish-grades`：設定 `assignment_distributions.grades_published_at = now()`，將該派發所有 `grading_status = 'draft'` 更新為 `'published'`。
5. **平時成績冊、事後稽核修改與校務 CSV 匯出**
   - `GET /teacher/courses/:courseId/gradebook`：以 `course_enrollments`（角色 `student`）為主表 `LEFT JOIN` 所有該班已派發作業與 `grade_entries`，完整呈現全班學生、分組組員各自最終成績、缺交標記「未交」與班級平均／繳交率。
   - `PATCH /teacher/grade-entries/:id/override`：強制要求 `reason`（`>= 2` 字），在 Transaction 內更新 `final_score`（反推 `individual_adjustment`），寫入 `grade_audit_logs` 並**雙寫至既有 `audit_logs`**（`action: 'assignment.grade_override'`）。
   - `GET /teacher/courses/:courseId/gradebook.csv`：輸出 UTF-8 BOM 相容台灣校務系統 Excel 開啟之 CSV（含學號／姓名／各次作業分數／缺交標記「未交」／總分與平均），支援 Excel 與 LibreOffice Calc 直接開啟無亂碼。
6. **雙盲同儕互評與 `< 5` 人隱私護欄**
   - `POST /teacher/distributions/:distId/peer-reviews/allocate`：檢查 `peer_review === true` 且該派發 `peer_review_enabled === true`。取出所有已 `submitted` 且最新版本 `ready` 之作品；若有效繳交份數 `< 2` 回傳 `400` 說明尚不足配對；若 `< 5` 份可允許練習互評但標記 `anonymousScoreHidden: true`（學生端只收匿名質性建議、不顯示單一分數防反向猜出評分者）。以確定性環狀錯位演算法分派每人 `peerReviewCount` 份，生成 `作品 #A1`, `作品 #A2`... 代號。
   - `GET /student/distributions/:distId/peer-reviews` & `POST /student/peer-reviews/:assignId`：僅回傳 `blind_label` 與匿名預覽端點（嚴禁回傳作者姓名／ID）。
   - `GET /teacher/distributions/:distId/peer-reviews/summary` & `PATCH /teacher/peer-reviews/:id/exclude`：檢測高分敷衍／極端離群標記 `is_outlier_flagged`，供教師一鍵切換 `is_excluded`。
7. **學生端與家長端專用投影＋一鍵轉入學習歷程草稿**
   - `GET /student/assignments`、`GET /student/distributions/:distId`：本人（或本人所屬分組）繳交版本、`繳交證明（已收件）`、允許看規準時顯示「評分標準」；**僅當 `grading_status === 'published'` 才回傳分數與教師評語，永遠不回傳 `ai_pregrade_draft`**。
   - `POST /student/distributions/:distId/export-portfolio`：需 `portfolio_draft === true` 且已有已繳交 `ready` 版本；將作業任務描述、個人作品與教師（已發布）評語彙整寫入既有學習歷程草稿服務。
   - `GET /parent/children/:studentId/assignments`：需 `parent_digest === true` 且經 `parentStudentLinks`（`status = 'approved'`）驗證；僅回傳已發布之作業成績、繳交狀態（已交／遲交／未交／待訂正）與「評分標準」，絕不暴露其他同學、班級排名或教師未發布草稿。

---

## §5 前端實作與模型分工（Frontend）

設計基準完全對齊 [M8.5 UX 互動原型 v3](file:///Users/kaecer/workspace-2/comclass/docs/design/m85-lms-blocks-ux-prototype.html) 與既有 `apps/web` 架構（`nav-items.ts` 4 空間晶片、`SPRING_DEFAULT`、design tokens、`min-h-12` 熱區）：

### 5.1 模型與任務分工（沿用 ComClass 標準多模型編排）

- **視覺設計規格與實作後審查**：派遣 **`minimax-m4`**（依據原型 v3 產出 token 對齊與響應式審查報告；若遇外部 429 額度限制須按慣例重試並如實記載，改以 Playwright 5 載具＋WCAG AA 自動稽核替代）。
- **前端介面實作**：派遣 **`minimax-m3.1`**（實作 React 元件、響應式佈局與 RTL 測試）。
- **後端／DB／Worker／整合與驗收**：由 **`t6` 主控模型（`deepseek-v4.1-flash`）** 實作並跑通全量測試與 Playwright E2E。

### 5.2 前端頁面與元件結構（`apps/web/src/pages/` 與 `apps/web/src/components/assignments/`）

1. **導覽掛載（[nav-items.ts](file:///Users/kaecer/workspace-2/comclass/apps/web/src/lib/nav-items.ts) 與 [App.tsx](file:///Users/kaecer/workspace-2/comclass/apps/web/src/App.tsx)）**：
   - 教師「管理」空間晶片新增 `{ label: '作業與評量', href: '/teacher/assignments' }`。
   - 學生「管理」空間晶片新增 `{ label: '我的作業', href: '/student/assignments' }`。
   - 家長端 `/parent/reports` 整合「孩子作業與評量進度」區塊（受 `parent_digest` 控制）。
2. **教師端 `/teacher/assignments` 四大元件群**：
   - `AssignmentListView`：跨班作業卡片（顯示各班進度、`待批改 N`、`缺交 M`）、點擊 `＋ 指派新作業`。
   - `CreateAssignmentDrawer`：漸進式揭露 2 層表單：
     - **第 1 層（必填）**：作業標題、多班複選（高一甲／乙／丙＋各班可獨立調截止時間與遲交）、截止時間、說明與教師附件（顯示「檔案已安全上傳 ✓」）。
     - **第 2 層（折疊）**：個人 vs. 分組、評分模式（不計分／自訂總分／**4 級制評分規準**）、`✨ AI 依 108 課綱幫我草擬任務與評分規準`、**預覽／微調 3 向度×4 級制表格**、同儕互評開關（隨 `peer_review` 動態顯示）、給學生看評分標準開關。
   - `GradingWorkbench`（「左覽、右評、上篩選」零跳轉工作台）：
     - 頂部 5 顆篩選膠囊：`全部`｜`待批改`｜`已批改`｜`已退回`｜`缺交`；缺交分頁提供「一鍵催繳」按鈕與已催繳紀錄提示。
     - **待批改歸零**：呈現「🎉 本次作業已全數批改完成，可點擊右上角統一發布」導引卡。
     - 左側預覽區（`SubmissionPreviewCanvas`）：支援手寫拍照旋轉（`0/90/180/270°`）、縮放，**紅圈標記 DOM（`.annotation-pin`）置於 `.preview-sheet` 內部**並使用相對百分比座標＋反向旋轉標籤文字；支援 PDF 文字與附件預覽。
     - 右側批改區：橫向精簡 4 級制按鈕點選後下方展開行為描述、分組全組連動提示＋組員 `±` 個別微調輸入、`✨ AI 依規準產出初評草稿`（標註「僅供老師參考，確認後才計分」）、`退回訂正`、`儲存草稿並看下一位`、`統一發布已批改成績`。
   - `CourseGradebookPanel` & `PeerReviewGovernancePanel`：
     - 平時成績冊列出**全班完整學生**（未交生明確標示 `未交`，分組組員各自獨立一列）、點分數彈出「事後修改分數＋必填稽核理由」、一鍵匯出校務 CSV。
     - 互評監控列出敷衍／離群警示並支援教師排除，呈現 `< 5` 人隱私提示。
3. **學生端 `/student/assignments` 與家長檢視**：
   - 學生卡片／詳情：查看作業要求與教師「評分標準」、上傳／重新訂正上傳（掃描中即時輪詢、通過顯示 `檔案已安全上傳 ✓` 與 `繳交證明（已收件）`）、進行雙盲同儕互評（僅見 `作品 #A1`，無作者個資）、已發布後檢視等第／分數與教師紅圈／評語、一鍵 `加入學習歷程草稿`（受 `portfolio_draft` 控制）。
   - **平板／手機自適應**：`1180×820`（iPad 雙欄左覽右評）與 `390×844`（手機上下堆疊、固定 48px+ 底部或單欄抽屜，零水平溢位）。

---

## §6 TDD 實作步驟清單（Tasks 1–10）

| Task | 模組 | 內容與前置 TDD 測試重點 |
|---|---|---|
| **Task 1** | `@comclass/db` | 撰寫 `0032_m85a_lms_assignments.sql`（12 張表、全數 `org_id` + `ENABLE/FORCE RLS` + `comclass_app` GRANT + 部分唯一索引）；更新 `packages/db/src/schema.ts`；新增 DB RLS 隔離與 `submissions` 互斥／部分唯一索引整合測試（>= 4 cases）。 |
| **Task 2** | `@comclass/contracts` | 新增 `packages/contracts/src/assignments.ts` 並匯出；補齊 Zod 單元測試（4 級制驗證、跨班 `courseIds >= 1`、相對座標 `0..100`、事後改分必填理由 `>= 2` 字、分組微調欄位）。 |
| **Task 3** | `@comclass/worker` | 新增 `apps/worker/src/assignments.ts`（對齊 `community.ts` ClamAV 掃描＋圖片去 EXIF＋掃後刪 `original_key`＋`content_sha256` 計算＋退回訂正重交自動重開 `submitted` 狀態與回流待批改）；補齊 Worker 單元測試（clean/infected/NoSuchKey/exif/reopen returned）。 |
| **Task 4** | `@comclass/api`（核心派發與上傳） | `rubric_templates` CRUD、跨班＋分組快照 `POST /assignments`、教師作業清單與 5 態統計、學生 `init-upload`/`finalize`/`download`（非 `ready` 一律 404）；補 API 整合測試。 |
| **Task 5** | `@comclass/api`（批改、發布、成績冊、催繳） | 手寫標記儲存、`POST /grades/draft`（分組原子寫入＋個別微調）、`return` 退回訂正、`remind-missing` 催繳與節流、`publish-grades` 統一發布、全班 `LEFT JOIN` 成績冊與 UTF-8 BOM CSV 匯出、`override` 雙寫 `grade_audit_logs` + `audit_logs`；補 API 整合測試。 |
| **Task 6** | `@comclass/api`（AI 與雙盲互評、學生／家長投影） | `ai-draft` 與 `ai-pregrade`（無金鑰優雅降級、未確認不寫入正式分數、`ai_tutor` 旗標閘門）、雙盲互評配對＋提交＋離群排除＋`<5` 人遮蔽、學生轉入歷程草稿、家長透過 `parentStudentLinks` 授權查詢；補隱私與邊界整合測試（含發布前學生／家長 0 曝光斷言）。 |
| **Task 7** | `@comclass/web` 視覺規格 (`minimax-m4`) | 派遣 `minimax-m4` 依據原型 v3 與 ComClass design tokens 產出前端規格備忘（4 級制按鈕配色 token 對齊、旋轉標記與平板雙欄斷點規範）。 |
| **Task 8** | `@comclass/web` 前端實作 (`minimax-m3.1`) | 實作教師端作業派發（漸進式 2 層＋AI 草擬預覽微調）、批改工作台（5 態篩選＋歸零引導卡＋`.preview-sheet` 旋轉相對紅圈＋分組全組／微調＋AI 初評參考框）、全班完整成績冊＋CSV 匯出、雙盲互評監控；實作學生端／家長端元件與 `nav-items.ts`／`App.tsx` 路由掛載；撰寫 RTL 測試（>= 15 cases）。 |
| **Task 9** | `@comclass/web` 審查與多載具 E2E | 派遣 `minimax-m4` 進行實作後視覺審查（若 429 則重試後如實記錄並走自動檢核替補）；撰寫 Playwright E2E 涵蓋：跨班分組派發→退回重交回流→旋轉貼紅圈不跑位→全班成績冊含未交生與分數稽核→雙盲互評無作者姓名→學生發布前後隱私斷言；截圖驗證 `1180×820` 與 `390×844` 零水平溢位與零禁用工程字眼。 |
| **Task 10** | 全量閘門與 PR 交付 | 跑通全量本地檢查＋GitHub CI 三項全綠＋DCO `git commit -s` 開 PR 呈報業主覆核合併部署。 |

---

## §7 驗收閘門（Acceptance Gates）

1. **全量本地檢查全綠**：
   - `pnpm check:licenses`
   - 既有繁體中文與工程用語檢查（含確認前端無 `Rubric`、`ClamAV`、`M8A`、`M8.5`、`不可否認` 外露）
   - `pnpm env:contract` / `pnpm typecheck` / `pnpm lint`
   - `pnpm test --force`（db／contracts／worker／api／web RTL 全數通過，無 skipped）
   - `pnpm --filter @comclass/web build`
2. **Playwright E2E ＋ 多載具視覺稽核**：
   - iPad（`1180×820`）、手機（`390×844`）、桌機（`1440×900`）水平溢位 `scrollWidth <= innerWidth`；WCAG AA 對比 0 違規。
   - 旋轉圖片（`90°`/`180°`）前後 `.annotation-pin` 必位於 `.preview-sheet` DOM 內且百分比座標保持固定位置。
3. **關鍵安全／隱私不變量測試全過**：
   - `grades_published_at IS NULL` 或 `grading_status !== 'published'` 時，學生端與家長端回傳分數與評語必為 `null`；`ai_pregrade_draft` 永遠不出現在學生與家長端回應中。
   - `scan_status !== 'ready'` 時所有附件與繳交版本下載必回 `404`。
   - 雙盲互評回傳給互評學生的 JSON 與 DOM 不得包含原作者 `studentId` 或 `name`。
   - 未經授權之家長（無 `approved` `parentStudentLinks`）查詢回 `403`/`404`。
   - `peer_review=false` 或 `ai_tutor=false` 時對應功能安全停用／404；未設 AI 金鑰時全作業系統仍 100% 正常運作。
