#!/usr/bin/env bash
set -euo pipefail

LABEL="${LEADER_APP_LABEL:-local.mach-leader}"
PORT="${PORT:-3456}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_SUPPORT_DIR="$HOME/Library/Application Support/leader-app"
INSTALL_DIR="$APP_SUPPORT_DIR/app"
LOG_DIR="$HOME/Library/Logs/leader-app"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
UID_NUM="$(id -u)"
DOMAIN="gui/${UID_NUM}"
SERVICE_TARGET="${DOMAIN}/${LABEL}"

find_bun() {
  if command -v bun >/dev/null 2>&1; then
    command -v bun
  elif [ -x "$HOME/.bun/bin/bun" ]; then
    echo "$HOME/.bun/bin/bun"
  else
    echo "Error: bun が見つかりません。Bun をインストールしてから再実行してください。" >&2
    exit 1
  fi
}

cmd_install() {
  local bun_bin
  bun_bin="$(find_bun)"

  mkdir -p "$INSTALL_DIR" "$LOG_DIR" "$(dirname "$PLIST_PATH")"

  local tmp_bin
  tmp_bin="$(mktemp "${INSTALL_DIR}/leader-app.tmp.XXXXXX")"
  trap 'rm -f "$tmp_bin"' EXIT

  echo "[service] フロントエンドをビルド中..."
  (cd "$REPO_ROOT" && pnpm run build:web)

  echo "[service] Bun バイナリをビルド中..."
  (cd "$REPO_ROOT" && "$bun_bin" build --compile ./src/main-bun.ts --outfile "$tmp_bin")
  chmod +x "$tmp_bin"

  # 既存サービスが動いていれば停止
  if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[service] 既存の常駐サービスを停止中..."
    launchctl bootout "$SERVICE_TARGET" 2>/dev/null || true
    sleep 1
  fi

  # バイナリと public/ を配置
  mv "$tmp_bin" "${INSTALL_DIR}/leader-app"
  trap - EXIT
  rm -rf "${INSTALL_DIR}/public"
  cp -R "${REPO_ROOT}/dist/public" "${INSTALL_DIR}/public"

  # LaunchAgent plist を生成
  cat >"$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${INSTALL_DIR}/leader-app</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${INSTALL_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PORT</key>
    <string>${PORT}</string>
    <key>HOME</key>
    <string>${HOME}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/stderr.log</string>
</dict>
</plist>
EOF

  echo "[service] LaunchAgent を登録して起動中..."
  launchctl bootstrap "$DOMAIN" "$PLIST_PATH"
  launchctl kickstart -k "$SERVICE_TARGET"

  # 起動確認
  local ok=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS "http://127.0.0.1:${PORT}/" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 0.5
  done

  if [ "$ok" -eq 1 ]; then
    echo "[service] 起動完了: http://localhost:${PORT}"
    echo "[service] plist: ${PLIST_PATH}"
    echo "[service] logs:  ${LOG_DIR}/stdout.log"
  else
    echo "[service] 警告: 起動確認がタイムアウトしました。ログを確認してください:" >&2
    echo "  tail -n 50 \"${LOG_DIR}/stderr.log\" \"${LOG_DIR}/stdout.log\"" >&2
    exit 1
  fi
}

cmd_uninstall() {
  if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[service] サービスを停止・解除中..."
    launchctl bootout "$SERVICE_TARGET" 2>/dev/null || true
  fi
  if [ -f "$PLIST_PATH" ]; then
    rm -f "$PLIST_PATH"
    echo "[service] plist を削除しました: ${PLIST_PATH}"
  else
    echo "[service] plist は既に存在しません。"
  fi
  echo "[service] ※ DB やログは保持されています（${APP_SUPPORT_DIR}）"
}

cmd_restart() {
  if ! launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[service] サービスが登録されていません。先に service:install を実行してください。" >&2
    exit 1
  fi
  launchctl kickstart -k "$SERVICE_TARGET"
  echo "[service] 再起動しました。"
}

cmd_status() {
  if ! launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[service] 停止中（未登録）"
    exit 1
  fi
  local pid state port_in_plist
  pid="$(launchctl print "$SERVICE_TARGET" | awk '/^\tpid = / {print $3; exit}')"
  state="$(launchctl print "$SERVICE_TARGET" | awk '/^\tstate = / {print $3; exit}')"
  port_in_plist="$(/usr/libexec/PlistBuddy -c "Print :EnvironmentVariables:PORT" "$PLIST_PATH" 2>/dev/null || echo "$PORT")"
  echo "Label:  ${LABEL}"
  echo "State:  ${state:-unknown}"
  echo "PID:    ${pid:-none}"
  echo "URL:    http://localhost:${port_in_plist}"
  echo "Plist:  ${PLIST_PATH}"
  echo "Logs:   ${LOG_DIR}/stdout.log"
}

cmd_logs() {
  mkdir -p "$LOG_DIR"
  touch "$LOG_DIR/stdout.log" "$LOG_DIR/stderr.log"
  tail -n 50 -f "$LOG_DIR/stdout.log" "$LOG_DIR/stderr.log"
}

case "${1:-}" in
  install)   cmd_install ;;
  uninstall) cmd_uninstall ;;
  restart)   cmd_restart ;;
  status)    cmd_status ;;
  logs)      cmd_logs ;;
  *)
    echo "Usage: $0 {install|uninstall|restart|status|logs}" >&2
    exit 1
    ;;
esac
