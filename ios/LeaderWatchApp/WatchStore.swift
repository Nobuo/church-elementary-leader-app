import Foundation
import Observation
import WatchConnectivity
import WidgetKit
import LeaderMCPCore

@MainActor
@Observable
final class WatchStore {
    var payload: WatchSyncPayload?
    var isSyncing = false
    var statusMessage: String?

    private let snapshotStore = WatchSnapshotStore()
    private let receiver: WatchConnectivityReceiver

    init() {
        let store = snapshotStore
        self.payload = store.load()
        self.receiver = WatchConnectivityReceiver(snapshotStore: store)
        self.receiver.onReceivePayload = { [weak self] incoming in
            Task { @MainActor in
                self?.applyPayload(incoming)
            }
        }
        self.receiver.activate()
    }

    var isJapanese: Bool {
        payload?.isJapanese ?? true
    }

    var currentWeekDay: WatchDaySummary? {
        guard let payload else { return nil }
        return WatchScheduleSelector.currentWeekDay(from: payload)
    }

    var upcomingDays: [WatchDaySummary] {
        guard let payload else { return [] }
        return WatchScheduleSelector.upcomingDays(from: payload)
    }

    var allDays: [WatchDaySummary] {
        guard let payload else { return [] }
        return WatchScheduleSelector.allDays(from: payload)
    }

    var formattedUpdatedAt: String? {
        guard let updatedAt = payload?.updatedAt else { return nil }
        let formatter = DateFormatter()
        formatter.dateFormat = "M/d HH:mm"
        return formatter.string(from: updatedAt)
    }

    func requestSyncFromPhone() {
        isSyncing = true
        statusMessage = nil
        receiver.requestSync { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                self.isSyncing = false
                switch result {
                case .success(let incoming):
                    self.applyPayload(incoming)
                    self.statusMessage = self.isJapanese ? "更新しました" : "Updated"
                case .failure(let error):
                    self.statusMessage = error.localizedDescription
                }
            }
        }
    }

    private func applyPayload(_ incoming: WatchSyncPayload) {
        payload = incoming
        snapshotStore.save(incoming)
        WidgetCenter.shared.reloadAllTimelines()
    }
}

private final class WatchConnectivityReceiver: NSObject, WCSessionDelegate, @unchecked Sendable {
    private let snapshotStore: WatchSnapshotStore
    var onReceivePayload: (@Sendable (WatchSyncPayload) -> Void)?

    init(snapshotStore: WatchSnapshotStore) {
        self.snapshotStore = snapshotStore
        super.init()
    }

    func activate() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        if session.activationState == .notActivated {
            session.activate()
        }
        // すでに届いている applicationContext があれば即座に読み込む
        if let data = session.receivedApplicationContext[WatchSyncPayload.contextKey] as? Data,
           let decoded = snapshotStore.decodePayload(data) {
            onReceivePayload?(decoded)
        }
    }

    func requestSync(completion: @escaping @Sendable (Result<WatchSyncPayload, Error>) -> Void) {
        guard WCSession.isSupported() else {
            completion(.failure(SyncError.unsupported))
            return
        }
        let session = WCSession.default
        guard session.activationState == .activated else {
            session.activate()
            completion(.failure(SyncError.notReady))
            return
        }
        guard session.isReachable else {
            // iPhone が到達不能な場合でも、受信済みコンテキストがあれば返す
            if let data = session.receivedApplicationContext[WatchSyncPayload.contextKey] as? Data,
               let decoded = snapshotStore.decodePayload(data) {
                completion(.success(decoded))
            } else {
                completion(.failure(SyncError.phoneUnreachable))
            }
            return
        }

        session.sendMessage(["action": "sync"]) { [snapshotStore] reply in
            if let data = reply[WatchSyncPayload.contextKey] as? Data,
               let decoded = snapshotStore.decodePayload(data) {
                completion(.success(decoded))
            } else {
                completion(.failure(SyncError.emptyResponse))
            }
        } errorHandler: { error in
            completion(.failure(error))
        }
    }

    // MARK: - WCSessionDelegate

    func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        guard activationState == .activated else { return }
        if let data = session.receivedApplicationContext[WatchSyncPayload.contextKey] as? Data,
           let decoded = snapshotStore.decodePayload(data) {
            onReceivePayload?(decoded)
        }
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        guard let data = applicationContext[WatchSyncPayload.contextKey] as? Data,
              let decoded = snapshotStore.decodePayload(data) else {
            return
        }
        onReceivePayload?(decoded)
    }

    enum SyncError: LocalizedError {
        case unsupported
        case notReady
        case phoneUnreachable
        case emptyResponse

        var errorDescription: String? {
            switch self {
            case .unsupported: return "Watch連携に非対応です"
            case .notReady: return "接続準備中です"
            case .phoneUnreachable: return "iPhone を開いて同期してください"
            case .emptyResponse: return "iPhone にデータがありません"
            }
        }
    }
}
