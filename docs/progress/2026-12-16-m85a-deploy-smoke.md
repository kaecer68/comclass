# ComClass M8.5-A 合併、生產部署與煙測紀錄（2026-12-16）

- 部署目標：Mac Mini（Tailscale `kaecer@100.65.194.77`；`~/workspace/comclass`）
- 生產網址：`https://comclass.goluck.uk/`
- 上線版本：main `bacd2d0`（Squash Merge PR #134，原分支最新 commit `30d58a5`）
- 部署方式：Mac Mini `git pull --ff-only origin main` → `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
- 部署時間：2026-12-16（UTC 約 11:35）
- 合併前 CI：PR #134 GitHub CI 3/3 全綠（授權／型別／規範／測試 2m42s、4-terminal Playwright E2E 與 FCP 4m29s、Helm lint 7s）

## 1. 合併與部署結果

- PR #134 已於確認 `30d58a5` 與 CI 3/3 全綠後 Squash Merge 至 `main`，合併後 main 為 `bacd2d0`。
- Mac Mini 已 fast-forward 至 `bacd2d0` 並執行 `deploy-local.sh`，輸出：
  - `Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`
- 部署流程重建 api／realtime×2／worker／web；`comclass-migrate-1` 執行完成（套用 migration `0032_m85a_lms_assignments.sql`）；ClamAV 以 `--profile scan` 啟動；Caddy reload 並重啟。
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

- `comclass-worker-1` 的 `RestartCount=0`；日誌確認出現 `assignments worker started`。
- 日誌未出現缺 `CLAMAV_HOST` 的 production fail-fast 或重啟迴圈。
- 煙測結束後再次檢查：worker `RestartCount=0`、所有健康檢查仍 healthy。

## 3. 資料庫層驗證

- `schema_migrations` 查得 `0032_m85a_lms_assignments.sql` 已套用。
- 12 張新表全部存在，且 `relrowsecurity=true AND relforcerowsecurity=true`：

| 表名 | RLS | FORCE RLS |
|---|---|---|
| `rubric_templates` | true | true |
| `assignments` | true | true |
| `assignment_distributions` | true | true |
| `assignment_groups` | true | true |
| `assignment_group_members` | true | true |
| `submissions` | true | true |
| `submission_versions` | true | true |
| `grade_entries` | true | true |
| `grade_audit_logs` | true | true |
| `peer_review_assignments` | true | true |
| `peer_reviews` | true | true |
| `assignment_reminders` | true | true |

- `comclass_app` 角色在 12 張表上的 `SELECT/INSERT/UPDATE/DELETE` 權限共 48 筆（12×4）全數存在。
- 觀察（非阻斷）：PostgreSQL 回報既有資料庫 collation version mismatch（建立時 2.36、目前 OS 2.41）；不影響本次 migration、RLS 與權限驗證。

## 4. 功能與安全煙測（共 39 項檢查通過）

使用 demo 組織建立隔離的暫存教師／2 位學生／家長與暫存課程，所有測試資料於煙測後清除（見第 5 節）。

### 4.1 作業派發與跨租戶附件偽造

| 項目 | 結果 |
|---|---|
| `POST /api/v1/assignments` 帶其他 org UUID 的偽造 `originalKey`（並偽造 `scanStatus=ready`、`s3Key`、`contentSha256`、`scannedAt`） | `400`，訊息「附件上傳金鑰不合法」 |
| 合法作業派發（含同儕互評設定） | `201`，取得 distribution id |

### 4.2 學生上傳 → ClamAV → ready 下載

| 步驟 | 結果 |
|---|---|
| 學生 `POST /student/distributions/:distId/submissions/init-upload`（中文檔名 PDF） | `201`，取得預簽名 `uploadUrl` 與 `versionId` |
| 掃描前 `GET /submission-versions/:id/download` | `404` |
| 對預簽名 URL 發起 `PUT`（`application/pdf`） | `200` |
| `POST /student/submission-versions/:id/finalize` | `200`，狀態 `scanning` |
| 輪詢至 Worker ClamAV 掃描完成後下載 | `200`，實際下載 bytes 與上傳內容一致（52/53 bytes） |
| 第二份作業（另一位學生） | 同上，ready 下載 bytes 一致 |

### 4.3 Garage S3 中文匿名檔名 `ResponseContentDisposition` 實測

| 項目 | 結果 |
|---|---|
| 教師 `POST /teacher/distributions/:distId/peer-reviews/allocate` | `200`，`allocatedCount=2`、`anonymousScoreHidden=true` |
| 互評生 `GET /student/distributions/:distId/peer-reviews` | `200`，取得匿名作品（含 `versionId`） |
| 互評生 `GET /submission-versions/:id/download` | `200`，回傳 `fileName=作品_#B1.pdf`（中文匿名檔名） |
| 對回傳的預簽名 URL 實際發起 `GET` | **`200`**，下載 bytes（53 bytes）與目標作品完全一致 |
| 判定 | Garage S3 可接受中文 `ResponseContentDisposition`，**無需開熱修 PR**；檔名不含原作者姓名／ID／email |

### 4.4 退回訂正與 `allowLate=false` 重交

| 項目 | 結果 |
|---|---|
| 逾期測試作業設定 `allowLate=false`、截止時間近端點；學生 1 先上傳初版並掃描 ready | 成功 |
| 教師 `POST /teacher/distributions/:distId/submissions/:submissionId/return` | `200`，狀態 `returned` |
| 截止時間過後，學生 1 重送 `init-upload` | `201`（退回重交豁免 403） |
| 截止時間過後，未繳交學生 2 送 `init-upload` | `403` |
| 學生 1 重交版上傳／finalize／Worker ready | 成功；學生列表 `submissionStatus=submitted`、`isLate=false`（保留原值） |

### 4.5 未發布隱私與發布後投影

| 項目 | 結果 |
|---|---|
| 教師在學生 1 版本加上手寫標記（旋轉 90°＋1 個紅圈） | `200` |
| 發布前學生列表 `latestVersion.annotations` | `[]` |
| 發布前學生詳情各版本 `annotations` | 全部 `[]`；`publishedGrade=null`；`finalScore/teacherComment=null`；無 `aiPregradeDraft` |
| 發布前家長（`approved`＋課程 `parent_digest=true`） | `finalScore/teacherComment=null`；無 `aiPregradeDraft` |
| 教師草稿批改（學生 1：27 分／精熟；學生 2：24 分）後統一發布 | `publishedCount=2` |
| 發布後學生詳情 | `finalScore=27`、評語「訂正後很棒」、標記可見（1 個） |
| 發布後家長 | `finalScore=27`、評語一致、`rubricSelections` 與學生端完全相同 |
| 發布後學生／家長等第一致性 | 兩端 `rubricSelections` 相同（`excellent` + `proficient`） |

### 4.6 成績冊與 CSV

| 項目 | 結果 |
|---|---|
| 教師 `GET /teacher/courses/:courseId/gradebook` | `200`，包含全班 2 位暫存學生 |
| 教師 `GET /teacher/courses/:courseId/gradebook.csv` | `200`，內容以 UTF-8 BOM（`EF BB BF`）開頭，共 301 bytes |
| CSV 內容 | 含兩位學生姓名與主要作業標題 |

### 4.7 頁面路由

| 路由 | 結果 |
|---|---|
| `GET /teacher/assignments` | `200`（`text/html; charset=utf-8`） |
| `GET /student/assignments` | `200`（`text/html; charset=utf-8`） |
| `GET /parent/reports` | `200`（`text/html; charset=utf-8`） |

## 5. 清理證明

煙測使用 demo 組織內的暫存資料（4 位暫存使用者、1 門暫存課程、2 份暫存作業），未修改 demo 既有資料。

### S3（Garage）
- 以本次 4 個 submission version id 對應的精確 8 個金鑰路徑執行 `DeleteObject`：
  - `assignments/${orgId}/${versionId}` ×4
  - `quarantine/assignments/${orgId}/${distributionId}/${versionId}` ×4
- 刪除後逐一 `HeadObject` 驗證：`remaining=0`。
- 掃描 `assignments/${orgId}/` 與 `quarantine/assignments/${orgId}/` prefix，過濾本次 version id：`matching=0`。

### DB（PostgreSQL）
以交易刪除本次暫存資料，刪除筆數：
- `peer_review_assignments` 2、`grade_entries` 4、`submission_versions` 4、`submissions` 4、`assignment_distributions` 2、`assignments` 2、`course_enrollments` 3、`courses` 1、`parent_student_links` 1、`audit_logs` 4、`users` 4。
- 驗證剩餘皆為 0：users、courses、assignments、assignment_distributions、submissions、submission_versions、grade_entries、peer_review_assignments、peer_reviews、parent_student_links、audit_logs、course_enrollments。

## 6. 結論

- PR #134（M8.5-A）已合併至 main `bacd2d0` 並完成 Mac Mini 生產部署。
- 容器層、DB migration／12 表 FORCE RLS／角色權限、功能與安全煙測（含 Garage S3 中文匿名檔名實際下載 200）全數通過。
- 測試 DB 資料列與 S3 測試物件已徹底清理，剩餘 0。
- 待辦：既有 PostgreSQL collation version mismatch 觀察項可於後續維護窗處理；生產穩定後可啟動 M8.5-B。
