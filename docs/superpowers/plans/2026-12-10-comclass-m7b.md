# ComClass M7B：錄影、字幕、校內播放器與補課（2026-12-10）

> 依 `docs/roadmap.md` M7B Gate、`docs/ADR.md` ADR-021、`docs/review/2026-12-10-m6-m10-plan-review-k3.md`。
> M7B 不包含 Hub 公開與商業交易。

## 0. 開工前的架構事實

- M7A 刻意不含 LiveKit／TURN／影音串流；目前遠距參與只有控制面、名冊、出席與發言權，沒有音視訊房間。
- Egress 只能錄 LiveKit room；因此 M7B 必須先補「課堂媒體房間」（M7B-0），否則錄影、字幕與播放器沒有來源。
- 自架 Egress 可直接輸出 HLS segments。S3 endpoint 必須是 HTTPS；本機 Garage 是 HTTP，因此採 Egress 本機輸出到共享 volume，worker 再串流上傳 Garage，避免假裝 S3 可用。

## 1. 切片與順序

| 切片 | 交付 | Gate |
| --- | --- | --- |
| M7B-0 媒體房間 | LiveKit server、TURN、token API、教師／學生音視訊、發言權 | 2 裝置 10 分鐘互看互聽；斷線重連；未核准 0 加入 |
| M7B-1 資料與政策 | org video policy、`video_recordings`、consents、publish、audit | 機構預設 off/on；老師逐件關閉；跨 org 0 讀取 |
| M7B-2 錄影管線 | Egress start/stop/webhook、共享 volume、worker ingest→Garage、失聯對帳、重試 | 5 次啟停；重複 webhook 不重複；失敗可見與可重試 |
| M7B-3 字幕 | 音訊抽取、STT adapter（可停用）、VTT、教師校訂、發布 | 播放不等待字幕；字幕失敗不影響播放；時間碼正確 |
| M7B-4 播放器與補課 | 短效 HLS 播放 session、manifest/segment 同權限、hls.js、續看、缺席自動指派、完成條件 | iPadOS Safari／Android Chrome seek、字幕、續看；跨班 0 洩漏 |
| M7B-5 撤回與刪除 | 立即撤權、資產清單、24h 線上刪除、刪除收據、失敗重試、備份 35 天說明 | 撤回後 0 可播放；URL 過期；收據逐件；不得標完成於失敗 |
| M7B-6 驗收 | ≥20 堂錄影（可先 20 段 5–45 分鐘合成／實錄混合，標示）、SLO 分開量測 | 播放版與字幕 p95 分開；跨班 0 洩漏 |

## 2. 狀態機

`video_recordings.status`：

`requested → recording → processing → ready`
- `requested`：已建立，等待 Egress 啟動／上傳。
- `recording`：Egress 執行中；可 stop。
- `processing`：Egress 結束；worker 正在整理 HLS、縮圖、字幕。
- `ready`：播放版可用；字幕可獨立 pending/processing/ready/failed。
- `failed`：啟動、處理或校驗失敗；保存原因，可重試。
- `withdrawn`：立即撤權；仍待刪除資產。
- `deleted`：線上資產刪除完成且有收據；列保留稽核。

## 3. 資料表（migration 0021）

- `video_recordings`
  - `org_id`, `session_id`, `course_id`, `created_by`, `title`
  - `status`, `source`（`livekit_egress`｜`upload`）
  - `egress_id`, `hls_prefix`, `playlist_key`, `thumbnail_key`
  - `duration_seconds`, `size_bytes`
  - `captions_status`, `transcript_key`
  - `published_school`（預設 true，ready 後才可看）
  - `contains_student_media`, `release_granted`
  - `retention_days`, `expires_at`
  - `withdrawn_at`, `deleted_at`, `delete_receipt_json`
  - `error`
- `video_captions`：`recording_id`, `language`, `status`, `vtt_key`, `transcript_key`, `error`
- `video_consents`：append-only；`session_id`, `user_id`, `purpose`（`hub_publish`｜`audience`｜`ai_training`）, `granted`, `notice_version`, `captured_by`, `created_at`
- `video_makeup_assignments`：`recording_id`, `student_id`, `assigned_by`, `status`（`assigned`｜`watched`｜`completed`）, `required_seconds`, `watched_seconds`, `completed_at`
- `video_deletion_assets`：`recording_id`, `object_key`, `kind`, `status`（`pending`｜`deleted`｜`failed`）, `attempts`, `last_error`, `deleted_at`

所有表都有 `org_id`、RLS `FORCE ROW LEVEL SECURITY`；`comclass_app` grant。

## 4. API 邊界

教師／行政：
- `GET/PATCH /api/v1/admin/video-policy`
- `GET /api/v1/sessions/:id/recordings`
- `POST /api/v1/sessions/:id/recordings`（start）
- `POST /api/v1/videos/:id/stop`
- `PATCH /api/v1/videos/:id`（`publishedSchool`、`title`）
- `POST /api/v1/videos/:id/withdraw`
- `GET /api/v1/videos/:id/delete-receipt`
- `POST /api/v1/videos/:id/makeup-assignments`（可選補課對象）
- `PATCH /api/v1/videos/:id/captions/:lang`（校訂 VTT）

學生／教師觀看：
- `GET /api/v1/me/recordings`（已發布、所屬課程）
- `GET /api/v1/me/makeup`
- `POST /api/v1/videos/:id/playback-session` → 短效 playback token
- `GET /api/v1/videos/:id/hls/*?token=`（manifest 內每行改寫成帶 token 的相對 URL）
- `GET /api/v1/videos/:id/captions/:lang.vtt?token=`
- `POST /api/v1/videos/:id/progress`（補課進度，取最大值、冪等）

播放 token：HMAC-SHA256，payload `{videoId, orgId, userId, exp}`；TTL 2 小時；不存 DB；manifest、variant、segment、字幕都驗同一 token。撤權後即使 token 未過期，API 仍先查 DB 狀態，回 404/403。

## 5. 隱私與同意

- 校內錄影依機構政策與課前通知；不是 Hub 發佈同意。
- Hub 發佈／旁聽／AI 訓練使用 `video_consents`，逐目的、逐版本；未同意不得通過 `resolveVideoPublication`。
- 缺席補課只給該課程學生；家長不得直接看錄影，除非 M8A 另行授權。
- 下架不等於刪除；撤回先立即拒絕播放，再進入刪除佇列。

## 6. Egress 決策

- 使用 LiveKit RoomComposite Egress 的 `segment_outputs` 直出 HLS；不自建 ffmpeg 全轉檔（spike 例外）。
- 自架 storage：Egress `local` 輸出至共享 volume `egress_out`；worker 將檔案串流上傳 Garage，列出所有物件後寫入 `video_deletion_assets`。
- Webhook 驗 LiveKit JWT（HS256、API secret、body sha256），依 `egressId` 冪等；遺失 webhook 由 worker 定期 reconcile（列出 local 目錄與 `egress_id`）。
- MP4 下載與額外碼率不是 M7B 必要項。

## 7. 測試與 Gate

### 7.1 功能與權限

- 契約：policy resolver、播放 token、manifest 改寫、撤回狀態。
- API 整合：跨 org、非教師、非修課學生、撤回後、token 過期、重複 webhook、刪除失敗。
- Web：播放器播放／seek／字幕／續看；iPadOS Safari 與 Android Chrome 各一。
- 錄影：至少 20 堂；每堂記錄 GB、轉檔秒、STT 秒、CDN GB。
- 撤回：立即撤權；線上刪除 ≤24h；備份 35 天說明；每件收據。
- 撤回快取：撤權成功後清除本副本該錄影前綴的 HLS 快取；多副本各自清除，跨副本依 TTL 或重啟。

### 7.2 SLO 門檻（供後續報告判定 PASS／FAIL）

播放版與字幕分開量測，不用同一個承諾數字。以下門檻以 ≥30 個總樣本計算 p95；逾時與錯誤不得剔除，另列失敗率。

| 指標 | 量測定義 | 門檻 |
|---|---|---|
| playback-session | `POST /videos/:id/playback-session` 回應時間 | p95 ≤ 500 ms |
| manifest | 帶 token 取得 `index.m3u8`（含改寫） | p95 ≤ 300 ms |
| 首個 segment | 取得 manifest 後第一個 `.ts`／`.m4s` 的完成時間 | p95 ≤ 1500 ms |
| VTT 下載 | `GET /videos/:id/captions/:language` 取得字幕檔 | p95 ≤ 300 ms |
| STT 產生耗時 | 從字幕工作開始到 VTT 可下載（非同步，不計入播放延遲） | 本輪無 provider ⇒ **N/A**；未來暫定 ≤ 0.5 × 錄影長度，待實測校準後再定案 |

- **字幕 SLO 必須拆成兩項**：VTT 下載（播放路徑）與 STT 產生（背景工作）。不得以 VTT 下載數字代替 STT 產生。
- **30 併發與 CDN 另行標示**：外部 30 併發 segment、CDN 或邊緣快取屬獨立項目，必須註明「量測端點、並行數、來源網路」。不得用單一 MacBook Wi-Fi 的結果冒充 30 台裝置；30 裝置需 30 個獨立客戶端或多網路路徑，否則標 `N/A（未驗）`。
- 伺服器端（API 容器或同機 loopback）與客戶端（瀏覽器／外部網路）量測必須分開列示，不可混算。
- 未設定的能力（例如未配置 `STT_BASE_URL`、未部署 CDN）一律標示 `N/A` 並寫原因，不得寫成 PASS。

### 7.3 報告格式

後續 SLO 報告每列至少包含：

`指標 | 樣本數（成功／總數） | 量測環境與端點 | p50 | p95 | 門檻 | 判定（PASS／FAIL／N/A）`

- 判定 PASS 需同時滿足：樣本數 ≥30、失敗率可接受、p95 不超過門檻。
- 任一門檻未達即整體標 `FAIL`，並列出瓶頸假設與下一步。
- 只有局部樣本或替代環境時標 `N/A（未驗）`，不得以推論代替實測。

## 8. 立即下一步

1. M7B-1：migration、契約、org policy API、錄影資料 API、稽核與測試。
2. M7B-0：LiveKit 部署與 token API（與 M7B-1 可平行）。
3. M7B-2：Egress adapter、shared volume、worker ingest。
