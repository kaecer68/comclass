# M7B-6 驗收：校內錄影播放、字幕、隔離與撤回（本地合成）

- 產生時間：2026-12-11T04:11:57.091Z
- Harness：`scripts/m7b6-verify/run.ts`
- Git commit：`36252b5a78df51d53314fc25c8e9337dacc2c6c2`
- 樣本數：每段每端點 10 次（另 1 次 warm-up 不計）

> **這是 local synthetic 量測，不是生產 20 堂實錄，也不是 S3／CDN 實測。** 播放與字幕走本機 Fastify HTTP；儲存是本機檔案系統的 `VideoStore` 測試替身；Egress 是 deterministic fake，只提供 egressId。

## 環境與方法

- API：buildApiApp() → Fastify listen 127.0.0.1，真實 HTTP 請求
- DB：postgres://127.0.0.1:5432/comclass_test
- 儲存：local filesystem VideoStore adapter（非 S3/CDN）
- HLS：H.264 + AAC（ffmpeg testsrc2 + sine），160x90，2 fps，30 秒分段；4 個長度母帶複製到 20 個錄影前綴。
- 延遲定義：從送出請求到收到回應 body 第一個 chunk（TTFB）。p50/p95 以成功樣本計算，nearest-rank；失敗率另列。
- 分組：5／15／30／45 分鐘各 5 段，共 20 段。

## 播放 SLO（與字幕分開）

| 端點 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| playback-session | 200 | 200 | 0 | 0.00% | 4.0 ms | 15.5 ms |
| manifest | 200 | 200 | 0 | 0.00% | 1.8 ms | 7.6 ms |
| 首個 segment | 200 | 200 | 0 | 0.00% | 1.6 ms | 9.6 ms |

### 播放：依長度分組

**playback-session**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 3.6 ms | 27.6 ms |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 4.0 ms | 14.9 ms |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 3.9 ms | 12.9 ms |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 3.9 ms | 14.1 ms |

**manifest**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 1.7 ms | 7.1 ms |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 1.9 ms | 7.6 ms |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 1.8 ms | 10.4 ms |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 1.7 ms | 8.1 ms |

**首個 segment**

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 8.1 ms |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 2.0 ms | 16.9 ms |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 1.6 ms | 9.6 ms |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 1.4 ms | 10.5 ms |

## 字幕 SLO（VTT，獨立統計）

| 端點 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| 字幕 VTT | 200 | 200 | 0 | 0.00% | 2.7 ms | 16.1 ms |

| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |
|---|---:|---:|---:|---:|---:|---:|
| 5 分鐘 | 50 | 50 | 0 | 0.00% | 2.6 ms | 18.2 ms |
| 15 分鐘 | 50 | 50 | 0 | 0.00% | 3.1 ms | 20.9 ms |
| 30 分鐘 | 50 | 50 | 0 | 0.00% | 2.4 ms | 10.0 ms |
| 45 分鐘 | 50 | 50 | 0 | 0.00% | 2.5 ms | 15.0 ms |

## 跨班／跨機構隔離

- 非修課學生（另一班）請求 20 段：成功 0 次，狀態分佈 {"404":20}。
- 另一 org 使用者請求 20 段：成功 0 次，狀態分佈 {"404":20}。
- `/me/recordings` 交叉洩漏：0 次。
- 無效 token：{"401":1}；過期 token：{"401":1}；錯綁 videoId token：{"401":1}。

## 撤回與刪除（spot check 2 段）

- 撤回後新 playback-session：{"404":2}
- 撤回後舊 token manifest／segment／字幕：{"manifest":{"404":2},"segment":{"404":2},"captions":{"404":2}}
- 撤回後 delete-receipt：104 件資產，全部 pending = true
- 執行真實 worker `processPendingDeletionAssets`（3 輪）：deleted 107、failed 0、skipped 0。此為測試 DB 全域佇列總數，可能含同 DB 先前 harness 執行殘留；本輪以兩段錄影的 receipt 為準。
- 刪除後 receipt：status=`deleted`，全部 deleted = true，deletedAt 非空 = true，completedAt 非空 = true

## 限制與不能由此 harness 宣稱的項目

- 不得宣稱「生產環境 20 堂實錄通過」。
- 不得宣稱 CDN／S3 儲存延遲或成本已驗證。
- 不得宣稱 Hub／公開觀課／observer 同意流程已完成。
- 不得宣稱單一學生中途踢出、即時撤權在媒體層生效。
- 不得宣稱全量撤回 SLA 或 24 小時刪除 SLA 已統計。

## 重跑

```bash
pnpm install
pnpm verify:m7b6 -- --samples 10 --out docs/progress/2026-12-11-m7b6-verification.json --md docs/progress/2026-12-11-m7b6-verification.md
```

