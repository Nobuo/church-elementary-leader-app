import Foundation
import WatchConnectivity
import LeaderMCPCore

/// iPhone 側の WatchConnectivity 管理クラス。
/// キャッシュ済みの割り当て・スケジュールを Apple Watch へ自動同期する。
final class WatchSessionManager: NSObject, WCSessionDelegate, @unchecked Sendable {
    static let shared = WatchSessionManager()

    private let store = WatchSnapshotStore()
    private var lastPayloadData: Data?
    private let lock = NSLock()

    var onStatusChange: (@Sendable (String) -> Void)?

    private override init() {
        super.init()
    }

    func activate() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        if session.activationState == .notActivated {
            session.activate()
        }
    }

    /// 最新の WatchSyncPayload を Apple Watch へ送信する。
    /// - Returns: 画面表示用の結果メッセージ（エラー時もクラッシュせずメッセージを返す）
    @discardableResult
    func sync(payload: WatchSyncPayload, isJapanese: Bool) -> String {
        guard let data = store.encodePayload(payload) else {
            return isJapanese ? "データの変換に失敗しました" : "Failed to encode Watch payload"
        }

        lock.lock()
        lastPayloadData = data
        lock.unlock()

        guard WCSession.isSupported() else {
            return isJapanese ? "この端末は Apple Watch 連携非対応です" : "Apple Watch is not supported on this device"
        }

        let session = WCSession.default
        if session.activationState != .activated {
            session.delegate = self
            session.activate()
            return isJapanese ? "Watch セッション起動中（起動後に自動送信されます）" : "Activating Watch session..."
        }

        guard session.isPaired else {
            return isJapanese ? "Apple Watch がペアリングされていません" : "No paired Apple Watch"
        }

        guard session.isWatchAppInstalled else {
            return isJapanese ? "Apple Watch にアプリがインストールされていません" : "Watch app is not installed"
        }

        do {
            try session.updateApplicationContext([WatchSyncPayload.contextKey: data])
            let count = payload.assignments.count
            return isJapanese
                ? "Apple Watch へ同期しました（割当 \(count)件）"
                : "Synced to Apple Watch (\(count) assignments)"
        } catch {
            return isJapanese
                ? "Watch 同期エラー: \(error.localizedDescription)"
                : "Watch sync error: \(error.localizedDescription)"
        }
    }

    // MARK: - WCSessionDelegate

    func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        guard activationState == .activated else { return }
        lock.lock()
        let pending = lastPayloadData
        lock.unlock()

        if let pending, session.isPaired, session.isWatchAppInstalled {
            try? session.updateApplicationContext([WatchSyncPayload.contextKey: pending])
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    func session(
        _ session: WCSession,
        didReceiveMessage message: [String: Any],
        replyHandler: @escaping ([String: Any]) -> Void
    ) {
        guard let action = message["action"] as? String, action == "sync" else {
            replyHandler([:])
            return
        }
        lock.lock()
        let data = lastPayloadData
        lock.unlock()

        if let data {
            replyHandler([WatchSyncPayload.contextKey: data])
        } else {
            replyHandler([:])
        }
    }
}
