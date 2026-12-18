# Hub-Free 切片 2 進度（2026-12-17）

## 分支與範圍

- 分支：`feat/hub-free-slice2`（自 `main` `abffa94` 切出）。
- 依 `docs/superpowers/plans/2026-12-17-comclass-hub-free.md` 與 `docs/design/hub-free-ux-prototype.html` 實作前端公開前台。
- 未改動校內既有 DB schema；未合併、未部署 Mac Mini。

## 已完成

### 前端架構與路由

- 新增獨立 `apps/web/src/lib/hub-api-client.ts`：
  - Hub token 使用獨立 key `comclass.hub.token`（與校內 `comclass.token` 隔離）。
  - 呼叫 `/hub-api/v1/*`；橋接方法改用校內 `getToken()` 呼叫 `/api/v1/hub-bridge/publish` 與 `/api/v1/hub-bridge/fork`。
- 6 個頁面全部以 `React.lazy` 動態拆分 chunk，掛載於 `apps/web/src/App.tsx`：
  - `/hub`：`HubExplorePage`
  - `/hub/resources/:id`：`HubDetailPage`
  - `/hub/create`：`HubCreatePage`
  - `/hub/bag`：`HubBagPage`
  - `/hub/alliance`：`HubAlliancePage`
  - `/hub/admin`：`HubAdminPage`
- `learn.*` 主機的 `/` 自動顯示 `/hub`；一般主站 `/` 維持 `LandingPage`。
- 新增 `apps/web/src/components/hub/HubShell.tsx`：明亮高對比、設計 token、無硬編碼色碼、無 linear 緩動、按鈕 `min-h-12`；主導覽固定「找現成教案」「把影片／簡報變互動課」「我的備課袋」＋次要「加入共創聯盟」與 Hub 獨立登入／註冊 modal；管理員才顯示「平台內容把關後台」。
- 六頁皆無禁用字眼（`YouTube IFrame`、`youtube-nocookie`、`台灣法遵閘門`、`百寶箱・輔導團・治理`、`OER`）。

### 六頁功能

- 探索頁：主標題、15 秒快速輸入、關鍵字／學段／學科篩選、可折疊版本對應與設備認證篩選（預設展開）、精簡卡片（信任＋時長／設備兩標籤、單元對應、內含、來源）、試看與收進備課袋、底部共創聯盟入口。
- 詳情頁：白名單安全嵌入、播放器零遮擋、互動檢核題（單選圓點、反思筆記、分離的標記完成按鈕）、`410 Gone` 友善下架、複製到班級、NotebookLM modal（`.md` 來源包下載、閃卡 CSV 匯入、文字解析成積木、音檔安全上傳）、2 秒教師實戰評價、NotebookLM 連結限制提示、低調授權列與回報內容問題。
- 產生器：雙模式分頁、校內原創教案匯入、時間軸檢核題編輯、私人存班零攔截、公開分享溫和確認 modal（含風險預掃、白話說明、可展開「為什麼需要確認？」、PLC 名稱），原創可走校內簽章橋接發佈。
- 備課袋：教師影響力 4 統計、收藏便利貼標籤與備註編輯、主題策展清單建立、108 課綱共備與公開授課佐證表預覽（Markdown 渲染成標題與表格）與下載。
- 共創聯盟：雙角色價值卡片、線上申請 modal、公益開放承諾（白話）。
- 管理後台：僅 `admin`／`moderator` 可載入；接 `admin/takedown-cases` 與 `admin/partner-applications`，支援立即取下、登記反通知與 3 次取下凍結公開發佈說明。

### 種子資料

- 新增 `packages/hub-db/seed/demo_resources.sql`、`packages/hub-db/src/seed.ts`、`packages/hub-db/scripts/seed-demo.mjs`（`pnpm --filter @comclass/hub-db seed` 或 `node packages/hub-db/scripts/seed-demo.mjs`）。
- 可重複執行（idempotent），寫入 4 筆臺灣 K12 示範資源與各自檢核點、版本、課綱／版本標籤：
  - LIS 國中理化牛頓第一運動定律與慣性
  - PhET × Canva 國小等值分數互動課
  - Google 簡報高中探究水資源
  - MIT OCW 雙語微積分導讀

### 設定與測試

- `apps/web/vite.config.ts`：server／preview 新增 `/hub-api` proxy。
- `playwright.config.ts`：新增 hub-api webServer（port 3005）與 Hub DB／JWT／HMAC／S3 env。
- RTL：`apps/web/src/__tests__/hub-free.test.tsx`（5 tests）覆蓋主導覽、管理員入口、篩選、私人存班零攔截 vs 公開確認、詳情無禁用字眼／NotebookLM 匯入轉換、聯盟申請與備課袋佐證表。
- E2E：`tests/e2e/hub-free.spec.ts` 完整閉環（訪客搜尋「牛頓」預覽→教師私人存班→公開分享取得額度→校內教師 Fork 寫回校內教案→聯盟申請→回報→管理員取下→詳情 410 與搜尋消失）。
- 視覺量測：`tests/e2e/hub-free-responsive.spec.ts`，5 載具（390×844、712×1138、820×1180、1180×820、1440×900）× 5 頁，截圖與 `visual-metrics.json` 存於 `docs/design/hub-free-screenshots/`；全部零水平溢位、零小於 48px 按鈕、WCAG AA 零違規。

## 視覺自審（deepseek-v4.1-flash-1214）

- 初審：`needs_fix`，指出 5 項 P1（探索頁殘留時間戳測試資料、版本設備篩選未展開像壞掉、檢核題選項無單選圓點且完成鈕同列、產生器底部動作列遮蓋欄位、備課袋佐證表顯示原始 Markdown）與多項 P2。
- 修正：
  - 清除本地測試資源並重跑種子；探索頁篩選預設展開並加展開指示與邊框。
  - 詳情頁選項加單選圓點、完成鈕以分隔線獨立、評價加尺度說明、縮短 NotebookLM 文案。
  - 產生器底部動作列改正常流、說明句白話、授權選單加白話提示。
  - 備課袋佐證表改渲染標題與表格、表頭用詞統一、空資料列提示；統計與收藏標籤改白話。
  - 聯盟頁工程／法律語氣改白話。
- 複審：`pass`，六項 P1 已確認修正；剩餘 3 項 P2（播放器無外網佔位、表頭用詞、聯盟頁授權用語）已再收口表頭與聯盟用語，播放器佔位屬截圖環境無外網。

## 本地驗證

- 全量閘門：`pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm check:env-contract`、`pnpm typecheck`、`pnpm lint`、`pnpm test --force`、`pnpm --filter @comclass/web build` 全部通過。
- 單元／整合測試統計：contracts 70、db 23、hub-db 2、hub-api 9、api 177、realtime 46（2 skipped）、worker 64、web 317、whiteboard-sync 8、ui 3、offline-sync 6。
- 全量 Playwright E2E：29 passed（chromium 28＋webkit-fcp 1），零失敗、零跳過。

## 待辦

- DCO commit（`-s`）、push、開 PR、等 GitHub CI 3/3 綠並回報 `t1`；不自行合併或部署。

## t1 驗收裁決修補（P0-1 + P1-1 + P1-2）

### P0-1：公開分享具結改為真實勾選並阻斷風險檢出

- `apps/web/src/pages/hub/HubCreatePage.tsx`：
  - 「公開分享前快速確認」4 項白話確認改為受控 `<input type="checkbox">`，每項使用明確 `htmlFor`／`id` label 關聯與 `min-h-12` 熱區；每次開啟彈窗重設為全未勾選。
  - 送出按鈕於 `busy || !allDeclarationsChecked || risky` 時 disabled；風險檢出時顯示「請先移除或替換疑慮內容後再試」。
  - 公開發佈 API 送出使用者實際勾選的 `copyrightDeclarations`，不再硬編碼全 true；`publishPublic` 內再防禦一次。
- 測試：
  - RTL 新增未勾滿不可送出、風險檢出即使勾滿仍不可送出、勾滿且清潔才送出實際 declarations。
  - Playwright E2E 新增風險標題阻擋、未勾滿 disabled、勾滿才完成公開分享。

### P1-1：語音導覽補齊實際媒體位元組上傳

- `apps/hub-api/src/media-store.ts`：新增 `HubMediaStore` 介面、S3 `PutObjectCommand`／`HeadObjectCommand` 實作與測試用記憶體 store。
- `apps/hub-api/src/app.ts`：
  - 新增 `PUT /hub-api/v1/media/:assetId/upload`：驗證 Hub JWT、資產／資源存在、作者或 admin／moderator 權限；拒絕空檔；將位元組寫入 `original_key`。
  - `POST /hub-api/v1/media/finalize` 先確認 `original_key` 已有上傳物件，未上傳回 400，不送交掃描。
  - Fastify 新增二進位 content-type parser 與 25MB body limit；`server.ts` 生產以 S3 設定建立 store，測試環境使用記憶體 store。
- `apps/web/src/lib/hub-api-client.ts`：新增 `mediaUpload(assetId, file, contentType)` 以 PUT 上傳位元組，失敗拋 `HubApiError`。
- `apps/web/src/pages/hub/HubDetailPage.tsx`：`uploadAudio` 改為 `mediaInit → mediaUpload → mediaFinalize`；上傳失敗顯示繁中錯誤且不呼叫 finalize。
- 測試：
  - hub-api 整合測試新增未登入 401、非作者 403、缺資產 404、空檔 400、未上傳 finalize 400，以及位元組確實寫入 `original_key` 後 finalize 成功。
  - web RTL 驗證先 upload 再 finalize 的順序，以及上傳失敗不 finalize。

### P1-2：iframe 雙重白名單與聯盟頁錯字

- `HubDetailPage.tsx`：渲染 iframe 前以 `@comclass/contracts` 的 `validateHubEmbedUrl(embedUrl).ok` 二次檢核；未通過改顯示安全外連 `<a target="_blank" rel="noopener noreferrer">`，不渲染 iframe。
- `HubAlliancePage.tsx`：修正「跨縣市採用數與公立推廣年度成果報表」多餘空白。
- RTL 新增非白名單連結不渲染 iframe、外連屬性正確。

### 本輪驗證

- 全量閘門通過：`check:licenses`、`check:zh-hant`、`check:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`@comclass/web build`。
- 測試統計：contracts 70、db 23、hub-db 2、hub-api 10、api 177、realtime 46（2 skipped）、worker 64、web 320、whiteboard-sync 8、ui 3、offline-sync 6。
- 五載具截圖已重拍並更新 `visual-metrics.json`：全部零水平溢位、零小於 48px 按鈕、WCAG AA 零違規。
- `deepseek-v4.1-flash-1214` 修補後視覺複審：`pass`（無 P0／P1；僅 P2 建議）。
- 全量 Playwright E2E：29 passed（chromium 28＋webkit-fcp 1），零失敗、零跳過。



## 合併與生產部署（2026-12-18）

- PR #149 已 Squash Merge 至 `main`（`b9b6727`），遠端分支已刪除。
- Mac Mini 已部署最新 `main`；`comclass_hub` 已冪等套用 4 筆台灣 K12 示範資源。
- 三層生產驗證與媒體上傳真掃描鏈路通過，煙測暫存 S3／DB 已清理；詳見 `docs/progress/2026-12-18-hub-free-slice2-deploy-smoke.md`。
- 未啟動下一里程碑（M9A／M10 等），待業主拍板。
