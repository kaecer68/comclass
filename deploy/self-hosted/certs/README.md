# TURN over TLS 憑證目錄

此目錄會掛載到 LiveKit 容器的 `/etc/livekit/certs`（唯讀）。
啟用直接由 LiveKit 終止 TLS（`LIVEKIT_TURN_EXTERNAL_TLS=false`）時，將憑證放為：

- `turn.crt`：`LIVEKIT_TURN_CERT_FILE=/etc/livekit/certs/turn.crt`
- `turn.key`：`LIVEKIT_TURN_KEY_FILE=/etc/livekit/certs/turn.key`

不要把私鑰提交到版本控制；此目錄只保留說明檔。若由反向代理終止 TLS，
設 `LIVEKIT_TURN_EXTERNAL_TLS=true`，由代理提供憑證即可。
