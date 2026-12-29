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
                        showingLineSheet = true
                    } label: {
                        Image(systemName: "square.and.arrow.up")
                    }
                    .accessibilityLabel(state.isJapanese ? "LINE用にコピー" : "Copy for LINE")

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
                LineMessageSheet(
                    initialYear: state.selectedYear,
                    initialMonth: state.selectedMonth
                )
                .environment(state)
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
        let note = sched?.localizedNote(isJapanese: state.isJapanese)
        return VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(date).font(.subheadline.bold())
                if let eventName, !eventName.isEmpty {
                    Text("・\(eventName)").font(.caption).foregroundStyle(.secondary)
                }
                if sched?.isEbt == true {
                    Text("EBT").font(.caption2).padding(.horizontal, 6).padding(.vertical, 2)
                        .background(.purple.opacity(0.15)).clipShape(Capsule())
                }
            }
            if let note {
                Text("📝 \(note)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .textCase(nil)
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
        errorMessage = nil
        do {
            let sameDayIds = state.assignments
                .filter { $0.date == target.assignment.date }
                .flatMap { $0.members.map(\.id) }
            let partnerIds = target.assignment.members
                .map(\.id)
                .filter { $0 != target.replacingMember?.id }
            let role = target.assignment.gradeGroup == "MIXED" ? "" : target.assignment.gradeGroup
            candidates = try await state.performClientCall { client in
                try await client.listAssignmentCandidates(
                    date: target.assignment.date,
                    excludeIds: sameDayIds,
                    partnerIds: partnerIds,
                    role: role,
                    includeNonRecommended: includeNonRecommended
                )
            }
        } catch {
            if error is CancellationError || (error as? URLError)?.code == .cancelled || Task.isCancelled {
                return
            }
            errorMessage = state.formatErrorMessage(error)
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

struct LineMessageSheet: View {
    @Environment(AppState.self) private var state
    @Environment(\.dismiss) private var dismiss

    @State private var startYear: Int
    @State private var startMonth: Int
    @State private var range: LineExportRange = .oneMonth
    @State private var exportLang: LineExportLang = .both
    @State private var generatedText = ""
    @State private var draftText = ""
    @State private var resultMeta: LineMessageResponseDTO?
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var copied = false
    @State private var reloadTrigger = 0
    @State private var activeRequestID = UUID()

    init(initialYear: Int, initialMonth: Int) {
        _startYear = State(initialValue: initialYear)
        _startMonth = State(initialValue: initialMonth)
    }

    private var yearOptions: [Int] {
        let currentYear = Calendar.current.component(.year, from: Date())
        let minY = min(startYear, currentYear) - 1
        let maxY = max(startYear, currentYear) + 2
        return Array(minY...maxY)
    }

    private var isEdited: Bool {
        draftText != generatedText
    }

    private var hasTextToShare: Bool {
        !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var loadTaskId: String {
        "\(startYear)-\(startMonth)-\(range.rawValue)-\(exportLang.rawValue)-\(reloadTrigger)"
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                // 開始月・期間・言語コントロール
                VStack(spacing: 10) {
                    HStack {
                        Text(state.isJapanese ? "開始月" : "Start")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)

                        Spacer()

                        Picker(state.isJapanese ? "年" : "Year", selection: $startYear) {
                            ForEach(yearOptions, id: \.self) { y in
                                Text(state.isJapanese ? "\(y)年" : String(y)).tag(y)
                            }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()

                        Picker(state.isJapanese ? "月" : "Month", selection: $startMonth) {
                            ForEach(1...12, id: \.self) { m in
                                Text(state.isJapanese ? "\(m)月" : "\(m)").tag(m)
                            }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()
                    }

                    Picker(state.isJapanese ? "期間" : "Period", selection: $range) {
                        ForEach(LineExportRange.allCases) { option in
                            Text(option.localizedTitle(isJapanese: state.isJapanese)).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)

                    Picker(state.isJapanese ? "言語" : "Language", selection: $exportLang) {
                        ForEach(LineExportLang.allCases) { option in
                            Text(option.localizedTitle(isJapanese: state.isJapanese)).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)
                }
                .padding(12)
                .background(.secondary.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 12))

                // 対象期間サマリー + 元に戻す
                HStack(alignment: .center, spacing: 8) {
                    if let summary = resultMeta?.localizedRangeSummary(isJapanese: state.isJapanese) {
                        Text(summary)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(resultMeta?.monthCount == 0 ? .orange : .secondary)
                    } else {
                        Text(state.isJapanese ? "コピー前に直接編集できます" : "You can edit before copying")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    Spacer()

                    if isEdited {
                        Button {
                            draftText = generatedText
                        } label: {
                            Label(
                                state.isJapanese ? "元に戻す" : "Reset",
                                systemImage: "arrow.uturn.backward"
                            )
                            .font(.caption)
                        }
                        .buttonStyle(.borderless)
                    }
                }

                ZStack {
                    if let errorMessage, !isLoading {
                        ScrollView {
                            VStack(spacing: 14) {
                                Image(systemName: "wifi.exclamationmark")
                                    .font(.system(size: 32))
                                    .foregroundStyle(.red)

                                Text(
                                    state.isJapanese
                                        ? "LINE用テキストを取得できませんでした"
                                        : "Failed to Load LINE Message"
                                )
                                .font(.headline)
                                .multilineTextAlignment(.center)

                                Text(errorMessage)
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, alignment: .leading)

                                Button {
                                    reloadTrigger += 1
                                } label: {
                                    Label(
                                        state.isJapanese ? "再試行" : "Retry",
                                        systemImage: "arrow.clockwise"
                                    )
                                    .frame(maxWidth: .infinity)
                                }
                                .buttonStyle(.borderedProminent)
                            }
                            .padding(16)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(.red.opacity(0.06))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .strokeBorder(.red.opacity(0.3), lineWidth: 1)
                        )
                    } else if !isLoading && !hasTextToShare {
                        VStack(spacing: 12) {
                            Image(systemName: "doc.text")
                                .font(.system(size: 28))
                                .foregroundStyle(.secondary)
                            Text(
                                resultMeta?.localizedRangeSummary(isJapanese: state.isJapanese)
                                    ?? (state.isJapanese
                                        ? "表示できるテキストがありません"
                                        : "No text available to display")
                            )
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                            Button {
                                reloadTrigger += 1
                            } label: {
                                Label(
                                    state.isJapanese ? "再読み込み" : "Reload",
                                    systemImage: "arrow.clockwise"
                                )
                            }
                            .buttonStyle(.bordered)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(.secondary.opacity(0.08))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(
                            RoundedRectangle(cornerRadius: 12)
                                .strokeBorder(.secondary.opacity(0.2), lineWidth: 1)
                        )
                    } else {
                        TextEditor(text: $draftText)
                            .font(.system(.footnote, design: .monospaced))
                            .scrollContentBackground(.hidden)
                            .padding(8)
                            .background(.secondary.opacity(0.08))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .strokeBorder(.secondary.opacity(0.2), lineWidth: 1)
                            )
                            .disabled(isLoading)
                    }

                    if isLoading {
                        VStack(spacing: 8) {
                            ProgressView()
                            Text(state.isJapanese ? "サーバーから取得中..." : "Loading from server...")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .padding(16)
                        .background(.ultraThinMaterial)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }

                HStack {
                    Button {
                        #if canImport(UIKit)
                        UIPasteboard.general.string = draftText
                        #endif
                        copied = true
                        Task {
                            try? await Task.sleep(for: .seconds(2))
                            copied = false
                        }
                    } label: {
                        Label(
                            copied ? (state.isJapanese ? "コピーしました" : "Copied") : (state.isJapanese ? "コピー" : "Copy"),
                            systemImage: copied ? "checkmark" : "doc.on.doc"
                        )
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(isLoading || !hasTextToShare)

                    ShareLink(item: draftText) {
                        Label(state.isJapanese ? "共有" : "Share", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .disabled(isLoading || !hasTextToShare)
                }
            }
            .padding()
            .navigationTitle(state.isJapanese ? "LINE用にコピー" : "Copy for LINE")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(state.isJapanese ? "閉じる" : "Close") { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        reloadTrigger += 1
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .accessibilityLabel(state.isJapanese ? "再試行" : "Retry")
                    .disabled(isLoading)
                }
            }
            .task(id: loadTaskId) {
                await reloadLineText()
            }
        }
    }

    private func reloadLineText() async {
        let requestID = UUID()
        activeRequestID = requestID
        isLoading = true
        errorMessage = nil
        copied = false

        do {
            let res = try await state.fetchLineMessage(
                year: startYear,
                month: startMonth,
                lang: exportLang,
                range: range
            )
            guard activeRequestID == requestID, !Task.isCancelled else { return }
            generatedText = res.text
            draftText = res.text
            resultMeta = res
            isLoading = false
        } catch {
            guard activeRequestID == requestID else { return }
            if Task.isCancelled { return }
            errorMessage = state.formatErrorMessage(error)
            generatedText = ""
            draftText = ""
            resultMeta = nil
            isLoading = false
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
                    Section(
                        header: Text(
                            isJapanese
                                ? String(format: "%d年度 サマリー", counts.fiscalYear)
                                : String(format: "FY %d Summary", counts.fiscalYear)
                        ),
                        footer: Text(
                            isJapanese
                                ? "本日までの実績のみ集計しています（未来の予定は含みません）。"
                                : "Includes past and today's assignments only (future dates excluded)."
                        )
                    ) {
                        LabeledContent(isJapanese ? "平均回数" : "Average", value: String(format: "%.1f", counts.summary.average))
                        LabeledContent(isJapanese ? "最多" : "Max", value: "\(counts.summary.max.memberName) (\(counts.summary.max.count))")
                        LabeledContent(isJapanese ? "最少" : "Min", value: "\(counts.summary.min.memberName) (\(counts.summary.min.count))")
                        LabeledContent(isJapanese ? "未割り当て週" : "Unassigned Weeks", value: "\(counts.unassignedWeeks)")
                    }
                    Section(isJapanese ? "メンバー別" : "By Member") {
                        ForEach(counts.members) { m in
                            DisclosureGroup {
                                VStack(alignment: .leading, spacing: 6) {
                                    let actual = m.assignedDates ?? []
                                    let upcoming = m.upcomingDates ?? []
                                    if actual.isEmpty && upcoming.isEmpty {
                                        Text(isJapanese ? "担当なし" : "No assignments")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    } else {
                                        Text(
                                            (isJapanese ? "実績 (\(actual.count)): " : "Past (\(actual.count)): ")
                                                + (actual.isEmpty
                                                    ? (isJapanese ? "なし" : "None")
                                                    : actual.map { formatShortDate($0) }.joined(separator: ", "))
                                        )
                                        .font(.caption)
                                        .foregroundStyle(.secondary)

                                        if !upcoming.isEmpty {
                                            Text(
                                                (isJapanese ? "予定 (\(upcoming.count)): " : "Upcoming (\(upcoming.count)): ")
                                                    + upcoming.map { formatShortDate($0) }.joined(separator: ", ")
                                            )
                                            .font(.caption)
                                            .foregroundStyle(.blue)
                                        }
                                    }
                                }
                                .padding(.vertical, 2)
                            } label: {
                                HStack {
                                    Text(m.name)
                                    Spacer()
                                    Text("\(m.count)").monospacedDigit().bold()
                                }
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

    private func formatShortDate(_ entry: AssignedDateEntryDTO) -> String {
        let parts = entry.date.split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]) else {
            return entry.date
        }
        let g = entry.groupNumber > 0 ? "(G\(entry.groupNumber))" : ""
        return "\(m)/\(d)\(g)"
    }
}
