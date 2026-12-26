#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HELPERS="${REPO_ROOT}/scripts/ios-renew-helpers.py"

PROJECT_PATH="${IOS_PROJECT_PATH:-${REPO_ROOT}/ios/LeaderApp/LeaderApp.xcodeproj}"
SCHEME="${IOS_SCHEME:-LeaderApp}"
WATCH_SCHEME="${IOS_WATCH_SCHEME:-LeaderWatchApp}"
CONFIGURATION="${IOS_BUILD_CONFIGURATION:-Debug}"
APP_BUNDLE_ID="${IOS_APP_BUNDLE_ID:-com.nobuo.church-elementary-leader-app}"
DEVICE_ID_OVERRIDE="${IOS_DEVICE_ID:-}"
WATCH_DEVICE_ID_OVERRIDE="${IOS_WATCH_DEVICE_ID:-}"
INSTALL_WATCH="${IOS_INSTALL_WATCH:-auto}"
LOG_DIR="${IOS_RENEW_LOG_DIR:-${HOME}/Library/Logs/leader-app}"
LOG_FILE="${LOG_DIR}/ios-renew.log"
BUILD_LOG_FILE="${LOG_DIR}/ios-renew-last-build.log"
WATCH_BUILD_LOG_FILE="${LOG_DIR}/ios-renew-last-watch-build.log"
LAST_STATUS_FILE="${LOG_DIR}/ios-renew-last-status.txt"
DERIVED_DATA_PATH="${IOS_DERIVED_DATA_PATH:-${HOME}/Library/Caches/leader-app/ios-renew-DerivedData}"
INSTALL_RETRIES="${IOS_INSTALL_RETRIES:-3}"
INSTALL_RETRY_DELAY="${IOS_INSTALL_RETRY_DELAY:-15}"
PROFILE_REFRESH_THRESHOLD_DAYS="${IOS_PROFILE_REFRESH_THRESHOLD_DAYS:-5}"
FORCE_REFRESH_PROFILES="${IOS_FORCE_REFRESH_PROFILES:-0}"
NOTIFY_ON_SUCCESS="${IOS_NOTIFY_ON_SUCCESS:-0}"
DRY_RUN="${IOS_RENEW_DRY_RUN:-0}"
NOTIFY_CMD="${IOS_RENEW_NOTIFY_CMD:-}"
NOTIFY_GROUP="${IOS_RENEW_LABEL:-local.mach-leader.ios-renew}"

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN="1"
      ;;
    --force-refresh-profiles)
      FORCE_REFRESH_PROFILES="1"
      ;;
    --help|-h)
      cat <<'EOF'
Usage: scripts/ios-renew.sh [--dry-run] [--force-refresh-profiles]

無料 Apple ID 署名（7日期限）の iPhone / Apple Watch アプリを
xcodebuild で再ビルド＆再署名し、devicectl で iPhone および Apple Watch へ無人インストールします。

主な環境変数:
  IOS_DEVICE_ID                      対象iPhoneのUDID/名前（未指定時はペアリング済みiPhoneを自動選択）
  IOS_WATCH_DEVICE_ID                対象Apple WatchのUDID/名前（未指定時はペアリング済みWatchを自動選択）
  IOS_INSTALL_WATCH                  auto (既定: Watch検出時に直接インストール) / required / 0 (スキップ)
  IOS_BUILD_CONFIGURATION            Debug (既定) または Release
  IOS_RENEW_LOG_DIR                  ログ出力先（既定: ~/Library/Logs/leader-app）
  IOS_PROFILE_REFRESH_THRESHOLD_DAYS 残り有効期限がこの日数未満のプロファイルを更新（既定: 5）
  IOS_FORCE_REFRESH_PROFILES         1 を指定すると毎回プロファイルを強制再取得
  IOS_INSTALL_RETRIES                インストール再試行回数（既定: 3）
  IOS_INSTALL_RETRY_DELAY            再試行間隔秒（既定: 15）
  IOS_NOTIFY_ON_SUCCESS              1 を指定すると成功時も通知
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

mkdir -p "$LOG_DIR"

# ログファイルが 5MB を超えたらローテート
if [ -f "$LOG_FILE" ]; then
  log_size="$(wc -c <"$LOG_FILE" | tr -d ' ')"
  if [ "$log_size" -gt 5242880 ]; then
    mv "$LOG_FILE" "${LOG_FILE}.1"
  fi
fi

PYTHON_BIN=""
if [ -x /usr/bin/python3 ]; then
  PYTHON_BIN="/usr/bin/python3"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="$(command -v python3)"
fi

timestamp() {
  date '+%Y-%m-%d %H:%M:%S'
}

log() {
  local line="[$(timestamp)] $*"
  printf '%s\n' "$line" | tee -a "$LOG_FILE"
}

log_error() {
  local line="[$(timestamp)] [ERROR] $*"
  printf '%s\n' "$line" | tee -a "$LOG_FILE" >&2
}

send_notification() {
  local title="$1"
  local subtitle="$2"
  local message="$3"
  local sound="${4:-}"

  if [ -n "$NOTIFY_CMD" ]; then
    "$NOTIFY_CMD" "$title" "$subtitle" "$message" "$sound" || true
    return 0
  fi

  if command -v terminal-notifier >/dev/null 2>&1; then
    local args=(
      -title "$title"
      -subtitle "$subtitle"
      -message "$message"
      -group "$NOTIFY_GROUP"
    )
    if [ -n "$sound" ]; then
      args+=(-sound "$sound")
    fi
    terminal-notifier "${args[@]}" >/dev/null 2>&1 || true
    return 0
  fi

  if command -v osascript >/dev/null 2>&1; then
    osascript - "$title" "$subtitle" "$message" "$sound" <<'APPLESCRIPT' >/dev/null 2>&1 || true
on run argv
  set nTitle to item 1 of argv
  set nSubtitle to item 2 of argv
  set nMessage to item 3 of argv
  set nSound to item 4 of argv
  if nSound is not "" then
    display notification nMessage with title nTitle subtitle nSubtitle sound name nSound
  else
    display notification nMessage with title nTitle subtitle nSubtitle
  end if
end run
APPLESCRIPT
  fi
}

write_status() {
  local status="$1"
  local device_desc="$2"
  local expires="$3"
  local reason="$4"
  local watch_desc="${5:-}"
  local watch_expires="${6:-}"

  cat >"$LAST_STATUS_FILE" <<EOF
status=${status}
timestamp=$(date '+%Y-%m-%dT%H:%M:%S%z')
device=${device_desc}
expires=${expires}
watch_device=${watch_desc}
watch_expires=${watch_expires}
reason=${reason}
log=${LOG_FILE}
EOF
}

LOCK_DIR="${LOG_DIR}/.ios-renew.lock"
LOCK_ACQUIRED=0
TMP_DIR=""
PROFILE_BACKUP_DIR=""
PROFILE_RESTORE_NEEDED=0

restore_profiles_if_needed() {
  if [ "$PROFILE_RESTORE_NEEDED" -eq 1 ] && [ -n "$PROFILE_BACKUP_DIR" ] && [ -d "$PROFILE_BACKUP_DIR" ]; then
    log "ビルド失敗のため退避したプロビジョニングプロファイルを復元します..."
    while IFS=$'\t' read -r backup_path orig_path; do
      if [ -f "$backup_path" ] && [ -n "$orig_path" ]; then
        mkdir -p "$(dirname "$orig_path")"
        mv "$backup_path" "$orig_path" || true
      fi
    done <"${PROFILE_BACKUP_DIR}/manifest.tsv"
    PROFILE_RESTORE_NEEDED=0
  fi
}

cleanup() {
  restore_profiles_if_needed
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
  if [ "$LOCK_ACQUIRED" -eq 1 ] && [ -d "$LOCK_DIR" ]; then
    rm -rf "$LOCK_DIR"
  fi
}
trap cleanup EXIT

fail() {
  local stage="$1"
  local reason="$2"
  local device_desc="${3:-unknown}"

  log_error "[${stage}] ${reason}"
  write_status "failed" "$device_desc" "" "[${stage}] ${reason}"
  send_notification \
    "LeaderApp iOS自動更新に失敗" \
    "$stage" \
    "${reason}（ログ: ${LOG_FILE}）" \
    "Basso"
  exit 1
}

acquire_lock() {
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" >"${LOCK_DIR}/pid"
    LOCK_ACQUIRED=1
    return 0
  fi

  if [ -f "${LOCK_DIR}/pid" ]; then
    local existing_pid
    existing_pid="$(cat "${LOCK_DIR}/pid" 2>/dev/null || true)"
    if [ -n "$existing_pid" ] && ! kill -0 "$existing_pid" 2>/dev/null; then
      rm -rf "$LOCK_DIR"
      if mkdir "$LOCK_DIR" 2>/dev/null; then
        printf '%s\n' "$$" >"${LOCK_DIR}/pid"
        LOCK_ACQUIRED=1
        return 0
      fi
    fi
  fi

  fail "ロック取得" "別の iOS 自動更新プロセスが実行中です (${LOCK_DIR})"
}

acquire_lock
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/ios-renew.XXXXXX")"

log "=== LeaderApp iOS/Watch 自動更新を開始 (config=${CONFIGURATION}, dry_run=${DRY_RUN}) ==="

if [ -z "$PYTHON_BIN" ]; then
  fail "事前確認" "python3 が見つかりません"
fi

if [ ! -f "$HELPERS" ]; then
  fail "事前確認" "ヘルパースクリプトが見つかりません: ${HELPERS}"
fi

if [ ! -d "$PROJECT_PATH" ]; then
  fail "事前確認" "Xcode プロジェクトが見つかりません: ${PROJECT_PATH}"
fi

if ! command -v xcodebuild >/dev/null 2>&1; then
  fail "事前確認" "xcodebuild が見つかりません（Xcode をインストールしてください）"
fi

if ! command -v xcrun >/dev/null 2>&1; then
  fail "事前確認" "xcrun が見つかりません"
fi

# 1. 対象 iPhone を devicectl から解決
DEVICE_JSON="${TMP_DIR}/devices.json"
if ! xcrun devicectl list devices --json-output "$DEVICE_JSON" >/dev/null 2>>"$LOG_FILE"; then
  fail "デバイス検出" "xcrun devicectl list devices に失敗しました"
fi

SELECTED_JSON=""
SELECT_ARGS=(--json "$DEVICE_JSON")
if [ -n "$DEVICE_ID_OVERRIDE" ]; then
  SELECT_ARGS+=(--device-id "$DEVICE_ID_OVERRIDE")
fi

if ! SELECTED_JSON="$("$PYTHON_BIN" "$HELPERS" select-device "${SELECT_ARGS[@]}" 2>"${TMP_DIR}/select.err")"; then
  select_err="$(cat "${TMP_DIR}/select.err" 2>/dev/null || echo '対象デバイスを特定できませんでした')"
  fail "デバイス検出" "${select_err}"
fi

DEVICE_UDID="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["udid"])' "$SELECTED_JSON")"
DEVICE_NAME="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["name"])' "$SELECTED_JSON")"
DEVICE_TRANSPORT="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["transportType"])' "$SELECTED_JSON")"
DEVICE_DESC="${DEVICE_NAME} (${DEVICE_UDID}, ${DEVICE_TRANSPORT})"
log "対象 iPhone を検出: ${DEVICE_DESC}"

# 1b. 対象 Apple Watch を devicectl から解決（Watch アプリは iPhone Watch.app 経由だと
#     無料 Apple ID 署名で「インストール」に戻ることがあるため、devicectl で直接インストールする）
WATCH_UDID=""
WATCH_NAME=""
WATCH_TRANSPORT=""
WATCH_DESC=""
if [ "$INSTALL_WATCH" != "0" ] && [ "$INSTALL_WATCH" != "skip" ]; then
  WATCH_SELECT_ARGS=(--json "$DEVICE_JSON" --platform watchos)
  if [ -n "$WATCH_DEVICE_ID_OVERRIDE" ]; then
    WATCH_SELECT_ARGS+=(--device-id "$WATCH_DEVICE_ID_OVERRIDE")
  fi
  if WATCH_SELECTED_JSON="$("$PYTHON_BIN" "$HELPERS" select-device "${WATCH_SELECT_ARGS[@]}" 2>"${TMP_DIR}/watch-select.err")"; then
    WATCH_UDID="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["udid"])' "$WATCH_SELECTED_JSON")"
    WATCH_NAME="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["name"])' "$WATCH_SELECTED_JSON")"
    WATCH_TRANSPORT="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1])["transportType"])' "$WATCH_SELECTED_JSON")"
    WATCH_DESC="${WATCH_NAME} (${WATCH_UDID}, ${WATCH_TRANSPORT})"
    log "対象 Apple Watch を検出: ${WATCH_DESC}"
  else
    watch_select_err="$(cat "${TMP_DIR}/watch-select.err" 2>/dev/null || echo '対象 Apple Watch を特定できませんでした')"
    if [ "$INSTALL_WATCH" = "required" ] || [ -n "$WATCH_DEVICE_ID_OVERRIDE" ]; then
      fail "Watchデバイス検出" "${watch_select_err}" "$DEVICE_DESC"
    else
      log "ペアリング済み Apple Watch が見つからないため、Watch への直接インストールはスキップします (${watch_select_err})"
    fi
  fi
fi

# 2. 期限が近い既存キャッシュプロファイルを退避（xcodebuild に新規7日プロファイルを取得させる）
PROFILE_DIRS=(
  "${HOME}/Library/Developer/Xcode/UserData/Provisioning Profiles"
  "${HOME}/Library/MobileDevice/Provisioning Profiles"
)

FIND_ARGS=(
  --bundle-prefix "$APP_BUNDLE_ID"
  --threshold-days "$PROFILE_REFRESH_THRESHOLD_DAYS"
)
if [ "$FORCE_REFRESH_PROFILES" = "1" ]; then
  FIND_ARGS+=(--force)
fi
for d in "${PROFILE_DIRS[@]}"; do
  FIND_ARGS+=(--profile-dir "$d")
done

EXPIRING_PROFILES="$("$PYTHON_BIN" "$HELPERS" find-expiring-profiles "${FIND_ARGS[@]}")"

if [ -n "$EXPIRING_PROFILES" ]; then
  if [ "$DRY_RUN" = "1" ]; then
    log "[dry-run] 更新対象プロファイル:"
    while IFS= read -r p; do
      [ -n "$p" ] && log "  - ${p}"
    done <<<"$EXPIRING_PROFILES"
  else
    PROFILE_BACKUP_DIR="${TMP_DIR}/profile-backup"
    mkdir -p "$PROFILE_BACKUP_DIR"
    : >"${PROFILE_BACKUP_DIR}/manifest.tsv"
    idx=0
    while IFS= read -r p; do
      [ -z "$p" ] && continue
      idx=$((idx + 1))
      backup_path="${PROFILE_BACKUP_DIR}/${idx}_$(basename "$p")"
      mv "$p" "$backup_path"
      printf '%s\t%s\n' "$backup_path" "$p" >>"${PROFILE_BACKUP_DIR}/manifest.tsv"
      log "期限更新のため既存プロファイルを一時退避: $(basename "$p")"
    done <<<"$EXPIRING_PROFILES"
    PROFILE_RESTORE_NEEDED=1
  fi
else
  log "既存プロファイルは十分な有効期限が残っています（閾値: ${PROFILE_REFRESH_THRESHOLD_DAYS}日）"
fi

if [ "$DRY_RUN" = "1" ]; then
  log "[dry-run] xcodebuild -project \"${PROJECT_PATH}\" -scheme \"${SCHEME}\" -configuration \"${CONFIGURATION}\" -destination \"id=${DEVICE_UDID}\" -derivedDataPath \"${DERIVED_DATA_PATH}\" -allowProvisioningUpdates -allowProvisioningDeviceRegistration build"
  log "[dry-run] xcrun devicectl device install app --device \"${DEVICE_UDID}\" \"${DERIVED_DATA_PATH}/Build/Products/${CONFIGURATION}-iphoneos/${SCHEME}.app\""
  if [ -n "$WATCH_UDID" ]; then
    log "[dry-run] xcrun devicectl device install app --device \"${WATCH_UDID}\" \"${DERIVED_DATA_PATH}/Build/Products/${CONFIGURATION}-iphoneos/${SCHEME}.app/Watch/${WATCH_SCHEME}.app\""
  fi
  log "=== dry-run 完了 ==="
  exit 0
fi

# 3. xcodebuild でビルド＆自動署名更新
log "xcodebuild を開始します..."
mkdir -p "$(dirname "$DERIVED_DATA_PATH")"
if ! xcodebuild \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration "$CONFIGURATION" \
  -destination "id=${DEVICE_UDID}" \
  -derivedDataPath "$DERIVED_DATA_PATH" \
  -allowProvisioningUpdates \
  -allowProvisioningDeviceRegistration \
  build >"$BUILD_LOG_FILE" 2>&1; then
  log_error "xcodebuild の末尾ログ (${BUILD_LOG_FILE}):"
  tail -n 40 "$BUILD_LOG_FILE" | tee -a "$LOG_FILE" >&2 || true
  fail "xcodebuild" "ビルドまたは署名更新に失敗しました（詳細: ${BUILD_LOG_FILE}）" "$DEVICE_DESC"
fi

# ビルド成功したので退避プロファイルの復元は不要
PROFILE_RESTORE_NEEDED=0

APP_PATH="${DERIVED_DATA_PATH}/Build/Products/${CONFIGURATION}-iphoneos/${SCHEME}.app"
if [ ! -d "$APP_PATH" ]; then
  fail "ビルド成果物確認" "ビルド済み .app が見つかりません: ${APP_PATH}" "$DEVICE_DESC"
fi

APP_EXPIRES=""
if [ -f "${APP_PATH}/embedded.mobileprovision" ]; then
  APP_EXPIRES="$("$PYTHON_BIN" "$HELPERS" inspect-profile "${APP_PATH}/embedded.mobileprovision" 2>/dev/null | "$PYTHON_BIN" -c 'import json,sys; print(json.load(sys.stdin).get("expirationDate",""))' 2>/dev/null || true)"
  log "iPhone アプリ署名有効期限: ${APP_EXPIRES:-unknown}"
fi

WATCH_APP_PATH="${APP_PATH}/Watch/${WATCH_SCHEME}.app"
WATCH_EXPIRES=""
if [ -d "$WATCH_APP_PATH" ]; then
  if [ -f "${WATCH_APP_PATH}/embedded.mobileprovision" ]; then
    WATCH_PROFILE_JSON="$("$PYTHON_BIN" "$HELPERS" inspect-profile "${WATCH_APP_PATH}/embedded.mobileprovision" 2>/dev/null || true)"
    WATCH_EXPIRES="$("$PYTHON_BIN" -c 'import json,sys; print(json.loads(sys.argv[1]).get("expirationDate",""))' "$WATCH_PROFILE_JSON" 2>/dev/null || true)"
  fi
  log "Watch アプリ同梱確認済み (署名有効期限: ${WATCH_EXPIRES:-unknown})"
else
  log "警告: Watch アプリが同梱されていません (${WATCH_APP_PATH})"
fi

# 3b. Watch 向けプロファイルに対象 Watch の UDID が入っているか確認し、不足時は Watch スキームを再ビルド
if [ -n "$WATCH_UDID" ]; then
  watch_udid_provisioned=0
  if [ -f "${WATCH_APP_PATH}/embedded.mobileprovision" ]; then
    if "$PYTHON_BIN" "$HELPERS" inspect-profile "${WATCH_APP_PATH}/embedded.mobileprovision" 2>/dev/null \
      | "$PYTHON_BIN" -c 'import json,sys; devs=json.load(sys.stdin).get("provisionedDevices",[]); sys.exit(0 if sys.argv[1] in devs else 1)' "$WATCH_UDID"; then
      watch_udid_provisioned=1
    fi
  fi

  if [ "$watch_udid_provisioned" -ne 1 ]; then
    log "Watch プロファイルに対象 Watch UDID (${WATCH_UDID}) が含まれないため、${WATCH_SCHEME} を Watch 実機向けに再ビルドします..."
    if ! xcodebuild \
      -project "$PROJECT_PATH" \
      -scheme "$WATCH_SCHEME" \
      -configuration "$CONFIGURATION" \
      -destination "id=${WATCH_UDID}" \
      -derivedDataPath "$DERIVED_DATA_PATH" \
      -allowProvisioningUpdates \
      -allowProvisioningDeviceRegistration \
      build >"$WATCH_BUILD_LOG_FILE" 2>&1; then
      log_error "Watch xcodebuild の末尾ログ (${WATCH_BUILD_LOG_FILE}):"
      tail -n 40 "$WATCH_BUILD_LOG_FILE" | tee -a "$LOG_FILE" >&2 || true
      fail "Watch xcodebuild" "Watch アプリのビルドまたは署名更新に失敗しました（詳細: ${WATCH_BUILD_LOG_FILE}）" "$DEVICE_DESC"
    fi
    WATCH_APP_PATH="${DERIVED_DATA_PATH}/Build/Products/${CONFIGURATION}-watchos/${WATCH_SCHEME}.app"
    if [ ! -d "$WATCH_APP_PATH" ]; then
      fail "Watchビルド成果物確認" "Watch ビルド済み .app が見つかりません: ${WATCH_APP_PATH}" "$DEVICE_DESC"
    fi
    if [ -f "${WATCH_APP_PATH}/embedded.mobileprovision" ]; then
      WATCH_EXPIRES="$("$PYTHON_BIN" "$HELPERS" inspect-profile "${WATCH_APP_PATH}/embedded.mobileprovision" 2>/dev/null | "$PYTHON_BIN" -c 'import json,sys; print(json.load(sys.stdin).get("expirationDate",""))' 2>/dev/null || true)"
      log "Watch 再ビルド完了 (署名有効期限: ${WATCH_EXPIRES:-unknown})"
    fi
  fi
fi

install_with_retries() {
  local target_label="$1"
  local target_udid="$2"
  local bundle_path="$3"
  local stage_name="$4"
  local err_hint="$5"

  local attempt=1
  local ok=0
  local last_err=""
  while [ "$attempt" -le "$INSTALL_RETRIES" ]; do
    log "${target_label} へインストール中 (${attempt}/${INSTALL_RETRIES})..."
    if xcrun devicectl device install app --device "$target_udid" "$bundle_path" >"${TMP_DIR}/install.out" 2>&1; then
      cat "${TMP_DIR}/install.out" | tee -a "$LOG_FILE"
      ok=1
      break
    fi
    last_err="$(tail -n 20 "${TMP_DIR}/install.out" 2>/dev/null || true)"
    log_error "${target_label} インストール試行 ${attempt}/${INSTALL_RETRIES} に失敗:"
    printf '%s\n' "$last_err" | tee -a "$LOG_FILE" >&2
    if [ "$attempt" -lt "$INSTALL_RETRIES" ]; then
      log "${INSTALL_RETRY_DELAY}秒後に再試行します..."
      sleep "$INSTALL_RETRY_DELAY"
    fi
    attempt=$((attempt + 1))
  done

  if [ "$ok" -ne 1 ]; then
    fail "$stage_name" "$err_hint" "$DEVICE_DESC"
  fi
}

# 4. iPhone へインストール
install_with_retries \
  "iPhone" \
  "$DEVICE_UDID" \
  "$APP_PATH" \
  "iPhoneインストール" \
  "iPhone へのインストールに失敗しました（同一Wi-Fi接続・ロック解除状態を確認してください）"

# 5. Apple Watch へ直接インストール（無料 Apple ID 署名では iPhone Watch.app 経由の同期が戻ることがあるため）
if [ -n "$WATCH_UDID" ]; then
  if [ ! -d "$WATCH_APP_PATH" ]; then
    fail "Watchインストール" "Watch アプリ成果物が見つかりません: ${WATCH_APP_PATH}" "$DEVICE_DESC"
  fi
  install_with_retries \
    "Apple Watch" \
    "$WATCH_UDID" \
    "$WATCH_APP_PATH" \
    "Watchインストール" \
    "Apple Watch への直接インストールに失敗しました（Watch が同一Wi-Fi接続・充電中またはロック解除状態か確認してください）"
fi

write_status "success" "$DEVICE_DESC" "$APP_EXPIRES" "ok" "$WATCH_DESC" "$WATCH_EXPIRES"
log "=== LeaderApp iOS/Watch 自動更新が完了しました (iPhone期限: ${APP_EXPIRES:-unknown}, Watch期限: ${WATCH_EXPIRES:-unknown}) ==="

if [ "$NOTIFY_ON_SUCCESS" = "1" ]; then
  send_notification \
    "LeaderApp iOS/Watch自動更新が完了" \
    "$DEVICE_NAME" \
    "iPhone期限: ${APP_EXPIRES:-更新済み} / Watch期限: ${WATCH_EXPIRES:-更新済み}" \
    ""
fi
