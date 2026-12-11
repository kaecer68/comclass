# 4-client lab test（2026-12-11）

> 使用者實際測試為 **3 台**：1 台 MacBook 內網 + iPad 4G 熱點 + iPhone 4G。本報告的「4」是本機 4 個 browser context，不是使用者的 4 台裝置。

> 這是同一台 MacBook 上的 4 個 Playwright Chromium context，不是 4 台實體裝置，也不是 30 台壓測。結論只能寫「4-client lab 通過」，不能外推。

## 環境

- 受測站：`https://comclass.goluck.uk`（main `9e80bc3` 之後）
- 伺服器：Mac Mini `192.168.1.205`
- 客戶端：MacBook `192.168.1.192`，同一 LAN；測試期間曾關閉 Tailscale 驗證 LAN 候選
- 角色：1 位 QA 教師 + 3 位 `/join` 訪客學生（4 個 browser context）
- LiveKit：`node_ip=192.168.1.205`、`use_external_ip=false`

## 場景與結果

| 場景 | 結果 |
|---|---|
| 教師加入音視訊，3 位訪客加入 | 3/3 訪客看到教師 1280×720 視訊；教師看到本機影音 |
| 1 位訪客離線 15 秒後恢復 | 恢復後約 0.51 秒重新看到視訊（目標 <5 秒） |
| 教師授權／撤銷訪客發言權 | UI 版本由 2→4；「發言權已開啟」→「請求發言」即時更新 |
| 教師按「下課」 | 教師與 3 位訪客都顯示「課堂已結束，音視訊房間已關閉」；QA LiveKit room 從 ListRooms 消失 |

## 未測／不能宣稱

- 不是 4 台實體 iPad／Android；沒有 Safari iOS、Android Chrome 實機 seek／字幕／續看。
- 沒有外網／行動網路 NAT 後的 TURN relay 實測；本測試是同一 LAN。
- 沒有錄影後 3 台同時播放、seek、撤回 SLA。
- 沒有 30 台或 120 連線壓測。
- 4-client lab 通過不等於使用者 4 台裝置通過；使用者裝置仍需回報網路型態與實際結果。

## 本次修正

- LiveKit 不再只廣告容器 IP `192.168.155.5`；指定 `node_ip=192.168.1.205` 後，無 Tailscale 的 LAN client 可選到 `192.168.1.205`。
- 訪客 `/join` 現在可以取得 LiveKit token（`sessionToken` 路徑），不再因沒有登入 cookie 而靜默不動作。
- 部署後重啟 Caddy，避免 realtime 舊 upstream 造成「正在連線課堂」。
- 舊 PWA／分頁可能仍快取舊 JS，測試前需重新整理或關閉 PWA 再開。
