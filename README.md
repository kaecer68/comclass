# ComClass 班聯網（Community Edition）

**One World, One Classroom** — 開源 OMO（Online Merge Offline）無界互動教學平台，採 `AGPL-3.0-only` 授權。

本倉是 ComClass 的公開自架 Community Edition（CE）。它提供單校自架所需的完整課堂即時互動、電子白板、非同步學習與媒體處理能力，並可在自己的伺服器上以 Docker Compose 部署。

## 這是什麼

ComClass 班聯網以**六節點即時教室房間**為核心，支援：

- **教學專用即時課堂**：主控教師、協同教師、教室大屏、學生、外景與觀察者節點；角色投影在伺服器端完成。
- **共用電子白板**：Excalidraw + Yjs + Hocuspocus，支援多頁畫布、分組九宮格與圖片外置儲存。
- **跨班聯網與分組學習**：多班同堂、主講權移交與單一發言排他鎖。
- **課堂錄影與回放**：LiveKit 錄影、時間軸回看與影片刪除流程。
- **非同步學習**：作業派發、評分規準、成績冊稽核、個人錯題本與親子連結。
- **自帶模型設定的 AI 助教**：由部署者自行設定 OpenAI 相容端點；未設定時自動降級為模板。
- **媒體處理**：ClamAV 掃描、圖片去 EXIF、影音轉檔與生命週期管理。

## 平台邊界

跨校聯網、學習資源共享平台、平台級 AI 服務與縣市治理功能屬於母平台 **Open Edge（Proprietary Network）**，不在此公開倉。公開 CE 倉包含單校自架所需的核心應用、套件與部署設定；需要母平台能力時，請洽官方窗口。

## 技術架構

- **Monorepo**：pnpm workspace + Turborepo + TypeScript，Node.js `>= 22`
- **前端**：React 19 + Vite PWA（`apps/web`）
- **後端**：Fastify 5 + Zod 契約（`apps/api`）
- **即時層**：權威房間狀態機與 WebSocket（`apps/realtime`）、Hocuspocus 白板同步
- **背景工作**：BullMQ（`apps/worker`，含 ClamAV 掃描與圖片去 EXIF）
- **資料層**：PostgreSQL 16 + pgvector + 強制 RLS、Redis 7、S3 相容儲存（自架 Garage 或雲端）
- **媒體**：LiveKit（WebRTC 音視訊與 TURN over TLS）
- **部署**：自架 Docker Compose + Caddy

## 快速開始

### 需求

- Node.js `>= 22`
- pnpm `10.33.0`（可用 Corepack 啟用）
- PostgreSQL 16（需 `pgvector` 擴充）與 Redis 7（執行整合測試需要；自架部署由 Compose 提供）

### 本機開發

```bash
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm check:licenses
pnpm check:zh-hant
pnpm check:env-contract
```

### 自架部署

依照 [`deploy/self-hosted/README.md`](./deploy/self-hosted/README.md) 的步驟，複製環境範例檔 [`deploy/self-hosted/.env.self-hosted.example`](./deploy/self-hosted/.env.self-hosted.example) 為 `.env`，填入密碼與密鑰後以 Docker Compose 啟動。`.env` 與任何密鑰不得提交進 Git。

## 文件

- [`deploy/self-hosted/README.md`](./deploy/self-hosted/README.md)：自架部署、媒體、TURN over TLS、OIDC、備份與復原
- [`docs/support/product-guide.md`](./docs/support/product-guide.md)：產品使用指南
- [`docs/support/faq.md`](./docs/support/faq.md)：常見問答
- [`docs/support/usage-faq.md`](./docs/support/usage-faq.md)：使用情境 FAQ
- [`SECURITY.md`](./SECURITY.md)：安全弱點回報方式
- [`CONTRIBUTING.md`](./CONTRIBUTING.md)：貢獻流程與授權

## 安全回報

請勿在公開 issue 張貼密鑰、憑證、學生個資或任何敏感資訊。弱點回報請依 [`SECURITY.md`](./SECURITY.md) 的私密管道聯絡。

## 授權

本專案以 **AGPL-3.0-only** 授權，詳見 [`LICENSE`](./LICENSE)。
