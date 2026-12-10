# M7B 錄影與校內複習進度（2026-12-10）

## 目前切片

- **M7B-1（本次）**：資料模型、機構影音政策、錄影生命週期 API、播放 token、HLS proxy、字幕、補課指派與進度、撤回與刪除收據、教師錄影面板、學生課後回放頁。
- **M7B-0（本次）**：LiveKit server 與 Caddy `/livekit` 路由、課堂 token API、教師／學生音視訊面板。Egress 共享 volume 與 worker 上傳仍待 M7B-2。
- **M7B-2（待接）**：Egress 啟動／停止 websocket webhook、共享 volume、worker 上傳 Garage、失聯對帳。
- **M7B-3（待接）**：STT adapter、VTT 產生、教師校訂。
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

## M7B-2（施工中）

- 新增 `livekit/egress` 服務與 `egress_out` 共享 volume；Egress 以 room composite 產生本地 HLS 到 `/out/<org>/<recording>/`。
- LiveKit server webhook 指向 API `/api/v1/videos/egress/webhook`。
- Worker 每 5 秒掃描 `processing` 錄影，將本地 HLS 上傳到 Garage 的 `recordings/<org>/<id>/hls/`，成功後標 `ready` 並寫入時長／大小；找不到檔案逾 60 分鐘標 `failed`。
- 新增 migration 0022 `list_processing_video_recordings()` SECURITY DEFINER，供 worker 跨 org 取待處理清單。

## 決策

- LiveKit 以單節點自架：TCP 7880/7881、UDP 7882、TURN UDP 3478；Caddy `handle_path /livekit/*` 去前綴。`LIVEKIT_URL` 用 HTTPS／WSS 公開路徑。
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
