# M7B-6 生產 spot check（2026-12-11）

> **資料日期：2026-12-11；基準 main `953e19f`。**
> **2026-12-14（`e76b00b`）M7B-6a 補件時沒有重跑本 spot check。** 原因：本輪禁止連生產 DB/S3、禁止部署；重跑需另建課堂、加入媒體、開始／停止錄影，會產生新的生產資料。以下數字一律是 2026-12-11 的歷史量測，不代表 `e76b00b` 的生產行為。PR #115 只改 API 撤回快取與測試，PR #116 是前端修正；兩者不改寫下列延遲數字的解讀，但也不能當成新程式的實測。
>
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

## 判定（2026-12-11 歷史；2026-12-14 未重跑）

當日 spot check 的個別結果：

- 生產真實 ingest→Garage→播放→seek→手動字幕：通過（單段 75 秒真實錄影）。
- 伺服器端 30 併發（API→Garage，經 128 MB 快取）：p95 約 65–91 ms，通過。
- 外部單一 MacBook 30 併發：segment p95 約 9.97 秒、靜態 JS 約 8.53 秒，未達使用者體驗；瓶頸在單一客戶端 Wi-Fi／路由，不是伺服器。
- 30 台實體裝置端到端：未驗。
- 公網 TURN／NAT relay-selected：未驗（TURN 服務可用、LAN Allocate 成功、公開 IP 3478 timeout、client 沒有 forceRelay 開關）。
- 實體 iPadOS／Android：未驗（只有 Playwright WebKit／Chromium 設定檔）。
- 自動 STT：未驗（生產 `STT_BASE_URL` 空白；只驗手動 VTT 發布）。
- 生產全量 24h 刪除 SLA：未驗（只撤回 2 段與單元／整合測試）。

### 對照 M7B-6a／6b

| 項目 | 2026-12-11 結果 | 2026-12-14 狀態 |
|---|---|---|
| 生產 Egress→Garage→播放→seek | 通過（單段） | 一小部分生產路徑已驗；不是 20 堂 |
| 手動 VTT 發布與下載 | 通過（單段） | 已驗（手動）；自動 STT 未驗 |
| 伺服器端 30 併發（API／快取） | 通過 | 已驗（伺服器端），不代表 30 台裝置 |
| 外部單一 MacBook 30 併發 | 未達（p95 約 10 秒） | 未驗（瓶頸在單一客戶端） |
| 30 台實體裝置／CDN／多網路路徑 | 未測 | 未驗（M7B-6b → M10／試點） |
| 公網 TURN／NAT relay-selected | 未驗 | 未驗（M7B-6b） |
| 實體 iPadOS／Android | 未驗 | 未驗（M7B-6b） |
| 自動 STT 產生 | 未驗 | 未驗（M7B-6b） |
| 生產全量 24h 刪除 SLA | 未驗 | 未驗（M7B-6b）；邏輯測試已過 |
| 多副本快取跨副本 | 未測 | 未驗（M7B-6b） |

不得宣稱：

- M7B-6b 或 M7B Gate 全綠／Closed。
- 生產 20 堂實錄通過。
- 30 台實體裝置端到端或 CDN 容量已驗。
- 自動 STT 已驗。
- 公網 TURN／NAT 穿透已驗。
- 2026-12-11 的數字是 `e76b00b` 的重跑結果。

**最終結論：M7B-6a 完成；M7B-6b 未驗（轉 M10／試點）。不得把本文件的 2026-12-11 數字當成 `e76b00b` 的重跑結果，也不得據此宣稱 M7B-6b 或 M7B Gate 完成。**

## 重跑

本次量測用臨時 Python／Playwright session，沒有新增產品程式。真實錄影與字幕保留在生產 DB 供後續檢查；若要重跑，需另建課堂、加入媒體、開始／停止錄影，再以 playback-session 量測。
