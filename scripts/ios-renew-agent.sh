#!/usr/bin/env bash
set -euo pipefail

LABEL="${IOS_RENEW_LABEL:-local.mach-leader.ios-renew}"
WEEKDAY="${IOS_RENEW_WEEKDAY:-6}"
HOUR="${IOS_RENEW_HOUR:-10}"
MINUTE="${IOS_RENEW_MINUTE:-0}"
DEVICE_ID="${IOS_DEVICE_ID:-}"
WATCH_DEVICE_ID="${IOS_WATCH_DEVICE_ID:-}"
BUILD_CONFIGURATION="${IOS_BUILD_CONFIGURATION:-Debug}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE_PATH="${REPO_ROOT}/scripts/launchd/local.mach-leader.ios-renew.plist.template"
HELPERS="${REPO_ROOT}/scripts/ios-renew-helpers.py"
LOG_DIR="${IOS_RENEW_LOG_DIR:-${HOME}/Library/Logs/leader-app}"
PLIST_PATH="${IOS_RENEW_PLIST_PATH:-${HOME}/Library/LaunchAgents/${LABEL}.plist}"
LAST_STATUS_FILE="${LOG_DIR}/ios-renew-last-status.txt"
UID_NUM="$(id -u)"
DOMAIN="gui/${UID_NUM}"
SERVICE_TARGET="${DOMAIN}/${LABEL}"

PYTHON_BIN=""
if [ -x /usr/bin/python3 ]; then
  PYTHON_BIN="/usr/bin/python3"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="$(command -v python3)"
else
  echo "Error: python3 が見つかりません。" >&2
  exit 1
fi

weekday_name() {
  case "$1" in
    0) echo "日曜" ;;
    1) echo "月曜" ;;
    2) echo "火曜" ;;
    3) echo "水曜" ;;
    4) echo "木曜" ;;
    5) echo "金曜" ;;
    6) echo "土曜" ;;
    *) echo "曜日($1)" ;;
  esac
}

cmd_install() {
  mkdir -p "$LOG_DIR" "$(dirname "$PLIST_PATH")"

  "$PYTHON_BIN" "$HELPERS" render-plist \
    --template "$TEMPLATE_PATH" \
    --output "$PLIST_PATH" \
    --label "$LABEL" \
    --repo-root "$REPO_ROOT" \
    --home "$HOME" \
    --device-id "$DEVICE_ID" \
    --watch-device-id "$WATCH_DEVICE_ID" \
    --build-configuration "$BUILD_CONFIGURATION" \
    --log-dir "$LOG_DIR" \
    --weekday "$WEEKDAY" \
    --hour "$HOUR" \
    --minute "$MINUTE"

  if command -v plutil >/dev/null 2>&1; then
    plutil -lint "$PLIST_PATH" >/dev/null
  fi

  if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[ios-renew-agent] 既存の LaunchAgent を再登録します..."
    launchctl bootout "$SERVICE_TARGET" 2>/dev/null || true
    sleep 1
  fi

  launchctl bootstrap "$DOMAIN" "$PLIST_PATH"
  printf '[ios-renew-agent] 登録完了: 毎週%s %02d:%02d に自動実行されます\n' \
    "$(weekday_name "$WEEKDAY")" "$HOUR" "$MINUTE"
  echo "[ios-renew-agent] plist: ${PLIST_PATH}"
  echo "[ios-renew-agent] logs:  ${LOG_DIR}/ios-renew.log"
  echo "[ios-renew-agent] 今すぐ試す場合: pnpm run ios:renew"
}

cmd_uninstall() {
  if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[ios-renew-agent] LaunchAgent を停止・解除中..."
    launchctl bootout "$SERVICE_TARGET" 2>/dev/null || true
  fi
  if [ -f "$PLIST_PATH" ]; then
    rm -f "$PLIST_PATH"
    echo "[ios-renew-agent] plist を削除しました: ${PLIST_PATH}"
  else
    echo "[ios-renew-agent] plist は既に存在しません。"
  fi
  echo "[ios-renew-agent] ※ ログは保持されています（${LOG_DIR}）"
}

cmd_run() {
  if ! launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[ios-renew-agent] LaunchAgent が未登録のためスクリプトを直接実行します..."
    exec bash "${REPO_ROOT}/scripts/ios-renew.sh" "$@"
  fi
  launchctl kickstart "$SERVICE_TARGET"
  echo "[ios-renew-agent] LaunchAgent を即時起動しました。ログ確認: pnpm run ios:renew:logs"
}

cmd_status() {
  if ! launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
    echo "[ios-renew-agent] 未登録（停止中）"
    if [ -f "$LAST_STATUS_FILE" ]; then
      echo "--- 最終実行結果 ---"
      cat "$LAST_STATUS_FILE"
    fi
    exit 1
  fi

  local state last_exit wd hr mn
  state="$(launchctl print "$SERVICE_TARGET" | sed -n 's/^\tstate = //p' | head -n 1)"
  last_exit="$(launchctl print "$SERVICE_TARGET" | sed -n 's/^\tlast exit code = //p' | head -n 1)"
  wd="$(/usr/libexec/PlistBuddy -c 'Print :StartCalendarInterval:Weekday' "$PLIST_PATH" 2>/dev/null || echo "$WEEKDAY")"
  hr="$(/usr/libexec/PlistBuddy -c 'Print :StartCalendarInterval:Hour' "$PLIST_PATH" 2>/dev/null || echo "$HOUR")"
  mn="$(/usr/libexec/PlistBuddy -c 'Print :StartCalendarInterval:Minute' "$PLIST_PATH" 2>/dev/null || echo "$MINUTE")"

  echo "Label:     ${LABEL}"
  echo "State:     ${state:-unknown}"
  echo "LastExit:  ${last_exit:-none}"
  printf 'Schedule:  毎週%s %02d:%02d\n' "$(weekday_name "$wd")" "$hr" "$mn"
  echo "Plist:     ${PLIST_PATH}"
  echo "Logs:      ${LOG_DIR}/ios-renew.log"

  if [ -f "$LAST_STATUS_FILE" ]; then
    echo "--- 最終実行結果 ---"
    cat "$LAST_STATUS_FILE"
  fi
}

cmd_logs() {
  mkdir -p "$LOG_DIR"
  touch "$LOG_DIR/ios-renew.log" "$LOG_DIR/ios-renew-launchd.stderr.log"
  tail -n 50 -f "$LOG_DIR/ios-renew.log" "$LOG_DIR/ios-renew-launchd.stderr.log"
}

case "${1:-}" in
  install)   cmd_install ;;
  uninstall) cmd_uninstall ;;
  run)       shift; cmd_run "$@" ;;
  status)    cmd_status ;;
  logs)      cmd_logs ;;
  *)
    echo "Usage: $0 {install|uninstall|run|status|logs}" >&2
    exit 1
    ;;
esac
