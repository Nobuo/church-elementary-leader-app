# LeaderApp (iOS / SwiftUI + MCP over Wi-Fi)

教会小学科リーダー担当決めアプリの SwiftUI iPhone クライアントです。
同一 Wi-Fi 上で起動している Mac サーバーの `/mcp` エンドポイント（Streamable HTTP + 共有 Bearer トークン認証）に接続し、データの取得・反映およびオフラインキャッシュ閲覧を行います。

## 構成

- `LeaderMCPCore/` — Swift Package（MCP JSON-RPC クライアント、DTO モデル、ローカルキャッシュ、Watch 同期モデル、ユニットテスト）
- `LeaderApp/` — SwiftUI iPhone アプリ（iOS 17+、割り当て／スケジュール／メンバー／設定の 4 タブ、Keychain トークン保存、WatchConnectivity 自動同期）
- `LeaderWatchApp/` — SwiftUI Apple Watch アプリ（watchOS 10+、今週の担当者・今後の予定のオフライン閲覧）
- `LeaderWatchWidgets/` — WidgetKit コンプリケーション／スマートスタック（長方形・インライン・円形・コーナー対応）

## 1. Mac サーバーを起動する

リポジトリルートでサーバーを起動します：

```bash
pnpm run dev
```

起動ログに以下が表示されます：

```text
MCP (Wi-Fi): http://192.168.x.x:3000/mcp
MCP Auth Token: <共有トークン>
```

> トークンは初回起動時に自動生成され、`~/Library/Application Support/leader-app/mcp-token` に保存されます。任意のトークンを使いたい場合は環境変数 `MCP_AUTH_TOKEN=... pnpm run dev` で指定できます。

## 2. Xcode で iPhone アプリをビルド・実行する

### 前提
- App Store から **Xcode** をインストール（初回インストール後は `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` を実行）

### 方法 A: XcodeGen でプロジェクトを自動生成（おすすめ）

```bash
brew install xcodegen
cd ios/LeaderApp
xcodegen generate
open LeaderApp.xcodeproj
```

### 方法 B: Xcode から手動で作成
1. Xcode で **iOS App (SwiftUI)** を新規作成（iOS 17.0+）
2. `ios/LeaderMCPCore` をローカル Swift Package として追加（File → Add Package Dependencies → Add Local...）
3. `ios/LeaderApp/` 内の `.swift` ファイルと `Info.plist` をターゲットに追加

### 実機へのインストール（iPhone & Apple Watch）
1. Xcode の **Signing & Capabilities** で **LeaderApp / LeaderWatchApp / LeaderWatchWidgets の 3 ターゲットすべて** に自身の Apple ID（Team）を選択
   - App Group（`group.com.nobuo.church-elementary-leader-app`）は Watch アプリと文字盤コンプリケーション間のデータ共有に使用します（Personal Team で App Group の署名エラーが出る場合は、まず `LeaderWatchApp` / `LeaderWatchWidgets` の Signing & Capabilities から App Group を調整してください）
2. iPhone を USB 接続し、スキーム `LeaderApp` でビルド＆実行（`Cmd + R`）
3. iPhone の「設定」タブを開き、手順 1 の **MCP (Wi-Fi) URL** と **MCP Auth Token** を入力して「接続テスト」を実行
4. iPhone で割り当てを同期すると、今月・翌月分のデータが自動的に Apple Watch へ送信されます（「設定」タブの「Apple Watch へ今すぐ同期」からも手動送信可能）
5. Apple Watch 側で「リーダー担当」アプリを開くか、文字盤の編集／スマートスタックから「今週の担当者」ウィジェットを追加します

## 3. 無料 Apple ID 署名の週次自動更新（macOS LaunchAgent）

無料 Apple ID（Personal Team）の署名は **7 日ごとに期限切れ** になるため、macOS の `launchd` で週 1 回 `xcodebuild`（自動再署名）→ `devicectl`（iPhone および Apple Watch へ Wi-Fi 直接インストール）を無人実行できます。無料 Apple ID 署名では iPhone の Watch アプリ画面（「利用可能なアプリ」のインストールボタン）からの転送が失敗して戻ることがあるため、ペアリング済み Apple Watch が検出された場合は `LeaderWatchApp.app`（`LeaderWatchWidgets.appex` 同梱）を `devicectl` で Watch へ直接インストールします。

### 事前条件
- 初回のみ Xcode から iPhone を実機インストール済みで、Xcode に Apple ID がサインイン済みであること
- iPhone が Mac と同一 Wi-Fi に接続され、Xcode / `xcrun devicectl list devices` で `available (paired)` として認識されること

### 手動で 1 回試す

```bash
# dry-run（デバイス検出・コマンド確認のみ）
pnpm run ios:renew -- --dry-run

# 実ビルド＆iPhone へインストール
pnpm run ios:renew
```

### 週次 LaunchAgent の登録・運用

```bash
# 毎週土曜 10:00 に自動実行する LaunchAgent を登録
pnpm run ios:renew:install

# 曜日・時刻・対象デバイスを変更して登録する場合（Weekday: 0=日〜6=土）
IOS_RENEW_WEEKDAY=6 IOS_RENEW_HOUR=9 IOS_RENEW_MINUTE=0 pnpm run ios:renew:install
IOS_DEVICE_ID="<iPhoneのUDID>" IOS_WATCH_DEVICE_ID="<WatchのUDID>" pnpm run ios:renew:install

# 状態確認（次回スケジュールと最終実行結果を表示）
pnpm run ios:renew:status

# ログ確認
pnpm run ios:renew:logs

# 解除（ログは保持）
pnpm run ios:renew:uninstall
```

- LaunchAgent テンプレート: `scripts/launchd/local.mach-leader.ios-renew.plist.template`
- 登録先 plist: `~/Library/LaunchAgents/local.mach-leader.ios-renew.plist`
- ログ: `~/Library/Logs/leader-app/ios-renew.log`（ビルド詳細: `ios-renew-last-build.log`、最終結果: `ios-renew-last-status.txt`）
- **失敗時の通知**: iPhone 未接続やビルド／インストール失敗時はログを記録したうえで macOS 通知（`terminal-notifier` 優先、未導入時は `osascript`）を送出します。
- **署名プロファイルの自動更新**: 既存キャッシュプロファイルの残り期限が 5 日未満（`IOS_PROFILE_REFRESH_THRESHOLD_DAYS` で変更可能）の場合に一時退避してから `xcodebuild -allowProvisioningUpdates` を実行し、新しい 7 日間プロファイルを確実に取得します（ビルド失敗時は元のプロファイルを自動復元）。

## 4. コアパッケージのビルド・単体テスト

```bash
cd ios/LeaderMCPCore
swift build   # Command Line Tools のみで実行可能
swift test    # Xcode インストール後に実行可能
```
