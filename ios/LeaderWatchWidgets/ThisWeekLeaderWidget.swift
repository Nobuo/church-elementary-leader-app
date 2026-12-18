import SwiftUI
import WidgetKit
import LeaderMCPCore

struct ThisWeekLeaderEntry: TimelineEntry {
    let date: Date
    let day: WatchDaySummary?
    let isJapanese: Bool
}

struct ThisWeekLeaderProvider: TimelineProvider {
    private let store = WatchSnapshotStore()

    func placeholder(in context: Context) -> ThisWeekLeaderEntry {
        ThisWeekLeaderEntry(
            date: Date(),
            day: Self.sampleDay,
            isJapanese: true
        )
    }

    func getSnapshot(in context: Context, completion: @escaping (ThisWeekLeaderEntry) -> Void) {
        if context.isPreview {
            completion(placeholder(in: context))
            return
        }
        let now = Date()
        let payload = store.load()
        let day = payload.flatMap { WatchScheduleSelector.currentWeekDay(from: $0, referenceDate: now) }
        completion(ThisWeekLeaderEntry(date: now, day: day, isJapanese: payload?.isJapanese ?? true))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ThisWeekLeaderEntry>) -> Void) {
        let now = Date()
        let calendar = Calendar.current
        let payload = store.load()
        let isJapanese = payload?.isJapanese ?? true

        guard let payload else {
            let entry = ThisWeekLeaderEntry(date: now, day: nil, isJapanese: isJapanese)
            let nextRefresh = calendar.date(byAdding: .hour, value: 1, to: now) ?? now.addingTimeInterval(3600)
            completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
            return
        }

        let currentDay = WatchScheduleSelector.currentWeekDay(from: payload, referenceDate: now, calendar: calendar)
        var entries: [ThisWeekLeaderEntry] = [
            ThisWeekLeaderEntry(date: now, day: currentDay, isJapanese: isJapanese)
        ]

        // 日曜日の翌日 00:00 に自動で次週へ切り替えるタイムラインエントリを追加
        let nextRollover = WatchScheduleSelector.nextTimelineRefreshDate(
            for: currentDay,
            referenceDate: now,
            calendar: calendar
        )
        let nextDay = WatchScheduleSelector.currentWeekDay(from: payload, referenceDate: nextRollover, calendar: calendar)
        entries.append(ThisWeekLeaderEntry(date: nextRollover, day: nextDay, isJapanese: isJapanese))

        let reloadAfter = WatchScheduleSelector.nextTimelineRefreshDate(
            for: nextDay,
            referenceDate: nextRollover,
            calendar: calendar
        )
        completion(Timeline(entries: entries, policy: .after(reloadAfter)))
    }

    private static var sampleDay: WatchDaySummary {
        WatchDaySummary(
            date: "2026-12-13",
            assignments: [
                AssignmentDTO(
                    id: "sample-1",
                    scheduleId: "sched-1",
                    date: "2026-12-13",
                    groupNumber: 1,
                    gradeGroup: "UPPER",
                    members: [
                        AssignmentMemberDTO(id: "m1", name: "山田"),
                        AssignmentMemberDTO(id: "m2", name: "佐藤"),
                    ]
                ),
                AssignmentDTO(
                    id: "sample-2",
                    scheduleId: "sched-1",
                    date: "2026-12-13",
                    groupNumber: 2,
                    gradeGroup: "LOWER",
                    members: [
                        AssignmentMemberDTO(id: "m3", name: "鈴木"),
                    ]
                ),
            ]
        )
    }
}

struct ThisWeekLeaderWidget: Widget {
    let kind: String = "ThisWeekLeaderWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ThisWeekLeaderProvider()) { entry in
            ThisWeekLeaderWidgetView(entry: entry)
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("今週の担当者")
        .description("直近の日曜日の小学科リーダー担当者を表示します。")
        .supportedFamilies([
            .accessoryRectangular,
            .accessoryInline,
            .accessoryCircular,
            .accessoryCorner,
        ])
    }
}

struct ThisWeekLeaderWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: ThisWeekLeaderEntry

    var body: some View {
        switch family {
        case .accessoryRectangular:
            rectangularView
        case .accessoryInline:
            inlineView
        case .accessoryCircular:
            circularView
        case .accessoryCorner:
            cornerView
        default:
            rectangularView
        }
    }

    // MARK: - Smart Stack / Modular Rectangular

    @ViewBuilder
    private var rectangularView: some View {
        if let day = entry.day {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Image(systemName: "person.2.fill")
                        .font(.caption2)
                        .foregroundStyle(.cyan)
                    Text(day.shortDateLabel(isJapanese: entry.isJapanese))
                        .font(.caption2.bold())
                        .foregroundStyle(.cyan)
                    Spacer(minLength: 0)
                    if day.totalVacantSlots > 0 {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.caption2)
                            .foregroundStyle(.orange)
                    } else if day.isEbt {
                        Text("EBT")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.purple)
                    }
                }

                if day.assignments.isEmpty {
                    Text(
                        day.isExcluded
                            ? (entry.isJapanese ? "お休み" : "No Class")
                            : (entry.isJapanese ? "担当者未定" : "Not assigned")
                    )
                    .font(.caption)
                    .foregroundStyle(.secondary)
                } else {
                    ForEach(day.assignments.prefix(2), id: \.stableId) { assignment in
                        let groupPrefix = day.assignments.count > 1
                            ? "\(WatchDaySummary.groupShortLabel(assignment.gradeGroup, isJapanese: entry.isJapanese)): "
                            : ""
                        let sep = entry.isJapanese ? "・" : ", "
                        let names = assignment.members.isEmpty
                            ? (entry.isJapanese ? "未定" : "TBD")
                            : assignment.members.map(\.name).joined(separator: sep)
                        Text("\(groupPrefix)\(names)")
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                Label(
                    entry.isJapanese ? "今週の担当" : "This Week",
                    systemImage: "person.2.fill"
                )
                .font(.caption2.bold())
                .foregroundStyle(.cyan)
                Text(entry.isJapanese ? "iPhone から同期してください" : "Sync from iPhone")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: - Inline (Top of Watch Face)

    @ViewBuilder
    private var inlineView: some View {
        if let day = entry.day {
            Text(day.inlineSummary(isJapanese: entry.isJapanese))
        } else {
            Text(entry.isJapanese ? "担当: 未同期" : "Leaders: Sync")
        }
    }

    // MARK: - Circular

    @ViewBuilder
    private var circularView: some View {
        if let day = entry.day {
            VStack(spacing: 1) {
                Text(day.monthDayLabel)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(.cyan)
                if let first = day.allMemberNames.first {
                    Text(first)
                        .font(.system(size: 11, weight: .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                } else {
                    Text(entry.isJapanese ? "未定" : "TBD")
                        .font(.system(size: 10))
                        .foregroundStyle(.secondary)
                }
                if day.allMemberNames.count > 1 {
                    Text("+\(day.allMemberNames.count - 1)")
                        .font(.system(size: 9))
                        .foregroundStyle(.secondary)
                }
            }
            .widgetAccentable()
        } else {
            Image(systemName: "person.2.fill")
                .font(.title3)
        }
    }

    // MARK: - Corner

    @ViewBuilder
    private var cornerView: some View {
        if let day = entry.day {
            Text(day.monthDayLabel)
                .font(.caption2.bold())
                .widgetCurvesContent()
                .widgetLabel {
                    let names = day.allMemberNames
                    let sep = entry.isJapanese ? "・" : ", "
                    Text(names.isEmpty ? (entry.isJapanese ? "未定" : "TBD") : names.joined(separator: sep))
                }
        } else {
            Image(systemName: "person.2.fill")
                .widgetLabel {
                    Text(entry.isJapanese ? "未同期" : "Sync")
                }
        }
    }
}
