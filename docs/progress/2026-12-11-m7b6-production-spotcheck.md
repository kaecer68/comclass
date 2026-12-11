# M7B-6 生產 spot check（2026-12-11）

> 這不是 20 堂完整驗收，也不是 30 台實體裝置壓測。目的是用真實 Egress→Garage→API→播放器補足 local synthetic harness 沒涵蓋的生產路徑。

## 環境與樣本

- main：`953e19f`；生產 `https://comclass.goluck.uk`
- 真實錄影：`57c140ae-1e8e-4b04-bfc4-e2513404dd0b`
- 長度：75 秒；大小：14,034,261 bytes
- 來源：教師 Chrome 假攝影機→LiveKit room→Egress→worker ingest→Garage
- HLS：`index.m3u8` 6,806 bytes；`index_00000.ts` 627,732 bytes；4 秒分段
- 字幕：生產未設定 `STT_BASE_URL`，自動字幕沒有產生（`captionsStatus=pending`）。以教師 `PATCH /videos/:id/captions/zh-TW` 寫入 VTT 後，學生 playback-session 取得 `captions[0].status=ready`，VTT 200、`text/vtt`。

## 播放延遲（MacBook → 公開站，非 CDN）

| 端點 | 樣本 | 成功 | p50 | p95 |
|---|---:|---:|---:|---:|
| manifest 序列 | 30 | 30 | 176.6 ms | 225.9 ms |
| 首個 segment 序列 | 30 | 30 | 533.6 ms | 1,201.0 ms |
| manifest 30 併發 | 30 | 30 | 454.8 ms | 1,118.2 ms |
| 首個 segment 30 併發 | 30 | 30 | 8,170.9 ms | 8,857.8 ms |

- 30 併發 segment 全部 200，但 p95 約 8.9 秒，吞吐約 2.3 MB/s。
- 5／10／20／30 併發 segment p50 分別約 1.5／2.5／5.3／8.2 秒，呈線性惡化。
- 目前架構是 API 代理 Garage S3（`getObject` 整段讀入記憶體），沒有 CDN 或 segment 快取；這是併發瓶頸的主要嫌疑，但本次未做 profiling 定論。

## 瀏覽器播放

- Chromium（Playwright）：duration 75.2 秒、`textTracks=1`、播放至 2.37 秒、seek 至 40.8 秒成功。
- WebKit（Playwright native HLS）：duration 75.2 秒、播放至 2.71 秒、seek 至 40 秒成功。
- **不是實體 iPadOS／Android**；本機沒有 `adb`、`idevice_id` 或 booted simulator。

## TURN／NAT／840 埠

- LiveKit 設定：ICE UDP 7882–8121、TURN UDP 3478、relay 30000–30499；`docker port` 已看到完整映射。
- 以 aioice 對 `100.65.194.77:3478`（Tailscale／LAN）做 TURN Allocate：成功，取得 relay `39.12.47.46:30492`。
- 以同一台 MacBook 對公開 IP `39.12.47.46:3478` Allocate：12 秒 timeout，沒有回應。這是同一 NAT 的 hairpin 限制，或路由器沒有把 3478 轉入；**無法據此證明外網 NAT 可用**。
- 瀏覽器強制 relay 沒有成功：LiveKit client 的 server 回應 `iceTransportPolicy=all`，統計選到 host／Tailscale 候選，不是 relay。現有 client 沒有 `forceRelay` 開關。
- 結論：TURN 服務本身可用；**公網 NAT／relay-selected 媒體路徑尚未驗證**。

## 課堂結束刪除房間

- 第一次嘗試（PR #97 後、PR #99 前）：`/end` 回 200，但 `ListRooms` 仍看到房間；根因是 Twirp service 路徑與 `roomCreate` claim 錯，已由 PR #99 修正。
- PR #99 部署後，新建房間 `7ba85f5b-986e-4b2c-9e07-d0a7db44ebd5` 經 `/end` 後從 `ListRooms` 消失。
- 舊測試房 `comclass-49b704e6-...` 仍在 `ListRooms`；對它 `DeleteRoom` 回 500 `could not find object`，屬先前版本留下的 stale room，需另外清理／重啟驗證。


## PR #101 快取與 30 併發重測（2026-12-11 13:30）

已部署 `HlsObjectCache`（128 MB LRU）與 single-flight。

### 伺服器端（API 容器→Caddy loopback，避開單一 MacBook Wi-Fi）

| 測試 | 樣本 | 結果 |
|---|---:|---|
| 30 併發同一個暖 segment | 30 | 200；p50 58 ms、p95 65 ms |
| 30 併發同一個冷 segment（未抓過） | 30 | 200；p50 62 ms、p95 71 ms |
| 30 併發 19 個不同 segment | 30 | 200；p50 72 ms、p95 91 ms |
| 30 併發 1.96 MB 靜態 JS | 30 | 200；p50 178 ms、p95 185 ms |

### 外部單一 MacBook（同一個公開站）

- 30 併發同一個 segment：p95 約 9,968 ms。
- 30 併發 1.96 MB 靜態 JS：p95 約 8,532 ms。

### 解讀

- 伺服器端 30 併發（同 segment／不同 segment）p95 都在 100 ms 內，API、快取、Garage 不是瓶頸。
- 外部單一 MacBook 同時抓 30 份大檔時，靜態 JS 也同樣慢（8.5 秒），因此先前 8.9 秒主要是**單一客戶端 Wi-Fi／路由器路徑**，不是伺服器或 HLS 路徑。
- 這仍**不能**證明 30 台實體裝置的端到端 SLO；需要多台裝置／多個網路路徑實測。但可先把「伺服器容量」與「單一客戶端瓶頸」分開。

### 更新判定

- 伺服器端 30 併發：通過。
- 多裝置端到端 30 併發：未驗，需實體裝置或分散式負載產生器。
- 快取／single-flight 保留；不需要為目前 DEMO 立即上 CDN。

## 判定

M7B-6 仍為 **Conditional**，不能標 Closed：

- 生產真實 ingest、Garage、播放、seek、手動字幕：通過。
- 30 併發 segment p95 8.9 秒：尚未達可接受的使用者體驗，需 CDN／快取或容量調整。
- 公網 TURN/NAT relay、實體 iPadOS／Android、自動 STT：未驗證／環境缺失。
- 自動字幕 E2E 被 `STT_BASE_URL` 空白擋住；本次只驗手動 VTT 發布。

## 重跑

本次量測用臨時 Python／Playwright session，沒有新增產品程式。真實錄影與字幕保留在生產 DB 供後續檢查；若要重跑，需另建課堂、加入媒體、開始／停止錄影，再以 playback-session 量測。
