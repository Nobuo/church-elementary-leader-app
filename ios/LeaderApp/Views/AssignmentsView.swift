import SwiftUI
import LeaderMCPCore

struct AssignmentsView: View {
    @Environment(AppState.self) private var state
    @State private var showingLineSheet = false
    @State private var showingCountsSheet = false
    @State private var showingHistorySheet = false
    @State private var candidateSheetTarget: CandidateTarget?

    struct CandidateTarget: Identifiable {
        let id = UUID()
        let assignment: AssignmentDTO
        let replacingMember: AssignmentMemberDTO?
    }

    var body: some View {
        NavigationStack {
            List {
                monthPickerSection

                if state.isOfflineFallback {
                    Label(
                        state.isJapanese ? "オフライン（キャッシュ表示中）" : "Offline (showing cached data)",
                        systemImage: "wifi.slash"
                    )
                    .foregroundStyle(.orange)
                }

                if let error = state.lastError {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(.red)
                }

                if !state.violations.isEmpty {
                    Section(state.isJapanese ? "制約アラート" : "Constraint Alerts") {
                        ForEach(Array(state.violations.enumerated()), id: \.offset) { _, v in
                            Label(v.localizedMessage(isJapanese: state.isJapanese), systemImage: "exclamationmark.triangle")
                                .font(.footnote)
                                .foregroundStyle(v.severity == "ERROR" ? .red : .orange)
                        }
                    }
                }

                let grouped = Dictionary(grouping: state.assignments, by: \.date)
                let dates = grouped.keys.sorted()

                if dates.isEmpty {
                    ContentUnavailableView(
                        state.isJapanese ? "割り当てがありません" : "No Assignments",
                        systemImage: "person.2.slash",
                        description: Text(
                            state.isJapanese
                                ? "右上のボタンから自動生成するか、引っ張って同期してください。"
                                : "Tap Generate or pull to sync with your Mac over Wi-Fi."
                        )
                    )
                } else {
                    ForEach(dates, id: \.self) { date in
                        Section(header: dateHeader(date)) {
                            ForEach(grouped[date] ?? [], id: \.stableId) { assignment in
                                assignmentRow(assignment)
                            }
                        }
                    }
                }
            }
            .navigationTitle(state.isJapanese ? "割り当て" : "Assignments")
            .refreshable {
                await state.refreshAssignments()
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        showingHistorySheet = true
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                    }
                    .accessibilityLabel(state.isJapanese ? "操作履歴" : "History")
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        showingCountsSheet = true
                    } label: {
                        Image(systemName: "chart.bar")
                    }
                    .accessibilityLabel(state.isJapanese ? "担当回数" : "Counts")

                    Button {
                        Task {
                            await state.loadLineMessage()
                            showingLineSheet = true
                        }
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                    }
                    .accessibilityLabel("LINE")

                    Button {
                        Task { await state.generateAssignments() }
                    } label: {
                        Image(systemName: "wand.and.stars")
                    }
                    .accessibilityLabel(state.isJapanese ? "自動生成" : "Auto Generate")
                }
            }
            .task {
                await state.refreshAssignments()
            }
            .sheet(isPresented: $showingLineSheet) {
                LineMessageSheet(text: state.lineMessage, isJapanese: state.isJapanese)
            }
            .sheet(isPresented: $showingCountsSheet) {
                AssignmentCountsSheet(counts: state.assignmentCounts, isJapanese: state.isJapanese)
            }
            .sheet(isPresented: $showingHistorySheet) {
                HistorySheet()
                    .environment(state)
            }
            .sheet(item: $candidateSheetTarget) { target in
                CandidatePickerSheet(target: target)
                    .environment(state)
            }
        }
    }

    private var monthPickerSection: some View {
        HStack {
            Button {
                state.shiftMonth(by: -1)
                Task { await state.refreshAssignments() }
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
                Task { await state.refreshAssignments() }
            } label: {
                Image(systemName: "chevron.right")
            }
            .buttonStyle(.borderless)
        }
    }

    private func dateHeader(_ date: String) -> some View {
        let sched = state.schedules.first(where: { $0.date == date })
        let eventName = state.isJapanese ? sched?.eventNameJa : sched?.eventNameEn
        return HStack {
            Text(date).font(.subheadline.bold())
            if let eventName, !eventName.isEmpty {
                Text("・\(eventName)").font(.caption).foregroundStyle(.secondary)
            }
            if sched?.isEbt == true {
                Text("EBT").font(.caption2).padding(.horizontal, 6).padding(.vertical, 2)
                    .background(.purple.opacity(0.15)).clipShape(Capsule())
            }
        }
    }

    private func assignmentRow(_ assignment: AssignmentDTO) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(groupLabel(assignment.gradeGroup))
                .font(.caption.bold())
                .foregroundStyle(.secondary)

            ForEach(assignment.members) { member in
                HStack {
                    VStack(alignment: .leading) {
                        Text(member.name).font(.body)
                        if !member.notes.isEmpty {
                            Text(member.notes).font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    if assignment.id != nil {
                        Button(state.isJapanese ? "交代" : "Swap") {
                            candidateSheetTarget = CandidateTarget(assignment: assignment, replacingMember: member)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)

                        Button(role: .destructive) {
                            if let id = assignment.id {
                                Task { await state.unassignMember(assignmentId: id, memberId: member.id) }
                            }
                        } label: {
                            Image(systemName: "minus.circle")
                        }
                        .buttonStyle(.borderless)
                    }
                }
            }

            if assignment.vacantSlots > 0 {
                Button {
                    candidateSheetTarget = CandidateTarget(assignment: assignment, replacingMember: nil)
                } label: {
                    Label(
                        state.isJapanese
                            ? "空き枠に割り当て（残り\(assignment.vacantSlots)名）"
                            : "Assign to vacant slot (\(assignment.vacantSlots) left)",
                        systemImage: "plus.circle"
                    )
                    .font(.subheadline)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func groupLabel(_ gradeGroup: String) -> String {
        switch gradeGroup {
        case "UPPER": return state.isJapanese ? "高学年（4〜6年）" : "Upper (4-6)"
        case "LOWER": return state.isJapanese ? "低学年（1〜3年）" : "Lower (1-3)"
        default: return state.isJapanese ? "合同クラス" : "Combined Class"
        }
    }
}

private struct CandidatePickerSheet: View {
    @Environment(AppState.self) private var state
    @Environment(\.dismiss) private var dismiss
    let target: AssignmentsView.CandidateTarget

    @State private var candidates: [AssignmentCandidateDTO] = []
    @State private var includeNonRecommended = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            List {
                Toggle(
                    state.isJapanese ? "非推奨候補も表示" : "Show non-recommended",
                    isOn: $includeNonRecommended
                )
                .onChange(of: includeNonRecommended) {
                    Task { await loadCandidates() }
                }

                if let errorMessage {
                    Text(errorMessage).foregroundStyle(.red).font(.footnote)
                }

                ForEach(candidates) { candidate in
                    Button {
                        Task {
                            await applySelection(candidate)
                            dismiss()
                        }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(candidate.name).foregroundStyle(.primary)
                                    if candidate.excludeFromAutoAssign {
                                        Text(state.isJapanese ? "手動のみ" : "Manual only")
                                            .font(.caption2)
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 2)
                                            .background(.orange.opacity(0.2))
                                            .foregroundStyle(.orange)
                                            .clipShape(Capsule())
                                    }
                                    if candidate.recommended {
                                        Image(systemName: "checkmark.seal.fill")
                                            .foregroundStyle(.green)
                                            .font(.caption)
                                    }
                                }
                                if !candidate.warnings.isEmpty {
                                    Text(candidate.localizedWarnings(isJapanese: state.isJapanese).joined(separator: " / "))
                                        .font(.caption2)
                                        .foregroundStyle(.orange)
                                }
                            }
                            Spacer()
                            Text("\(candidate.count)\(state.isJapanese ? "回" : "x")")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle(
                target.replacingMember != nil
                    ? (state.isJapanese ? "交代候補を選択" : "Select Replacement")
                    : (state.isJapanese ? "追加メンバーを選択" : "Select Member")
            )
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(state.isJapanese ? "閉じる" : "Close") { dismiss() }
                }
            }
            .task {
                await loadCandidates()
            }
        }
    }

    private func loadCandidates() async {
        do {
            let client = try state.makeClient()
            let sameDayIds = state.assignments
                .filter { $0.date == target.assignment.date }
                .flatMap { $0.members.map(\.id) }
            let partnerIds = target.assignment.members
                .map(\.id)
                .filter { $0 != target.replacingMember?.id }
            let role = target.assignment.gradeGroup == "MIXED" ? "" : target.assignment.gradeGroup
            candidates = try await client.listAssignmentCandidates(
                date: target.assignment.date,
                excludeIds: sameDayIds,
                partnerIds: partnerIds,
                role: role,
                includeNonRecommended: includeNonRecommended
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func applySelection(_ candidate: AssignmentCandidateDTO) async {
        if let assignmentId = target.assignment.id {
            if let old = target.replacingMember {
                await state.adjustAssignment(assignmentId: assignmentId, oldMemberId: old.id, newMemberId: candidate.id)
            } else {
                await state.assignToVacantSlot(assignmentId: assignmentId, memberId: candidate.id)
            }
        } else {
            await state.createAssignmentGroup(
                scheduleId: target.assignment.scheduleId,
                groupNumber: target.assignment.groupNumber,
                memberId: candidate.id
            )
        }
    }
}

private struct LineMessageSheet: View {
    @Environment(\.dismiss) private var dismiss
    let text: String
    let isJapanese: Bool
    @State private var copied = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                ScrollView {
                    Text(text.isEmpty ? (isJapanese ? "出力データがありません" : "No text available") : text)
                        .font(.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding()
                }
                .background(.secondary.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 12))

                HStack {
                    Button {
                        #if canImport(UIKit)
                        UIPasteboard.general.string = text
                        #endif
                        copied = true
                    } label: {
                        Label(
                            copied ? (isJapanese ? "コピーしました" : "Copied") : (isJapanese ? "コピー" : "Copy"),
                            systemImage: copied ? "checkmark" : "doc.on.doc"
                        )
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)

                    ShareLink(item: text) {
                        Label(isJapanese ? "共有" : "Share", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .padding()
            .navigationTitle(isJapanese ? "LINE まとめ文章" : "LINE Message")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isJapanese ? "閉じる" : "Close") { dismiss() }
                }
            }
        }
    }
}

private struct AssignmentCountsSheet: View {
    @Environment(\.dismiss) private var dismiss
    let counts: AssignmentCountsResponseDTO?
    let isJapanese: Bool

    var body: some View {
        NavigationStack {
            List {
                if let counts {
                    Section(isJapanese ? String(format: "%d年度 サマリー", counts.fiscalYear) : String(format: "FY %d Summary", counts.fiscalYear)) {
                        LabeledContent(isJapanese ? "平均回数" : "Average", value: String(format: "%.1f", counts.summary.average))
                        LabeledContent(isJapanese ? "最多" : "Max", value: "\(counts.summary.max.memberName) (\(counts.summary.max.count))")
                        LabeledContent(isJapanese ? "最少" : "Min", value: "\(counts.summary.min.memberName) (\(counts.summary.min.count))")
                        LabeledContent(isJapanese ? "未割り当て週" : "Unassigned Weeks", value: "\(counts.unassignedWeeks)")
                    }
                    Section(isJapanese ? "メンバー別" : "By Member") {
                        ForEach(counts.members) { m in
                            HStack {
                                Text(m.name)
                                Spacer()
                                Text("\(m.count)").monospacedDigit().bold()
                            }
                        }
                    }
                } else {
                    Text(isJapanese ? "データがありません" : "No data")
                }
            }
            .navigationTitle(isJapanese ? "担当回数" : "Assignment Counts")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(isJapanese ? "閉じる" : "Close") { dismiss() }
                }
            }
        }
    }
}
