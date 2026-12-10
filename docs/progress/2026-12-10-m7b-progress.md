# M7B 錄影與校內複習進度（2026-12-10）

## 目前切片

- **M7B-1（本次）**：資料模型、機構影音政策、錄影生命週期 API、播放 token、HLS proxy、字幕、補課指派與進度、撤回與刪除收據、教師錄影面板、學生課後回放頁。
- **M7B-0（本次）**：LiveKit server 與 Caddy `/livekit` 路由、課堂 token API、教師／學生音視訊面板。Egress 共享 volume 與 worker 上傳仍待 M7B-2。
- **M7B-2（待接）**：Egress 啟動／停止 websocket webhook、共享 volume、worker 上傳 Garage、失聯對帳。
- **M7B-3（完成，main `744f71a`）**：音訊抽取、STT adapter、VTT、教師校訂；STT 未設定時不影響播放。
- **M7B-4／5（部分完成）**：播放器、續看、缺席自動補課已做；iPadOS Safari／Android Chrome 實機與 24h 刪除 SLA 尚待驗。

## 已落地 API

- `GET/PATCH /api/v1/admin/video-policy`
- `GET/POST /api/v1/sessions/:id/recordings`
- `POST /api/v1/videos/:id/stop`
- `PATCH /api/v1/videos/:id`
- `POST /api/v1/videos/:id/withdraw`
- `GET /api/v1/videos/:id/delete-receipt`
- `GET /api/v1/me/recordings`
- `POST /api/v1/videos/:id/playback-session`
- `GET /api/v1/videos/:id/hls/*?token=`
- `GET /api/v1/videos/:id/captions/:language`
- `POST /api/v1/videos/:id/progress`
- `GET /api/v1/me/makeup`
- `POST /api/v1/videos/:id/makeup-assignments`
- `POST /api/v1/sessions/:id/video-consents`
- `GET /api/v1/sessions/:id/video-consents`
- `POST /api/v1/sessions/:id/livekit-token`
- `POST /api/v1/videos/egress/webhook`（LiveKit JWT + sha256 驗簽）

## M7B-2（完成，main `85ad68d`）

- PR #80：新增 `livekit/egress` 服務與 `egress_out` 共享 volume；Egress 以 room composite 產生本地 HLS 到 `/out/<org>/<recording>/`。
- PR #81：LiveKit server 加 Redis；webhook URL 改用 `PUBLIC_BASE_URL`；TURN domain 改用 `LIVEKIT_TURN_DOMAIN`。
- PR #82：LiveKit server 升 `v1.14.0`；`egress_ended` 非 `EGRESS_COMPLETE` 一律標 `failed`。
- PR #83：Egress 固定 `v1.14.0`，避免 `latest`（v1.15.0）的 template SDK 問題。
- PR #84：server 加 `advertise_internal_ip: true`，讓同網段 Egress Chrome 走內網 ICE；API 接受 `application/webhook+json`，修正 webhook 全部 415。
- PR #85：webhook `Authorization` 同時接受原始 JWT 與 `Bearer`；新增 `egress-init` 將 `egress_out` 交給 egress uid 1001，修正 `mkdir /out/<org>: permission denied`。
- Worker 每 5 秒掃描 `processing` 錄影，將本地 HLS 上傳到 Garage 的 `recordings/<org>/<id>/hls/`，成功後標 `ready` 並寫入時長／大小；找不到檔案逾 60 分鐘標 `failed`。
- 新增 migration 0022 `list_processing_video_recordings()` SECURITY DEFINER，供 worker 跨 org 取待處理清單。

### M7B-3（完成，main `744f71a`）

- PR #87：worker 以 ffmpeg 從本機 HLS 抽 16k mono WAV，呼叫 OpenAI 相容 `/audio/transcriptions`（`verbose_json`），產生 WebVTT 與逐字稿並上傳 Garage。
- `video_captions` 獨立狀態：`pending → processing → ready/failed`；錄影 `ready` 不等待字幕，字幕失敗只影響字幕。
- migration 0023 `list_caption_pending_video_recordings()`：worker 跨 org 取 3 筆待產字幕錄影。
- API：`GET /videos/:id/captions/:language/source`、`PATCH /videos/:id/captions/:language`；教師可校訂 VTT，契約驗證時間碼格式、遞增與非空文字。
- Web：錄影面板顯示字幕狀態與「校訂字幕」編輯器。
- `STT_BASE_URL/API_KEY/MODEL/LANGUAGE` 留空即停用；worker image 已含 ffmpeg。

#### M7B-3 生產 E2E（2026-12-10）

- 以本機 mock STT（`/v1/audio/transcriptions`）實測錄影 `8bf1c921...`：worker 抽出 1,851,452 bytes WAV、收到 segments、上傳 `recordings/.../captions/zh-TW.vtt`。
- DB `captions_status=ready`、`video_captions.status=ready`；playback session 回傳字幕 URL，GET VTT 200，內容含 `00:00:00.000 --> 00:00:03.000`。
- 測試後已移除 mock 設定與假字幕資料，`captions_status` 回到 `pending`。

### M7B-2 生產 E2E（2026-12-10）

- 教師以 Chrome 假攝影機加入 live session；開始錄影後 Egress `START_RECORDING`、`EGRESS_ACTIVE`，`/out` 產生 `index.m3u8` 與 12 個 `.ts`。
- 停止後 worker 上傳完成，DB `status=ready`、`duration_seconds=58`、`size_bytes=10862081`、`hls_prefix=recordings/.../hls/`。
- `POST /videos/:id/playback-session` 回 200；manifest 200 `application/vnd.apple.mpegurl`，第一個 segment 200 `video/mp2t` 780,952 bytes。
- LiveKit webhook 全部回 200（先前 415／401 已解）。

## 決策

- LiveKit 以單節點自架：TCP 7880/7881、UDP 7882–7892、TURN UDP 3478；Caddy `handle_path /livekit/*` 去前綴。`LIVEKIT_URL` 用 HTTPS／WSS 公開路徑。
- Token 由 API 簽發；教師可發布攝影機／麥克風，學生需教師發言授權才可發布；身分綁 session participant。

- 播放使用短效 HMAC token；manifest 內每個 segment／字幕 URL 都改寫帶 token，撤權後仍每次查 DB，過期或撤回即 404。
- 校內錄影預設依機構政策；機構 `recordingDefault=off` 時阻擋。校內發佈預設全開，教師可逐件關閉。
- 缺席／事假學生在錄影發布時自動建立補課；完成門檻為影片長度 90%，最低 60 秒。
- 撤回先立即停止播放與 Egress，再列資產逐件刪除；全數成功才標 `deleted`，否則保留 `withdrawn` 與失敗原因。
- 自架 Egress 走本機輸出＋worker 上傳 Garage，避免 Garage HTTP endpoint 不符合 Egress 的 HTTPS S3 要求。

## 驗證

- API integration：政策 off/on、部分更新不覆寫、錄影啟停、重複錄影 409、發布自動補課、播放 manifest／字幕、錯誤 token 401、撤回後 404、刪除收據、跨 org 404。
- Web：課後回放列表、補課百分比、播放器 src 與字幕 track。
- LiveKit token：未進班 403／學生未授權 `canPublish=false`／教師 `canPublish=true`；JWT issuer 與 room grant 驗證。
- 以登入帳號持課堂 WS token 加入的訪客學生，可用該 token 換取 LiveKit token；token 的 sessionId／org 不符回 403。
- 生產實測：教師以 Chrome 假攝影機加入，local video 1280×720 readyState=4；LiveKit Twirp 經 Caddy 回 401（路由可達）。
- 修復 realtime room lease：最後一個 WebSocket 離線時釋放 Redis lease 與 actor，避免 2 replica 下其他節點永遠收到 4409；新增整合測試（owner 離線後另一節點可接手）。
- M7B-0 全量 gates 綠；API 116、web 55、realtime 30、worker 23、db 8、contracts 33。
