# M6–M10 擴充實作計畫：LMS 深度、影音教學、公開學習平台

日期：2026-12-10｜狀態：待 kimi-coding/k3.1-pro 審查｜依據：`docs/review/2026-12-10-lms-video-platform-gap-audit.md`

## 0. 範圍與原則

- 保留原有 M6（AI 助教）、M8（歷程家長）、M10（壓測試點）；**擴充 M7**、新增 **M7.5**、把 **M9 拆成 M9A（LMS 連接器）與 M9B（公開學習平台）**。
- 不改 `ComClass_PRD_v3.md`；以 Roadmap 增補與 ADR 記錄。
- 軟體維持 AGPL-3.0-only；**內容授權與軟體授權分離**：CC 內容依 CC 條款，商業內容另立條款。
- 公開平台與校內系統**資料與身分分離**；校內 FORCE RLS 不動，公開資料走獨立可見性模型。
- 兒少優先：錄影需同意與告知、預設最短保留、公開平台不得精準廣告、未成年交易需監護人。

## 1. 目標架構

### 1.1 服務與應用
- `apps/api`：新增 `modules/video`、`modules/attendance`、`modules/hub`、`modules/commerce`、`modules/lti`、`modules/moderation`。
- `apps/realtime`：遠端加入、等候室、發言權、錄影狀態廣播（沿用 RoomActor 狀態機）。
- `apps/worker`：新增 `video-pipeline`（Egress 完成後下載、ffmpeg 轉 HLS/MP4、產封面、STT、章節）、`payout`（對帳）。
- `apps/hub`（新）：公開平台前端（獨立 bundle／網域），共用 `packages/ui`、`packages/contracts`；公開帳號認證與校內 JWT 分離。
- `packages/db`：新表與 RLS；公開資料以 `hub_*` 表格與 `visibility` 欄位管理。

### 1.2 資料模型（草案）
```text
video_assets
  id, org_id?, owner_user_id, lesson_id?, session_id?, kind(live_recording|vod),
  status(uploading|transcoding|ready|failed|deleted), storage_key, hls_key, poster_key,
  duration_seconds, transcript_key, captions_json, visibility(org|public_free|public_paid),
  content_license, price_cents?, currency?, created_at, published_at, retention_until

video_chapters (video_id, order, start_ms, end_ms, title, summary)

session_attendance
  session_id, user_id, mode(present|remote|absent|excused), reason?, first_joined_at?,
  last_left_at?, minutes, source(auto|teacher), updated_by, updated_at

recording_consents
  session_id, subject_user_id?, guardian_user_id?, granted bool, version, granted_at,
  revoked_at, notice_version

hub_creators (user_id?/public_profile_id, handle, display_name, bio, avatar_key, status)
hub_items
  id, creator_id, type(lesson|video|bundle), ref_id?, title, summary, subjects[], stages[],
  curriculum_codes[], license, price_cents?, status(draft|in_review|published|blocked),
  stats_json, created_at, published_at
hub_orders / hub_order_items / hub_payouts / hub_ledger_entries
hub_reports (target_type, target_id, reason, status, handled_by)
lti_registrations / lti_lineitems / lti_links（或外部 LRS 設定）
```

### 1.3 授權與交易規則
- 免費區：`cc_by`、`cc_by_sa`、`cc_by_nc_sa`（依 CC 條款，不得再授權）。
- 付費區：`all_rights_reserved` 或平台商業授權；**`cc_by_nc_sa` 一律禁止**（existing rule）；CC BY／BY-SA 若上付費需清楚標示且不得限制 CC 已授予的權利（法務確認）。
- 平台角色先做「媒介（marketplace）」：金流由平台代收、創作者為內容提供者；發票與稅務流程需會計確認。
- 分潤：預設平台 20%、創作者 80%（待拍板）；退款、爭議、撥款門檻與週期以 ADR 定案。

## 2. 分階段實作

### Phase A（M6 內前置，1 個切片）
1. 契約：`VideoRef`、`TranscriptSegment`、`AttendanceMode` Zod schema；`LessonAST` 積木引用 `videoRef` 的欄位（不影響現有 AST）。
2. DB：`video_assets` 骨架、`session_attendance` migration（先不開 UI）。
3. worker：`transcribe()` 介面與 mock（STT provider 未定時回空），確保 M6 AI 助教可用時間碼欄位。
- Gate：型別與 RLS 測試；不改變 M6 原有 Exit Gate。

### Phase B（M7：遠距完整化＋錄影）
1. **遠端進場**：`POST /sessions/:id/remote-invite`（教師）→ 短效 token；`/join?remote=1` 進入等候室；教師核准後成為 student 節點；遠端與實體同房間。
2. **點名**：`session_attendance` 自動記錄進出；教師可標 `absent/excused`（僅本人與教師可見事由）。
3. **錄影**：`POST /sessions/:id/recording/start|stop`（教師）→ LiveKit Egress；webhook 完成 → `video_assets(kind=live_recording)`；同意提示與撤回。
4. **轉錄與字幕**：worker 產生 VTT＋章節（以投影片/積木切換與靜音分段）。
5. **UI**：教師中控台「錄影中」狀態、遠端等候室、遠端學生進場；大屏顯示遠端參與人數。
- Gate：2 名遠距學生 45 分鐘完整參與（發言、作答、舉手）；下課 10 分鐘內錄影與字幕可用；撤回同意可刪除；跨租戶 0 洩漏。

### Phase C（M7.5：校內影片複習與缺席補課）
1. 課程影片庫：`GET /org/videos?courseId=`；教師發布 `draft→published`。
2. 播放器：HLS＋字幕＋章節；簽章 URL；禁止下載（付費與校內預設）。
3. 缺席補課：點名 `absent/excused` → 自動產生補課任務與提醒；完成寫入歷程事件。
4. 匯出：教師可下載 MP4／字幕（依同意與機構政策）。
- Gate：45 分鐘課堂 10 分鐘內可看；缺席學生完成補課；跨班 0 洩漏；播放器行動版可用。

### Phase D（M8：歷程與家長整合）
1. 歷程事件：`video_watched`、`catchup_completed`、章節完成。
2. 家長報告：複習分鐘數、補課完成、影片連結（依家長授權）。
3. AI 摘要：引用章節時間碼；維持 `draft→teacher_approved→published`。
- Gate：未核准 0 洩漏；報告含影片與缺席補課；3 分鐘內草稿。

### Phase E（M9A：LMS 連接器與成績）
1. LTI 1.3 Advantage：Launch、Deep Linking、AGS（成績回拋）、NRPS（名冊）。
2. xAPI：`video_watched`、`catchup_completed`、`assessment_submitted`。
3. 作業／成績冊最小閉環：課後作業、繳交（含影片）、批改、成績匯出 CSV／LTI AGS。
- Gate：與 Canvas／Moodle（或標準測試工具）互通；成績回拋成功；名冊同步 0 越權。

### Phase F（M9B：公開學習平台 MVP）
1. `apps/hub` 入口（公開瀏覽、搜尋、課綱／學段／科目篩選）；公開帳號（Email／OIDC）。
2. 型錄上架：教案、教材、影片；創作者頁；`hub_items` 審核流程。
3. 免費區：CC 內容、公開直播（沿用 M7）；觀看進度（登入者）。
4. 治理：著作權切結、檢舉、下架、兒少檢舉專線。
- Gate：100 件內容、10 位創作者、公開直播 100 觀眾；NC 0 筆進入付費；未成年 0 筆未經監護人付款。

### Phase G（M9B 商業區）
1. 定價、購物車、結帳（台灣金流）、發票、退款。
2. 分潤帳本、撥款、對帳後台；創作者稅務資料。
3. 權利驗證：上架時宣告授權、平台抽查、爭議凍結。
- Gate：1 筆完整交易＋分潤對帳；退款流程；`CC BY-NC-SA` 0 筆可購買；帳本不可竄改（append-only）。

### Phase H（M10：規模、法務、試點）
1. 壓測：公開直播 500 觀眾＋3 校合班＋VOD 同時播放。
2. 法務：錄影同意、兒少、金流稅務、著作權；DPA 與公開平台條款。
3. 試點：請假學生遠距＋補課、跨校採用公開課程、公開課觀課。
- Gate：壓測達標；法務清單完成；2–3 組試點不翻車；SUS 達標。

## 3. 與原 Roadmap 的整合方式

1. Roadmap M7 列新增：遠端進場、點名、Egress 錄影、STT 字幕、同意與保留。
2. 新增 M7.5 列（校內影片庫與缺席補課）。
3. Roadmap M9 拆 `M9A`／`M9B`（同一里程碑兩個交付切片，不新增頂層階段）。
4. M10 壓測與試點加入公開平台與 VOD 場景。
5. 新增 ADR：
   - ADR-020：公開平台與校內系統分離（身分、網域、資料可見性）。
   - ADR-021：課堂錄影、轉錄、同意與保留。
   - ADR-022：內容授權、付費包與分潤治理。
   - ADR-023：LTI Advantage／xAPI／SIS 邊界。

## 4. 測試與驗收策略

- 單元：授權規則引擎（CC 組合）、可見性投影、點名狀態機、分潤計算（整數分）。
- 整合：RLS 跨租戶、遠端加入權限、Egress webhook 冪等、字幕時間碼、LTI AGS 回拋、訂單與退款。
- E2E：教師開課→遠端學生加入→錄影→下課 10 分鐘內觀看→缺席補課→家長報告。
- 壓測：k6 公開直播與 VOD；S3／CDN 成本監測。
- 安全：簽章 URL 過期、下載防護、IDOR、內容檢舉流程、兒少資料最小化。

## 5. 風險與緩解

| 風險 | 緩解 |
| --- | --- |
| 平台工程量爆炸 | M9B 先做免費型錄＋公開直播；商業區獨立 Phase G |
| 錄影法遵 | 預設關閉錄影、教師開啟需告知、同意紀錄、保留與撤回 |
| 儲存／頻寬成本 | HLS 多碼率、生命週期、機構配額、BYOS 歸檔 |
| 授權爭議 | 上架切結＋抽查＋NC 硬阻斷＋下架機制 |
| LMS 相容性 | 先標準測試工具，再 Canvas／Moodle；AGS 與 NRPS 分開驗收 |
| 公開平台與校內混淆 | 網域與帳號分離、公開頁不顯示校內個資、RLS 不動 |

## 6. 待決策（與審查一併回覆）

1. 平台販售主體與金流責任。
2. 分潤比例、撥款週期、退款規則。
3. 付費內容允許的授權類型（僅 ARR 或含商業授權）。
4. 公開平台網域與匿名瀏覽範圍。
5. 錄影預設、保留期限、撤回與刪除 SLA。
6. 錄影與教材是否可作 AI 訓練（預設否）。
7. 未成年交易與公開直播打賞限制。
8. 公益池財源與跨補機制。
