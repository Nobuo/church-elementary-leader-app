import Foundation
import Observation
import LeaderMCPCore

@MainActor
@Observable
final class AppState {
    private static let endpointKey = "mcp_endpoint_url"
    private static let fallbackEndpointKey = "mcp_fallback_endpoint_url"
    private static let languageKey = "app_language"

    var endpointURLString: String {
        didSet { UserDefaults.standard.set(endpointURLString, forKey: Self.endpointKey) }
    }
    var fallbackEndpointURLString: String {
        didSet { UserDefaults.standard.set(fallbackEndpointURLString, forKey: Self.fallbackEndpointKey) }
    }
    var authToken: String {
        didSet { KeychainStore.saveToken(authToken) }
    }
    var language: String {
        didSet {
            UserDefaults.standard.set(language, forKey: Self.languageKey)
            syncToWatch()
        }
    }

    var selectedYear: Int
    var selectedMonth: Int

    var members: [MemberDTO] = []
    var schedules: [ScheduleDTO] = []
    var assignments: [AssignmentDTO] = []
    var violations: [ConstraintViolationDTO] = []
    var assignmentCounts: AssignmentCountsResponseDTO?
    var historyEntries: [HistoryEntryDTO] = []
    var lineMessage: String = ""
    var lineMessageResult: LineMessageResponseDTO?

    var isLoading = false
    var isOfflineFallback = false
    var lastError: String?
    var connectionStatusMessage: String?
    var watchSyncStatusMessage: String?

    private let cache = LocalCache()

    init() {
        let now = Date()
        let cal = Calendar.current
        self.selectedYear = cal.component(.year, from: now)
        self.selectedMonth = cal.component(.month, from: now)
        self.endpointURLString = UserDefaults.standard.string(forKey: Self.endpointKey) ?? "http://192.168.1.10:3456/mcp"
        self.fallbackEndpointURLString = UserDefaults.standard.string(forKey: Self.fallbackEndpointKey) ?? ""
        self.authToken = KeychainStore.loadToken()
        self.language = UserDefaults.standard.string(forKey: Self.languageKey) ?? "ja"
        WatchSessionManager.shared.activate()
        loadCachedData()
        syncToWatch()
    }

    var isJapanese: Bool { language == "ja" }

    var currentFiscalYear: Int {
        selectedMonth >= 4 ? selectedYear : selectedYear - 1
    }

    var configuredEndpointsDescription: String {
        let primary = (try? MCPClient.normalizeEndpointURL(from: endpointURLString).absoluteString)
            ?? endpointURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedFallback = fallbackEndpointURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedFallback.isEmpty else { return primary }
        let fallback = (try? MCPClient.normalizeEndpointURL(from: trimmedFallback).absoluteString)
            ?? trimmedFallback
        if fallback == primary { return primary }
        return "\(primary) / \(fallback)"
    }

    func makeClient() throws -> MCPClient {
        try MCPClient(endpointString: endpointURLString, authToken: authToken)
    }

    func performClientCall<T>(_ operation: (MCPClient) async throws -> T) async throws -> T {
        try await MCPClient.executeWithFallback(
            primaryURLString: endpointURLString,
            fallbackURLString: fallbackEndpointURLString,
            authToken: authToken,
            operation: operation
        )
    }

    func formatErrorMessage(_ error: Error) -> String {
        MCPClientError.userFacingMessage(
            for: error,
            endpoint: configuredEndpointsDescription,
            isJapanese: isJapanese
        )
    }

    func shiftMonth(by delta: Int) {
        var comps = DateComponents()
        comps.year = selectedYear
        comps.month = selectedMonth
        comps.day = 1
        let cal = Calendar.current
        if let base = cal.date(from: comps),
           let shifted = cal.date(byAdding: .month, value: delta, to: base) {
            selectedYear = cal.component(.year, from: shifted)
            selectedMonth = cal.component(.month, from: shifted)
        }
        loadCachedMonthData()
    }

    // MARK: - Cache

    private func monthKey(_ prefix: String) -> String {
        "\(prefix)_\(selectedYear)_\(selectedMonth)"
    }

    private func loadCachedData() {
        if let cachedMembers = cache.load([MemberDTO].self, forKey: "members_all") {
            members = cachedMembers
        }
        loadCachedMonthData()
    }

    private func loadCachedMonthData() {
        schedules = cache.load([ScheduleDTO].self, forKey: monthKey("schedules")) ?? []
        if let cachedAssignments = cache.load(AssignmentsResponseDTO.self, forKey: monthKey("assignments")) {
            assignments = cachedAssignments.assignments
            violations = cachedAssignments.violations
        } else {
            assignments = []
            violations = []
        }
        assignmentCounts = cache.load(AssignmentCountsResponseDTO.self, forKey: "counts_\(currentFiscalYear)")
    }

    func clearCache() {
        cache.clearAll()
        loadCachedData()
        syncToWatch()
    }

    // MARK: - Apple Watch Sync

    /// 今月・翌月・選択中の月のキャッシュをまとめて Apple Watch へ同期する。
    func syncToWatch() {
        let cal = Calendar.current
        let now = Date()
        var targetMonths: [(Int, Int)] = []

        let curY = cal.component(.year, from: now)
        let curM = cal.component(.month, from: now)
        targetMonths.append((curY, curM))

        if let nextMonthDate = cal.date(byAdding: .month, value: 1, to: now) {
            targetMonths.append((
                cal.component(.year, from: nextMonthDate),
                cal.component(.month, from: nextMonthDate)
            ))
        }

        if !targetMonths.contains(where: { $0.0 == selectedYear && $0.1 == selectedMonth }) {
            targetMonths.append((selectedYear, selectedMonth))
        }

        var schedulesByDate: [String: ScheduleDTO] = [:]
        var assignmentsById: [String: AssignmentDTO] = [:]

        for (y, m) in targetMonths {
            if let cachedScheds = cache.load([ScheduleDTO].self, forKey: "schedules_\(y)_\(m)") {
                for s in cachedScheds {
                    schedulesByDate[s.date] = s
                }
            }
            if let cachedAssigns = cache.load(AssignmentsResponseDTO.self, forKey: "assignments_\(y)_\(m)") {
                for a in cachedAssigns.assignments {
                    assignmentsById[a.stableId] = a
                }
            }
        }

        let payload = WatchSyncPayload(
            updatedAt: now,
            language: language,
            schedules: schedulesByDate.values.sorted { $0.date < $1.date },
            assignments: assignmentsById.values.sorted {
                if $0.date != $1.date { return $0.date < $1.date }
                return $0.groupNumber < $1.groupNumber
            }
        )
        watchSyncStatusMessage = WatchSessionManager.shared.sync(payload: payload, isJapanese: isJapanese)
    }

    // MARK: - Connection Test

    func testConnection() async {
        isLoading = true
        lastError = nil
        connectionStatusMessage = nil
        defer { isLoading = false }

        do {
            let (initRes, tools, connectedURL) = try await performClientCall { client in
                let initRes = try await client.initialize()
                let tools = try await client.listTools()
                return (initRes, tools, client.endpointURL.absoluteString)
            }
            connectionStatusMessage = isJapanese
                ? "接続成功: \(initRes.serverInfo.name) v\(initRes.serverInfo.version)（ツール \(tools.count)件 / \(connectedURL)）"
                : "Connected: \(initRes.serverInfo.name) v\(initRes.serverInfo.version) (\(tools.count) tools / \(connectedURL))"
            isOfflineFallback = false
        } catch {
            lastError = formatErrorMessage(error)
        }
    }

    // MARK: - Fetch via MCP

    func refreshMembers(activeOnly: Bool = false) async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            let fetched = try await performClientCall { client in
                try await client.listMembers(activeOnly: activeOnly)
            }
            members = fetched
            cache.save(fetched, forKey: "members_all")
            isOfflineFallback = false
        } catch {
            isOfflineFallback = true
            lastError = formatErrorMessage(error)
        }
    }

    func refreshSchedules() async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            let fetched = try await performClientCall { client in
                try await client.listSchedules(year: selectedYear, month: selectedMonth)
            }
            schedules = fetched
            cache.save(fetched, forKey: monthKey("schedules"))
            isOfflineFallback = false
            syncToWatch()
        } catch {
            isOfflineFallback = true
            lastError = formatErrorMessage(error)
        }
    }

    func refreshAssignments() async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            let (fetchedSchedules, fetchedAssignments, fetchedCounts) = try await performClientCall { client in
                async let schedTask = client.listSchedules(year: selectedYear, month: selectedMonth)
                async let assignTask = client.listAssignments(year: selectedYear, month: selectedMonth)
                async let countsTask = client.getAssignmentCounts(fiscalYear: currentFiscalYear)
                return try await (schedTask, assignTask, countsTask)
            }
            schedules = fetchedSchedules
            assignments = fetchedAssignments
            violations = []
            assignmentCounts = fetchedCounts

            cache.save(fetchedSchedules, forKey: monthKey("schedules"))
            cache.save(AssignmentsResponseDTO(assignments: fetchedAssignments), forKey: monthKey("assignments"))
            cache.save(fetchedCounts, forKey: "counts_\(currentFiscalYear)")
            isOfflineFallback = false
            syncToWatch()
        } catch {
            isOfflineFallback = true
            lastError = formatErrorMessage(error)
        }
    }

    func fetchLineMessage(
        year: Int,
        month: Int,
        lang: LineExportLang = .both,
        range: LineExportRange = .oneMonth
    ) async throws -> LineMessageResponseDTO {
        let result = try await performClientCall { client in
            try await client.exportLineMessageResult(
                year: year,
                month: month,
                lang: lang,
                range: range
            )
        }
        lineMessage = result.text
        lineMessageResult = result
        return result
    }

    func loadLineMessage(
        lang: LineExportLang = .both,
        range: LineExportRange = .oneMonth
    ) async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            _ = try await fetchLineMessage(
                year: selectedYear,
                month: selectedMonth,
                lang: lang,
                range: range
            )
        } catch {
            lastError = formatErrorMessage(error)
        }
    }

    // MARK: - Mutations via MCP

    func generateSchedules() async {
        await runMutation { client in
            let generated = try await client.generateMonthlySchedule(year: self.selectedYear, month: self.selectedMonth)
            self.schedules = generated
            self.cache.save(generated, forKey: self.monthKey("schedules"))
        }
    }

    func toggleScheduleFlag(id: String, flag: String) async {
        await runMutation { client in
            let updated = try await client.toggleScheduleFlag(id: id, flag: flag)
            if let idx = self.schedules.firstIndex(where: { $0.id == updated.id }) {
                self.schedules[idx] = updated
                self.cache.save(self.schedules, forKey: self.monthKey("schedules"))
            }
        }
    }

    func updateEventName(id: String, nameJa: String?, nameEn: String?) async {
        await runMutation { client in
            let updated = try await client.setScheduleEventName(id: id, eventNameJa: nameJa, eventNameEn: nameEn)
            if let idx = self.schedules.firstIndex(where: { $0.id == updated.id }) {
                self.schedules[idx] = updated
                self.cache.save(self.schedules, forKey: self.monthKey("schedules"))
            }
        }
    }

    func updateScheduleNote(id: String, noteJa: String?, noteEn: String?) async {
        await runMutation { client in
            let updated = try await client.setScheduleNote(id: id, noteJa: noteJa, noteEn: noteEn)
            if let idx = self.schedules.firstIndex(where: { $0.id == updated.id }) {
                self.schedules[idx] = updated
                self.cache.save(self.schedules, forKey: self.monthKey("schedules"))
            }
        }
    }

    func updateLeaderCount(id: String, leaderCount: Int) async {
        await runMutation { client in
            let updated = try await client.updateScheduleLeaderCount(id: id, leaderCount: leaderCount)
            if let idx = self.schedules.firstIndex(where: { $0.id == updated.id }) {
                self.schedules[idx] = updated
                self.cache.save(self.schedules, forKey: self.monthKey("schedules"))
            }
        }
    }

    func generateAssignments() async {
        await runMutation { client in
            let res = try await client.generateMonthlyAssignments(year: self.selectedYear, month: self.selectedMonth)
            let latest = try await client.listAssignments(year: self.selectedYear, month: self.selectedMonth)
            let counts = try await client.getAssignmentCounts(fiscalYear: self.currentFiscalYear)
            self.assignments = latest
            self.violations = res.violations
            self.assignmentCounts = counts
            self.cache.save(
                AssignmentsResponseDTO(assignments: latest, violations: res.violations, message: res.message),
                forKey: self.monthKey("assignments")
            )
            self.cache.save(counts, forKey: "counts_\(self.currentFiscalYear)")
        }
    }

    func adjustAssignment(assignmentId: String, oldMemberId: String, newMemberId: String) async {
        await runMutation { client in
            let res = try await client.adjustAssignment(assignmentId: assignmentId, oldMemberId: oldMemberId, newMemberId: newMemberId)
            let latest = try await client.listAssignments(year: self.selectedYear, month: self.selectedMonth)
            let counts = try await client.getAssignmentCounts(fiscalYear: self.currentFiscalYear)
            self.assignments = latest
            self.violations = res.violations
            self.assignmentCounts = counts
            self.cache.save(
                AssignmentsResponseDTO(assignments: latest, violations: res.violations),
                forKey: self.monthKey("assignments")
            )
            self.cache.save(counts, forKey: "counts_\(self.currentFiscalYear)")
        }
    }

    func unassignMember(assignmentId: String, memberId: String) async {
        await runMutation { client in
            _ = try await client.unassignMember(assignmentId: assignmentId, memberId: memberId)
            let latest = try await client.listAssignments(year: self.selectedYear, month: self.selectedMonth)
            let counts = try await client.getAssignmentCounts(fiscalYear: self.currentFiscalYear)
            self.assignments = latest
            self.violations = []
            self.assignmentCounts = counts
            self.cache.save(
                AssignmentsResponseDTO(assignments: latest),
                forKey: self.monthKey("assignments")
            )
            self.cache.save(counts, forKey: "counts_\(self.currentFiscalYear)")
        }
    }

    func assignToVacantSlot(assignmentId: String, memberId: String) async {
        await runMutation { client in
            let res = try await client.assignToVacantSlot(assignmentId: assignmentId, memberId: memberId)
            let latest = try await client.listAssignments(year: self.selectedYear, month: self.selectedMonth)
            let counts = try await client.getAssignmentCounts(fiscalYear: self.currentFiscalYear)
            self.assignments = latest
            self.violations = res.violations
            self.assignmentCounts = counts
            self.cache.save(
                AssignmentsResponseDTO(assignments: latest, violations: res.violations),
                forKey: self.monthKey("assignments")
            )
            self.cache.save(counts, forKey: "counts_\(self.currentFiscalYear)")
        }
    }

    func createAssignmentGroup(scheduleId: String, groupNumber: Int, memberId: String) async {
        await runMutation { client in
            let res = try await client.createAssignmentGroup(scheduleId: scheduleId, groupNumber: groupNumber, memberId: memberId)
            let latest = try await client.listAssignments(year: self.selectedYear, month: self.selectedMonth)
            let counts = try await client.getAssignmentCounts(fiscalYear: self.currentFiscalYear)
            self.assignments = latest
            self.violations = res.violations
            self.assignmentCounts = counts
            self.cache.save(
                AssignmentsResponseDTO(assignments: latest, violations: res.violations),
                forKey: self.monthKey("assignments")
            )
            self.cache.save(counts, forKey: "counts_\(self.currentFiscalYear)")
        }
    }

    func registerMember(
        name: String,
        gender: String,
        language: String,
        gradeGroup: String,
        memberType: String,
        sameGenderOnly: Bool,
        excludeFromAutoAssign: Bool = false,
        notes: String
    ) async {
        await runMutation { client in
            let created = try await client.registerMember(
                name: name,
                gender: gender,
                language: language,
                gradeGroup: gradeGroup,
                memberType: memberType,
                sameGenderOnly: sameGenderOnly,
                excludeFromAutoAssign: excludeFromAutoAssign,
                notes: notes
            )
            self.members.append(created)
            self.cache.save(self.members, forKey: "members_all")
        }
    }

    func toggleMemberExcludeFromAutoAssign(_ member: MemberDTO) async {
        await runMutation { client in
            let updated = try await client.updateMember(
                id: member.id,
                excludeFromAutoAssign: !member.excludeFromAutoAssign
            )
            if let idx = self.members.firstIndex(where: { $0.id == updated.id }) {
                self.members[idx] = updated
                self.cache.save(self.members, forKey: "members_all")
            }
        }
    }

    func toggleMemberActive(_ member: MemberDTO) async {
        await runMutation { client in
            let updated = member.isActive
                ? try await client.deactivateMember(id: member.id)
                : try await client.reactivateMember(id: member.id)
            if let idx = self.members.firstIndex(where: { $0.id == updated.id }) {
                self.members[idx] = updated
                self.cache.save(self.members, forKey: "members_all")
            }
        }
    }

    // MARK: - History

    func refreshHistory(limit: Int = 50) async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            historyEntries = try await performClientCall { client in
                try await client.listHistory(limit: limit)
            }
            isOfflineFallback = false
        } catch {
            lastError = formatErrorMessage(error)
        }
    }

    func restoreHistory(id: Int) async -> RestoreHistoryResponseDTO? {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            let (res, m, s, a, c, h) = try await performClientCall { client in
                let res = try await client.restoreHistory(id: id)
                // 復元後の最新データをすべてのタブに反映
                async let membersTask = client.listMembers(activeOnly: false)
                async let schedulesTask = client.listSchedules(year: selectedYear, month: selectedMonth)
                async let assignmentsTask = client.listAssignments(year: selectedYear, month: selectedMonth)
                async let countsTask = client.getAssignmentCounts(fiscalYear: currentFiscalYear)
                async let historyTask = client.listHistory(limit: 50)
                let (m, s, a, c, h) = try await (membersTask, schedulesTask, assignmentsTask, countsTask, historyTask)
                return (res, m, s, a, c, h)
            }
            members = m
            schedules = s
            assignments = a
            violations = []
            assignmentCounts = c
            historyEntries = h

            cache.save(m, forKey: "members_all")
            cache.save(s, forKey: monthKey("schedules"))
            cache.save(AssignmentsResponseDTO(assignments: a), forKey: monthKey("assignments"))
            cache.save(c, forKey: "counts_\(currentFiscalYear)")
            isOfflineFallback = false
            syncToWatch()
            return res
        } catch {
            lastError = formatErrorMessage(error)
            return nil
        }
    }

    private func runMutation(_ action: (MCPClient) async throws -> Void) async {
        isLoading = true
        lastError = nil
        defer { isLoading = false }

        do {
            try await performClientCall { client in
                try await action(client)
            }
            isOfflineFallback = false
            syncToWatch()
        } catch {
            lastError = formatErrorMessage(error)
        }
    }
}
