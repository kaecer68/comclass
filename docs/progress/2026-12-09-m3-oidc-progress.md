# ComClass M3 OIDC 第一切片進度

## 已完成

- `apps/api` 新增標準 Authorization Code + PKCE 流程：Google、Microsoft、generic、dex。
- state/nonce/code_verifier 放在 HMAC 簽章 JWT cookie（`HttpOnly; SameSite=Lax`，10 分鐘 TTL）；callback 驗 state、issuer、audience、exp、nonce、`email_verified`。
- provider 只由 env 啟用；未設定 client id/secret 的 provider 不在登入頁，start/callback 回 404。
- allowed email domain、default org slug、default role（student/teacher）由 env 控制；啟用 provider 時缺 allowed domain 或 default org 會 fail fast。
- `(oidc_provider, oidc_sub)` 查詢與 partial unique index（migration 0009）；同 org email 無既有綁定時可綁定，不同 provider/sub 回 409。register／login 與 OIDC 查詢皆 trim + lower-case，MixedCase 既有 email 可被 OIDC 綁定。
- Microsoft Entra ID 沒有 `email_verified` 時，僅在 issuer 合法、`tid` 非空且 email 來自 `email`／`preferred_username` 時視為已驗證；Google/generic 仍要求 `email_verified=true`。
- callback 以 302 導向 `/login#oidc_token=<app JWT>&returnTo=<safe path>`，不回 query；LoginPage 只接受站內相對 returnTo，讀取後立刻清 hash、存入既有 session token。
- OIDC start/callback 各加 30 次/分鐘 rate limit。
- 本機 dex config 與 compose `oidc` profile；`OIDC_*` 已同步 `.env.example`、compose、Helm values。
- ADR-013 與本文件。

## 驗證結果（2026-12-09）

- `pnpm install --frozen-lockfile`：PASS
- `pnpm check:licenses`：904 packages，0 違規
- `pnpm typecheck`：14 tasks successful
- `pnpm lint`：PASS
- `pnpm test --force`：13 tasks successful（API 25、web 12、contracts 12、realtime 18 passed／2 skipped、worker 11、db 7、whiteboard-sync 7、ui 3）
- `pnpm build`：9 tasks successful
- `pnpm test:zh-hant` / `pnpm check:zh-hant`：PASS
- `pnpm test:env-contract` / `pnpm check:env-contract`：PASS
- `pnpm exec playwright test tests/e2e`：3 passed（既有四終端 E2E；OIDC 由 API integration + LoginPage unit 覆蓋，尚未接真實 provider E2E）
- API OIDC tests 使用本地 mock discovery/token/JWKS；不依賴外網。

## 尚未涵蓋

- 尚未把 Google/Microsoft/generic 的實際 tenant 憑證接入正式環境；本切片只提供 env 邊界與 mock/dex 驗證。
- 多分頁同時 OIDC 登入會共用同一個 state cookie；目前為單一分頁流程。
