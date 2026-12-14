# UX-2 課堂視訊與課後回放進度（2026-12-14）

## 狀態
- **UX-1**：PR #118，已合併、部署。
- **UX-2**：已完成、已合併、已部署；生產 `https://comclass.goluck.uk`。
- 當前 main：`47ed808`（UX-2 系列最後一個修正）。
- 下一個里程碑：**M8A**（學習歷程草稿＋教師硬審核＋家長白話報告）。

## UX-2 PR
| PR | 內容 |
| --- | --- |
| #119 | UX-2 核心：Pre-Join、單一 Room、並排／浮動小窗／全螢幕、screen share、底部控制列、參與者卡片；課後回放倍速、±10 秒、補課進度 |
| #120 | 預檢區窄欄改上下排列；發布狀態文案只說實際開啟的裝置 |
| #121 | 修正切換版面時 `track.detach(element)` 回傳單一元素導致的白屏 |
| #122 | 預檢「立即加入」移到標題列，首屏可見；隱藏重複加入按鈕與狀態 |
| #123 | 浮動小窗用 ResizeObserver 避開控制列實際高度；版面按鈕改短標籤，1280 維持單列 |

## 本機閘門
- `pnpm typecheck`：PASS
- `pnpm lint`：PASS
- `pnpm test --force`：PASS（web 119、api 127、realtime 33、worker 35、db 8；contracts/ui/offline-sync 全過）
- `pnpm check:licenses`／`check:zh-hant`／`check:env-contract`：PASS
- `pnpm --filter @comclass/web build`：PASS
- `pnpm test:e2e`：10/10 PASS（Chromium 9、WebKit FCP 1）

## 生產驗證（2026-12-14）
- 生產首頁 200、`/healthz` ok；部署後 web asset 與本機 build 一致。
- 1280：
  - 預檢攝影機預覽 316×177.75，無水平溢位。
  - 實際加入 LiveKit 房間成功；狀態文案為「已發布攝影機；麥克風關閉。」
  - 並排→浮動小窗→全螢幕→並排皆正常，無白屏、無重連。
  - 浮動小窗 bottom=722，控制列 top=726；不重疊。
  - 控制列 8 個按鈕皆 48px 高，單列顯示。
- 390：
  - 頁面無水平溢位（scrollWidth=390）。
  - 預檢「立即加入」可見（y=174、高 48），不需先捲動。
  - 加入後並排／浮動小窗／全螢幕切換正常。
- 課後回放：Demo 學生 `/student/review` 可載入錄影、倍速選單、前後 10 秒與播放連結到期時間。

## 設計決策
- 課堂視訊與教材／白板並存；一個頁面只有一個 `Room` 實例，切換版面只換 class，不重連。
- 媒體區在桌面為右欄 22rem，手機為上方區塊；控制列固定在下方。
- 未改既有 LiveKit token 權限、RLS、錄影 API 或後端欄位。

## 殘留風險／後續
- 尚無真實多裝置 LiveKit E2E；目前以 fake room 元件測試與生產單一瀏覽器假媒體驗證。
- 教師「離開視訊」不跳確認，行為對齊 Meet：只離開視訊房間，仍留在課堂。
- 錄影快捷計時以錄影 `createdAt` 為起點；若 `requested` 停留較久會略長。
- M7B-6b 仍未驗：20 堂真實錄影、實體 iPadOS／Android、30 台裝置、CDN、公網 TURN／NAT、自動 STT、生產 24h SLA；留 M10／試點。
- P1-4 單一 LiveKit token 即時撤銷仍為 Partial（目前靠短 TTL、UpdateParticipant、DeleteRoom）。
