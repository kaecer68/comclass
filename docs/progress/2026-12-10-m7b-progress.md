# M7B 錄影與校內複習進度（2026-12-10）

## 目前切片

- **M7B-1（本次）**：資料模型、機構影音政策、錄影生命週期 API、播放 token、HLS proxy、字幕、補課指派與進度、撤回與刪除收據、教師錄影面板、學生課後回放頁。
- **M7B-0（本次）**：LiveKit server 與 Caddy `/livekit` 路由、課堂 token API、教師／學生音視訊面板。Egress 共享 volume 與 worker 上傳仍待 M7B-2。
- **M7B-2（待接）**：Egress 啟動／停止 websocket webhook、共享 volume、worker 上傳 Garage、失聯對帳。
- **M7B-3（完成，main `744f71a`）**：音訊抽取、STT adapter、VTT、教師校訂；STT 未設定時不影響播放。
- **M7B-4／5（部分完成）**：播放器、續看、缺席自動補課已做；iPadOS Safari／Android Chrome 實機與生產 24h 刪除 SLA 統計尚待驗。刪除退避邏輯已有測試（見 M7B-6a）。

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

### M7B-4／M7B-5（2026-12-10）

- 播放器接受補課伺服器進度作續看種子；本地 `localStorage` 與伺服器取最大值，避免換裝置重看。僅補課錄影回寫進度。
- 撤回改非同步刪除：`video_deletion_assets` 先以 `pending` 排入，收據附 `deletionDueAt`（撤回 + 24 小時）。
- migration 0024：新增 `next_attempt_at`、`updated_at` 與 `list_pending_video_deletion_assets()`；worker 每 60 秒跨 org 取待刪除資產。
- worker 逐件刪 HLS／字幕／逐字稿／縮圖，成功標 `deleted`；失敗以 2／4／8／16 分鐘退避，最多 5 次。全部成功才將錄影標 `deleted` 並完成收據。
- 新增 `POST /videos/:id/delete-retry`；錄影面板對 `withdrawn` 顯示「重試刪除」。
- 生產 E2E：撤回錄影 `8bf1c921...` 後 7 秒內 18 件資產全數刪除，錄影 `status=deleted`；舊 playback token 的 manifest 與字幕皆 404，學生列表為 0。
- 裝置設定檔驗證：Playwright WebKit（iPad gen 7）與 Chromium（Pixel 7）均可載入 57.8 秒 HLS、seek 至中段續播、載入 2 條 WebVTT 字幕；新 context 以伺服器進度 10 秒作續看起點。**尚未取得實體 iPad／Android 裝置，實機驗收待補。**
- 測試後已撤回生產測試錄影；字幕與資產已由刪除 worker 清除。

### M7 提交前 M4 審查（2026-12-10）

- MiniMax-M4 唯讀審查 `e753ac9..3813347`，結論 Conditional Accept：P0 4、P1 12、P2 16；報告見 `docs/review/2026-12-10-m7-m4-review.md`。
- 已修 P0：
  - ingest／字幕上傳前以 `FOR SHARE` 重查錄影狀態；撤回與上傳序列化，避免撤回後才寫入 S3。
  - 撤回清理本機 `egress_out` 目錄；`ready`／`failed` 本機副本由 cleanup scan 清理；零資產撤回以收據 `queuedAt` 判定完成，不再永久停在 `withdrawn`。
  - 上傳鎖改 `FOR UPDATE` 並逐檔上傳，避免鎖升級死鎖與整支錄影讀入記憶體。
  - `local_cleaned_at` 標記已清目錄，避免清理窗口永遠停在最舊 100 筆；撤回中仍每 tick 重掃，零資產 finalize 留 15 分鐘給 Egress 收尾。
  - 本機清理失敗不會阻擋 S3 刪除佇列；worker 加入 group 0，才能刪除 egress 以 1001:0 建立的目錄。
  - `egress_ended` webhook 只允許 `requested/recording/processing` 轉 `processing`，不得復活 `ready/deleted`。
- 同步修 P1：`delete-retry` 不重設已刪除資產；刪除重試延長至 24 小時（退避上限 30 分）；LiveKit 學生／observer 名稱改用 `anonAlias`；API 的 `LIVEKIT_EGRESS_LOCAL_PREFIX` 預設改 `/out`。
- 尚未修：補課進度可被 seek／任意 POST 繞過、自動補課觸發鏈、REST/WS 發言權同步、LiveKit token 撤銷、同意／保留期死碼、TURN 容量與映射、HLS fMP4。

### M7 M4 完整複審 P1 批次（2026-12-10）

- P1-1 補課進度改累計：`last_position_seconds` + 依經過時間限速，單次最多 30 秒；短片門檻 `min(duration,max(60,90%))`，58 秒錄影門檻為 58 秒。
- P1-2 補課自動指派：worker 標 `ready` 時在同交易依 absent/excused 名單建立；教師可對名冊內未進班學生直接標缺席，出席名單會列出缺漏名冊學生。
- P1-3 發言權：教師面板一律走 REST；REST 授權/撤銷後發布 `speaking` 外部訊號，realtime actor 立即套用。
- P1-4 LiveKit：REST 授權/撤銷同步呼叫 `UpdateParticipant` 更新 `canPublish`（失敗只記 log）；教師 UI 結束課堂改走 `POST /sessions/:id/end`，該路由先發 realtime ended 訊號、再呼叫 `DeleteRoom`（5 秒 timeout）；Twirp service 為 `livekit.RoomService`，DeleteRoom JWT 需 `roomCreate`。生產實測修正後房間會立即斷線。單一學生中途移出仍無 API（P2／M7A 後續）。
- P1-5 同意／Hub：Hub 發佈控制項標示 M8 尚未生效並停用，避免學期內誤稱已具同意閘門；實際 Hub 發佈留 M8。
- P1-6 保留期：migration 0026 `list_expired_video_recordings()`；worker 到期排入同一刪除佇列並完成 `deleted`。
- P1-7 出席區間：migration 0026 先合併重複 open 區間，再加 `(session_id,user_id) WHERE left_at IS NULL` 唯一索引；兩處開區間改 `onConflictDoNothing`。
- P1-11 LiveKit：ICE UDP 擴為 7882-8121（240 埠）；TURN relay 30000-30499（500 埠）映射；隔離測試 500 埠可建立。
- P1-12 HLS：manifest 改寫支援 `#EXT-X-MAP`/`#EXT-X-KEY` URI；絕對 URL 不附加 token。
- 另修：session 建立前檢查 join/pairing code 衝突，避免測試與高課堂數下 500。

## 決策

- LiveKit 以單節點自架：TCP 7880/7881、UDP 7882–7892、TURN UDP 3478；Caddy `handle_path /livekit/*` 去前綴。`LIVEKIT_URL` 用 HTTPS／WSS 公開路徑。
- Token 由 API 簽發；教師可發布攝影機／麥克風，學生需教師發言授權才可發布；身分綁 session participant。

- 播放使用短效 HMAC token；manifest 內每個 segment／字幕 URL 都改寫帶 token，撤權後仍每次查 DB，過期或撤回即 404。
- 校內錄影預設依機構政策；機構 `recordingDefault=off` 時阻擋。校內發佈預設全開，教師可逐件關閉。
- 缺席／事假學生在錄影發布時自動建立補課；完成門檻為影片長度 90%，最低 60 秒。
- 撤回先停止播放與 Egress，再將資產排入刪除佇列；worker 逐件刪除，全數成功才標 `deleted`，失敗保留 `withdrawn` 與收據錯誤。
- 自架 Egress 走本機輸出＋worker 上傳 Garage，避免 Garage HTTP endpoint 不符合 Egress 的 HTTPS S3 要求。

## 驗證

- API integration：政策 off/on、部分更新不覆寫、錄影啟停、重複錄影 409、發布自動補課、播放 manifest／字幕、錯誤 token 401、撤回後 404、刪除收據、跨 org 404。
- Web：課後回放列表、補課百分比、播放器 src 與字幕 track。
- LiveKit token：未進班 403／學生未授權 `canPublish=false`／教師 `canPublish=true`；JWT issuer 與 room grant 驗證。
- 以登入帳號持課堂 WS token 加入的訪客學生，可用該 token 換取 LiveKit token；token 的 sessionId／org 不符回 403。
- 生產實測：教師以 Chrome 假攝影機加入，local video 1280×720 readyState=4；LiveKit Twirp 經 Caddy 回 401（路由可達）。
- M7B-4／5：API 116、worker 30 測試綠；iPad WebKit／Pixel Chromium 設定檔 HLS seek 與字幕載入成功；生產撤回後 7 秒完成 18 件資產刪除。
- 已知限制：尚無實體 iPadOS Safari／Android Chrome 裝置可測。
- TURN relay 預設範圍為 30000–40000。曾嘗試在 compose 映射整段 1 萬個 UDP 埠，OrbStack 建立映射時卡住並使 LiveKit 無法啟動，已回復；需另設計 host network 或較小範圍映射，再以 NAT 後裝置驗證。
- 修復 realtime room lease：最後一個 WebSocket 離線時釋放 Redis lease 與 actor，避免 2 replica 下其他節點永遠收到 4409；新增整合測試（owner 離線後另一節點可接手）。
- M7B-0 全量 gates 綠；API 116、web 55、realtime 30、worker 23、db 8、contracts 33。

## M7B-6 快取與併發（2026-12-11）

- PR #101：HLS segment LRU 128MB＋single-flight；HLS route 先驗權限/狀態，再從快取取物件。
- 伺服器端 30 併發：同 segment p95 65ms、冷 segment 71ms、19 個不同 segment 91ms；30 個 1.96MB 靜態檔 p95 185ms。
- 外部單一 MacBook 30 併發仍慢（segment p95 約 10s、靜態檔 p95 約 8.5s）；同一瓶頸在單一客戶端 Wi-Fi／路由，不是 API/Garage。
- 仍不能宣稱 30 台實體裝置端到端通過。

### M7B-6a 補件與重跑（2026-12-14）

- **基準 commit**：main `e76b00b`。PR #115（`286e5b4`，撤回清除 HLS 快取、24h 刪除 SLA 測試）與 PR #116（`e76b00b`，M7-UX 收尾與審查修正）已併入。`verify:m7b6` 以 e76b00b 為 HEAD 重跑；本輪 harness／報告修改在量測時尚未提交，報告已記 `workingTreeDirty=true` 與量測基準 commit。報告 commit 是此基準之後的補件 commit。
- **harness 修正**（只動驗收工具，不動產品行為）：
  - `scripts/m7b6-verify/ffmpeg.ts`：記錄 ffmpeg 母帶轉檔秒，並把紀錄寫在母帶目錄外，避免 meta 檔被當成 HLS 物件。
  - `scripts/m7b6-verify/run.ts`：記錄每段實際寫入物件數與 bytes（GB 用十進位 10^9 B，另列 MiB）、ingest 秒、母帶轉檔秒；新增 SLO 判定表、每段 GB／ingest／轉檔／STT／CDN 表、測試 gate 結果表。
  - `scripts/m7b6-verify/README.md`：補上新參數與量測定義。
  - 報告與 gate 原始資料：`docs/progress/2026-12-11-m7b6-verification.{md,json}`、`docs/progress/2026-12-11-m7b6-verification-gates.json`。
- **重跑結果**（local synthetic，20 段，每段每端點 10 次；每端點 200 樣本、0 失敗）：
  - playback-session p95 14.1 ms（門檻 500 ms）PASS。
  - manifest p95 5.8 ms（門檻 300 ms）PASS。
  - 首個 segment p95 5.3 ms（門檻 1500 ms）PASS。
  - VTT 下載 p95 8.6 ms（門檻 300 ms）PASS。
  - STT 產生耗時 N/A（未設 provider）；CDN 與 30 併發 N/A（未驗）。
  - 隔離：跨班、跨 org、同 org 未修課各 20 次請求，成功 0 次（全 404）；`/me/recordings` 洩漏 0；無效／過期／錯綁 token 皆 401。
  - 撤回 spot check 2 段：新 playback-session 404、舊 token manifest／segment／字幕 404、104 件資產 pending→deleted、收據 `deleted` 且 completedAt 非空。
  - 逐段容量與時間：20 段合計 0.1648 GB（157.16 MiB）、970 個 HLS 物件、ingest 合計 0.338 秒、4 個母帶轉檔合計 5.994 秒（每段分攤見報告）。STT N/A、CDN GB N/A。
  - 合成方式：4 個母帶（5／15／30／45 分鐘）各複製 5 份到不同錄影前綴，共 20 段；不是 20 堂真實課堂。
- **撤回快取**：`HlsObjectCache.deleteByPrefix(prefix)`；撤回路由更新狀態後以 `recordings/<org>/<id>/` 清除本副本。載入中跨越 purge 的結果不寫回快取；快取 key 是 `hls_prefix` + 相對路徑，字幕在 `.../captions/` 不經此快取。
- **多副本限制**：每個 API replica 有獨立記憶體快取，`deleteByPrefix` 只清本副本；跨副本仍需 TTL、replica 重啟或共用快取。播放路由每次查 DB 狀態，撤回後一律 404。
- **24 小時刪除 SLA**：首次失敗維持 `withdrawn`、asset 為 `failed`（`attempts=1`、保留 `lastError`、`nextAttemptAt` 為 2 分鐘後）；退避未到不重試；重試成功才標 `deleted`，`deletionDueAt` 保留、`deletedAt` 不晚於到期時間；已刪除與完成後重跑的資產不重設。
- **測試與 gate**：
  - 快取／撤回／刪除 focused gate：`apps/api/src/__tests__/hls-cache.test.ts`（6）、`apps/api/src/__tests__/m7b-video.integration.test.ts`（4）、`apps/worker/src/__tests__/video-deletion.test.ts`（7），合計 17 passed。
  - 全量：API 30 檔 127 tests、worker 8 檔 35 tests，全數通過。
  - `@comclass/m7b6-verify` typecheck、變更 harness 檔 eslint、`check:zh-hant` 通過。
- 本輪不含前端與 M7 進階功能（雙師／聯邦／觀課／TURN 443），未部署、未連生產 DB/S3、未重跑生產 spotcheck。

### M7B-6 已驗／未驗／不得宣稱總表（2026-12-14）

| 類別 | 項目 | 狀態 | 依據與限制 |
|---|---|---|---|
| 已驗 | 20 段合成錄影的播放與字幕 SLO | 已驗（本地合成） | 每端點 200 樣本、0 失敗；p95 皆低於 §7 門檻 |
| 已驗 | 跨班／跨 org／同 org 未修課隔離 | 已驗 | 各 20 次成功 0；token 401；`/me/recordings` 0 洩漏 |
| 已驗 | 撤回即時 404、刪除收據、worker 刪除 | 已驗（spot check 2 段） | 104 件資產全部 deleted；收據 completed |
| 已驗 | 撤回清除本副本 HLS 快取 | 已驗 | 單元＋整合測試；載入中 purge 不快取 |
| 已驗 | 24h 刪除 SLA 退避邏輯 | 已驗 | worker 測試：失敗維持 withdrawn、退避後成功才 deleted |
| 已驗 | 既有 API／worker 測試 | 已驗 | API 127、worker 35 全通過 |
| 未驗（M7B-6b → M10／試點） | 20 堂真實課堂錄影 | 未驗 | 本輪全是 4 個合成母帶複製 |
| 未驗（M7B-6b → M10／試點） | 實體 iPadOS Safari／Android Chrome | 未驗 | 只有 Playwright WebKit／Chromium 設定檔，無實體裝置 |
| 未驗（M7B-6b → M10／試點） | 30 台裝置端到端併發 | 未驗 | 只有單機 loopback 與單一 MacBook 外部測試 |
| 未驗（M7B-6b → M10／試點） | CDN／邊緣快取 | 未驗 | 本輪儲存是本機檔案系統，沒有 CDN |
| 未驗（M7B-6b → M10／試點） | 公網 NAT／TURN relay-selected | 未驗 | TURN Allocate 成功，但公開 IP 3478 timeout；client 無 forceRelay |
| 未驗（M7B-6b → M10／試點） | 自動 STT 產生耗時 | 未驗 | 生產未設 `STT_BASE_URL`；本輪字幕是 synthetic VTT |
| 未驗（M7B-6b → M10／試點） | 生產全量 24h 刪除 SLA 統計 | 未驗 | 只有退避邏輯測試與 2 段 spot check |
| 未驗（M7B-6b → M10／試點） | 多副本快取跨副本一致 | 未驗 | 只清本副本；需 TTL／重啟／共用快取驗證 |
| 未驗（M7B-6b → M10／試點） | 單一學生中途踢出、媒體層即時撤權 | 未驗 | 產品尚無此 API |
| 不得宣稱 | M7B Gate 全綠或 Closed | 不得宣稱 | 6b 項目未驗 |
| 不得宣稱 | 生產 20 堂實錄通過 | 不得宣稱 | 本輪為合成資料 |
| 不得宣稱 | CDN／S3 延遲、成本、30 台容量 | 不得宣稱 | 未量測 |
| 不得宣稱 | TURN 公網／NAT 穿透已驗 | 不得宣稱 | 只驗到 TURN 服務與 LAN Allocate |
| 不得宣稱 | STT 已驗 | 不得宣稱 | 無 provider |

**最終結論：M7B-6a 完成；M7B-6b 未驗（轉 M10／試點）。**
