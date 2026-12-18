import SwiftUI
import LeaderMCPCore

struct WatchContentView: View {
    @Environment(WatchStore.self) private var store

    var body: some View {
        NavigationStack {
            List {
                if let current = store.currentWeekDay {
                    Section(store.isJapanese ? "今週の担当" : "This Week") {
                        DayHeroCard(day: current, isJapanese: store.isJapanese)
                    }

                    let otherUpcoming = store.upcomingDays.filter { $0.date != current.date }
                    if !otherUpcoming.isEmpty {
                        Section(store.isJapanese ? "今後の予定" : "Upcoming") {
                            ForEach(otherUpcoming) { day in
                                NavigationLink {
                                    WatchDayDetailView(day: day, isJapanese: store.isJapanese)
                                } label: {
                                    UpcomingDayRow(day: day, isJapanese: store.isJapanese)
                                }
                            }
                        }
                    }
                } else {
                    VStack(spacing: 8) {
                        Image(systemName: "applewatch.radiowaves.left.and.right")
                            .font(.title2)
                            .foregroundStyle(.secondary)
                        Text(store.isJapanese ? "データがありません" : "No Data Yet")
                            .font(.headline)
                        Text(
                            store.isJapanese
                                ? "iPhone の LeaderApp で割り当てを同期してください。"
                                : "Open LeaderApp on iPhone to sync assignments."
                        )
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }

                Section {
                    Button {
                        store.requestSyncFromPhone()
                    } label: {
                        HStack {
                            Label(
                                store.isJapanese ? "iPhone から更新" : "Sync from iPhone",
                                systemImage: "arrow.clockwise"
                            )
                            Spacer()
                            if store.isSyncing {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(store.isSyncing)

                    if let updated = store.formattedUpdatedAt {
                        Text(store.isJapanese ? "最終同期: \(updated)" : "Synced: \(updated)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                    if let msg = store.statusMessage {
                        Text(msg)
                            .font(.caption2)
                            .foregroundStyle(.orange)
                    }
                }
            }
            .navigationTitle(store.isJapanese ? "リーダー担当" : "Leaders")
        }
    }
}

private struct DayHeroCard: View {
    let day: WatchDaySummary
    let isJapanese: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                Text(day.shortDateLabel(isJapanese: isJapanese))
                    .font(.headline)
                    .foregroundStyle(.cyan)
                Spacer()
                if day.isEbt {
                    Text("EBT")
                        .font(.caption2.bold())
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(.purple.opacity(0.3))
                        .clipShape(Capsule())
                }
            }

            if let event = day.eventName(isJapanese: isJapanese) {
                Text(event)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }

            if day.assignments.isEmpty {
                Text(
                    day.isExcluded
                        ? (isJapanese ? "お休み" : "No Class")
                        : (isJapanese ? "担当者未定" : "Not assigned yet")
                )
                .font(.footnote)
                .foregroundStyle(.secondary)
            } else {
                ForEach(day.assignments, id: \.stableId) { assignment in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(WatchDaySummary.groupFullLabel(assignment.gradeGroup, isJapanese: isJapanese))
                            .font(.caption2.bold())
                            .foregroundStyle(.secondary)

                        if assignment.members.isEmpty {
                            Text(isJapanese ? "（未割り当て）" : "(Unassigned)")
                                .font(.footnote)
                                .foregroundStyle(.orange)
                        } else {
                            ForEach(assignment.members) { member in
                                Text(member.name)
                                    .font(.body.weight(.semibold))
                            }
                        }

                        if assignment.vacantSlots > 0 {
                            Label(
                                isJapanese ? "空き \(assignment.vacantSlots)名" : "\(assignment.vacantSlots) vacant",
                                systemImage: "exclamationmark.triangle.fill"
                            )
                            .font(.caption2)
                            .foregroundStyle(.orange)
                        }
                    }
                    .padding(.top, 2)
                }
            }
        }
        .padding(.vertical, 2)
    }
}

private struct UpcomingDayRow: View {
    let day: WatchDaySummary
    let isJapanese: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                Text(day.shortDateLabel(isJapanese: isJapanese))
                    .font(.footnote.bold())
                if day.isEbt {
                    Text("EBT")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(.purple)
                }
            }
            let names = day.allMemberNames
            if names.isEmpty {
                Text(isJapanese ? "未定" : "TBD")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            } else {
                Text(names.joined(separator: isJapanese ? "・" : ", "))
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
    }
}

private struct WatchDayDetailView: View {
    let day: WatchDaySummary
    let isJapanese: Bool

    var body: some View {
        List {
            DayHeroCard(day: day, isJapanese: isJapanese)
        }
        .navigationTitle(day.monthDayLabel)
    }
}
