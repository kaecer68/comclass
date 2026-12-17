# ComClass Wave 2：校園網路韌性底座（2026-12-17）

- 分支：`feat/wave2-network-resilience`（自 `origin/main` `dc5513a`）
- 範圍：模塊 A（TURN/TLS 設定與 env contract）、模塊 B（`LiveKitMediaAdapter` 弱網保護）、模塊 C（10 秒預檢與課堂狀態／降級 UI）、模塊 D（四層弱網驗證）
- 紀律：8 條紅線不變；維持 Wave 1 隔離規則（全前端只有 `apps/web/src/lib/media-transport/livekit-adapter.ts` 可直接 import `livekit-client`）；不改 DB Schema；不更動既有路由與按鈕既有 `aria-label`
- 狀態：本地實作與可執行驗證進行中；尚未合併、尚未部署 Mac Mini（依指示待 t1 複驗）

## 模塊 A：TURN/TLS 設定與 env contract

- `deploy/self-hosted/docker-compose.yml`：
  - LiveKit `turn` 區段新增 `tls_port`、`external_tls`、`cert_file`、`key_file`，由 `LIVEKIT_TURN_TLS_PORT`、`LIVEKIT_TURN_EXTERNAL_TLS`、`LIVEKIT_TURN_CERT_FILE`、`LIVEKIT_TURN_KEY_FILE` 控制。
  - 掛載 `./certs:/etc/livekit/certs:ro`，新增 `${LIVEKIT_TURN_TLS_PORT:-5349}:${LIVEKIT_TURN_TLS_PORT:-5349}/tcp` 埠映射。
  - 預設 `LIVEKIT_TURN_TLS_PORT` 未設定時 Compose 傳入 `tls_port: 0`，既有 `smoke-self-hosted.sh` 與預設自架啟動不需憑證即可啟動 LiveKit；已用 `livekit/livekit-server:v1.14.0` 容器實測預設 smoke 等價設定（`domain: localhost`、`tls_port: 0`）可正常啟動。
- `deploy/self-hosted/.env.self-hosted.example`：新增 4 個變數與註解，預設 `LIVEKIT_TURN_TLS_PORT=5349`、`LIVEKIT_TURN_EXTERNAL_TLS=true`（不佔 Caddy 443；直接由 LiveKit 終止 TLS 時改 false 並提供憑證）。
- `packages/contracts/src/env.ts`：`EnvSchema` 新增 `LIVEKIT_TURN_TLS_PORT`（0–65535，預設 0）、`LIVEKIT_TURN_EXTERNAL_TLS`（true/false，預設 false）、`LIVEKIT_TURN_CERT_FILE`、`LIVEKIT_TURN_KEY_FILE`（可選非空字串）。
- `scripts/check-env-contract.mjs`：新增 `requiredLiveKitTurnKeys`、`requiredLiveKitTurnConfigFields`、`missingLiveKitTurnContract()`，檢查 Compose 的 4 個插值、4 個 turn 欄位、certs volume 與 env example 的 4 個 key；`scripts/check-env-contract.test.mjs` 補對應測試。
- 媒體 token 端點：`packages/contracts/src/video.ts` 的 `LiveKitTokenSchema` 新增非敏感 `turnTlsEnabled: boolean`；`apps/api/src/modules/video/routes.ts` 回傳 `Boolean(deps.livekit.turnTlsEnabled)`；`apps/api/src/server.ts` 依 `env.LIVEKIT_TURN_TLS_PORT > 0` 設定；`apps/api/src/__tests__/m7b-video.integration.test.ts` 補斷言。
- 文件：`deploy/self-hosted/README.md` 新增「TURN over TLS 與校園網路」段落，說明 5349/TLS 與獨立 `turn.<domain>:443` 兩種模式、憑證掛載與 firewall 埠，以及 **Cloudflare Tunnel 只轉 HTTP(S)/WebSocket、不轉 UDP/TURN**，需獨立直達 TURN 端點的中繼指引；`deploy/self-hosted/certs/README.md` 說明憑證目錄只保留說明檔、不得提交私鑰。
- 已驗證：`docker compose --env-file /tmp/wave2-compose.env -f deploy/self-hosted/docker-compose.yml config` 產生正確的 `tls_port: 5349`、`external_tls: true` 與 5349/TCP 映射；`LIVEKIT_TURN_TLS_PORT=5349` 且 `LIVEKIT_TURN_EXTERNAL_TLS=true` 的 LiveKit 容器可啟動；直接 TLS（`external_tls=false`）缺憑證時 LiveKit 如預期要求憑證（文件已註明需掛載）。

## 模塊 B：`LiveKitMediaAdapter` 弱網保護

- `apps/web/src/lib/media-transport/livekit-adapter.ts`：
  - `Room` 建構時明確設定 `audioCaptureDefaults`（`echoCancellation`、`noiseSuppression`、`autoGainControl`）與 `publishDefaults`（`red`、`dtx`、`simulcast`、`videoSimulcastLayers` 3 層、`screenShareSimulcastLayers` 2 層）。
  - `MediaJoinOptions.fallbackTransports` 含 `relay_only` 時設定 `rtcConfig: { iceTransportPolicy: 'relay' }`。
  - 監聽 `RoomEvent.ConnectionQualityChanged`：連續 5 秒 `poor`／`lost` 自動切 `audio_priority`，將遠端 `Camera` publication `setSubscribed(false)`，保留 `Microphone` 與 `ScreenShare`；連續 10 秒 `good`／`excellent` 自動恢復完整視訊並重新訂閱；公開 `setDegradeMode('audio_priority')` 視為手動鎖定，不會被自動恢復覆蓋。
  - `RoomEvent.Reconnecting`／`Reconnected` 與 `ConnectionStateChanged` 保留 `stage: 'joined'`；非預期 `Disconnected` 保留最後一次加入選項與 `stage: 'joined'`，快照 `connection: 'disconnected'` 供一鍵重連；`reconnect()` 會重新連線。
  - `MediaJoinOptions.receiveVideo` 預設 `true`；設 `false` 時不訂閱遠端攝影機（仍保留麥克風與螢幕分享），並在快照暴露 `receiveVideo` 與 `turnTlsEnabled`。
- `apps/web/src/lib/media-transport/types.ts`：`MediaJoinOptions` 新增 `receiveVideo?`、`turnTlsEnabled?`；`MediaTransportSnapshot` 新增 `receiveVideo`、`turnTlsEnabled`；`ClassroomMediaPort` 新增 `reconnect()`。
- `apps/web/src/lib/media-transport/use-classroom-media.ts`：token 回應的 `turnTlsEnabled` 傳入快照／adapter；新增 `restoreFullVideo` 與 `reconnect` actions；預檢開啟時即保留 `turnTlsEnabled` 供預檢顯示。

## 模塊 C：10 秒預檢與課堂狀態／降級 UI

- 新增 `apps/web/src/lib/media-transport/network-preflight.ts`：
  - `evaluateNetworkPreflight`、`evaluateMicrophoneLevel`、`evaluateLatency`、`evaluateRelay` 產出白話三色指標；`ready` 永遠為 `true`，不阻擋加入。
  - `createMicrophoneLevelMeter` 用 Web Audio 分析器取音量（環境不支援時回 `null`）；`measureRoundTrip` 非同步量測延遲，失敗回 `null` 不拋錯。
  - `startNetworkPreflight` 預設 10 秒視窗（`PREFLIGHT_DURATION_MS = 10_000`），提供 `getResult`、`refreshLatency`、`stop`。
- `apps/web/src/components/media/PreJoinLobby.tsx`：新增「加入前網路檢查」區塊，顯示三色預檢燈、麥克風音量條（`role="meter"`）與「僅供參考，不會阻擋加入」；傳入 `turnTlsEnabled` 顯示加密中繼提示。
- `apps/web/src/components/MediaRoomPanel.tsx`：加入後顯示精簡網路健康燈（連線良好／網路不穩／連線中斷）；`hideControlBar` 模式也顯示單行降級提示、≥48px「恢復完整視訊」與一鍵重連。
- `apps/web/src/components/media/MediaControlBar.tsx`：新增 `connection`、`degradeMode`、`onRestoreFullVideo`、`onReconnect`、`reconnecting` props；顯示單行降級提示＋`min-h-12`「恢復完整視訊」按鈕、斷線提示＋`min-h-12`「重新連線」按鈕。
- 文案全為臺灣正體中文、無工程字眼；色彩使用設計 token（`bg-accent-success`／`bg-accent-warn`／`bg-accent-danger`、`bg-surface-panel` 等），無硬編碼色碼與 linear easing。

## 模塊 D：四層弱網驗證

### 單元與時序測試
- `apps/web/src/__tests__/livekit-media-adapter.test.tsx` 新增 5 cases：連線參數（音訊清理、RED／DTX／simulcast、relay_only）、`receiveVideo=false` 不訂閱遠端攝影機、5 秒降級／10 秒自動恢復與 publication 狀態、手動鎖定不被覆蓋、Reconnecting／Reconnected／意外斷線與一鍵重連。
- 新增 `apps/web/src/__tests__/network-preflight.test.ts` 4 cases：白話指標與不阻擋、狀態 class 僅用 token、延遲量測失敗回 null、`startNetworkPreflight` 非同步更新與停止。
- `apps/web/src/__tests__/media-control-bar.test.tsx` 新增 2 cases：降級單行提示與 48px 恢復按鈕、斷線一鍵重連；`media-room-panel.test.tsx` 新增 2 cases：預檢區三色燈／麥克風音量條／TURN TLS 提示與加入後健康燈。
- `apps/web/vitest.config.ts` include 擴為 `src/**/*.test.{ts,tsx}`，讓 `network-preflight.test.ts` 被執行。

### Playwright CDP 10 秒斷網 E2E
- 新增 `tests/e2e/wave2-network-resilience.spec.ts`：以 Chromium CDP `Network.emulateNetworkConditions` 對學生端斷網 10 秒，斷網期間作答並確認教材與作答保留，復網後等待 WS 自動重連（頁首回到「已連線」）、作答保留並送出，教師端看到學生與作答。
- 待執行：全量 E2E（含既有 24 項＋本項）。

### `scripts/verify-network-resilience.sh`
- 提供 `local`、`linux-relay`（Linux root `iptables` 封鎖 UDP 3478／7882-8121／relay 範圍強制 Relay）、`linux-netem`（`tc netem` 10% 遺失、200ms 延遲＋50ms 抖動）、`stress-guide`（4 教室 × 120 輕量 WS 學生壓測指引）與 `all-guide`。
- 本地實際執行 `bash scripts/verify-network-resilience.sh --mode local`：adapter 7 tests＋preflight 4 tests（11 passed）、`pnpm check:env-contract` 通過；其餘 Linux iptables／tc netem／4×120 實機壓測**未在本機 macOS 執行**，腳本只提供可重跑指令與驗收指引，未宣稱已驗。

### 本地全量閘門
- `pnpm check:licenses`：通過（942 packages）。
- `pnpm check:zh-hant`：通過。
- `pnpm check:env-contract`、`pnpm test:env-contract`：通過。
- `pnpm typecheck`：全 workspace 通過。
- `pnpm lint`：通過。
- `pnpm test --force`：全通過。contracts 68、db 21、api 170、realtime 36（2 skip）、worker 60、web 300（40 檔）、whiteboard-sync 8、ui 3、offline-sync 6。
- `pnpm --filter @comclass/web build`：成功（vite build 完成，PWA precache 231 entries）。
- Playwright 全量 E2E：**25 passed（3.2m）**，既有 24 項零回歸＋新增 Wave 2 10 秒斷網 E2E 通過。E2E 過程重拍既有截圖，已以 `git restore docs/design` 還原，不納入本次變更。
- E2E 實作備註：Chromium CDP `Network.emulateNetworkConditions` 的離線模擬不會主動關閉已建立的 WebSocket，因此測試在 CDP 離線期間關閉頁面追蹤到的 WebSocket 以模擬網路中斷，後續自動重連嘗試仍被 CDP 離線條件阻擋，復網後才重新連線成功；教材、作答草稿與教師端送達皆已驗證。

## t1 總驗收回饋收口（PR #139 第二輪）

1. **P0 Compose 傳遞與埠映射安全**
   - `deploy/self-hosted/docker-compose.yml` 的 `api.environment` 新增 `LIVEKIT_TURN_TLS_PORT: ${LIVEKIT_TURN_TLS_PORT:-0}`，讓 API 能如實回傳 `turnTlsEnabled`。
   - `livekit.ports` 的 TURN/TLS 對外映射改用獨立變數 `LIVEKIT_TURN_TLS_HOST_PORT`（預設 5349）：`${LIVEKIT_TURN_TLS_HOST_PORT:-5349}:${LIVEKIT_TURN_TLS_HOST_PORT:-5349}/tcp`，不再引用 `LIVEKIT_TURN_TLS_PORT`；`.env.self-hosted.example`、`deploy/self-hosted/README.md` 同步補變數與 443 模式說明。
   - `scripts/check-env-contract.mjs` 將 `LIVEKIT_TURN_TLS_PORT` 加入 api required keys、`LIVEKIT_TURN_TLS_HOST_PORT` 加入 required keys，新增 `liveKitTurnTlsPortMapping()` 並檢查 api 服務確實接收 `LIVEKIT_TURN_TLS_PORT`；`scripts/check-env-contract.test.mjs` 補 api 與埠映射安全斷言。
   - 已實測 `LIVEKIT_TURN_TLS_PORT=0` 時 `docker compose --env-file ... -f deploy/self-hosted/docker-compose.yml config` exit 0，api 環境收到 `LIVEKIT_TURN_TLS_PORT: "0"`，映射仍為 5349:5349，無 `0:0/tcp`。
2. **P0 一鍵重連換發新鮮 token 並保留最新狀態**
   - `ClassroomMediaPort.reconnect(overrides?: Partial<MediaJoinOptions>)` 與 `LiveKitMediaAdapter.reconnect(overrides?)` 支援覆寫合併至 `lastJoinOptions`。
   - `useClassroomMedia.reconnect()` 先呼叫 `requestToken()` 換發新鮮 LiveKit JWT，更新 `ticketRef` 與 `ticketTurnTlsEnabled`，再帶入目前最新 `micEnabled`、`cameraEnabled`、`activeDevices`、`degradeMode`、`receiveVideo` 呼叫 `adapter.reconnect(...)`。
   - 補單元測試：adapter reconnect 覆寫合併；`media-room-panel.test.tsx` 驗證一鍵重連會再次呼叫 `getLiveKitToken`、新房間使用 fresh token，且保留最新麥克風／鏡頭開關與裝置切換（cam-2）。
3. **P1 預檢區切換麥克風即時重接音量計**
   - `PreJoinLobby` 新增 `streamVersion` state，切換麥克風更新 `streamRef.current` 後遞增，並加入 `startNetworkPreflight` effect 依賴；補 RTL 測試以假 `AudioContext` 驗證切換麥克風會重新建立音量計。
4. **P1 預檢提示文案白話化**
   - `evaluateRelay` 文案改為「校園網路穿透已就緒」／「目前為標準連線（部分受限校網可能需網管協助）」；同步更新 `network-preflight.test.ts` 與 `media-room-panel.test.tsx` 斷言。

### 第二輪驗證結果
- `pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm check:env-contract`、`pnpm test:env-contract`、`pnpm typecheck`、`pnpm lint`：通過。
- `pnpm test --force`：contracts 68、db 21、api 170、realtime 36（2 skip）、worker 60、web 303（40 檔，新增 adapter 1＋panel 2）、whiteboard-sync 8、ui 3、offline-sync 6，全通過。
- `pnpm --filter @comclass/web build`：成功（vite build 完成）。
- `bash scripts/verify-network-resilience.sh --mode local`：adapter 8＋preflight 4 tests（12 passed）、`check:env-contract` 通過；腳本已支援 `--mode <mode>` 與舊位置參數。
- 全量 Playwright E2E：**25 passed（3.3m）**（既有 24 項＋Wave 2 斷網 E2E 全過）；E2E 重拍截圖已以 `git restore docs/design` 還原。

## PR 與後續
- 已完成 DCO commit（`383f546`、`adac4c5`）並推送分支 `feat/wave2-network-resilience`，開立 PR #139（https://github.com/kaecer68/comclass/pull/139）。
- 第二輪 t1 收口修正已提交並推送 PR #139，等待 GitHub CI 3/3 綠再回報 t1；依指示**先不合併、不部署 Mac Mini**。
- Linux iptables／tc netem／4 教室 × 120 壓測屬 Linux 測試環境項目，本輪未實跑；不宣稱已驗。
