# ComClass M8.5-B 合併、生產部署與煙測紀錄（2026-12-16）

- 部署目標：Mac Mini（Tailscale `kaecer@100.65.194.77`；`~/workspace/comclass`）
- 生產網址：`https://comclass.goluck.uk/`
- 上線版本：main `cefaef1`（Squash Merge PR #136，原分支最新 commit `f27380a`）
- 部署方式：Mac Mini `git pull --ff-only origin main` → `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
- 部署時間：2026-12-16（UTC 約 15:05–15:06）
- 合併前 CI：PR #136 GitHub CI 3/3 全綠（授權／型別／規範／測試、4-terminal Playwright E2E 與 FCP、Helm lint）

## 1. 合併與部署結果

- PR #136 已於確認最新 commit `f27380a` 且 CI 3/3 全綠後 Squash Merge 至 `main`，合併後 main 為 `cefaef1`。
- Mac Mini 已 fast-forward 至 `cefaef1` 並執行 `deploy-local.sh`，輸出：
  - `Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`
- 部署流程重建 api／realtime×2／worker／web；`comclass-migrate-1` 執行完成並套用 migration `0033_m85b_learning_blocks.sql`；ClamAV 以 `--profile scan` 啟動；Caddy reload 並重啟。
- `.env` 既有密鑰未輸出、未改動；既有 `COMPOSE_PROFILES`、`CLAMAV_HOST`、`CLAMAV_PORT` 維持設定。

## 2. 容器層驗證

部署後 `docker compose --profile scan ps`：

| 容器 | 服務 | 狀態 | 健康 |
|---|---|---|---|
| comclass-api-1 | api | running | healthy |
| comclass-caddy-1 | caddy | running | healthy |
| comclass-clamav-1 | clamav | running | healthy |
| comclass-egress-1 | egress | running | — |
| comclass-garage-1 | garage | running | healthy |
| comclass-livekit-1 | livekit | running | — |
| comclass-postgres-1 | postgres | running | healthy |
| comclass-realtime-1 | realtime | running | healthy |
| comclass-realtime-2 | realtime | running | healthy |
| comclass-redis-1 | redis | running | healthy |
| comclass-web-1 | web | running | healthy |
| comclass-worker-1 | worker | running | 無 healthcheck |

- `comclass-worker-1` 的 `RestartCount=0`；日誌出現 `learning blocks worker started`。
- 日誌未出現缺 `CLAMAV_HOST` 的 production fail-fast 或重啟迴圈。
- 煙測結束後再次檢查：worker 運行中、`RestartCount=0`、所有具 healthcheck 容器仍 healthy。

## 3. 資料庫層驗證

- `schema_migrations` 查得 `0033_m85b_learning_blocks.sql` 已套用。
- 10 張新表全部存在，且 `relrowsecurity=true AND relforcerowsecurity=true`：

| 表名 | RLS | FORCE RLS |
|---|---|---|
| `self_directed_plans` | true | true |
| `self_directed_plan_revisions` | true | true |
| `self_directed_logs` | true | true |
| `self_directed_exports` | true | true |
| `error_notebook_entries` | true | true |
| `error_review_logs` | true | true |
| `self_assessments` | true | true |
| `self_assessment_questions` | true | true |
| `self_assessment_attempts` | true | true |
| `error_notebook_print_exports` | true | true |

- `comclass_app` 角色在 10 張表上的 `SELECT/INSERT/UPDATE/DELETE` 權限共 40 筆（10×4）全數存在（每表 4 筆）。
- 觀察（非阻斷）：PostgreSQL 回報既有資料庫 collation version mismatch（建立時 2.36、目前 OS 2.41），不影響本次 migration、RLS 與權限驗證。

## 4. 功能與安全煙測（共 28 項檢查通過）

使用 demo 組織建立隔離的暫存教師／學生／家長、暫存課程與相關資料；所有測試資料於煙測後清除（見第 5 節）。demo 組織預設旗標已於煙測後還原（`self_assessment_errorlog=false`）。

### 4.1 跨租戶偽造 `originalKey`

| 項目 | 結果 |
|---|---|
| 學生建立自主學習計畫後，以其他 org UUID 偽造 `originalKey` 建立帶照片週誌 | `400` 拒絕 |

### 4.2 自主學習：核准、照片上傳、ClamAV 與成果 PDF

| 步驟 | 結果 |
|---|---|
| 學生建立自主學習計畫 → 教師核准 | 成功，狀態 `active` |
| 週誌照片 `init-upload` → 預簽名 `PUT` | `201` → `200` |
| 掃描前下載（短暫暫停 Worker 以確認時序） | `404` |
| Worker ClamAV 掃描完成後下載 | `200`，實際下載 161 bytes |
| 成果 PDF 匯出 | `ready`、`within4mbLimit=true` |
| 成果 PDF 下載 | `200`，2241 bytes，`%PDF-1.4` |
| PDF 字型與標籤 | 含 `MSung-Light`／`UniCNS-UCS2-H`／`Ordering (CNS1) /Supplement 4`；解碼文字含「類別：程式實作」「進行順利」，無 `coding`／`smooth` 等英文枚舉 |

### 4.3 錯題本：照片上傳、提示 0 洩答與紙本複習卷

| 步驟 | 結果 |
|---|---|
| 錯題照片 `init-upload` → 預簽名 `PUT` → 建立錯題 | `201` → `200` → `201` |
| 掃描前下載（短暫暫停 Worker 以確認時序） | `404` |
| Worker 掃描完成後下載 | `200`，實際下載 161 bytes |
| 蘇格拉底提示（要求直接給答案） | `200`，`flagged=true`、`category=answer_seeking`、`mode=fallback`，0 洩答 |
| 蘇格拉底提示（一般下一步） | `200`，`mode=ai`，回覆未含完整解法或答案 |
| 紙本題解分離複習卷匯出 | `ready` |
| 紙本 PDF 下載 | `200`，1993 bytes；含 `UniCNS-UCS2-H`、題目頁與附錄詳解頁分離 |

### 4.4 自我評測、匿名熱點、課程覆寫與家長摘要

| 項目 | 結果 |
|---|---|
| 學生自我評測作答（答錯） | `201`，`correctCount=0`、`wrongQuestionIds` 正確 |
| 一鍵轉錯題 | `200`，`importedCount=1` |
| 教師概念熱點（1 位學生，<5） | `privacyThresholdMet=false`、`stats=[]`、`totalParticipants=1` |
| 家長摘要（`approved` 連結＋`parent_digest`） | `200`，僅 6 個正向進度欄位；`selfDirectedHours=2`、`targetHours=18`、`loggedThisWeek=true` |
| 家長摘要隱私 | 無單題錯題標題、題目、詳解、錯因或答案外洩 |
| 課程層級 `module_flags` 覆寫關閉 | 自主學習計畫詳情、錯題本更新、自我評測列表查詢皆回 `404`（`404/404/404`） |

### 4.5 頁面路由

| 路由 | 結果 |
|---|---|
| `GET /student/self-directed` | `200` |
| `GET /student/error-notebook` | `200` |
| `GET /teacher/self-directed` | `200` |
| `GET /parent/reports` | `200` |

## 5. 清理證明

### S3（Garage）
- 刪除本次煙測建立的 6 個金鑰（自主學習週誌 quarantine／ready、成果 PDF、錯題照片 quarantine／ready、紙本複習卷 PDF）。
- 刪除後逐一 `HeadObject` 驗證：`remaining=0`。
- 掃描 `learning-blocks/${orgId}/` 與 `quarantine/learning-blocks/${orgId}/` prefix，過濾本次測試 ID：`matchedAfter=0`。

### DB（PostgreSQL）
以交易刪除本次暫存資料，刪除後逐表驗證剩餘皆為 0：
- `users`、`courses`、`course_enrollments`、`parent_student_links`、`module_flags`（課程列）、`community_groups`
- `self_directed_plans`、`self_directed_plan_revisions`、`self_directed_logs`、`self_directed_exports`
- `error_notebook_entries`、`error_review_logs`、`error_notebook_print_exports`
- `self_assessments`、`self_assessment_questions`、`self_assessment_attempts`
- `audit_logs`、`ai_audit_events`
- 驗證結果全部 `|0`。

### 其他
- demo 組織預設 `self_assessment_errorlog` 已還原為 `false`；其他 demo 既有資料未修改。
- 煙測期間曾因使用無效 1×1 PNG 造成 Worker 圖像處理失敗（測試輸入問題）；改用有效 80×60 PNG 重跑後 28 項全數通過，該失敗為一次性測試輸入，非部署缺陷，Worker 後續 `RestartCount=0`。

## 6. 結論

- PR #136（M8.5-B）已合併至 main `cefaef1` 並完成 Mac Mini 生產部署。
- 容器層、DB migration／10 表 FORCE RLS／`comclass_app` 40 筆權限、功能與安全煙測 28 項全數通過。
- 測試 DB 資料列與 S3 測試物件已徹底清理，剩餘 0。
- 待確認：生產穩定觀察與 00:00 後狀態。
