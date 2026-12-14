# M7B-6 驗收：校內錄影播放、字幕、隔離與撤回（本地合成）

- 產生時間：2026-12-14T01:25:06.154Z
- Harness：`scripts/m7b6-verify/run.ts`
- Git commit（量測時 HEAD）：`e76b00b5b90268ee5e9e5b731e9256e93e4db019`
- 量測時工作樹：有 6 個未提交變更（本輪 harness／報告補件；量測基準仍為上述 commit）
- 樣本數：每段每端點 10 次（另 1 次 warm-up 不計）
- SLO 判定規則：樣本 ≥ 30、失敗率 0、p95 不超過門檻才 PASS；任一未達標即 FAIL。

> **這是 local synthetic 量測，不是生產 20 堂實錄，也不是 S3／CDN 實測。** 播放與字幕走本機 Fastify HTTP；儲存是本機檔案系統的 `VideoStore` 測試替身；Egress 是 deterministic fake，只提供 egressId。

## 環境與方法

- API：buildApiApp() → Fastify listen 127.0.0.1，真實 HTTP 請求
- DB：postgres://127.0.0.1:5432/comclass_test
- 儲存：local filesystem VideoStore adapter（非 S3/CDN）
- 執行環境：node v22.22.2（darwin/arm64）
- HLS：H.264 + AAC（ffmpeg testsrc2 + sine），160x90，2 fps，30 秒分段；4 個長度母帶複製到 20 個錄影前綴。
- 延遲定義：從送出請求到收到回應 body 第一個 chunk（TTFB）。p50/p95 以成功樣本計算，nearest-rank；失敗率另列。
- 分組：5／15／30／45 分鐘各 5 段，共 20 段。

## SLO 判定（實測值 vs 門檻）

已量測項總判定：**PASS**。STT、CDN 與 30 併發不在本 harness 量測範圍，另列為 N/A。

| 指標 | 樣本數（成功／總數） | 量測環境與端點 | p50 | p95 | 門檻 | 判定 |
|---|---:|---|---:|---:|---:|---|
| playback-session | 200（200／200） | POST /api/v1/videos/:id/playback-session（127.0.0.1 Fastify） | 3.6 ms | 14.1 ms | ≤ 500 ms | PASS |
| manifest | 200（200／200） | 帶 token 取得 index.m3u8（含改寫；127.0.0.1 Fastify） | 1.7 ms | 5.8 ms | ≤ 300 ms | PASS |
| 首個 segment | 200（200／200） | manifest 後第一個 .ts 完成（TTFB；127.0.0.1 Fastify） | 1.6 ms | 5.3 ms | ≤ 1500 ms | PASS |
| 字幕 VTT 下載 | 200（200／200） | GET /api/v1/videos/:id/captions/:lang.vtt（127.0.0.1 Fastify） | 2.4 ms | 8.6 ms | ≤ 300 ms | PASS |
| STT 產生耗時 | — | — | — | — | — | N/A |
| 30 併發 segment／CDN | — | — | — | — | — | N/A（未驗） |
| 客戶端瀏覽器播放延遲 | — | — | — | — | — | N/A |

未量測項原因：

- **STT 產生耗時**：本輪未設定 STT provider；字幕是 syntheticVtt 直接產生，沒有 STT 背景工作。
- **30 併發 segment／CDN**：本 harness 是單一 loopback 序列量測，沒有 30 個獨立客戶端，也沒有 CDN。生產伺服器端 30 併發另見 spotcheck，但同樣不是 30 台實體裝置或 CDN 實測。
- **客戶端瀏覽器播放延遲**：量測到 API 回應（TTFB），不含瀏覽器 hls.js／原生 HLS 解碼、網路與 Wi-Fi 成本。

## 播放延遲（依長度分組）

**playback-session（門檻 p95 ≤ 500 ms）**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 | 判定 |
|---|---:|---:|---:|---:|---:|---:|---|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 3.8 ms | 17.7 ms | PASS |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 3.5 ms | 14.1 ms | PASS |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 3.7 ms | 14.3 ms | PASS |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 3.3 ms | 8.4 ms | PASS |

**manifest（門檻 p95 ≤ 300 ms）**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 | 判定 |
|---|---:|---:|---:|---:|---:|---:|---|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 1.7 ms | 7.8 ms | PASS |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 5.8 ms | PASS |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 8.0 ms | PASS |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 1.7 ms | 4.1 ms | PASS |

**首個 segment（門檻 p95 ≤ 1500 ms）**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 | 判定 |
|---|---:|---:|---:|---:|---:|---:|---|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 4.3 ms | PASS |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 1.5 ms | 4.4 ms | PASS |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 1.5 ms | 5.6 ms | PASS |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 6.0 ms | PASS |

## 字幕 SLO（VTT 下載，獨立統計）

- 本節只量 VTT 下載延遲。STT 產生耗時是背景工作，本輪沒有 provider，標 N/A。

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 | 判定 |
|---|---:|---:|---:|---:|---:|---:|---|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 2.4 ms | 19.0 ms | PASS |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 2.2 ms | 6.6 ms | PASS |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 2.4 ms | 8.6 ms | PASS |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 2.5 ms | 7.7 ms | PASS |

## 每段 GB／ingest／轉檔／STT／CDN

- GB 採十進位（1 GB = 10^9 bytes）；另列 MiB（1 MiB = 2^20 bytes）。
- GB 來源：每段實際寫入物件存放的 HLS 物件總位元組（以 `listKeys` 核對），非母帶假設值。
- ingest 定義：從母帶檔案讀出並寫入本機檔案系統 VideoStore 的實際耗時；不是 LiveKit Egress→Garage 的生產 ingest。
- 轉檔定義：ffmpeg 合成 HLS 母帶的實際轉檔耗時；4 個母帶各由 5 段共用，因此每段分攤 = 母帶轉檔秒 / 5。不是 LiveKit Egress 的實際轉檔。
- STT：本輪未設定 STT provider；字幕是 syntheticVtt 直接產生，沒有 STT 背景工作。
- CDN：本 harness 沒有 CDN；播放直接由本機 API 回應，未經邊緣快取。
- 合成母帶重複方式：20 段 = 4 個母帶（5／15／30／45 分鐘）各複製 5 份到不同錄影前綴；內容相同，只有前綴與錄影 ID 不同。

| # | 班 | 長度（分） | 時長（秒） | HLS 物件 | GB（10^9 B） | MiB | ingest（秒） | 轉檔（秒／段） | STT（秒） | CDN（GB） |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| 1 | A1 | 5 | 300 | 11 | 0.0017 | 1.66 | 0.005 | 0.079 | N/A | N/A |
| 2 | A1 | 15 | 900 | 31 | 0.0052 | 4.97 | 0.009 | 0.191 | N/A | N/A |
| 3 | A1 | 30 | 1800 | 61 | 0.0104 | 9.92 | 0.022 | 0.372 | N/A | N/A |
| 4 | A1 | 45 | 2700 | 91 | 0.0156 | 14.89 | 0.030 | 0.557 | N/A | N/A |
| 5 | A1 | 5 | 300 | 11 | 0.0017 | 1.66 | 0.004 | 0.079 | N/A | N/A |
| 6 | A1 | 15 | 900 | 31 | 0.0052 | 4.97 | 0.010 | 0.191 | N/A | N/A |
| 7 | A1 | 30 | 1800 | 61 | 0.0104 | 9.92 | 0.021 | 0.372 | N/A | N/A |
| 8 | A1 | 45 | 2700 | 91 | 0.0156 | 14.89 | 0.030 | 0.557 | N/A | N/A |
| 9 | A1 | 5 | 300 | 11 | 0.0017 | 1.66 | 0.004 | 0.079 | N/A | N/A |
| 10 | A1 | 15 | 900 | 31 | 0.0052 | 4.97 | 0.013 | 0.191 | N/A | N/A |
| 11 | A2 | 30 | 1800 | 61 | 0.0104 | 9.92 | 0.020 | 0.372 | N/A | N/A |
| 12 | A2 | 45 | 2700 | 91 | 0.0156 | 14.89 | 0.036 | 0.557 | N/A | N/A |
| 13 | A2 | 5 | 300 | 11 | 0.0017 | 1.66 | 0.006 | 0.079 | N/A | N/A |
| 14 | A2 | 15 | 900 | 31 | 0.0052 | 4.97 | 0.010 | 0.191 | N/A | N/A |
| 15 | A2 | 30 | 1800 | 61 | 0.0104 | 9.92 | 0.021 | 0.372 | N/A | N/A |
| 16 | A2 | 45 | 2700 | 91 | 0.0156 | 14.89 | 0.031 | 0.557 | N/A | N/A |
| 17 | A2 | 5 | 300 | 11 | 0.0017 | 1.66 | 0.006 | 0.079 | N/A | N/A |
| 18 | A2 | 15 | 900 | 31 | 0.0052 | 4.97 | 0.011 | 0.191 | N/A | N/A |
| 19 | A2 | 30 | 1800 | 61 | 0.0104 | 9.92 | 0.019 | 0.372 | N/A | N/A |
| 20 | A2 | 45 | 2700 | 91 | 0.0156 | 14.89 | 0.030 | 0.557 | N/A | N/A |
| 合計 | — | — | 28500 | 970 | 0.1648 | 157.16 | 0.338 | 5.994（4 母帶合計） | N/A | N/A |

### 依長度彙總

| 長度 | 段數 | GB | MiB | ingest 合計（秒） | ingest 平均（秒） | 母帶轉檔（秒） | 每段分攤（秒） | 備註 |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 5 | 5 | 0.0087 | 8.29 | 0.025 | 0.005 | 0.395 | 0.079 | 本次轉檔 |
| 15 | 5 | 0.0260 | 24.83 | 0.053 | 0.011 | 0.953 | 0.191 | 本次轉檔 |
| 30 | 5 | 0.0520 | 49.62 | 0.103 | 0.021 | 1.862 | 0.372 | 本次轉檔 |
| 45 | 5 | 0.0780 | 74.43 | 0.157 | 0.031 | 2.784 | 0.557 | 本次轉檔 |

## 跨班／跨機構隔離

- 非修課學生（另一班）請求 20 段：成功 0 次，狀態分佈 {"404":20}。
- 另一 org 使用者請求 20 段：成功 0 次，狀態分佈 {"404":20}。
- 同 org 但未修課學生請求 20 段：成功 0 次，狀態分佈 {"404":20}。
- `/me/recordings` 交叉洩漏：0 次。
- 無效 token：{"401":1}；過期 token：{"401":1}；錯綁 videoId token：{"401":1}。

## 撤回與刪除（spot check 2 段）

- 撤回後新 playback-session：{"404":2}
- 撤回後舊 token manifest／segment／字幕：{"manifest":{"404":2},"segment":{"404":2},"captions":{"404":2}}
- 撤回後 delete-receipt：104 件資產，全部 pending = true
- 執行真實 worker `processPendingDeletionAssets`（3 輪）：deleted 104、failed 0、skipped 0。此為測試 DB 全域佇列總數，可能含同 DB 先前 harness 執行殘留；本輪以兩段錄影的 receipt 為準。
- 刪除後 receipt：status=`deleted`，全部 deleted = true，deletedAt 非空 = true，completedAt 非空 = true

## 撤回快取與 24 小時刪除 SLA（M7B-6a 補件）

- 撤回清除本副本快取：`HlsObjectCache.deleteByPrefix()`（`apps/api/src/modules/video/hls-cache.ts`）由撤回路由在資料庫狀態更新成功後呼叫，前綴為 `recordings/<orgId>/<recordingId>/`（`apps/api/src/modules/video/routes.ts`）。
- 快取 key 是 `hls_prefix + 相對路徑`；字幕物件位於 `.../captions/`，目前不經此快取。
- 載入中 purge：`purgeEpoch` 遞增；purge 當下仍在載入的請求不會把結果寫回快取。
- **多副本限制**：每個 API replica 各自持有獨立記憶體快取，`deleteByPrefix` 只清本副本；跨副本仍需 TTL、replica 重啟或共用快取。播放路由每次請求都查 DB 狀態，撤回後不論快取狀態一律 404。
- **24 小時刪除 SLA**：首次刪除失敗時錄影維持 `withdrawn`、asset 為 `failed`（保留 `attempts`、`lastError`、`nextAttemptAt`）；退避時間未到不重試；重試成功才標 `deleted`；收據保留 `deletionDueAt`；已完成或已刪除的資產不得被重設。
- 對應測試位置：
  - `apps/api/src/__tests__/hls-cache.test.ts`：deleteByPrefix 前綴隔離、載入中 purge 不快取。
  - `apps/api/src/__tests__/m7b-video.integration.test.ts`：「撤回時清除本副本 HLS 快取，且不影響其他錄影」。
  - `apps/worker/src/__tests__/video-deletion.test.ts`：「24 小時 SLA：首次失敗維持 withdrawn，退避後重試成功才標 deleted」與退避上限測試。

### 本次 gate 執行結果

| 指令 | 結束時間 | exit | 測試數 | 通過 | 失敗 | 未執行 |
|---|---|---:|---:|---:|---:|---:|
| `pnpm --filter @comclass/api exec vitest run src/__tests__/hls-cache.test.ts src/__tests__/m7b-video.integration.test.ts` | 2026-12-14T01:23:47.477448Z | 0 | 10 | 10 | 0 | 0 |
| `pnpm --filter @comclass/worker exec vitest run src/__tests__/video-deletion.test.ts` | 2026-12-14T01:23:58.382143Z | 0 | 7 | 7 | 0 | 0 |

| 測試檔 | 測試名稱 | 結果 |
|---|---|---|
| apps/api/src/__tests__/hls-cache.test.ts | 命中後不再呼叫 loader | passed |
| apps/api/src/__tests__/hls-cache.test.ts | 同一 key 的並行請求只載入一次 | passed |
| apps/api/src/__tests__/hls-cache.test.ts | 超過容量時淘汰最久未使用項目 | passed |
| apps/api/src/__tests__/hls-cache.test.ts | 過大物件不快取 | passed |
| apps/api/src/__tests__/hls-cache.test.ts | deleteByPrefix 只清除指定錄影前綴 | passed |
| apps/api/src/__tests__/hls-cache.test.ts | 載入期間 deleteByPrefix 的結果不會寫回快取 | passed |
| apps/api/src/__tests__/m7b-video.integration.test.ts | 政策、錄影啟停、發布、播放、補課與撤回刪除 | passed |
| apps/api/src/__tests__/m7b-video.integration.test.ts | 撤回時清除本副本 HLS 快取，且不影響其他錄影 | passed |
| apps/api/src/__tests__/m7b-video.integration.test.ts | 教師結束課堂時刪除 LiveKit 房間 | passed |
| apps/api/src/__tests__/m7b-video.integration.test.ts | 只在已進班時簽發 LiveKit token，且學生未獲發言權不可發布 | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 重試失敗資產，全部刪除後才標 deleted | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 24 小時 SLA：首次失敗維持 withdrawn，退避後重試成功才標 deleted | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 零資產撤回仍會完成，並清除本機 HLS | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | ready 錄影在字幕完成後清本機；STT 待產時保留 | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 清理窗口超過 100 筆仍會前進 | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 保留期到期會排入刪除並完成 | passed |
| apps/worker/src/__tests__/video-deletion.test.ts | 退避時間遞增且不超過 30 分鐘 | passed |

## 限制與不能由此 harness 宣稱的項目

- 不得宣稱「生產環境 20 堂實錄通過」。
- 不得宣稱 CDN／S3 儲存延遲或成本已驗證。
- 不得宣稱 Hub／公開觀課／observer 同意流程已完成。
- 不得宣稱單一學生中途踢出、即時撤權在媒體層生效。
- 不得宣稱全量撤回 SLA 或 24 小時刪除 SLA 已統計。
- 不得宣稱 STT 產生耗時已驗（本輪沒有 STT provider）。
- 不得宣稱 CDN、邊緣快取或 30 台實體裝置端到端已驗。
- 不得把本 harness 的 ingest／轉檔秒當成 LiveKit Egress 或生產 S3 的效能。

## 重跑

```bash
pnpm install
pnpm verify:m7b6 -- --samples 10 \
  --out docs/progress/2026-12-11-m7b6-verification.json \
  --md docs/progress/2026-12-11-m7b6-verification.md \
  --gate-results docs/progress/2026-12-11-m7b6-verification-gates.json
```

`--gate-results` 由 `pnpm --filter @comclass/api exec vitest run ... --reporter=json --outputFile=...` 的輸出轉成 `{ command, finishedAt, exitCode, cases[] }` 陣列；沒有提供時報告只列測試位置，不列即時結果。

