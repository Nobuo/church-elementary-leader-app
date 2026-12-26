import SwiftUI
import LeaderMCPCore

struct SchedulesView: View {
    @Environment(AppState.self) private var state
    @State private var editingSchedule: ScheduleDTO?
    @State private var showingLineSheet = false

    var body: some View {
        NavigationStack {
            List {
                HStack {
                    Button {
                        state.shiftMonth(by: -1)
                        Task { await state.refreshSchedules() }
                    } label: {
                        Image(systemName: "chevron.left")
                    }
                    .buttonStyle(.borderless)

                    Spacer()
                    Text(String(format: "%d/%02d", state.selectedYear, state.selectedMonth))
                        .font(.headline)
                        .monospacedDigit()
                    Spacer()

                    Button {
                        state.shiftMonth(by: 1)
                        Task { await state.refreshSchedules() }
                    } label: {
                        Image(systemName: "chevron.right")
                    }
                    .buttonStyle(.borderless)
                }

                if state.schedules.isEmpty {
                    ContentUnavailableView(
                        state.isJapanese ? "スケジュール未作成" : "No Schedules",
                        systemImage: "calendar.badge.plus",
                        description: Text(
                            state.isJapanese ? "右上の＋ボタンで日曜日を生成できます。" : "Tap + to generate Sundays for this month."
                        )
                    )
                } else {
                    ForEach(state.schedules) { schedule in
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(schedule.date).font(.headline).monospacedDigit()
                                Spacer()
                                Button(state.isJapanese ? "イベント名" : "Event Name") {
                                    editingSchedule = schedule
                                }
                                .font(.caption)
                            }

                            if let name = state.isJapanese ? schedule.eventNameJa : schedule.eventNameEn, !name.isEmpty {
                                Text(name).font(.subheadline).foregroundStyle(.secondary)
                            }

                            HStack(spacing: 8) {
                                flagButton(
                                    label: state.isJapanese ? "除外" : "Excl",
                                    active: schedule.isExcluded,
                                    tint: .red
                                ) {
                                    Task { await state.toggleScheduleFlag(id: schedule.id, flag: "exclusion") }
                                }
                                flagButton(
                                    label: state.isJapanese ? "イベント" : "Event",
                                    active: schedule.isEvent,
                                    tint: .orange
                                ) {
                                    Task { await state.toggleScheduleFlag(id: schedule.id, flag: "event") }
                                }
                                flagButton(
                                    label: "EBT",
                                    active: schedule.isEbt,
                                    tint: .purple
                                ) {
                                    Task { await state.toggleScheduleFlag(id: schedule.id, flag: "ebt") }
                                }
                                flagButton(
                                    label: state.isJapanese ? "分級" : "Split",
                                    active: schedule.isSplitClass,
                                    tint: .blue
                                ) {
                                    Task { await state.toggleScheduleFlag(id: schedule.id, flag: "splitClass") }
                                }
                            }

                            if !schedule.isSplitClass && !schedule.isExcluded {
                                Picker(
                                    state.isJapanese ? "合同日リーダー人数" : "Combined Leaders",
                                    selection: Binding(
                                        get: { schedule.leaderCount },
                                        set: { newCount in
                                            Task { await state.updateLeaderCount(id: schedule.id, leaderCount: newCount) }
                                        }
                                    )
                                ) {
                                    Text("3").tag(3)
                                    Text("4").tag(4)
                                }
                                .pickerStyle(.segmented)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle(state.isJapanese ? "スケジュール" : "Schedules")
            .refreshable {
                await state.refreshSchedules()
            }
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        showingLineSheet = true
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                    }
                    .accessibilityLabel(state.isJapanese ? "LINE用にコピー" : "Copy for LINE")

                    Button {
                        Task { await state.generateSchedules() }
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel(state.isJapanese ? "月間スケジュール生成" : "Generate Schedules")
                }
            }
            .task {
                await state.refreshSchedules()
            }
            .sheet(isPresented: $showingLineSheet) {
                LineMessageSheet(
                    initialYear: state.selectedYear,
                    initialMonth: state.selectedMonth
                )
                .environment(state)
            }
            .sheet(item: $editingSchedule) { sched in
                EventNameSheet(schedule: sched)
                    .environment(state)
            }
        }
    }

    private func flagButton(label: String, active: Bool, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.caption.bold())
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(active ? tint.opacity(0.2) : Color.secondary.opacity(0.1))
                .foregroundStyle(active ? tint : .secondary)
                .clipShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

private struct EventNameSheet: View {
    @Environment(AppState.self) private var state
    @Environment(\.dismiss) private var dismiss
    let schedule: ScheduleDTO

    @State private var nameJa: String
    @State private var nameEn: String

    init(schedule: ScheduleDTO) {
        self.schedule = schedule
        _nameJa = State(initialValue: schedule.eventNameJa ?? "")
        _nameEn = State(initialValue: schedule.eventNameEn ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField(state.isJapanese ? "イベント名（日本語）" : "Event Name (Japanese)", text: $nameJa)
                TextField(state.isJapanese ? "イベント名（英語）" : "Event Name (English)", text: $nameEn)
            }
            .navigationTitle(schedule.date)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(state.isJapanese ? "キャンセル" : "Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(state.isJapanese ? "保存" : "Save") {
                        Task {
                            await state.updateEventName(
                                id: schedule.id,
                                nameJa: nameJa.isEmpty ? nil : nameJa,
                                nameEn: nameEn.isEmpty ? nil : nameEn
                            )
                            dismiss()
                        }
                    }
                }
            }
        }
    }
}
