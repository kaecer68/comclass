# ComClass 架構決策紀錄（ADR）

本文件為 ComClass（`AGPL-3.0-only`）之單一架構決策真相來源。凡偏離全域開發預設（如 FastAPI、CSS Modules）或修訂 [ComClass_PRD_v3.md](../ComClass_PRD_v3.md) 原技術選型者，皆在此記錄背景、選項、決策與後果。

---

## ADR-001：採用全 TypeScript Monorepo 取代 FastAPI 雙語言架構

- **狀態**：已接受（2026-12-08）
- **偏離項目**：偏離全域預設後端（Python 3.10+ / FastAPI）

### 背景
1. PRD 第六部分明訂「前後端契約採嚴格 TypeScript Schema（如 Zod）驗證」。
2. 多人共筆白板的核心引擎為 **Yjs（CRDT）**，其權威伺服器端實作（Hocuspocus）與前端綁定皆原生為 TypeScript/Node 生態。
3. 本專案同時涵蓋即時課堂狀態機（WebSocket）、教案 AST 結構操作與六種終端視圖，若拆為 Python + Node 雙後端，必須維護兩套狀態與型別橋接（OpenAPI codegen / JSON Schema），顯著增加 AI Agent（如 OpenCode）開發與重構時的契約漂移風險。

### 決策
採用 **pnpm workspace + Turborepo** 的全 TypeScript Monorepo：
- `packages/contracts`：所有 API DTO、WebSocket 事件、教案 AST、角色投影之唯一 Zod Schema 定義。
- `apps/web`：React 19 + TypeScript + Vite PWA 前端。
- `apps/api`：Fastify（TypeScript）REST API、認證、多租戶與 AI 編排服務。
- `apps/realtime`：獨立即時狀態機伺服器（WebSocket）+ Hocuspocus（Yjs）白板同步伺服器。
- `apps/worker`：BullMQ 非同步背景作業服務（EXIF 清除、舊教案轉檔解析、歷程打包）。
- 若後期 M5（舊教案解析）或 M9（多模態吸收）遇到 Python 專屬文件解析庫需求（如進階版面 OCR），允許以**獨立 stateless worker sidecar（例如 LibreOffice headless 或 Docling 容器）**掛載於佇列之後，不改變主系統單一語言邊界。

### 後果
- 正面：前後端與即時層 100% 共用 Zod 型別與錯誤碼；單一 `pnpm test` / `pnpm typecheck` 驗證全倉；極適合 OpenCode Agent 進行端到端 TDD 開發。
- 負面：PPTX/DOCX 深度版面解析在 Node 生態工具較弱，需搭配 LibreOffice headless 轉 PDF/PNG 再交多模態模型或 sidecar 處理。

---

## ADR-002：自建可攜式 Room 狀態機伺服器取代 Cloudflare Durable Objects

- **狀態**：已接受（2026-12-08）
- **取代項目**：PRD 2.2 的 Cloudflare Workers + Durable Objects

### 背景
1. PRD 要求「雲端 SaaS」與「校方一鍵自架」雙軌皆為正式等級，且「不依賴既有封閉廠商 API」。
2. 開源 `workerd` 的多節點 Durable Objects 叢集仍屬實驗性，依賴具 conditional write 的外部 S3、節點時鐘漂移 < 2 秒限制，且節點異常有約 20 秒 lease 停機窗，不適合學校資訊組自架維運。
3. 使用者高度集中於台灣，單一區域（如 GCP `asia-east1` 台灣機房或校內機房）即可輕鬆達成 < 300ms 廣播延遲。

### 決策
實作可攜式 **`apps/realtime` Room 狀態機伺服器**（Fastify + `ws`），保留 Durable Object 的優秀語意，但以標準容器執行：
- **單房單主（Single-Writer Actor）模型**：每個進行中的 `sessionId` 在記憶體中對應一個 `RoomActor`，所有狀態變更（切換積木、鎖屏、匿名開關、舉手、測驗作答）序列執行，杜絕競態條件。
- **持久化與恢復**：每次狀態遷移同步寫入 PostgreSQL `session_events`（append-only 事件流）並定期寫入快照；程序重啟時由最新狀態 + 增量事件重建。
- **水平擴充（SaaS 正式環境）**：以 Redis Pub/Sub + 房間級 Sticky Routing（透過 Reverse Proxy / Ingress 依 `sessionId` 導向所屬節點，並以 Redis lease 鎖定房間擁有權，TTL 10s + 心跳續租 3s）。
- **自架單機模式**：單容器 + Redis（與 SaaS 使用同一套 Redis Pub/Sub 抽象，確保兩端行為 100% 一致）。

### 後果
- 正面：完全無廠商鎖定；自架與 SaaS 跑同一份程式碼與同一套壓測腳本；支援嚴格的「伺服器端角色投影」。
- 負面：需自行實作房間生命週期回收、心跳斷線偵測與平滑關閉（graceful drain）。

---

## ADR-003：採用 LiveKit SFU + TURN/TLS 443 取代 Cloudflare Calls

- **狀態**：已接受（2026-12-08）
- **取代項目**：PRD 2.2 的「LiveKit 或 Cloudflare Calls」二選一

### 背景
- Cloudflare Calls 為專有雲端服務，無法校內自架。
- TANet 校園防火牆常封鎖 UDP 高埠口，僅開放 TCP 80/443。
- 六節點模型需要精細的音視訊權限控制：大屏單一收音、學生進場預設靜音、雙師私訊頻道、觀察者完全唯讀（禁止 publish）。

### 決策
統一採用 **LiveKit（Apache-2.0）** 作為唯一 WebRTC SFU 引擎：
- 內建 TURN over TLS（Port 443）與 ICE-TCP 備援，單一二進位/容器即可與 ComClass 一起打包自架。
- 透過 LiveKit Server SDK 核發短效 JWT（Grants 嚴格綁定 `canPublish`、`canSubscribe`、`hidden`）：
  - `observer`：`canPublish: false`, `hidden: true`（從底層媒體層確保隱形且無法誤開麥克風/鏡頭）。
  - `student`（實體在場）：預設 `canPublishAudio: false`，僅當教師授權發言或進入遠端分組討論室時動態更新權限。
  - `projector`：唯一預設開啟教室公播音訊之節點。
- 弱網降級策略：使用 LiveKit Simulcast + Adaptive Stream + Dynacast，當頻寬低於閾值自動停訂視訊軌、保留 Opus 語音軌與 WebSocket 狀態/白板通道。

### 後果
- 正面：自架與 SaaS 行為一致；AGPL 相容（Apache-2.0）；權限由媒體層強制執行。
- 負面：LiveKit 在自架環境需要一組公開 TLS 憑證與 443 埠口（可透過獨立子網域 `rtc.<domain>` 或 TLS SNI/ALPN 路由）。

---

## ADR-004：採用 Excalidraw (MIT) + Yjs + Hocuspocus 取代 tldraw SDK

- **狀態**：已接受（2026-12-08）
- **取代項目**：PRD 2.2 的「tldraw SDK 或 Excalidraw + Yjs」

### 背景
- 經查證，tldraw SDK 於 production 部署強制要求商業授權金鑰或附帶浮水印之非商業 Hobby 授權，與本專案 **AGPL-3.0 自由軟體精神、校方零門檻自架、以及 SaaS 加值服務** 衝突。
- Excalidraw 核心採用 **MIT 授權**，完全相容 AGPL-3.0。

### 決策
採用 **`@excalidraw/excalidraw`（MIT）+ Yjs（MIT）+ Hocuspocus（MIT）**：
1. 由於社群 `y-excalidraw` 綁定多為元素級同步且隨上游版本變動，ComClass 在 `packages/whiteboard-sync` 內維護一層**薄且受單元測試保護的 Adapter**（基於 `Y.Map<elementId, SerializedElement>` + fractional indexing 排序），將 Excalidraw 上游 API 變動隔離於單一套件內。
2. **禁止將圖片/PDF Base64 寫入 Y.Doc**：所有圖片與外景照片一律先上傳至 S3 相容物件儲存，在 Y.Doc 僅保存 `fileId` 與受控讀取路徑，防止 CRDT 狀態膨脹導致弱網卡頓。
3. 權限與去識別化：Hocuspocus `onAuthenticate` 驗證 JWT；`observer` 連線一律設定 `connection.readOnly = true` 並於 Awareness 層剝離學生真實姓名，改為匿名代號（如 `S-01`）。

### 後果
- 正面：100% 開源無授權雷區；支援 `y-indexeddb` 離線草稿；跨校/居家多人繪圖不衝突。
- 負面：M2 需先完成技術 Spike 驗證 30 人同畫布壓測與圖片外置機制。

---

## ADR-005：採用原生 PostgreSQL 16 + pgvector + RLS，解耦 Supabase 專有層

- **狀態**：已接受（2026-12-08）
- **修訂項目**：PRD 2.2 的「Supabase (PostgreSQL + pgvector + RLS)」

### 背景
- 自架完整 Supabase Stack（GoTrue, PostgREST, Realtime, Kong, Studio 等 10+ 容器）對學校資訊組維運負擔過重。
- 實際需要的核心能力只有 PostgreSQL 16、`pgvector` 擴充與 Row-Level Security（RLS）。

### 決策
- 資料庫層以**標準 PostgreSQL 16（含 `pgvector` 擴充）**為唯一依賴；ORM/Schema 工具採用 **Drizzle ORM + Drizzle Kit**（純 TypeScript、零執行期魔術、原生支援遷移檔與 RLS SQL）。
- 認證層由 `apps/api` 直接整合標準 **OIDC（`arctic` / `openid-client`，支援教育雲 OIDC、Google、Microsoft，開發環境以 `dex` 模擬）**與自架帳密 / 匿名課堂碼 JWT，不依賴 Supabase GoTrue。
- 雲端 SaaS 可將資料庫託管於任何 PostgreSQL 16 + pgvector 服務（Cloud SQL、Neon、RDS 等）；自架直接執行單一 `pgvector/pgvector:pg16` 容器，兩端 100% 相容。
- 多租戶安全：所有業務表皆含 `org_id`，每個資料庫交易於 `SET LOCAL app.current_org_id` 與 `SET LOCAL app.current_user_id` 下執行，由 PostgreSQL RLS 強制隔離。

### 後果
- 正面：自架容器數大幅減少；雲端可任意選擇託管 Postgres 供應商；避免廠商鎖定。
- 負面：需自行實作標準 OIDC 認證與 Session 管理（M1 先提供自架/開發認證與 JWT，M3 補齊多 OIDC 供應商與教育雲接線）。

---

## ADR-006：離線優先改採「前景機會式同步 + tus 斷點續傳」，取代依賴 Background Sync API

- **狀態**：已接受（2026-12-08）
- **修訂項目**：PRD 2.2 的「IndexedDB (Dexie.js) + Background Sync API」

### 背景
- 經查證，Safari（iOS / iPadOS / macOS）仍不支援 Background Sync API、Periodic Background Sync 或 Background Fetch；而外景節點主力裝置包含大量 iPhone / iPad。
- 此外，Safari ITP 可能對 7 天未開啟且未加入主畫面的網站清除 IndexedDB。

### 決策
設計跨瀏覽器一致的離線同步引擎（`packages/offline-sync`）：
1. **本地佇列**：使用 **Dexie.js（IndexedDB）** 儲存離線事件（測驗作答、白板增量、外景媒體 Blob + 元資料），採冪等鍵（`clientMutationId` UUIDv7）。
2. **媒體續傳**：外景照片與 15–30 秒短影音採用 **tus 協定（可續傳分片上傳）**，切塊 512KB，4G/5G 斷訊後不重頭傳。
3. **跨平台觸發器**：以「前景機會式同步」為核心——在 `window.online`、`document.visibilitychange`、App 啟動、以及前景連線心跳（每 15 秒檢查佇列）自動重送；僅在 Chromium 裝置額外註冊 Background Sync 作為漸進增強。
4. **防資料遺失護欄**：
   - 外景模式首次進入引導使用者「加入主畫面（PWA）」並呼叫 `navigator.storage.persist()`。
   - 頂部常駐同步狀態燈號（`線上同步中` / `離線暫存中：待上傳 N 筆`）。
   - 當 `pendingCount > 0` 時，UI 鎖定登出與清除快取按鈕並提示先連網同步。

### 後果
- 正面：iOS Safari 與 Android Chrome 表現完全可預期；斷網 5 分鐘拍攝 5 筆素材後復網可 100% 續傳。
- 負面：iOS 使用者鎖屏背景不會自動上傳，需於介面清楚提示「保持畫面開啟至上傳完成」。

---

## ADR-007：AI 編排採用 Vercel AI SDK + Task Registry + 選用 LiteLLM Gateway

- **狀態**：已接受（2026-12-08）
- **修訂項目**：PRD 2.2 的「Vercel AI SDK / LangGraph + LiteLLM」

### 背景
- 三個框架功能高度重疊。PRD 的五個 AI 場景（舊檔切片、課綱 RAG、蘇格拉底助教、多模態吸收、規準評量/家長報告）皆為明確的結構化工作流或單輪/多輪對話，不需複雜自主迴圈圖（LangGraph）。

### 決策
1. **統一呼叫介面**：在 `apps/api/src/modules/ai` 以 **Vercel AI SDK（Apache-2.0）** 實作結構化輸出（`generateObject` + Zod Schema）與串流對話（`streamText`）。
2. **任務路由註冊表（Task Registry）**：每個 AI 任務宣告層級（`fast_low_cost` / `reasoning_multimodal`）、適用年齡門檻（審查報告 P1-12）、Token 上限與 Fallback 模型。
3. **供應商抽象與 BYOK**：預設支援 OpenAI 相容端點（可直接接 OpenAI / Gemini / Anthropic / 本地 vLLM / **LiteLLM Proxy**）。自架校方若有校內 Ollama / vLLM 或統一配額需求，可選配開啟 LiteLLM 容器。
4. **安全與審核閘門**：
   - 所有 AI 輸出（評等、評語、家長報告、歷程草稿）資料庫狀態強制為 `draft`，必須經教師操作轉為 `teacher_approved` 始可對學生/家長發布。
   - BYOK 金鑰以信封加密（AES-256-GCM，主金鑰來自環境變數 Master Key）儲存，API 永不回傳明文。

### 後果
- 正面：相依輕量、型別安全、替換模型只需改設定檔不改業務碼。
- 負面：若未來需要長程多 Agent 協作研究任務，需再評估是否引入獨立 workflow engine。

---

## ADR-008：雙軌正式部署架構（自架與雲端 SaaS 同一套容器）與 S3 儲存選型

- **狀態**：已接受（2026-12-08）
- **決策依據**：業主明確要求「自架與雲端 SaaS 兩者同時做到正式等級」；MinIO Community 已進入維護/封存狀態。

### 背景
- 許多開源專案把自架當二等公民（或把 SaaS 寫死於特定雲端 API），導致維護兩套架構。
- MinIO 社群版已封存，不應作為新專案預設自架物件儲存。

### 決策
**單一建置產物（Build Once, Deploy Anywhere）**：
- `apps/web`（靜態 PWA + Caddy/Nginx）、`apps/api`、`apps/realtime`、`apps/worker` 皆打包為標準 OCI Docker 映像，支援 `linux/amd64` 與 `linux/arm64`（相容學校 x86 伺服器與 ARM 節點）。
- **物件儲存介面**：全系統只依賴標準 **AWS S3 v3 API**（`@aws-sdk/client-s3` + 預簽章 URL）：
  - **自架正式版（`deploy/self-hosted/docker-compose.yml`）**：預設內建 **Garage（AGPL-3.0，超輕量單二進位）** 或可選 **SeaweedFS（Apache-2.0，適合大型縣市）**；附 Caddy 自動 HTTPS、PostgreSQL 16 (`pgvector`)、Redis 7、LiveKit（M7 啟用）、備份與還原腳本（`scripts/backup.sh` / `restore.sh`）。
  - **雲端 SaaS 正式版（`deploy/cloud/helm/comclass/`）**：Helm Chart 部署於 Kubernetes（推薦台灣區 `asia-east1`），支援 HPA 自動擴縮、`apps/realtime` Sticky Session Ingress、託管 PostgreSQL、託管 Redis、Cloudflare R2 / GCS S3 相容儲存、以及 Prometheus + OpenTelemetry 可觀測性。
- **CI 雙軌防退化**：每個 Release PR 皆須通過自架 Compose 冒煙測試與容器健康檢查，確保自架與雲端永不偏離。

### 後果
- 正面：核心業務程式碼 0 條 `if (isSelfHosted)` 分支；維運能力透過設定與基礎設施層切換。
- 負面：M0 即需建立完整的 Dockerfile、Compose 與 Helm 骨架與環境變數契約（Zod 驗證）。

---

## ADR-009：授權治理、貢獻協議與商業化合規邊界

- **狀態**：已接受（2026-12-08）
- **決策依據**：業主確認「純 AGPL + DCO；核心平台對學校無償，收費只放在託管/AI 算力等加值服務」。

### 決策
1. **程式碼授權**：全倉採用 **`AGPL-3.0-only`**，根目錄放置標準 GNU AGPL v3 `LICENSE` 檔，每個套件 `package.json` 明確標註 `"license": "AGPL-3.0-only"`。
2. **貢獻協議**：採用 **DCO（Developer Certificate of Origin 1.1）**，要求所有 commit 附 `Signed-off-by`，不要求 CLA（降低教師與開源社群貢獻門檻）。
3. **相依套件授權白名單（CI 強制閘門）**：僅允許與 AGPL-3.0 相容之開源授權（MIT、MIT-0、BSD-2/3、Apache-2.0、ISC、MPL-2.0、LGPL-3.0、GPL-3.0、AGPL-3.0、Unlicense、CC0-1.0、CC-BY-4.0、Python-2.0）；CC-BY-4.0 僅因 `caniuse-lite` 瀏覽器資料、Python-2.0 與 MIT-0 僅因開發期傳遞依賴而納入。CI 內建授權掃描檢查，發現 SSPL、BSL、專有商業 SDK（如 tldraw）直接阻斷合併。
4. **教案內容授權（與程式分離）**：使用者建立並公開分享之教案可選 `CC BY 4.0`、`CC BY-SA 4.0`（預設）、`CC BY-NC-SA 4.0`；不提供 `ND`（因 Fork/Remix 為核心能力）。NC 授權之教案由系統層禁止加入任何付費課程包。
5. **教育雲 OIDC 合規隔離**：SaaS 託管費與加值 AI 算力訂閱採獨立計費網域/結帳入口，核心教學平台功能對透過教育雲登入之師生維持無償開放，避免違反《教育體系身分認證服務管理規範》之無償條件（正式上線前向 `oidcservice@ms.edu.tw` 書面確認）。

---

## ADR-010：前端樣式系統與動畫規範（Tailwind + Design Tokens + Framer Motion）

- **狀態**：已接受（2026-12-08）
- **偏離項目**：偏離全域預設樣式（CSS Modules）

### 背景
- 全域規則預設使用 CSS Modules，同時要求「禁止 Hard-code 顏色，顏色變數必須從 `design-tokens.ts` 讀取」、「嚴格遵守 60-30-10 原則」、「動畫強制使用 Framer Motion（Stiffness: 120, Damping: 20，禁止 Linear 曲線）」、「按鈕熱區 >= 48px」、「Glassmorphism `backdrop-filter: blur(20px)`」。
- PRD 指定 Tailwind CSS + Shadcn/ui，且六種終端視圖（中控台、大屏、學生、外景強光模式、觀察者、家長）需要高效率的響應式與主題切換能力。

### 決策
採用 **Tailwind CSS v4 + Shadcn/ui 原語（Radix UI）+ 嚴格受控的 `design-tokens.ts`**：
1. **單一設計代幣來源**：`packages/design-tokens/src/design-tokens.ts` 定義 60-30-10 語意色彩（支援「教室標準」、「大屏高對比」、「外景強光」三種主題）、字級尺度（含大屏主標題 >= 48px）、間距、熱區最小值（`48px`）、玻璃擬態層級（`blur(20px)`）與 Framer Motion 彈簧常數（`SPRING_DEFAULT = { type: 'spring', stiffness: 120, damping: 20 }`）。
2. **禁止魔法色碼**：Tailwind 主題直接映射到 CSS Variables（由 `design-tokens.ts` 產出），ESLint 規則禁止在元件內寫入任何 `#hex`、`rgb()`、`hsl()` 硬編碼顏色（`packages/design-tokens` 自身除外），一律使用語意 token class（如 `bg-surface-canvas`, `bg-accent-primary`）。
3. **動畫強制規範**：所有階段切換、抽屜、卡片轉場一律使用 `packages/ui/src/motion/presets.ts` 匯出的 Framer Motion Spring 預設（`stiffness: 120, damping: 20`），禁止 `ease: 'linear'`（由 ESLint 靜態檢查攔截）；同時尊重 `prefers-reduced-motion`（無障礙保底）。

### 後果
- 正面：兼顧 Shadcn/ui 的無障礙與開發速度，以及全域視覺規範的嚴格一致性；跨終端（尤其大屏與戶外強光模式）切換主題只需替換 token scope。
- 負面：M0 即需建置 `packages/design-tokens`、`packages/ui` 與對應 ESLint 檢查規則。

---

## ADR-011：自架 realtime 多 replica 的 session sticky 與 Redis 開關

- **狀態**：已接受（2026-12-08）
- **決策依據**：M2 白板需要 30 人同步；單 replica demo 的 p95 目標與 Redis pub/sub 的額外延遲之間需要明確取捨。

### 背景
1. 自架 Compose 原本只有一個 realtime 容器；Helm 以 `upstream-hash-by: $uri` 做 session sticky。
2. Hocuspocus 的 token 是 WebSocket 連線後以訊息傳送，WS URL 只含 `/ws/whiteboard/<sessionId>`，因此 Caddy 可用 path 做 sticky，不會被 token query 打散。但 room socket `/ws/sessions/<sessionId>?token=...` 的 token 在 query，不能直接對整個 URI 做 hash，否則同 session 的不同參與者會被分到不同 replica。
3. 早期一次 30 Node clients 的 213ms 數字是 MacBook 經 SSH tunnel、且 client 端負載高時量到，不能歸因於 Redis extension。Mac Mini 本機重測：單 replica Redis on/off 都是 79ms；2 replica、同一 session 經 Caddy 是 85ms；30 clients 直接分散到兩台 replica 的跨節點同文件測試是 49ms。Redis extension 不是目前的延遲瓶頸。

### 決策
1. Caddy 對 `/ws/sessions/*` 使用 `lb_policy query session`（web client 明確帶 `session=<sessionId>`），對 `/ws/whiteboard/*` 使用 `lb_policy uri_hash`；兩者都使用 `dynamic a realtime 3002 { refresh 1s }` 與 `lb_try_duration 5s`。1 秒是 Docker DNS 的發現週期，不是架構上的 5 秒硬限制。
2. `REALTIME_REPLICAS` 控制 Compose realtime 容器數，預設 1；`deploy-local.sh` 與 `deploy-pull.sh` 都支援 `--scale realtime`。
3. `WHITEBOARD_REDIS_ENABLED` 明確控制 Redis extension：
   - 單 replica：預設 `false`，避免多一層 pub/sub。
   - 兩個以上 replica：必須 `true`，否則跨節點白板不同步。
4. Mac Mini demo 可維持單 replica、`WHITEBOARD_REDIS_ENABLED=false`；2-replica 的 live failover 以獨立驗收執行。若需要常態 failover，可設 `REALTIME_REPLICAS=2`、`WHITEBOARD_REDIS_ENABLED=true`，實測 p95 85ms 仍低於 150ms。

### 後果
- 正面：同一份 Compose/Caddy 設定可從 1 個擴到 N 個 realtime；session 不會因 token query 被分散；demo 保留低延遲。
- 負面：Caddy 的 dynamic upstream 不做 active health check，依賴 Docker DNS refresh（1 秒）與 passive retry；replica 重啟後最多約 1 秒才被新連線選到。若要求更嚴格的健康檢查，應改用具 active health check 的專用 LB，而不是再拉長 refresh。
- 注意：room socket 的 token 不能參與 sticky hash；若日後把 token 改放到 path 或 header，需同步調整 Caddy policy。
- 正面：Redis extension 不是延遲瓶頸；Mac Mini 本機 30 clients 在 2 replica、Redis 開啟下 p95 85ms，跨節點同文件 49ms，仍在 150ms 內。
- 驗收：10 個 WebSocket clients 全部 sticky 到同一 replica；殺掉該 replica 後全部重連到另一台，白板元素 11/11 保留。

---

## ADR-012：角色投影與 REST 授權邊界（2026-12-09）

- **狀態**：已接受（2026-12-09）
- **決策依據**：2026-12-09 審查發現非教師節點可取得測驗正解，且學生／大屏 token 可呼叫教師 REST API。

### 背景
1. 即時投影只剝離 `teacherOnlyNotes` 與 `speakerNotes`，quiz payload 的 `correctIndex`、`correctIndexes`、`acceptedAnswers` 仍會送到大屏、觀察者與學生。
2. `GET/POST /api/v1/lessons`、`POST /api/v1/sessions` 只驗證 JWT，沒有角色檢查；大屏 token 又被簽成 `role: 'teacher'`，可通過媒體審核與刪除檢查。
3. `GET /api/v1/sessions/:id/groups` 沒有檢查 token 的 session scope。

### 決策
1. **角色分離**：JWT 新增 `projector` 角色；大屏 token 不再使用 `teacher`。教師 REST 路由一律經過 `requireTeacher`；session-scoped 路由經過 `requireSessionScope`。
2. **投影白名單**：非教師的 `activeBlock` 使用 `ProjectedLessonBlockSchema`，quiz 題目只保留 `prompt`/`options`（單選、多選）或 `prompt`（簡答）；正解欄位不得跨角色邊界。教師投影仍保留正解。
3. **物件層授權**：lessons 僅教師可讀寫；建立課堂與結束課堂僅教師；分組列表必須與 token 的 `sessionId` 一致。
4. **持久化順序**：RoomActor 先在副本上規劃指令，DB 持久化成功後才提交新狀態；同一房間的指令以序列佇列執行，避免 version 競態。

### 後果
- 正面：非教師角色在 REST 與 WebSocket 兩條路徑都不再取得正解或教師備註；大屏 token 只能做投影與唯讀白板，不能執行教師操作。
- 負面：`ProjectedLessonBlockSchema` 與教師 AST schema 分離，未來新增 quiz 題型時必須同步更新兩處；投影狀態每次指令需複製一份，單房高頻指令需持續觀察 CPU。
- 驗收：非教師投影與 REST 的 negative tests、持久化失敗重試測試、四終端 E2E 全數通過。

## ADR-013：OIDC 邊界與信任模型（2026-12-09）

- **狀態**：已接受（2026-12-09）
- **決策依據**：M3 需要 Google／Microsoft／generic／自架 dex 的標準登入，但不得把 provider 回應直接當成 ComClass 授權。

### 決策
1. **Authorization Code + PKCE**：每次 start 產生 state、nonce、code_verifier；state/nonce/verifier/redirect URI 以 HMAC 簽章 JWT 放入 `HttpOnly; SameSite=Lax` cookie，TTL 10 分鐘。callback 先驗 state 與 cookie，再交換 code，最後驗 ID token 的 issuer、audience、exp、nonce 與 `email_verified`。
2. **Issuer 只來自 env**：discovery/JWKS URL 不接受 request 參數；generic issuer 由 `OIDC_GENERIC_ISSUER` 設定。所有 endpoint 必須 HTTPS，只有 `127.0.0.1`／`localhost` 的 dex 可用 HTTP。discovery/JWKS 快取 5 分鐘並有 5 秒 timeout。
3. **帳號連結**：以 `(oidc_provider, oidc_sub)` 為第一 identity；migration 0009 加 partial unique index 與 SECURITY DEFINER lookup。新使用者只能加入 `OIDC_DEFAULT_ORG_SLUG`，email 必須在 `OIDC_ALLOWED_EMAIL_DOMAINS`，role 預設 student（`OIDC_DEFAULT_ROLE=teacher` 可覆寫）。email 一律 trim + lower-case；register／login lookup 與 OIDC 既有 email 查詢使用 case-insensitive 比對，避免 `MixedCase@domain` 被誤建第二個帳號。同 org email 已存在時只在 email_verified 且沒有既有 provider/sub 時綁定；不同 provider/sub 回 409，不覆蓋。
4. **Token 交付**：callback 不回 query token；302 到 web `/login#oidc_token=<app JWT>&returnTo=<safe path>`，並加 `Cache-Control: no-store`、`Referrer-Policy: no-referrer`。fragment 不會隨 HTTP request 送到伺服器，但仍可能被瀏覽器擴充或歷史紀錄看到；前端只讀取一次、驗證 returnTo 只允許站內相對路徑，並立刻 replaceState 清掉 hash，禁止 console 輸出。
5. **Microsoft email**：Entra ID token 可能沒有 `email_verified`；只有 provider=microsoft、issuer 合法、`tid` 非空，且 email 來自 `email`／`preferred_username` 時視為已驗證。Google/generic 仍必須 `email_verified=true`。
6. **Rate limit**：OIDC start/callback 各 30 次/分鐘，避免 discovery 與 token exchange 被大量觸發。
7. **Provider 啟用**：provider 必須有 client id/secret 才出現在 `/auth/oidc/providers`；未啟用 start/callback 回 404。啟用任一 provider 時 `OIDC_ALLOWED_EMAIL_DOMAINS` 與 `OIDC_DEFAULT_ORG_SLUG` 必須非空，否則啟動 fail fast。
8. **本機 dex**：compose profile `oidc` 提供 dex；config 的 client secret／測試密碼是 development-only 值，不是正式 secret，正式環境一律由 Secret 注入。

### 後果
- 正面：OIDC provider 只證明身分，不直接授予 ComClass 角色；PKCE/state/nonce 與 issuer 白名單阻擋 code interception、CSRF、replay 與任意 issuer SSRF。
- 負面：fragment token 交付需要前端一次性清理；多分頁同時登入可能覆寫同一 state cookie；Microsoft common issuer 需接受 tenant-specific issuer pattern。

---

## ADR-014：課前／課後狀態機與事件持久化（2026-12-09）

- **狀態**：已接受（2026-12-09）
- **決策依據**：M3 需要 `pre_class` 課前預習與課後唯讀回放；原實作建立課堂一律 `live`，且 `control.end_session` 只存在事件記錄，DB 的 `sessions.status` 不會同步。

### 背景
1. `POST /api/v1/sessions` 固定寫入 `status: 'live'`，沒有排定或課前階段；`CreateSessionSchema` 只有 `lessonId`。
2. RoomActor 沒有狀態守衛；課堂結束後學生仍可提交測驗、舉手或由教師切換積木。
3. WS `control.end_session` 只寫 `session_events`，`sessions.status` 仍為 `live`；API 的 `/end` 只更新 DB，不會通知已連線房間，形成兩條不一致的下課路徑。
4. 匿名學生 `expiresAt` 已寫入 30 天，但沒有清理工作。

### 決策
1. `CreateSessionSchema` 新增 `startMode: 'live' | 'pre_class' | 'scheduled'`（預設 `live`）；建立時依模式決定 `sessions.status`、`startedAt`、初始 `activeBlockId`：
   - `scheduled`：`activeBlockId = null`，不提前露出任何積木。
   - `pre_class`：只選第一個 `phase = 'pre_class'` 積木；沒有就不露出積木。
   - `live`：只選第一個 `phase = 'in_class'` 積木；沒有就等教師手動切換。
2. 新增兩個 lead-only WS 指令：`control.open_pre_class`（`scheduled → pre_class`）與 `control.start_session`（`scheduled/pre_class → live`）。`control.end_session` 為 `→ ended`。
3. RoomActor 在 `status === 'ended'` 時拒絕所有變更指令（heartbeat/resync 除外），只保留唯讀狀態；唯一例外是 lead 的 `control.goto_block`，用來在課後回放時切換積木，讓學生跟著看過去內容。學生提交測驗另檢查積木 phase：`pre_class` 僅收課前積木，`live/paused` 僅收課中積木；`scheduled` 不受理。
4. `createEventPersister` 在寫入 `open_pre_class`、`start_session`、`end_session` 事件後，同步更新 `sessions.status`、`started_at`、`ended_at`。Session loader 也由事件重放狀態與 active block，DB 與事件兩邊一致。
5. 瀏覽器「下課」改送 WS `control.end_session`，不再呼叫只更新 DB 的 REST `/end`；REST `/end` 保留給外部清理腳本，不廣播給已連線房間（已知限制，若日後需要即時 API 下課，應走 Redis 控制通道而不是直接更新 DB）。
6. Worker 每小時維護新增 `cleanupExpiredGuests`：依 org RLS 刪除 `is_guest = true` 且 `expires_at <= now` 的參與者，先刪除其 `quiz_submissions`，避免匿名作答留存。
7. 新增教師限定的 `GET /api/v1/sessions/:id/pre-class-summary`，只回傳課前測驗的聚合（作答數、答對數、選項分佈），不回傳個別作答、姓名或 anonAlias；中控台以「課前學情雷達」呈現。

### 後果
- 正面：課前、課中、課後由同一狀態機管理；下課後伺服器端真正拒絕提交與控制指令；DB 狀態與事件一致；匿名資料有自動清理。
- 負面：`scheduled` 房間在教師選積木前沒有內容；UI 必須顯示等待狀態。REST `/end` 仍是 out-of-band 路徑，文件與 UI 必須避免使用。
- 驗收：RoomActor 狀態轉移與 ended 守衛測試、API startMode 測試、事件持久化 reload 測試、匿名清理測試；`pnpm test` 與四終端 E2E 通過。


---

## ADR-015：四層多租戶管理後台的權限邊界（2026-12-09）

- **狀態**：已接受（2026-12-09）
- **決策依據**：M3 需要四層多租戶管理介面，但第一版不能讓前端自行切換租戶或繞過 RLS。

### 決策
1. `GET /api/v1/admin/overview` 僅允許 `org_admin`、`super_admin`；所有查詢都在 `withTenantContext(auth.orgId)` 內執行，回傳目前機構、使用者清單、教案 visibility 計數與最近 20 堂課。
2. `PATCH /api/v1/admin/users/:id/role` 僅允許 `org_admin`、`super_admin`；RLS 保證只能改自己機構的使用者；不能改自己；不可透過此路由授予 `super_admin`；每次變更寫入 `audit_logs`（`user.role_changed`）。
3. `GET /api/v1/admin/orgs` 僅允許 `super_admin`，唯讀列出機構；本版不提供跨機構切換 context，避免以 query 參數繞過 RLS。跨機構治理與切換留到後續版本。
4. Web `/admin` 以四張卡呈現：平台治理（super_admin 才顯示機構清單）、機構／學校（人員與課堂數）、教學社群／課程（教案 visibility 計數）、課堂會話（最近狀態與進班碼）；下方使用者表可改角色。

### 後果
- 正面：管理介面與 RLS 邊界一致；所有角色變更有稽核；平台層與機構層權限分離。
- 負面：super_admin 目前只能看機構清單，不能直接切換其他機構的資料；PLC／課程層目前是教案 visibility 統計，尚未有獨立的 PLC 成員模型。
- 驗收：teacher 呼叫 admin API 403、org_admin 改角色成功且寫入稽核、改自己 400、org_admin 呼叫 `/admin/orgs` 403、super_admin 可列出機構；API integration 通過。

## ADR-016：M4 外景素材儲存與可續傳上傳協議（2026-12-09）

### 狀態
已接受。

### 背景
外景節點於 4G/5G 或山區斷網環境上傳照片/短影音，必須支援 512KB 分片續傳（PRD 模組 C），且照片需 100% 清除 EXIF、GPS 僅存小數點後 3 位。

### 決策
1. **不引入 tus 伺服器套件**：Garage/S3 的 presigned multipart 在自架環境不可靠，而完整 tus server 依賴對 Fastify 整合成本大。採用 **tus 風格的自建精簡協議**（init → PUT chunk/:offset → finalize），行為與 tus 客戶端模式一致（offset 冪等、可續傳），實作約 200 行並完全掌控暫存與組裝。
2. **素材不建獨立表**：複用 `media_assets` + 新增 `origin/lat/lng/caption` 欄位（migration 0012），沿用既有 bullmq worker 的 sharp EXIF 清除與審核管線，不自建第二套媒體生命週期。
3. **GPS 於伺服器端捨位**：client 傳原始值，API 以 numeric(8,3) 儲存強制 3 位小數；外景端預設關閉，由使用者明示開啟（Privacy-by-Default）。
4. **大屏瀑布流素材走外部訊號通道**：REST finalize 後由 API 發 `field_asset` 外部訊號，realtime lease holder 寫入房態 `fieldAssets`（事件 verb `field.asset_sent`），維持事件溯源與跨節點一致；投影僅給 lead/projector，學生端 0 素材曝光（頻寬與隱私）。

### 後果
- 斷網復原僅需重送 offset 之後的分片，單片 512KB 重送成本低。
- iOS Safari 前景機會式同步於 PR-B（offline-sync 套件）實作，不依賴 Background Sync API。

---

## ADR-017：M5 課綱 RAG 降級策略與公開教案 Fork 治理

- **狀態**：已接受（2026-12-09）
- **背景**：課綱檢索需要向量模型，但自架／開發環境未必設定 embeddings 端點；公開教案跨機構衍生需在不關閉 FORCE RLS 的前提下開放唯讀。

### 決策
1. **RAG 雙模**：`curriculum_standards`（pgvector 1024 維 + pg_trgm）。設定 `EMBEDDING_BASE_URL/MODEL/API_KEY` 時走向量檢索；未設定時自動降級為 pg_trgm 詞彙相似度（`GET /api/v1/curriculum/search` 回傳 `mode: vector|lexical`）。兩模式皆以「課綱代碼 + 條文」為回傳單位。
2. **公開教案讀取**：保留 FORCE RLS，新增第二條 permissive `lessons_public_read` SELECT policy（`visibility = 'public'`），與租戶隔離政策 OR 疊加；私有限定教案跨機構仍不可見（統一 404）。
3. **授權鏈強制**：跨機構衍生僅限公開且非 `all_rights_reserved`；`cc_by_sa` 衍生必須 `cc_by_sa`、`cc_by_nc_sa` 衍生必須 `cc_by_nc_sa`、`cc_by` 衍生不得轉為保留所有權利。衍生一律落在衍生者機構為私有副本並記錄 `forked_from_id`（溯源樹）。
4. **語料匯入**：`scripts/seed-curriculum.mjs` 以 upsert 匯入，正式語料以國家教育研究院公開資料為準；示例檔僅供開發。

### 後果
- 正面：無 AI 金鑰亦可運作與驗測；跨機構共享與隱私在同一 RLS 架構內完成。
- 負面：詞彙模式對同義詞檢索較弱，教師認可率需以正式語料＋向量模式量測（M5 Exit Gate 於 M5-C 回歸）。

---

## ADR-018：M5-B AI 三階鷹架與三變數模型分流

- **狀態**：已接受（2026-12-09）
- **背景**：M5-B 需要 LLM 生成三階差異化鷹架；推理與視覺需求分屬不同模型，若共用單一 `AI_MODEL` 會在額度、模態與成本上相互牽制。

### 決策
1. **三變數分流**：`EMBEDDING_MODEL`（1024 維，本機 Ollama `bge-m3` 或雲端）、`LLM_MODEL`（教案鷹架生成，LiteLLM `MiniMax-M3.1-Flash`）、`VISION_MODEL`（M5-C 多模態切片，LiteLLM `deepseek-v4-flash-vision-exp`）。三者共用 `AI_BASE_URL/AI_API_KEY`（`EMBEDDING_*` 可各自覆寫）。
2. **OpenAI 相容客戶端**：`createLlmClient` 與 `createEmbeddingClient` 只依賴 `/chat/completions` 與 `/embeddings`；未設定端點或模型時回傳 null。
3. **VISION_MODEL 實測改派（2026-12-09）**：`deepseek-v4-flash-vision-exp` 雖可收 image_url，但 reasoning 佔滿 `max_tokens` 時 `finish_reason=length` 且 `content` 空；改以 LiteLLM 內 `MiniMax-M3.1-Flash` 為視覺模型（實測收圖、回繁中 JSON、finish=stop），並保留 deepseek 為備援。
4. **降級紀律**：`POST /api/v1/ai/scaffold` 回傳 `mode: ai|template`。LLM 未設定、非 200、超時或回傳非 JSON 時，以通用三階模板墊檔並明確標記 `mode: template`，不偽稱 AI 產出。
5. **容器連線**：api/worker 以 `extra_hosts: host.docker.internal:host-gateway` 觸達主機 LiteLLM :4000 與 Ollama :11434。

### 後果
- 正面：教師 UI 在無 AI 金鑰的開發環境仍可操作；正式環境一鍵切換模型不需改程式。
- 負面：模板模式的鷹架較泛用，教師仍需改寫；AI 模式需量測 108 課綱對齊品質（M5 Exit Gate）。

---

## ADR-019：M5-D 防灌水計量與 Ed25519 影響力證明

- **狀態**：已接受（2026-12-09）
- **背景**：M5 需要「簽章版《數位教案共創與影響力證明》」，且開課／Fork 數據不可被自我循環灌水。

### 決策
1. **有效課堂計量（`session_metrics`）**：`POST /sessions/:id/end` 於同一租戶交易內計算並 upsert：
   - 有效時長 = `ended_at − started_at`，未開始或 < 15 分鐘不計；
   - 學生數 = 該課堂 `node_role='student'`、`is_guest=false`、具 `user_id` 且在 `session_events` 有事件的**不重複**人數，< 5 不計；
   - 同教師同教案 24 小時內只計一次（`duplicate_within_24h`）。
   `excluded_reason` 明確記錄排除原因，不靜默丟棄。
2. **Fork 計量**：僅計「其他機構、非原作者」的衍生教案（`forked_from_id ∈ 作者教案`、`org_id ≠ 作者機構`、`author_id ≠ 作者`）。
3. **證明保存（`impact_attestations`）**：`queued → processing → ready|failed`；payload 為固定欄位（教師顯示名、機構名、期間、五項指標），不含學生個資。
4. **簽章**：Ed25519（Node `crypto`），簽章對象為 payload 的穩定序列化（物件鍵遞迴排序、無多餘空白、UTF-8）；公鑰以 SPKI DER base64 存入該筆證明；私鑰僅存在 worker 環境變數 `IMPACT_SIGNING_PRIVATE_KEY_B64`（PKCS8 DER base64），不入版控。
5. **PDF**：worker 以 HTML 範本 + LibreOffice headless 轉 PDF（沿用 M5-C container 能力），PDF 存 S3 `impact/{orgId}/{id}.pdf`；`pdf_sha256` 供第三方下載後比對。
6. **公開驗證**：`GET /impact/attestations/:id/verify`（免登入，RLS permissive SELECT 僅限 `status='ready'`）回傳 payload、簽章、公鑰、PDF 雜湊與驗證說明；`GET /impact/attestations/:id/pdf` 串流 PDF。教師自身讀取仍受租戶隔離。
7. **防濫用**：證明建立限教師、每小時 3 份（in-memory 桶；理由同 M5-C preflight 的 Fastify 封裝作用域限制）。

### 後果
- 正面：數據規則可審計（`session_metrics` 保留排除原因）；證明可離線驗證，不依賴 ComClass 線上服務即可用公鑰核對簽章與 PDF 雜湊。
- 負面：學生參與以「有課堂事件」為代理，未全程追蹤單一學生時長；若需要更嚴格的「每位 ≥15 分鐘」需在 realtime 加入進出場心跳（列後續 M10 強化）。

### ADR-019 補註（M5-D-fix，2026-12-10）
- 計量核心移至 `packages/db/src/session-metrics.ts`，API（`/end`、PATCH status）與 worker（證明彙總前 lazy backfill）共用；任何結課路徑都不漏算。
- `POST /sessions/:id/end` 對已結束課堂為冪等（不覆寫 `endedAt`）；24 小時重複判定採雙邊時間窗。
- 跨機構 Fork 計數改以 SECURITY DEFINER 函式 `count_cross_org_forks`（僅回數字、含期間過濾），避免 RLS 遮蔽與內容洩漏。
- 公開驗證新增免登入前端 `/verify/impact/:id`；API JSON 保留給離線工具。

---

## ADR-020：雙產品線——校內教學系統與 Learn Hub 分離（已接受 2026-12-10）

- **狀態**：已接受（業主 2026-12-10）
- **決策**：ComClass 由「校內教學中控」擴為兩條產品線：
  1. **校內教學系統**（現有 `apps/api`、`apps/realtime`、`apps/worker`、`apps/web`）：維持 org RLS、校內身分與私有儲存；新增遠距參與、錄影與校內複習、非同步 LMS 核心。
  2. **Learn Hub**（新 `apps/hub`）：獨立入口、帳號、API、DB role／DB、bucket／CDN、條款與內容治理；承載免費公益內容與後期商業課程。
- **邊界**：校內內容公開到 Hub 必須經**不可變發布快照**與審核；Hub 不得即時讀取校內私人列；課堂錄影不得直接切為公開。共用僅限無狀態 `packages/contracts`、`packages/ui`。
- **後果**：公開平台可獨立部署與治理；代價是重複身分與營運成本，需獨立產品負責人與法務／內容營運。

## ADR-021：課堂錄影、發佈選擇與旁聽政策（已接受 2026-12-10）

- **狀態**：已接受（業主 2026-12-10 定案，並修正「預設關閉」為可切換）
- **錄影預設**：機構層級 `recordingDefault = off | on` 可切換；平台初始預設 `off`。學校可切為 `on`，並指定 `storageTarget`（平台或 BYOS）與 `recordingRetentionDays`（預設 90 天，可調）。
- **校內發佈**：`schoolPublishDefault` 固定 `all_open`（語意：校內公開＝機構內可見）；**老師可逐件設為不公開**。觀看頁仍依角色投影，不因公開而顯示超出角色的個資。
- **Hub 發佈**：機構 `hubPublishMode`：
  - `all_open`：新內容預設發佈，老師可逐件關閉；
  - `all_closed`：機構不得發佈（老師不可覆寫，需管理員改政策）；
  - `custom`：依機構規則（科目／學段／CC 授權）決定可發佈，老師仍可逐件關閉；
  - `teacher_decides`：老師自主決定（**平台初始預設**）。
- **逐件設定**：`school`、`hub`、`allowAudience`（是否允許旁聽）皆可逐件設定；`allowAudience` 預設否。
- **法遵閘門（不可被政策預設覆寫）**：含學生影像／聲音的內容，Hub 發佈與旁聽需**個別 release／同意**；未取得時伺服器端一律阻擋並回報原因。課堂錄影公開到 Hub 預設禁止；公開平台先收另行製作、無學生影像的 VOD。CC BY-NC-SA 不得進入付費包。
- **稽核**：政策變更、逐件覆寫、release、撤回皆寫入稽核；撤回依 ADR-021 刪除 SLA（立即撤權、24 小時線上刪除、備份 35 天建議值，待法務確認）。

## ADR-022：內容授權、付費包與分潤（提議）

- **狀態**：提議（待業主與法務確認）；**現況補充（2026-12-18）**：Hub-Free 已上線，Hub-Commerce 暫緩。
- **要點**：內容授權與軟體 AGPL 分離；免費區接受 CC BY／BY-SA／BY-NC-SA（依 CC 條款）；付費區 MVP 僅 `all_rights_reserved` 或明確商業授權，CC 先放免費區，NC 硬阻斷；交易採 `offer → order → payment → entitlement → refund/chargeback → ledger/payout`；帳本 double-entry、append-only＋reversal；平台賣方／MoR、分潤比例與稅務待定。
- **啟動門檻與落地邊界**：Hub-Commerce 於「有效公開教案 ≥ 50 份、跨校試點採用 ≥ 3 校、確立收款主體與金流合約」達標後啟動，並預期於獨立私有 repo `comclass-commerce` 落地；在門檻達成前不啟用付費交易與分潤帳本。

## ADR-023：LMS 連接器與成績邊界（提議）

- **狀態**：提議；**現況補充（2026-12-18）**：M8.5（作業／批改／錯題本／自主學習／互評／班班相聯）已交付、合併並部署上線。
- **要點**：校內只做課程作業、教師評分、學習紀錄與標準回拋；不自建學籍、排課、官方學期成績結算；M9A 以 LTI 1.3 Advantage（Deep Linking、AGS、NRPS）、xAPI、OneRoster/CSV 與外部權威系統對接；成績冊先於 AGS 回拋（M8.5）。
- **邊界對齊**：M8.5 已落地的作業、Rubric 批改、錯題本、自主學習、同儕互評與班班相聯不重做；LTI 1.3／xAPI／OneRoster／BYOS 保留於 M9A 實作，尚未開工。

## ADR-024：開源核心與商業／生態三 Repo 融合與自動同步架構（已接受）

- **狀態**：已接受（2026-12-18 業主核可）
- **背景**：ComClass 已由單一校內系統擴展為校內核心、Learn Hub 中央生態與未來 Hub-Commerce 商業交易三條線。為避免長期在單一 repo 內混雜不同授權與營運責任，同時避免拆 repo 後共享契約／設計系統人工複製造成分叉，採三 Repo 邊界與自動同步機制。
- **決策**：將長期架構定錨為三個 repo：
  1. **`comclass`（AGPL-3.0-only 公開開源核心）**：承接 `apps/api`、`apps/realtime`、`apps/worker`（校內核心）、`apps/web`（含可設定 `HUB_API_URL` 接上層 Hub 介面）、`packages/db`，以及可獨立發佈的共享積木套件 `@comclass/contracts`、`@comclass/design-tokens`、`@comclass/ui`（以 MIT／Apache 友善介面或清楚權限邊界對接；共享套件禁止依賴 `apps/*`、`@comclass/db`、`@comclass/hub-db`）。
  2. **`comclass-hub`（未來適時拆分，私有／營運中央生態）**：承接 `comclass.org`／`learn.comclass.org` 專用中央策展、跨校統計、縣市聯盟節點治理、NotebookLM／外部連接器營運後端與 `hub-db`；仍維持全免費公益，不承載付費交易。
  3. **`comclass-commerce`（未來達門檻後啟動，私有 repo）**：承接 `comclass.net` 付費課包、分潤雙分錄帳本、金流／退款／對帳／電子發票；啟動門檻依 ADR-022。
- **自動同步機制（避免手工抄改與分叉）**：
  - 共享積木套件（`@comclass/contracts`、`@comclass/design-tokens`、`@comclass/ui`）採 SemVer 版號＋Changesets 發佈至 npm／GitHub Packages；下游 repo 由 Renovate／Dependabot 自動開 PR 並跑契約整合測試，取代人工複製貼上。
  - Demo 與正式隔離：`comclass.goluck.uk`（Demo）與任何學校自架皆共用開源 `comclass` 映像檔，僅透過獨立 Docker Compose／Helm 環境（不同 DB／Port／`.env`）隔離資料，絕不複製 repo。
- **依賴邊界守衛**：以自動化測試讀取各 `package.json` 與原始碼 import，檢查共享套件不得依賴 `apps/*`、`@comclass/db`、`@comclass/hub-db`，且 `apps/hub-api`／`packages/hub-db` 不得依賴 `@comclass/db`，作為未來拆 repo 的安全網。
- **後果**：三個 repo 可在授權與營運責任上清楚隔離，共享套件透過版本化自動更新維持一致；代價是拆分後需維護 Changesets 發佈流程與跨 repo 契約測試，且 `comclass-hub`／`comclass-commerce` 拆分時程需另案評估，本 ADR 只定錨邊界不要求立即拆建。

