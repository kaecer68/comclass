# ComClass Wave 1＋Wave 2 Mac Mini 生產部署與三層煙測（2026-12-17）

- 目標：Mac Mini（Tailscale `kaecer@100.65.194.77`，公開入口 `https://comclass.goluck.uk/`）
- 部署版本：`main` `86fd02f`（含 Wave 1 PR #138 `dc5513a` 與 Wave 2 PR #139 `86fd02f`）
- 部署方式：Mac Mini `git pull --ff-only origin main` 對齊 `86fd02f` → `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`（沿用 `--profile scan`，realtime 2 replicas）
- 密鑰紀律：全程未修改、未輸出 Mac Mini 既有 `deploy/self-hosted/.env` 內容；僅檢查 `LIVEKIT_TURN_TLS_PORT` 是否設定（結果：`UNSET`）。
- DB migration：Wave 1＋Wave 2 無新增 migration，沿用至 `0033`。

## 1. 容器層驗證

### 部署結果
- `deploy-local.sh` exit 0，建置並啟動 `comclass-api`、`comclass-realtime`、`comclass-worker`、`comclass-web`；realtime 2 replicas。
- 部署輸出：`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`。

### 容器狀態（部署後實測）
| 服務 | 狀態 |
|---|---|
| `comclass-api-1` | healthy |
| `comclass-caddy-1` | healthy |
| `comclass-clamav-1` | healthy |
| `comclass-garage-1` | healthy |
| `comclass-postgres-1` | healthy |
| `comclass-realtime-1` | healthy |
| `comclass-realtime-2` | healthy |
| `comclass-redis-1` | healthy |
| `comclass-web-1` | healthy |
| `comclass-livekit-1` | Up（Compose 未定義 healthcheck，`docker inspect` health=`none`） |
| `comclass-worker-1` | running，`RestartCount=0` |

### LiveKit 啟動與埠映射
- 既有 `.env` 未設定 `LIVEKIT_TURN_TLS_PORT`（檢查結果：`UNSET`）。
- LiveKit 啟動日誌：`starting LiveKit server` 出現 1 次；錯誤關鍵字（`error`／`fail`／`invalid`／`panic`／`0:0/tcp`／`turn domain`／`tls cert required`）計數 **0**。
- `turn.portTLS` 日誌計數 **0**（未啟用 TURN/TLS listener，符合未設定 `LIVEKIT_TURN_TLS_PORT` 的預設行為）。
- `docker port comclass-livekit-1`：`3478/udp`、`5349/tcp`、`7880/tcp` 等映射正常；`0:`／`:0` 異常埠映射計數 **0**。
- 結論：Wave 2 Compose 埠映射改動未破壞既有 `.env` 與預設啟動。

## 2. API／功能煙測

使用 demo 管理員建立隔離暫存教師與課堂，實測後立即清理；全程不輸出 token 或任何密鑰。

| 檢查項目 | 結果 |
|---|---|
| demo 管理員登入 | 200 |
| 建立暫存教師（`/api/v1/admin/users`） | 201 |
| 暫存教師登入 | 200 |
| 建立暫存教案（`/api/v1/lessons`） | 201 |
| 建立暫存課堂（`/api/v1/sessions`） | 201 |
| 教師進入暫存課堂（`/api/v1/sessions/:id/enter`） | 200 |
| 呼叫 `/api/v1/sessions/:id/livekit-token` | 200 |
| 回傳非敏感 `turnTlsEnabled` 欄位 | boolean，值為 `false`（`.env` 未設定 `LIVEKIT_TURN_TLS_PORT`） |
| 回傳必要欄位（url／token／roomName／canPublish／expiresAt） | 齊全（`canPublish=true`） |
| 前端路由 `GET /` | 200 |
| 前端路由 `GET /login` | 200 |
| 前端路由 `GET /app` | 200 |
| 前端路由 `GET /teacher` | 200 |
| 前端路由 `GET /sessions/:id/lead` | 200 |

### 清理證據
- 已刪除暫存課堂相關資料（whiteboard_documents、session_participants、session_events、quiz_submissions、session_groups、session_attendance、session_attendance_intervals、session_remote_invites、session_waiting_room、session_metrics）、audit_logs、ai_audit_events、sessions、lessons、users。
- 清理後 DB 驗證計數全部為 0：
  - `users|0`
  - `lessons|0`
  - `sessions|0`
  - `session_participants|0`
  - `session_events|0`
  - `audit_logs|0`
- 本次煙測未上傳檔案、未建立 S3 物件；無 S3 殘留需清理。

## 3. 文件紀錄與收口

- 新增本文件：`docs/progress/2026-12-17-wave1-wave2-deploy-smoke.md`。
- 以 docs-only branch `docs/wave1-wave2-deploy-smoke` 開 PR，DCO `git commit -s`，待 GitHub CI 3/3 綠後 Squash Merge 並回報 `t1`。
