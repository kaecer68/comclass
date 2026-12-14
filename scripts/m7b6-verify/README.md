# M7B-6 驗收 harness（本地合成）

這個 harness 驗證 M7B 的「校內錄影、播放、字幕、跨班／跨機構 0 洩漏、撤回與刪除」。
**它是 local synthetic 量測，不是生產 20 堂實錄，也不是 S3／CDN 實測。**

## 前提

- 本機 Postgres 測試 DB（預設 `postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test`），migrations 0001–0026 已套用。
- `ffmpeg` 在 PATH。
- 已執行 `pnpm install`。

## 執行

```bash
pnpm verify:m7b6 -- --samples 10 \
  --out docs/progress/2026-12-11-m7b6-verification.json \
  --md  docs/progress/2026-12-11-m7b6-verification.md
```

可用參數：

- `--samples <n>`：每段每端點的樣本數（預設 10；另有 1 次 warm-up 不計）。
- `--run-id <id>`：資料目錄與標記用的執行 ID。
- `--data-dir <dir>`：本機物件與 Egress 目錄（預設 `$TMPDIR/comclass-m7b6-verify/runs/<run-id>`）。
- `--out <json>`、`--md <md>`：輸出位置。
- `--gate-results <json>`：把測試即時結果併入報告（選用）。格式是 `[{ command, finishedAt, exitCode, cases: [{ file, title, status, durationMs? }] }]`。

## 做法

1. 用既有 `buildApiApp()` 接真實測試 DB，並以本地檔案系統實作產品的 `VideoStore` 介面（生產是 Garage S3）；Egress 用 deterministic fake 只回傳 ID。所有量測都走真實 Fastify HTTP 路由。
2. 建兩個 org、兩個班、修課學生、非修課學生、另一 org 使用者。
3. 用既有 `POST /sessions/:id/recordings`、`POST /videos/:id/stop` 建立 20 段錄影；ffmpeg 生成 5／15／30／45 分鐘 HLS 母帶（合成畫面與音訊），複製到 20 個錄影前綴；字幕為合成 VTT。
4. 量測 playback-session、manifest TTFB、首個 segment TTFB、字幕 VTT TTFB；p50/p95 用 nearest-rank（成功樣本），失敗率另列，並按長度分組。
   - 同時記錄每段 HLS 物件數與位元組（GB 採十進位 10^9 B，另列 MiB）、寫入本機 `VideoStore` 的 ingest 秒、ffmpeg 母帶轉檔秒（4 個母帶各由 5 段分攤）。這些是合成替身的量測，不是生產 Egress／S3 的效能。
   - VTT 下載與 STT 產生分開；本 harness 沒有 STT provider，STT 欄位固定 `N/A`。沒有 CDN，CDN 欄位固定 `N/A`。
   - 報告另列 SLO 判定（PASS／FAIL／N/A）：樣本 ≥30、失敗率 0、p95 不超過門檻才 PASS。
5. 跨班／跨機構各 20 次請求，成功數必須 0；另測無效、過期、錯綁 videoId 的 token → 401。
6. 撤回 2 段：撤回後新 playback-session、舊 token 的 manifest／segment／字幕都必須 404；delete-receipt 逐件列出；再跑真實 worker `processPendingDeletionAssets`（可能多輪，因 SQL 每輪上限 100 件），確認資產全刪、錄影 `deleted`、收據 completedAt 非空。
7. 報告的補件區段引用 PR #115 的 `HlsObjectCache.deleteByPrefix` 與撤回 purge，並列出快取與 24h 刪除 SLA 測試檔案；若提供 `--gate-results`，會附上本次測試的逐項結果。

## 刻意不做

- 不改 PRD、不改產品行為、不新增 API 端點。
- 不寫生產 DB。
- 不涵蓋 Hub／公開觀課／observer 同意／單一學生中途踢出。
