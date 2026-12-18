# 前後一致性收口與三 Repo 融合架構定錨進度（2026-12-18）

## 分支與範圍

- 分支：`chore/roadmap-consistency-alignment`（自 `main` `acb283c` 切出）。
- 本批僅文件、依賴邊界守衛、文案邊界與 Helm Chart 對齊；未拆建新 repo，未啟動 M9A／M10，未合併、未部署 Mac Mini。

## 一、ADR 對齊

- `docs/ADR.md` 新增 **ADR-024：開源核心與商業／生態三 Repo 融合與自動同步架構（已接受）**：
  - `comclass`（AGPL-3.0-only 公開開源核心，含 5 apps／校內 db／可獨立發佈共享積木套件）。
  - `comclass-hub`（未來適時拆分，私有／營運中央生態，承接 `comclass.org`／`learn.comclass.org` 中央策展與 `hub-db`，維持全免費公益）。
  - `comclass-commerce`（未來達門檻後啟動，私有，承接 `comclass.net` 付費課包與雙分錄帳本）。
  - 共享積木套件採 SemVer＋Changesets 發佈 npm／GitHub Packages，Renovate／Dependabot 自動下游 PR 與契約整合測試；Demo 與正式共用開源映像，以獨立 Compose／Helm 環境隔離資料，不複製 repo。
- ADR-022：補充現況「Hub-Free 已上線、Hub-Commerce 暫緩」，並記錄啟動門檻（有效公開教案 ≥ 50 份、跨校試點採用 ≥ 3 校、確立收款主體與金流合約）與預期落地於 `comclass-commerce`。
- ADR-023：補充 M8.5（作業／批改／錯題本／自主學習／互評／班班相聯）已交付、合併並部署；LTI 1.3／xAPI／OneRoster／BYOS 保留 M9A。

## 二、路線圖與架構文件對齊

- `docs/roadmap.md`：
  - §6.2 M8.2 改為沿用既有 `apps/realtime`（Fastify `@fastify/websocket` + `ws` + Redis pubsub）。
  - §6.2 M8.5 改為「統一三欄骨幹支援 N=1 單班原地擴展至 N=2–6 班跨校聯網」。
  - 補記視覺審查工具演進：M3.5–M8.5-B 使用 `minimax-m4`，自 M8.5-C 起使用 `deepseek-v4.1-flash-1214` 搭配 Playwright 5 載具量測（零溢位、48px 熱區、WCAG AA 零違規）。
  - 文末新增 M0–C-2 已交付總覽對照表，並標出 M9A／M10 尚未開工、Hub-Commerce 暫緩。
- `docs/architecture.md`：
  - 系統分層與 Monorepo 章節對齊現行 5 apps（`api`、`hub-api`、`realtime`、`web`、`worker`）與 7 packages（`contracts`、`db`、`design-tokens`、`hub-db`、`offline-sync`、`ui`、`whiteboard-sync`）。
  - 補依賴邊界規則與 §6.3：ClamAV 強制掃描／去 EXIF 管線、Wave 1 教室微核與 `livekit-adapter.ts`、Wave 2 弱網降級與 TURN/TLS 架構。

## 三、依賴邊界守衛

- 新增 `packages/contracts/src/__tests__/dependency-boundaries.test.ts`（4 tests，納入 `pnpm test`）：
  - 共享套件 `@comclass/contracts`、`@comclass/design-tokens`、`@comclass/ui` 的 package.json 與原始碼 import 禁止依賴 `apps/*`、`@comclass/db`、`@comclass/hub-db`。
  - `apps/hub-api` 與 `packages/hub-db` 禁止依賴 `@comclass/db`。
  - 同步檢查相對 import 不得越出套件邊界，並以固定根目錄與檔案存在斷言避免檔案系統 flake。

## 四、校內共備教案 vs Learn Hub 文案邊界

- `TeacherLessonsPage.tsx`：頁面標題改為「校內共備教案 × 108 課綱」；`market` 分頁標題改為「校內共備教案」，副標明確區分校內／同實例公開教案與班聯網 Learn Hub 全台免費教案／15 秒互動課；導覽晶片同步改為「校內共備教案」。
- `StudentContentPage.tsx`：副標與空狀態說明改為明確區分「本校或同實例老師公開教案」與「班聯網 Learn Hub 全台公開互動課程」，維持唯讀零教師控制項。
- 同步更新 `r1-review-fixes.test.tsx` 的導覽晶片斷言。

## 五、Helm Chart 雙軌對齊

- `deploy/cloud/helm/comclass/values.yaml`：新增 `clamav`（預設 enabled: true、Service `clamav:3310`）與 `hubApi`（預設 enabled: false、port 3005）；env 補 `HUB_API_URL` 預設 `https://learn.comclass.org`、`HUB_DATABASE_URL`、`HUB_S3_BUCKET`、`HUB_BRIDGE_HMAC_SECRET`、`CLAMAV_HOST`／`CLAMAV_PORT`。
- `templates/deployments.yaml`：
  - 新增條件式 ClamAV Deployment／Service `clamav:3310`；worker 在 `clamav.enabled=true` 時自動取得 `CLAMAV_HOST=clamav`／`CLAMAV_PORT=3310`，不會因 production 缺 `CLAMAV_HOST` 啟動失敗。
  - 新增條件式 `hubApi` Deployment／Service；`hubApi.enabled=true` 時 api／worker 取得 `HUB_API_URL`、`HUB_DATABASE_URL`、`HUB_S3_BUCKET`、`HUB_BRIDGE_HMAC_SECRET`（空值時以 Secret keyRef 承接），`hub-api` 取得必要 env。
  - `hubApi.enabled=false` 時 api／worker 預設 `HUB_API_URL=https://learn.comclass.org`，不渲染 hub-api。
- `templates/ingress.yaml`：條件式 `/hub-api` Prefix 路徑；註明 `/ws` Prefix 已覆蓋 `/ws/sessions`、`/ws/whiteboard`、`/ws/community`，read/send timeout 為 3600 秒。
- 已實測 `helm lint deploy/cloud/helm/comclass` 與 `helm lint --set hubApi.enabled=true` 皆 0 failed；`helm template` 預設與 `--set hubApi.enabled=true` 皆正確輸出，預設含 ClamAV 與 `HUB_API_URL=https://learn.comclass.org`，啟用時含 `comclass-hub-api` 與 `/hub-api`。

## 六、驗證

- 全量閘門通過：`check:licenses`、`check:zh-hant`、`check:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`@comclass/web build`。
- 測試統計：contracts 77、db 23、hub-db 2、hub-api 11、api 178、realtime 46（2 skipped）、worker 64、web 330、whiteboard-sync 8、ui 3、offline-sync 6。
- 全量 Playwright E2E：32 passed（chromium 31＋webkit-fcp 1），零失敗、零跳過，FCP < 2s。
- Helm：`helm lint deploy/cloud/helm/comclass` 與 `--set hubApi.enabled=true` 皆 0 failed；`helm template` 預設與啟用 hubApi 兩種情境皆正確輸出。
