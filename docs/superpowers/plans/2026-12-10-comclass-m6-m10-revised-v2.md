# ComClass M6–M10 修訂版計畫（V2，依 K3 審查）

日期：2026-12-10｜狀態：待業主確認三項前提後生效｜前一版：`2026-12-10-comclass-m6-m10-platform-video.md`
審查：`docs/review/2026-12-10-m6-m10-plan-review-k3.md`（Conditional Go）

## 0. 相對 V1 的結構性修正

1. **確認為雙產品線**：校內教學系統（現有 apps/api、realtime、worker、web）與 **Learn Hub**（新 apps/hub、獨立 auth/DB role/DB/bucket/CDN）。Hub 不是校內資料的公開視圖；校內內容要公開必須產生**不可變發布快照**並經審核。
2. **M7 拆成 M7A／M7B**：
   - M7A：遠距參與（名冊綁定邀請、等候室、發言權、裝置檢查、出席區間、教師覆核）＋原 M7 的 LiveKit／TURN／雙師／觀課。
   - M7B：錄影＋轉錄＋校內播放器＋補課＋撤回刪除（合併原 M7.5）。
3. **新增 M8.5 非同步 LMS 核心**（作業、繳交、批改、成績冊、課程單元、行事曆、通知、SIS／OneRoster 邊界），必須先於 M9A。
4. **M9A（連接器）與 Hub-Free（公開平台）平行**；**Hub-Commerce 獨立 Go/No-Go**，不與免費 Hub 綁定。
5. **M6 不建正式影音／出席資料表**：只做契約草案與 spike（Egress/HLS、STT、公開快照/播放威脅模型），M6 原 AI Gate 不變。
6. **錄影可切換（機構層級）**：平台初始關閉，學校可切為預設錄影並指定儲存路徑；校內預設全開、老師可逐件關閉；Hub 依機構模式（初始老師自主決定）；課堂錄影直接公開 Hub 預設禁止；含學生影像需 release；AI 訓練預設否。
7. **刪除與撤回是可驗收的 SLA**：撤權立即、線上原件／衍生／CDN 24 小時、備份 35 天（建議值，待法務確認）；失敗不得標完成。
8. **交易採 double-entry 帳本**（append-only＋reversal），先定賣方／MoR、金流、發票與退款責任，再開真金。

## 1. 修訂後順序

| 順序 | 切片 | 依賴 | 主要交付 |
| --- | --- | --- | --- |
| 0 | 決策與 spike | 業主／法務 | 雙產品線補充規格、錄影政策、分離 ADR；S1 Egress/HLS、S2 STT、S4 公開快照/播放、S6 LTI、S7 金流 |
| 1 | **M6 AI 助教**（原範圍） | — | 原 200 題評測、30 題 0 洩答、BYOK；僅加 `VideoRef`／`TranscriptSegment` 契約草案 |
| 2 | **M7A 遠距參與** | M6、S1/S3 | 遠端邀請與等候室、出席區間、發言權、斷線重連；無正式錄影 |
| 3 | **M7B 錄影與校內複習** | M7A、S1/S2/S4 | 同意/通知、Egress、HLS、字幕、教師發布、播放器、補課、刪除收據 |
| 4 | **M8A 歷程與家長** | M7B | 影片事件、補課完成、家長報告；摘要不依賴 STT |
| 5 | **M8.5 非同步 LMS 核心** | M8A | 作業/繳交/批改/成績冊/單元/行事曆/通知/SIS 邊界 |
| 6 | **M9A 開放連接器** | M8.5 | LTI Advantage（AGS/NRPS）、xAPI、OneRoster/CSV、BYOS |
| 平行 | **Hub-Free** | M7B 媒體能力、S4 | 獨立入口/帳號/型錄/免費影片/公開直播（無聊天打賞）/創作者頁/治理 |
| 後續 | **Hub-Commerce** | 賣方與金流決策、S7 | 單一課程包購買、entitlement、退款/拒付、雙分錄分潤 |
| 最後 | **M10 規模與試點** | 上述 | 校內 116 端點與公開 HLS 500 觀眾分開壓測；法務與試點 |

## 2. 修訂後資料模型要點

- **校內**：`video_recordings`（source）、`video_renditions`、`video_captions`、`session_attendance_status`、`session_participation_intervals`、`leave_requests`、`recording_consents`（目的、範圍、通知版本、監護關係、撤回）。
- **公開 Hub**：獨立 DB；`hub_content_versions`（不可變快照）、`hub_offers`（價格只在此）、`hub_entitlements`、`hub_orders`、`hub_payments`、`hub_refunds`、`hub_ledger_entries`（雙分錄）、`hub_payouts`、`hub_reports`。
- 校內表**不得**有 `public_paid` 欄位；公開只能透過快照橋接。
- 出席維度分離：`attendance_status(unknown|present|absent|excused)`、`participation_mode(in_person|remote)`、進出區間 append-only；教師覆核留稽核。

## 3. 播放與直播安全

- 私有 origin＋短效 signed cookie/URL；manifest 與所有 segment 同權限；下架需 purge CDN 與搜尋索引。
- 不宣稱「禁止下載」；驗收改為：撤權後 0 可播放、URL 過期、IDOR/重放/跨班跨校 0 洩漏。
- 公開直播：發布者少數走 WebRTC；大量觀眾走 HLS/LL-HLS＋CDN；壓測分開回報 SFU 與 HLS 數據。

## 4. 修訂後 Gate（節錄）

- **M7A**：2 名遠距學生 45 分鐘發言/作答/舉手；各 5 次斷線重連 p95 <5 秒；邀請重放/跨班/未核准加入全阻斷；出席區間與教師覆核一致。
- **M7B**：≥20 堂 45 分鐘錄影；播放版 p95 與字幕分開量測（10 分鐘僅為播放版候選目標，先由 spike 證明容量）；iPadOS Safari/Android Chrome seek、字幕、續看；撤回 SLA（立即撤權、24h 線上刪除、備份 35 天）與刪除收據。
- **M8A**：未核准 0 洩漏；摘要仍 3 分鐘內（事件流，不等 STT）；影片分鐘不得當能力評分。
- **M8.5**：作業→繳交→遲交/重交→批改→成績修改稽核→CSV 匯出全閉環；學生僅見自己、家長僅見已連結項目。
- **M9A**：IMS 測試工具＋指定版本 Canvas/Moodle；NRPS 分頁、AGS 重送不重複、key rotation、跨租戶隔離。
- **Hub-Free**：匿名只見 published 快照；draft/blocked/deleted/校內來源在 API/搜尋/CDN 均不可見；治理 runbook 演練；公開前滲透測試。100 件/10 創作者改列 Launch KPI。
- **Hub-Commerce**：成功/失敗/取消/重複亂序 webhook/全額部分退款/拒付/撥款 hold 與沖正；entitlement 正確、雙分錄平衡、外部對帳零未解差異；沙盒後 1 筆真金 smoke。
- **M10**：校內與公開分開壓測；公開需明示 HLS/SFU、碼率、啟播 p95、卡頓率、失敗率、CDN hit ratio、VOD 併發與每位觀眾小時成本上限；SUS ≥68（建議值）。

## 5. M6 開工前必須完成

1. 業主確認：**(a) 雙產品線（同意）**、**(b) LMS 邊界（同意：不做學籍、排課、官方學期成績）**、**(c) 錄影政策（2026-12-10 定案）**：機構可切換 `recordingDefault`（平台初始 off，學校可開）、指定儲存路徑與保留期；校內發佈預設全開、老師可逐件關閉；Hub 模式 `all_open`／`all_closed`／`custom`／`teacher_decides`（初始 `teacher_decides`）；逐件可設 `school`／`hub`／`allowAudience`；含學生影像者 Hub／旁聽需 release。詳見 ADR-021。
2. 產出 ADR-020（校內/Hub 分離）、ADR-021（錄影、轉錄、同意、保留）、ADR-022（授權與交易）、ADR-023（LTI/xAPI/SIS 邊界）。
3. 啟動 spike S1（Egress→HLS）、S2（STT 品質/成本）、S4（公開快照與播放威脅模型），與 M6 AI 平行；不建正式影音表。
4. 更新 Roadmap 增補與 M7A/M7B/M8.5 驗收表；Hub 另立產品補充規格。

## 6. 待決策與建議預設（同審查）

| 決策 | 時點 | 建議 |
| --- | --- | --- |
| 賣方／MoR | Commerce 前 | 平台單一賣方或合格外部 MoR；不用「平台代收」假定免責 |
| 分潤 | Commerce 前 | 80/20 可配置，未稅、扣退款後實收，月結＋準備金 |
| 付費授權 | Hub 內容模型定稿前 | MVP 僅 ARR/商業授權；CC 全放免費；NC 硬阻斷 |
| 入口/匿名 | Hub-Free 前 | `learn.` 獨立；匿名看型錄與免費；購買用成人/監護人 |
| 錄影保留/撤回 | **M7B 前（建議 M6 前）** | 機構可切換預設錄影；平台初始 off；90 天可調；校內預設全開、老師可關；Hub 四模式（初始老師自主）；公開需 release；立即撤權、24h 線上刪除、備份 35 天 |
| AI 訓練 | **M6 前** | 全部預設否（含 STT 供應商） |
| 未成年交易/打賞 | Hub-Free/Commerce 前 | MVP 不打賞；未成年由監護人購買授予觀看 |
| 公益池 | 收款前 | MVP 免費內容；不收捐款、不自動跨補 |

## 7. 下一步

- 業主確認第 5 節三項前提後：先開 M6（原 AI 範圍）並同步跑 S1/S2/S4；M6 期間完成 ADR-020~023 與 Roadmap 正式增補。
- 未確認前：不建正式影音/出席表、不開真金交易、不對外承諾 Hub 上線日。

---

## 8. 2026-12-15 SSOT 拍板對齊（「班聯網 ComClass」PLG × 內容生態 × 雙教室）

為確保 M7.8–M10 全程不發生角色混淆、深淺模式混雜或商業模式誤判，所有前端與權限設計一律以 [ui-ux-ssot.md](../../design/2026-12-15-ui-ux-ssot.md) 為唯一權威依據，並同步對齊 `docs/roadmap.md` 第 6 節與 `docs/design/2026-12-14-ui-ia-overhaul.md`：

1. **品牌、教條與最高價值資產**：正式中文名稱 **「班聯網」**，英文名稱 **「ComClass」**；採 **開源＋開放平台 PLG**（非傳統 B2B 標案），核心為 **One World, One Classroom** 四聯拓撲，教學與通訊為高頻入口，**開放教與學內容交換生態（Content Exchange Ecosystem & Plugins）** 才是長期最高價值資產。
2. **M7.8 前置資訊架構導正（M7B 後、M8A 前執行）**：
   - **深淺邊界分明**：全站採淺色日間風格；**僅「線上教室（多方視訊會議）」採深色專注模式**。
   - **固定 Top Bar 與角色三重識別**：全站固定顯示個人身分色標（教師青綠／學生深藍／行政石板灰／家長暖琥珀）＋ 教師／學生具象插畫卡片；對【立即開課】與【學習交流社群】依 SSOT 嚴格裁切（學生翻轉小老師無制定教課計畫與教師管理鈕）。
   - **登入前公開推廣首頁（Zoom / Class 風格）**：免登入 10 秒試玩介面與電子白板、熱門公開課與內容交換生態櫥窗；旁聽採「先選課、受限才彈旁聽碼」，已修課直入零攔截，已登入學員含 AI 自適應推薦公開課。
   - **雙教室分家＋共用電子白板**：`一般教室`（淺色軟體廣播＋LMS 兼支援跨校班班相聯與角落遠距生氣泡）vs `線上教室`（深色 Meet 視訊會議）；取消白板獨立開課入口，改為兩類教室隨時調用之 **Excalidraw 對齊電子白板**（含雷射筆淡出、多頁畫布與匯出 PDF／PNG 電子紀錄）。
3. **新增 M8.2（學習交流社群／人與人聯）**：復用現有 `apps/realtime` Socket.IO，依 SSOT 裁切師生權限。
4. **M8A / M8.5 / Hub-Commerce 對齊**：M8A 不重複造教育部中央資料庫官方封存；M8.5 納入自我評測與錯題本、自主學習計畫、同儕互評（皆掛 `module_flags`）＋「班班相聯斷線續課」；Hub-Commerce 接軌內容交換生態與插件機制。
