# ComClass（班聯網）M8.5-B 實作計畫：108 課綱自主學習計畫追蹤、個人錯題本與學習自我評測

> **狀態**：草案待業主核可（核可前不派工、不寫業務程式碼）
> **原型與設計定稿依據**：[M8.5-B 互動原型](file:///Users/kaecer/workspace-2/comclass/docs/design/m85b-learning-blocks-ux-prototype.html)、[Roadmap M8.5](file:///Users/kaecer/workspace-2/comclass/docs/roadmap.md#L129-L136)
> **前置已完成基礎**：M8.5-A（非同步作業與 4 級制評分規準）已於 `main` `cbf941a` 部署上線

---

## §0 台灣 K12 教學現場痛點調研與 10 項設計決策

### 0.1 現場痛點調研摘要

1. **高中 18 小時自主學習的現場困境**：
   - **學生端**：選題茫然（「不知道要學什麼」或被迫只寫考多益）、缺乏期中微調出口、平時忘記記錄而在學期末臨時趕表單；且學校學習歷程平台要求將計畫書＋週誌＋成果＋反思彙整為單一 PDF（多數學校限制 `4 MB` 上傳上限）。
   - **教師端**：一兩位指導老師同時帶一整班 30–35 位做完全不同領域（程式、日語、科學、田野）的學生，無力指導全部專業細節，卻被迫把大量時間耗在「追催繳表格」，導致防弊大於興利。
2. **國高中生錯題本與自我評測的真實障礙**：
   - **為什麼不用市面上錯題 App**：拍照後手動裁切、去陰影與打字輸入數理公式/幾何圖太耗時；手機載體在班上被集中保管、回家開手機又易分心；固定「3/7/30 天間隔複習」演算法無法配合台灣「下週段考／模考固定範圍」急迫性；先看詳解會讓學生誤以為看懂了（「幻覺式學習」），大考卻還是寫不出來。
   - **紙筆手感需求**：台灣會考／學測／分科測驗終究為紙筆考試，學生急需按「下週段考範圍」一鍵篩選並印出**題解分離的紙本複習卷**。

### 0.2 已定案之 10 項設計決策（自主學習 5 項＋錯題自測 5 項）

1. **3 分鐘起步範本＋AI 拆解 18 週**：內建「程式實作／語言自學／自然探究／人文田野」4 類台灣高中起步範本，並可呼叫 AI 將點子拆為 4 階段進度草稿供微調（無金鑰時降級為可編輯標準階段模板）。
2. **30 秒每週微紀錄（隨手記不補寫）**：只填週次、時數、狀態（`進行順利`｜`卡關求助`｜`微調方向`）、一句話成果與手機拍照直傳，送出即時累計時數（目標 18 小時進度條）。
3. **期中調整合法留痕**：支援「申請調整計畫」並保留歷次調整前後對照與調整理由，把「修正方向」轉化為多元表現的反思素材。
4. **教師指導雷達＋一鍵快速點撥片語**：篩選膠囊為`全部`｜`待審核計畫書`｜`卡關／兩週未紀錄`｜`進行順利`，提供 4 顆一鍵點撥片語，讓老師不用當催繳機器就能精準協助卡關學生。
5. **108 課綱多元表現單檔 PDF 匯出（含 4 MB 規範檢核）**：由 Worker 產出彙整計畫書、期中微調、週誌照片與反思的成果 PDF，預先檢核檔案大小是否符合 4 MB 上限，並支援可選同步寫入 `aiArtifacts`（有對應 `sessionId` 時）或下載上傳學校學習歷程平台。
6. **10 秒拍題收錄（零強制手打公式）**：只選科目／單元、點 1–2 顆錯因晶片（`觀念模糊`｜`計算粗心`｜`題意誤解`｜`公式忘記`｜`時間不夠`）、上傳考卷題目照片並支援 90° 旋轉。
7. **段考自主範圍優先（演算法退居輔助）**：學生可直接依科目／單元／錯因篩選下週段考範圍一鍵抽考，「今日建議回顧」僅作輕量次要膠囊顯示。
8. **抗幻覺式學習（預設遮蔽詳解＋逐步引導助教）**：複習錯題時預設隱藏解法，須點擊「我已自己重算，核對解法」才展開；右側提供「逐步提示助教（3 階蘇格拉底引導，0 洩答）」與同概念「換數字練一題」變式練習。
9. **紙本 A4 題解分離複習卷匯出**：Worker 將篩選範圍內錯題生成「第 1 區練習題目＋第 2 區附錄詳解」PDF，貼合紙筆大考習慣。
10. **三層隱私與零工程味用語紅線**：
    - 單題錯題本與個人自測成績絕對不計入正式成績、不暴露給家長與老師；教師僅見參與人數 `>= 5` 人之班級匿名概念熱點；家長僅見 `approved` 綁定下之正向摘要（累計時數、本週有無紀錄與本週自主複習題數）。
    - 前端嚴禁出現 `self_directed_plan`、`self_assessment_errorlog`、`ClamAV`、`EXIF`、`RLS`、`Socratic`、`Spaced Repetition`、`M8.5`、`M8A`、`Rubric`、`RAG`、`SHA-256`、`不可否認`、`peer_review` 等工程字眼；圖示一律使用 `lucide-react`＋`AppIcon`；遵守 ComClass 8 項不可違背紅線（AGPL-3.0、禁止硬編碼色碼、禁止 linear 緩動、熱區 `>= 48px`、伺服器端投影、PostgreSQL `FORCE RLS`、不寫密鑰、DCO）。

---

## §1 資料庫 Schema 設計（Migration `0033_m85b_learning_blocks.sql`）

檔案：`packages/db/migrations/0033_m85b_learning_blocks.sql`（並同步於 `packages/db/src/schema.ts`）。

### 1.1 共用安全樣板

全部 **10 張新表**一律帶 `org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`、`ENABLE ROW LEVEL SECURITY`、`FORCE ROW LEVEL SECURITY`、`tenant_isolation_*` 政策與 `GRANT SELECT, INSERT, UPDATE, DELETE ON ... TO comclass_app`。

### 1.2 10 張資料表設計

1. **`self_directed_plans`**（108 課綱自主學習計畫主表）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`, `course_id uuid FK courses(id) ON DELETE SET NULL`, `advisor_teacher_id uuid FK users(id) ON DELETE SET NULL`
   - `academic_term text NOT NULL`, `category text NOT NULL CHECK (category IN ('coding','language','science','humanities','other'))`
   - `title text NOT NULL`, `motivation text NOT NULL DEFAULT ''`, `target_hours numeric(5,1) NOT NULL DEFAULT 18.0`
   - `milestones jsonb NOT NULL DEFAULT '[]'::jsonb`（4 階段期程規劃）
   - `status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','active','completed','archived'))`
   - `approved_at timestamptz`, `approved_by uuid FK users(id)`, `created_at`, `updated_at`
2. **`self_directed_plan_revisions`**（期中調整留痕與指導教師點撥紀錄）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `plan_id uuid NOT NULL FK self_directed_plans(id) ON DELETE CASCADE`
   - `actor_id uuid NOT NULL FK users(id)`, `revision_type text NOT NULL CHECK (revision_type IN ('student_revision','teacher_feedback','approval'))`
   - `reason text NOT NULL`, `snapshot_before jsonb`, `snapshot_after jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`
3. **`self_directed_logs`**（每週 30 秒微紀錄＋實作照片安全掃描欄位）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `plan_id uuid NOT NULL FK self_directed_plans(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `week_no integer NOT NULL CHECK (week_no BETWEEN 1 AND 36)`, `hours_spent numeric(4,1) NOT NULL CHECK (hours_spent > 0 AND hours_spent <= 12)`
   - `mood_status text NOT NULL DEFAULT 'smooth' CHECK (mood_status IN ('smooth','stuck','adjust'))`
   - `summary text NOT NULL`, `original_key text`, `s3_key text`, `mime_type text`, `file_size_bytes bigint`, `content_sha256 text`
   - `scan_status text NOT NULL DEFAULT 'none' CHECK (scan_status IN ('none','pending','scanning','ready','failed','quarantined','deleted'))`, `exif_stripped boolean NOT NULL DEFAULT false`, `scanned_at timestamptz`
   - `teacher_acknowledged_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`
4. **`self_directed_exports`**（多元表現成果 PDF 匯出紀錄，含 4MB 檢查）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `plan_id uuid NOT NULL FK self_directed_plans(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `reflection text NOT NULL DEFAULT ''`, `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','ready','failed'))`
   - `s3_key text`, `file_size_bytes bigint`, `within_4mb_limit boolean`, `error_message text`, `created_at`, `completed_at`
5. **`error_notebook_entries`**（個人錯題本主表 — 照片安全掃描＋旋轉＋錯因晶片）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`, `course_id uuid FK courses(id) ON DELETE SET NULL`
   - `source_type text NOT NULL DEFAULT 'photo' CHECK (source_type IN ('photo','self_assessment'))`, `source_question_id uuid`
   - `subject text NOT NULL`, `unit_name text NOT NULL`, `title text NOT NULL`, `question_text text NOT NULL DEFAULT ''`
   - `causes jsonb NOT NULL DEFAULT '[]'::jsonb`（例如 `["觀念模糊","計算粗心"]`）
   - `solution_note text NOT NULL DEFAULT ''`, `mastered_count integer NOT NULL DEFAULT 0`, `last_reviewed_at timestamptz`, `next_review_at timestamptz`
   - `original_key text`, `s3_key text`, `mime_type text`, `file_size_bytes bigint`, `content_sha256 text`
   - `scan_status text NOT NULL DEFAULT 'none' CHECK (scan_status IN ('none','pending','scanning','ready','failed','quarantined','deleted'))`, `exif_stripped boolean NOT NULL DEFAULT false`, `scanned_at timestamptz`
   - `rotation_deg integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0,90,180,270))`, `created_at`, `updated_at`
   - 索引：`(org_id, student_id, subject, unit_name)` 與 `(org_id, student_id, next_review_at)`
6. **`error_review_logs`**（錯題複習重算紀錄 — 紀錄「自己重算寫對」與變式練習歷史）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `entry_id uuid NOT NULL FK error_notebook_entries(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `outcome text NOT NULL CHECK (outcome IN ('mastered','needs_practice'))`, `created_at timestamptz NOT NULL DEFAULT now()`
7. **`self_assessments`**（教師/單元自我評測練習題組，明確註記不計入正式成績）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `course_id uuid NOT NULL FK courses(id) ON DELETE CASCADE`, `created_by uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `subject text NOT NULL`, `unit_name text NOT NULL`, `title text NOT NULL`, `phase text NOT NULL DEFAULT 'post' CHECK (phase IN ('pre','post','practice'))`, `is_published boolean NOT NULL DEFAULT true`, `created_at`
8. **`self_assessment_questions`**（自我評測題庫，含核心概念標籤供匿名熱點集計）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `assessment_id uuid NOT NULL FK self_assessments(id) ON DELETE CASCADE`
   - `order_index integer NOT NULL`, `concept_tag text NOT NULL`, `stem text NOT NULL`, `options jsonb NOT NULL`, `correct_index integer NOT NULL`, `explanation text NOT NULL DEFAULT ''`
9. **`self_assessment_attempts`**（學生個人自測作答紀錄 — 絕不外洩給家長或班排）
   - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `assessment_id uuid NOT NULL FK self_assessments(id) ON DELETE CASCADE`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
   - `answers jsonb NOT NULL`, `correct_count integer NOT NULL`, `total_count integer NOT NULL`, `wrong_question_ids jsonb NOT NULL DEFAULT '[]'::jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`
   - 索引：`(org_id, assessment_id, student_id, created_at DESC)`
10. **`error_notebook_print_exports`**（紙本段考複習卷題解分離 PDF 匯出紀錄）
    - `id uuid PK`, `org_id uuid NOT NULL FK organizations`, `student_id uuid NOT NULL FK users(id) ON DELETE CASCADE`
    - `subject text`, `unit_name text`, `entry_ids jsonb NOT NULL`, `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','ready','failed'))`, `s3_key text`, `file_size_bytes bigint`, `created_at`, `completed_at`

---

## §2 `@comclass/contracts` 共享契約與 `ModuleFlags` 對齊

檔案：`packages/contracts/src/learning-blocks.ts`（並於 `packages/contracts/src/index.ts` re-export）。

- **沿用既有 14 鍵旗標**（無須新增或變更 [packages/contracts/src/m7-8.ts](file:///Users/kaecer/workspace-2/comclass/packages/contracts/src/m7-8.ts#L5-L20)）：
  - `self_directed_plan`：控制自主學習計畫、教師指導雷達與多元表現 PDF 匯出；
  - `self_assessment_errorlog`：控制個人錯題本、單元自我評測與紙本複習卷匯出；
  - `ai_tutor`：控制「AI 拆解 18 週進度」與錯題「逐步提示助教／變式題生成」；
  - `portfolio_draft`：控制自主學習成果一鍵轉入學習歷程草稿（僅於學生具有關聯課堂 `sessionId` 時可同步寫入 `aiArtifacts`，無課堂時以原生多元表現 PDF 下載為主）；
  - `parent_digest`：控制家長端正向自主學習與錯題複習摘要顯示。
- **核心 Schema**：`CreateSelfDirectedPlanSchema`、`CreatePlanRevisionSchema`、`CreateWeeklyLogSchema`、`AiSplitPlanInputSchema`/`OutputSchema`、`TeacherGuidanceInputSchema`、`CreateErrorEntrySchema`、`ReviewErrorOutcomeSchema`、`SocraticErrorHintInputSchema`/`OutputSchema`（禁止回傳最終數值答案）、`CreateSelfAssessmentSchema`、`SubmitSelfAssessmentAttemptSchema`、`TeacherCourseConceptStatsSchema`、`ParentLearningBlocksDigestSchema`。

---

## §3 API、Worker 與安全不變量設計（記取 M8.5-A 經驗教訓）

### 3.1 API 模組：`apps/api/src/modules/learning-blocks/`（掛載於 `apps/api/src/app.ts`）

1. **上傳安全強制驗證（預防 M8.5-A P0-1 重演）**：
   - `POST /student/self-directed/logs/init-upload` 與 `POST /student/error-notebook/init-upload`：驗檔名、MIME（`image/jpeg`, `image/png`, `application/pdf`）、大小 `<= 25MB`，簽發寫入 `quarantine/learning-blocks/${orgId}/${scope}/${itemId}`。
   - **建立紀錄或綁定時**：伺服器端強制檢查 `mediaUploadId` 為 UUID，且比對 `originalKey === expectedKey`，不符立即 `400`；寫入 DB 時伺服器強制覆寫 `scanStatus: 'pending'`, `s3Key: null`, `contentSha256: null`, `exifStripped: false`, `scannedAt: null`。
   - **下載端點**：所有實作照片與匯出 PDF 下載一律檢查所有權（自主學習僅本人／指導老師；錯題本與個人紙本僅本人）且 **`scan_status === 'ready'` / `status === 'ready'`，否則一律 `404`**。
2. **自主學習計畫端點**：
   - 學生：`GET/POST /student/self-directed/plans`、`POST /student/self-directed/plans/:id/ai-split`（`ai_tutor` 關閉回 404，無金鑰降級預設 4 階段）、`POST /student/self-directed/plans/:id/submit`、`POST /student/self-directed/plans/:id/revisions`（存 `snapshot_before`/`snapshot_after`）、`POST /student/self-directed/plans/:id/logs`（送出並推 Worker 掃描照片）、`POST /student/self-directed/plans/:id/export-pdf`、`GET /student/self-directed/exports/:exportId/download`。
   - 教師：`GET /teacher/self-directed/plans`（含狀態統計 `needs_approval`／`stuck`［含卡關或超過 14 天未寫週誌］／`smooth`）、`POST /teacher/self-directed/plans/:id/approve`、`POST /teacher/self-directed/plans/:id/feedback`。
3. **個人錯題本與逐步提示助教**：
   - 學生：`GET/POST/PATCH/DELETE /student/error-notebook`（支援 `subject`、`unitName`、`cause`、`dueOnly`、`rotationDeg`）、`POST /student/error-notebook/:id/review`（累計 `mastered_count` 並推算 `next_review_at`）、`POST /student/error-notebook/:id/hint`（**直接復用 `precheckUserMessage` 與 `postcheckTutorReply` 安全閘門＋`aiAuditEvents`**，確保 0 洩答；無金鑰優雅降級為固定 3 階自檢問句）與 `POST /student/error-notebook/:id/variant`、`POST /student/error-notebook/print-export`、`GET /student/error-notebook/print-exports/:exportId/download`。
4. **單元自我評測＋匿名熱點＋家長正向摘要**：
   - 教師：`POST /teacher/courses/:courseId/self-assessments`、`GET /teacher/courses/:courseId/self-assessments/:id/concept-stats`（僅回傳該題組之匿名概念錯誤率與錯因統計；**作答總人數 `< 5` 人時回傳 `{ privacyThresholdMet: false, stats: [] }`**，嚴禁回傳學生姓名或 ID）。
   - 學生：`GET /student/self-assessments`、`POST /student/self-assessments/:id/attempts`（不進正式成績冊）、`POST /student/self-assessments/:id/import-errors`（將答錯題一鍵轉入個人錯題本）。
   - 家長：`GET /parent/children/:studentId/learning-blocks`（需 `approved` `parentStudentLinks` 與 `parent_digest === true`；只回傳 `selfDirectedHours`, `targetHours`, `loggedThisWeek`, `weeklyReviewedErrors`, `weeklyMasteredErrors`，絕對不回傳單題錯題與分數排名）。

### 3.2 Worker 管線：`apps/worker/src/learning-blocks.ts`

- 於 `apps/worker/src/queue.ts` 註冊 `LEARNING_BLOCKS_QUEUE = 'comclass-learning-blocks'`（production 無 `CLAMAV_HOST` fail-fast）。
- 照片處理任務：使用 `.for('update')` 鎖列，跑 ClamAV 掃毒＋圖片去 EXIF＋SHA-256 計算＋寫 `s3_key`＋刪除 `original_key`。
- PDF 產生任務：
  1. `self_directed_pdf`：以純 JS/PDF 生成器產出多元表現報告 PDF（含計畫書、期中微調、週誌摘要與反思），寫入 S3 後填 `file_size_bytes` 與 `within_4mb_limit = (fileSizeBytes <= 4 * 1024 * 1024)`；
  2. `error_print_pdf`：產出題目區與附錄解答區分頁的紙本複習卷 PDF。

---

## §4 前端實作結構與模型分工

- **路由與導覽（[nav-items.ts](file:///Users/kaecer/workspace-2/comclass/apps/web/src/lib/nav-items.ts)＋`App.tsx`）**：
  - 學生「我的學習」空間晶片新增：`/student/self-directed`（「自主學習」，受 `ModuleFlags.selfDirectedPlan` 過濾）、`/student/error-notebook`（「錯題本與自測」，受 `ModuleFlags.selfAssessmentErrorlog` 過濾）。
  - 教師「班級管理」空間晶片新增：`/teacher/self-directed`（「自主學習指導」，受 `ModuleFlags.selfDirectedPlan` 過濾）；既有的 `/teacher/courses` 或課堂單元詳情掛載「概念自我評測與匿名熱點」。
  - 家長 `/parent/reports` 整合正向自主進度摘要卡片（受 `parentDigest` 控制）。
- **模型分工（M8.5-A 驗證有效模式）**：
  - `minimax-m4`：依據本計畫與 [M8.5-B 互動原型](file:///Users/kaecer/workspace-2/comclass/docs/design/m85b-learning-blocks-ux-prototype.html) 撰寫視覺設計規格＋實作後審查（若遇 429 則重試後如實記錄並以 Playwright 多載具＋AA 自動檢核替代）。
  - `minimax-m3.1`：前端 React 元件與 RTL 單元測試實作。
  - `t6` 主控模型：DB migration `0033`、`@comclass/contracts/src/learning-blocks.ts`、Worker `comclass-learning-blocks`、API 路由＋整合測試、E2E 與總整合修正。

---

## §5 TDD 實作任務清單（Tasks 1–10）與驗收閘門

| Task | 模組 | 實作與前置測試重點 |
|---|---|---|
| **Task 1** | `@comclass/db` | `0033_m85b_learning_blocks.sql`（10 表 `org_id` + `ENABLE/FORCE RLS` + `comclass_app` 授權）＋ `schema.ts` ＋ DB RLS 隔離整合測試。 |
| **Task 2** | `@comclass/contracts` | `packages/contracts/src/learning-blocks.ts` 與 Zod 單元測試（週誌時數/狀態、計畫調整對照、錯題旋轉角度、自測作答格式）。 |
| **Task 3** | `@comclass/worker` | `apps/worker/src/learning-blocks.ts`（ClamAV＋去 EXIF＋`FOR UPDATE`、多元表現 PDF 4MB 檢核、題解分離複習卷 PDF）＋ Worker 測試。 |
| **Task 4** | `@comclass/api`（自主學習） | 計畫 CRUD＋AI 拆解 18 週（降級 fallback）＋期中調整＋每週微紀錄上傳安全（嚴驗 `originalKey`＋掃前 404）＋教師指導雷達與卡關判斷（14 天無紀錄）＋整合測試。 |
| **Task 5** | `@comclass/api`（錯題本＋助教） | 錯題 CRUD＋旋轉＋復習累計＋蘇格拉底 3 階提示（復用 `safety.ts`、0 洩答、`aiAuditEvents`）＋紙本 PDF 匯出＋整合測試。 |
| **Task 6** | `@comclass/api`（自測＋隱私投影） | 自我評測、答錯一鍵轉錯題、教師匿名概念熱點（`< 5` 人遮蔽）、家長端正向進度摘要（`approved`＋`parent_digest`、單題錯題 0 洩漏）＋整合測試。 |
| **Task 7** | `@comclass/web` 規格 (`minimax-m4`) | 依 [M8.5-B 原型](file:///Users/kaecer/workspace-2/comclass/docs/design/m85b-learning-blocks-ux-prototype.html) 與 `tokens.css` 產出視覺設計規格文件。 |
| **Task 8** | `@comclass/web` 前端 (`minimax-m3.1`) | 學生端 `/student/self-directed`、`/student/error-notebook`、教師端 `/teacher/self-directed`＋自我評測建立與匿名統計、家長 `/parent/reports` 正向摘要、導覽掛載與 RTL 測試（>= 24 cases）。 |
| **Task 9** | `@comclass/web` 審查＋E2E | `minimax-m4` 實作後視覺審查；Playwright E2E 涵蓋全閉環流程＋三載具（`1180×820`、`390×844`、`1440×900`）零溢位、WCAG AA 0 違規、`>= 48px` 熱區、禁用工程字眼 0、蘇格拉底 0 洩答、`< 5` 人隱私門檻與掃前 404 斷言。 |
| **Task 10** | 全量閘門與 PR 交付 | 跑通全量本地閘門（`check:licenses`、`zh-hant`、`check:env-contract`、`typecheck`、`lint`、`test --force`、`web build`）與 GitHub CI 3/3 全綠＋DCO 開 PR 待核可合併部署。 |

### 驗收閘門硬指標
- 本地與 CI 3/3 全綠（含無 skipped 測試、無簡體字、無工程用字外露、無硬編碼色碼與 linear 緩動）。
- 關鍵安全不變量：`originalKey` 偽造回 `400`；掃描完成前下載回 `404`；自我評測 `< 5` 人不公開班級概念統計；家長端與教師端回應永不含學生單題錯題明細或官方分數；AI 逐步提示通過 `safety.ts` 0 洩答檢核；自主學習 PDF 匯出確實檢核 `<= 4 MB`。
