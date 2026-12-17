#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "${1:-}" == "--mode" ]]; then
  MODE="${2:-local}"
else
  MODE="${1:-local}"
fi
IFACE="${IFACE:-eth0}"
RELAY_START="${LIVEKIT_TURN_RELAY_START:-30000}"
RELAY_END="${LIVEKIT_TURN_RELAY_END:-30499}"
TEST_CMD="${TEST_CMD:-}"

usage() {
  cat <<'EOF'
用法：bash scripts/verify-network-resilience.sh [--mode] [mode]

模式：
  local          執行本機可跑的單元測試與 env contract 檢查，並印出 Linux/Docker 指引（預設）
  linux-relay    Linux root：用 iptables 封鎖 UDP（ICE 7882-8121、TURN 3478、relay 30000-30499）強制走 TURN/TLS Relay；可用 TEST_CMD 指定驗證命令
  linux-netem    Linux root：用 tc netem 加入 10% 遺失與 200ms 延遲（5-15%／150-300ms 範圍內），可用 TEST_CMD 指定驗證命令
  stress-guide   印出 4 教室 × 120 輕量 WS 學生壓測指引（不會自動執行）
  all-guide      印出所有 Linux/Docker 與壓測指引

Linux 模式需要 root 或 sudo，且只應在測試機執行；腳本會以 trap 還原規則。
EOF
}

run_local() {
  echo "== Wave 2 本地可執行驗證 =="
  cd "$ROOT_DIR"
  pnpm --filter @comclass/web exec vitest run \
    src/__tests__/livekit-media-adapter.test.tsx \
    src/__tests__/network-preflight.test.ts
  pnpm check:env-contract
  echo "本地可執行部分完成；Linux iptables／tc netem／4x120 實機壓測需在 Linux 測試環境執行，見下方指引。"
  print_linux_guidance
}

print_linux_guidance() {
  cat <<EOF
== Linux/Docker 網路韌性指引 ==

1) 封鎖 UDP 強制 Relay（在 Linux 測試機 root 執行）：
   bash scripts/verify-network-resilience.sh linux-relay
   等價規則（會自動以 trap 刪除）：
   iptables -I OUTPUT -p udp --dport 3478 -j REJECT
   iptables -I OUTPUT -p udp --dport 7882:8121 -j REJECT
   iptables -I OUTPUT -p udp --dport ${RELAY_START}:${RELAY_END} -j REJECT
   # 若受測端是 Docker 容器，將規則加在 DOCKER-USER 或容器所在 host 的 OUTPUT 鏈：
   # iptables -I DOCKER-USER -p udp --dport 3478 -j REJECT
   # 驗證時只允許 TCP/TLS 443（或 5349/TLS）通過，確認 LiveKit client 選用 relay/TCP。

2) tc netem 弱網（5-15% 遺失、150-300ms 延遲）：
   bash scripts/verify-network-resilience.sh linux-netem
   等價指令：
   tc qdisc add dev ${IFACE} root netem loss 10% delay 200ms 50ms
   # 可在另一視窗觀察斷線重連、音訊優先降級與 10 秒後自動恢復。

3) 4 教室 × 120 輕量 WS 學生壓測（Linux／有 k6 或 Node 的測試機）：
   bash scripts/verify-network-resilience.sh stress-guide
   概要：
   - 先啟動 4 個獨立課堂（session），每堂 120 個輕量 WS 學生連線；
   - 以 BASE_URL／WS_URL 指向受測 origin，並把 4 個 runner 平行執行：
     for i in 1 2 3 4; do
       BASE_URL=http://127.0.0.1:8080 WS_URL=ws://127.0.0.1:8080 CLIENTS=120 \\
         node tests/load/m1-room-120.js > /tmp/wave2-room-\$i.log 2>&1 &
     done; wait
   - 驗收重點：4 堂同時在線、狀態廣播 p95 < 300ms、0 個未預期斷線、重連後版本不倒退。
EOF
}

require_linux_root() {
  if [[ "$(uname -s)" != "Linux" ]]; then
    echo "SKIP: 此模式只能在 Linux 測試機執行（目前是 $(uname -s)）；本機可執行部分請用 --local。" >&2
    exit 2
  fi
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    if command -v sudo >/dev/null 2>&1; then
      exec sudo -E bash "$0" "$@"
    fi
    echo "SKIP: 需要 root 或 sudo 才能設定 iptables／tc。" >&2
    exit 2
  fi
}

cleanup_rules=()
cleanup() {
  for rule in "${cleanup_rules[@]:-}"; do
    [[ -n "$rule" ]] || continue
    eval "$rule" >/dev/null 2>&1 || true
  done
}
trap cleanup EXIT

run_linux_relay() {
  require_linux_root "$@"
  command -v iptables >/dev/null 2>&1 || { echo "找不到 iptables" >&2; exit 2; }
  local rules=(
    "iptables -I OUTPUT -p udp --dport 3478 -j REJECT"
    "iptables -I OUTPUT -p udp --dport 7882:8121 -j REJECT"
    "iptables -I OUTPUT -p udp --dport ${RELAY_START}:${RELAY_END} -j REJECT"
  )
  for rule in "${rules[@]}"; do
    eval "$rule"
    cleanup_rules+=("${rule/-I/-D}")
  done
  echo "已封鎖 UDP（ICE/TURN/relay），只留 TCP/TLS；開始驗證 TURN Relay。"
  if [[ -n "$TEST_CMD" ]]; then
    eval "$TEST_CMD"
  else
    echo "未設定 TEST_CMD；請在另一個視窗確認 client 連線使用 relay/TCP，或設定 TEST_CMD 執行自動驗證。"
  fi
}

run_linux_netem() {
  require_linux_root "$@"
  command -v tc >/dev/null 2>&1 || { echo "找不到 tc（iproute2）" >&2; exit 2; }
  tc qdisc add dev "$IFACE" root netem loss 10% delay 200ms 50ms
  cleanup_rules+=("tc qdisc del dev ${IFACE} root")
  echo "已在 ${IFACE} 套用 netem：loss 10%、delay 200ms（抖動 50ms）。"
  if [[ -n "$TEST_CMD" ]]; then
    eval "$TEST_CMD"
  else
    echo "未設定 TEST_CMD；請觀察斷線重連、語音優先降級與 10 秒穩定後自動恢復。"
  fi
}

run_stress_guide() {
  cat <<'EOF'
== 4 教室 × 120 輕量 WS 學生壓測指引 ==
1. 準備 4 個測試課堂（4 個 sessionId／joinCode），每堂建立 120 個輕量 WS 學生連線。
2. 指向受測 origin（避開 Cloudflare 邊緣延遲，量測 origin）：
   export BASE_URL=http://127.0.0.1:8080
   export WS_URL=ws://127.0.0.1:8080
3. 平行跑 4 個 runner（每個 runner 對應一堂 120 人）：
   for i in 1 2 3 4; do
     BASE_URL="$BASE_URL" WS_URL="$WS_URL" CLIENTS=120 \
       node tests/load/m1-room-120.js > "/tmp/wave2-room-$i.log" 2>&1 &
   done
   wait
4. 驗收：
   - 4 個 runner 都完成且 0 個未預期斷線；
   - 每堂狀態廣播 p95 < 300ms；
   - 重連後 state version 不倒退、教材與作答不遺失。
注意：此指引不自動執行；需在 Linux／有 Node 與 k6 的測試機上安排獨立時段。
EOF
}

case "$MODE" in
  local|--local) run_local ;;
  linux-relay|--linux-relay) run_linux_relay "$@" ;;
  linux-netem|--linux-netem) run_linux_netem "$@" ;;
  stress-guide|--stress-guide) run_stress_guide ;;
  all-guide|--all-guide) print_linux_guidance; run_stress_guide ;;
  -h|--help|help) usage ;;
  *) usage; exit 2 ;;
esac
