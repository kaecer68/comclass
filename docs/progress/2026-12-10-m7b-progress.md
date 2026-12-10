# M7B 錄影與校內複習進度（2026-12-10）

## 目前切片

- **M7B-1（本次）**：資料模型、機構影音政策、錄影生命週期 API、播放 token、HLS proxy、字幕、補課指派與進度、撤回與刪除收據、教師錄影面板、學生課後回放頁。
- **M7B-0（待接）**：LiveKit 媒體房間、TURN、音視訊 token。M7A 沒有音視訊，因此 Egress 尚無可錄來源。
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
- `POST /api/v1/videos/egress/webhook`（LiveKit JWT + sha256 驗簽）

## 決策

- 播放使用短效 HMAC token；manifest 內每個 segment／字幕 URL 都改寫帶 token，撤權後仍每次查 DB，過期或撤回即 404。
- 校內錄影預設依機構政策；機構 `recordingDefault=off` 時阻擋。校內發佈預設全開，教師可逐件關閉。
- 缺席／事假學生在錄影發布時自動建立補課；完成門檻為影片長度 90%，最低 60 秒。
- 撤回先立即停止播放與 Egress，再列資產逐件刪除；全數成功才標 `deleted`，否則保留 `withdrawn` 與失敗原因。
- 自架 Egress 走本機輸出＋worker 上傳 Garage，避免 Garage HTTP endpoint 不符合 Egress 的 HTTPS S3 要求。

## 驗證

- API integration：政策 off/on、部分更新不覆寫、錄影啟停、重複錄影 409、發布自動補課、播放 manifest／字幕、錯誤 token 401、撤回後 404、刪除收據、跨 org 404。
- Web：課後回放列表、補課百分比、播放器 src 與字幕 track。
- `typecheck`、`eslint`、授權檢查與全量 gates 待本回合收尾執行。
