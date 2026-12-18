import Foundation

/// iPhone から Apple Watch へ同期するスナップショット。
public struct WatchSyncPayload: Codable, Equatable, Sendable {
    public static let contextKey = "leader_watch_payload_v1"
    public static let defaultAppGroupID = "group.com.nobuo.church-elementary-leader-app"

    public let updatedAt: Date
    public let language: String
    public let schedules: [ScheduleDTO]
    public let assignments: [AssignmentDTO]

    public init(
        updatedAt: Date = Date(),
        language: String = "ja",
        schedules: [ScheduleDTO] = [],
        assignments: [AssignmentDTO] = []
    ) {
        self.updatedAt = updatedAt
        self.language = language
        self.schedules = schedules
        self.assignments = assignments
    }

    public var isJapanese: Bool {
        language == "ja"
    }
}

/// 1日分のスケジュールと担当者割り当てをまとめた Watch 表示用モデル。
public struct WatchDaySummary: Identifiable, Equatable, Sendable {
    public var id: String { date }
    public let date: String
    public let eventNameJa: String?
    public let eventNameEn: String?
    public let isEbt: Bool
    public let isExcluded: Bool
    public let assignments: [AssignmentDTO]

    public init(
        date: String,
        eventNameJa: String? = nil,
        eventNameEn: String? = nil,
        isEbt: Bool = false,
        isExcluded: Bool = false,
        assignments: [AssignmentDTO] = []
    ) {
        self.date = date
        self.eventNameJa = eventNameJa
        self.eventNameEn = eventNameEn
        self.isEbt = isEbt
        self.isExcluded = isExcluded
        self.assignments = assignments.sorted { lhs, rhs in
            if lhs.groupNumber != rhs.groupNumber {
                return lhs.groupNumber < rhs.groupNumber
            }
            return lhs.gradeGroup < rhs.gradeGroup
        }
    }

    public func eventName(isJapanese: Bool) -> String? {
        let raw = isJapanese ? eventNameJa : eventNameEn
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }

    public var totalVacantSlots: Int {
        assignments.reduce(0) { $0 + max(0, $1.vacantSlots) }
    }

    public var allMemberNames: [String] {
        assignments.flatMap { $0.members.map(\.name) }
    }

    /// `"YYYY-MM-DD"` を短い表示（例: `12/13(日)` / `12/13 Sun`）に変換する。
    public func shortDateLabel(isJapanese: Bool, calendar: Calendar = .current) -> String {
        guard let parsed = WatchScheduleSelector.parseDate(date, calendar: calendar) else {
            return date
        }
        let month = calendar.component(.month, from: parsed)
        let day = calendar.component(.day, from: parsed)
        let weekday = calendar.component(.weekday, from: parsed)
        if isJapanese {
            let jpWeekdays = ["", "日", "月", "火", "水", "木", "金", "土"]
            let w = (1...7).contains(weekday) ? jpWeekdays[weekday] : ""
            return "\(month)/\(day)(\(w))"
        } else {
            let enWeekdays = ["", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            let w = (1...7).contains(weekday) ? enWeekdays[weekday] : ""
            return "\(month)/\(day) \(w)"
        }
    }

    /// 月日のみ（例: `12/13`）を返す。文字盤の狭いスロット向け。
    public var monthDayLabel: String {
        let parts = date.split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]) else {
            return date
        }
        return "\(m)/\(d)"
    }

    /// グループ区分を短縮表記（例: `高` / `低` / `合同`）で返す。
    public static func groupShortLabel(_ gradeGroup: String, isJapanese: Bool) -> String {
        switch gradeGroup {
        case "UPPER": return isJapanese ? "高" : "Up"
        case "LOWER": return isJapanese ? "低" : "Lo"
        default: return isJapanese ? "合同" : "All"
        }
    }

    /// グループ区分を標準表記（例: `高学年` / `低学年` / `合同クラス`）で返す。
    public static func groupFullLabel(_ gradeGroup: String, isJapanese: Bool) -> String {
        switch gradeGroup {
        case "UPPER": return isJapanese ? "高学年" : "Upper"
        case "LOWER": return isJapanese ? "低学年" : "Lower"
        default: return isJapanese ? "合同クラス" : "Combined"
        }
    }

    /// コンプリケーションのインライン表示用（例: `12/13 山田・佐藤`）。
    public func inlineSummary(isJapanese: Bool) -> String {
        let names = allMemberNames
        if names.isEmpty {
            if isExcluded {
                return "\(monthDayLabel) " + (isJapanese ? "休み" : "Off")
            }
            return "\(monthDayLabel) " + (isJapanese ? "未定" : "TBD")
        }
        let sep = isJapanese ? "・" : ", "
        return "\(monthDayLabel) \(names.joined(separator: sep))"
    }
}

/// スナップショットから「今週（直近）の担当日」や今後の予定を抽出する純粋ロジック。
public enum WatchScheduleSelector {
    /// 全日程を日付昇順で集約する。
    public static func allDays(from payload: WatchSyncPayload) -> [WatchDaySummary] {
        let schedulesByDate = Dictionary(grouping: payload.schedules, by: \.date)
            .compactMapValues(\.first)
        let assignmentsByDate = Dictionary(grouping: payload.assignments, by: \.date)

        let allDates = Set(schedulesByDate.keys).union(assignmentsByDate.keys).sorted()
        return allDates.compactMap { date in
            let sched = schedulesByDate[date]
            let assigns = assignmentsByDate[date] ?? []
            // 割り当てもスケジュール情報もない場合は除外
            if sched == nil && assigns.isEmpty { return nil }
            return WatchDaySummary(
                date: date,
                eventNameJa: sched?.eventNameJa,
                eventNameEn: sched?.eventNameEn,
                isEbt: sched?.isEbt ?? false,
                isExcluded: sched?.isExcluded ?? false,
                assignments: assigns
            )
        }
    }

    /// 基準日（当日含む）以降の予定一覧を日付昇順で返す。
    /// 割り当てが存在する日、または除外されていないスケジュール日を対象とする。
    public static func upcomingDays(
        from payload: WatchSyncPayload,
        referenceDate: Date = Date(),
        calendar: Calendar = .current
    ) -> [WatchDaySummary] {
        let today = formatDate(referenceDate, calendar: calendar)
        return allDays(from: payload).filter { day in
            guard day.date >= today else { return false }
            return !day.assignments.isEmpty || !day.isExcluded
        }
    }

    /// 「今週の担当日」（今日以降の直近の日）を返す。
    /// 今日以降に予定がない場合は、同期済みデータの中で最新の日をフォールバックとして返す。
    public static func currentWeekDay(
        from payload: WatchSyncPayload,
        referenceDate: Date = Date(),
        calendar: Calendar = .current
    ) -> WatchDaySummary? {
        let upcoming = upcomingDays(from: payload, referenceDate: referenceDate, calendar: calendar)
        if let firstWithAssignment = upcoming.first(where: { !$0.assignments.isEmpty }) {
            // 直近の日がイベント等で割り当て無しの場合はその日自体を返すか？
            // もし直近の日が非除外（通常礼拝・イベント）なら、その日を優先表示する。
            if let earliest = upcoming.first, earliest.date < firstWithAssignment.date {
                return earliest
            }
            return firstWithAssignment
        }
        if let first = upcoming.first {
            return first
        }
        // フォールバック：過去日のみの場合、最新の割り当て日（なければ最新日）
        let all = allDays(from: payload)
        return all.last(where: { !$0.assignments.isEmpty }) ?? all.last
    }

    /// 次回タイムライン更新時刻（今週の担当日の翌日 00:00、なければ翌日の 00:00）を計算する。
    public static func nextTimelineRefreshDate(
        for day: WatchDaySummary?,
        referenceDate: Date = Date(),
        calendar: Calendar = .current
    ) -> Date {
        if let day, let dayDate = parseDate(day.date, calendar: calendar) {
            let startOfDay = calendar.startOfDay(for: dayDate)
            if let nextDay = calendar.date(byAdding: .day, value: 1, to: startOfDay),
               nextDay > referenceDate {
                return nextDay
            }
        }
        let startOfToday = calendar.startOfDay(for: referenceDate)
        return calendar.date(byAdding: .day, value: 1, to: startOfToday)
            ?? referenceDate.addingTimeInterval(60 * 60 * 6)
    }

    public static func formatDate(_ date: Date, calendar: Calendar = .current) -> String {
        let comps = calendar.dateComponents([.year, .month, .day], from: date)
        let y = comps.year ?? 2000
        let m = comps.month ?? 1
        let d = comps.day ?? 1
        return String(format: "%04d-%02d-%02d", y, m, d)
    }

    public static func parseDate(_ string: String, calendar: Calendar = .current) -> Date? {
        let parts = string.split(separator: "-")
        guard parts.count == 3,
              let y = Int(parts[0]),
              let m = Int(parts[1]),
              let d = Int(parts[2]) else {
            return nil
        }
        var comps = DateComponents()
        comps.calendar = calendar
        comps.year = y
        comps.month = m
        comps.day = d
        return calendar.date(from: comps)
    }
}

/// Watch アプリと WidgetKit Extension 間でスナップショットを共有・永続化するストア。
/// App Group コンテナが利用可能ならそこへ保存し、未設定時はローカルキャッシュへフォールバックする。
public final class WatchSnapshotStore: @unchecked Sendable {
    private let fileURL: URL
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(
        appGroupID: String = WatchSyncPayload.defaultAppGroupID,
        directoryURL: URL? = nil,
        fileManager: FileManager = .default
    ) {
        let baseDir: URL
        if let directoryURL {
            baseDir = directoryURL
        } else if let groupDir = fileManager.containerURL(forSecurityApplicationGroupIdentifier: appGroupID) {
            baseDir = groupDir
        } else {
            let caches = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first
                ?? URL(fileURLWithPath: NSTemporaryDirectory())
            baseDir = caches.appendingPathComponent("LeaderWatchCache", isDirectory: true)
        }
        try? fileManager.createDirectory(at: baseDir, withIntermediateDirectories: true)
        self.fileURL = baseDir.appendingPathComponent("watch-snapshot.json")

        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        self.encoder = enc

        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        self.decoder = dec
    }

    public func save(_ payload: WatchSyncPayload) {
        guard let data = try? encoder.encode(payload) else { return }
        try? data.write(to: fileURL, options: .atomic)
    }

    public func load() -> WatchSyncPayload? {
        guard let data = try? Data(contentsOf: fileURL) else { return nil }
        return try? decoder.decode(WatchSyncPayload.self, from: data)
    }

    public func encodePayload(_ payload: WatchSyncPayload) -> Data? {
        try? encoder.encode(payload)
    }

    public func decodePayload(_ data: Data) -> WatchSyncPayload? {
        try? decoder.decode(WatchSyncPayload.self, from: data)
    }
}
