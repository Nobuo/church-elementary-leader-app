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

## 3. コアパッケージのビルド・単体テスト

```bash
cd ios/LeaderMCPCore
swift build   # Command Line Tools のみで実行可能
swift test    # Xcode インストール後に実行可能
```
