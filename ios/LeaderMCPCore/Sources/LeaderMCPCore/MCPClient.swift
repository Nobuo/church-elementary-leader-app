import Foundation

public enum MCPClientError: Error, LocalizedError, Equatable {
    case invalidEndpointURL
    case unauthorized
    case httpError(Int, String)
    case rpcError(Int, String)
    case toolError(String)
    case decodingError(String)

    public var errorDescription: String? {
        switch self {
        case .invalidEndpointURL:
            return "Invalid MCP server URL"
        case .unauthorized:
            return "Unauthorized: check your shared MCP auth token"
        case .httpError(let status, let body):
            return "HTTP \(status): \(body)"
        case .rpcError(let code, let message):
            return "MCP RPC error (\(code)): \(message)"
        case .toolError(let message):
            return message
        case .decodingError(let message):
            return "Failed to decode MCP response: \(message)"
        }
    }
}

private struct JSONRPCErrorObject: Decodable {
    let code: Int
    let message: String
}

private struct JSONRPCResponseEnvelope<T: Decodable>: Decodable {
    let jsonrpc: String
    let id: Int?
    let result: T?
    let error: JSONRPCErrorObject?
}

private struct MCPTextContent: Decodable {
    let type: String
    let text: String
}

private struct MCPToolCallResultEnvelope: Decodable {
    let content: [MCPTextContent]
    let isError: Bool?
}

/// Wi-Fi 経由で Mac サーバーの `/mcp` エンドポイントに接続する Streamable HTTP MCP クライアント。
public final class MCPClient: @unchecked Sendable {
    public let endpointURL: URL
    public let authToken: String
    private let session: URLSession
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    private var nextRequestId: Int = 1
    private let lock = NSLock()

    public init(endpointURL: URL, authToken: String, session: URLSession = .shared) {
        self.endpointURL = endpointURL
        self.authToken = authToken
        self.session = session
    }

    public convenience init(endpointString: String, authToken: String, session: URLSession = .shared) throws {
        guard let url = URL(string: endpointString.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme,
              (scheme == "http" || scheme == "https"),
              url.host != nil else {
            throw MCPClientError.invalidEndpointURL
        }
        self.init(endpointURL: url, authToken: authToken, session: session)
    }

    private func allocateId() -> Int {
        lock.lock()
        defer { lock.unlock() }
        let id = nextRequestId
        nextRequestId += 1
        return id
    }

    private func sendRPC<ResultType: Decodable>(
        method: String,
        params: [String: Any]? = nil
    ) async throws -> ResultType {
        var payload: [String: Any] = [
            "jsonrpc": "2.0",
            "id": allocateId(),
            "method": method
        ]
        if let params {
            payload["params"] = params
        }

        var request = URLRequest(url: endpointURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 15
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw MCPClientError.httpError(-1, "Non-HTTP response")
        }

        if http.statusCode == 401 {
            throw MCPClientError.unauthorized
        }
        guard (200...299).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? ""
            throw MCPClientError.httpError(http.statusCode, text)
        }

        let envelope: JSONRPCResponseEnvelope<ResultType>
        do {
            envelope = try decoder.decode(JSONRPCResponseEnvelope<ResultType>.self, from: data)
        } catch {
            throw MCPClientError.decodingError(error.localizedDescription)
        }

        if let rpcError = envelope.error {
            throw MCPClientError.rpcError(rpcError.code, rpcError.message)
        }
        guard let result = envelope.result else {
            throw MCPClientError.decodingError("Missing result field in JSON-RPC response")
        }
        return result
    }

    public func initialize() async throws -> MCPInitializeResult {
        let params: [String: Any] = [
            "protocolVersion": "2025-03-26",
            "capabilities": [:],
            "clientInfo": [
                "name": "church-elementary-leader-ios",
                "version": "1.0.0"
            ]
        ]
        return try await sendRPC(method: "initialize", params: params)
    }

    public func listTools() async throws -> [MCPToolInfo] {
        let res: MCPToolListResult = try await sendRPC(method: "tools/list")
        return res.tools
    }

    public func callTool<Output: Decodable>(
        name: String,
        arguments: [String: Any] = [:]
    ) async throws -> Output {
        let params: [String: Any] = [
            "name": name,
            "arguments": arguments
        ]
        let callResult: MCPToolCallResultEnvelope = try await sendRPC(method: "tools/call", params: params)
        let text = callResult.content.first?.text ?? ""
        if callResult.isError == true {
            throw MCPClientError.toolError(text.isEmpty ? "Unknown tool error" : text)
        }
        guard let jsonData = text.data(using: .utf8) else {
            throw MCPClientError.decodingError("Tool response text is not UTF-8")
        }
        do {
            return try decoder.decode(Output.self, from: jsonData)
        } catch {
            throw MCPClientError.decodingError(error.localizedDescription)
        }
    }

    // MARK: - Read Tools

    public func listMembers(activeOnly: Bool = true) async throws -> [MemberDTO] {
        let res: MemberListResponse = try await callTool(
            name: "list_members",
            arguments: ["activeOnly": activeOnly]
        )
        return res.members
    }

    public func listSchedules(year: Int, month: Int) async throws -> [ScheduleDTO] {
        let res: ScheduleListResponse = try await callTool(
            name: "list_schedules",
            arguments: ["year": year, "month": month]
        )
        return res.schedules
    }

    public func listAssignments(year: Int, month: Int) async throws -> [AssignmentDTO] {
        try await callTool(
            name: "list_assignments",
            arguments: ["year": year, "month": month]
        )
    }

    public func getAssignmentCounts(fiscalYear: Int) async throws -> AssignmentCountsResponseDTO {
        try await callTool(
            name: "get_assignment_counts",
            arguments: ["fiscalYear": fiscalYear]
        )
    }

    public func listAssignmentCandidates(
        date: String,
        excludeIds: [String] = [],
        partnerIds: [String] = [],
        role: String = "",
        includeNonRecommended: Bool = false
    ) async throws -> [AssignmentCandidateDTO] {
        let res: CandidateListResponse = try await callTool(
            name: "list_assignment_candidates",
            arguments: [
                "date": date,
                "excludeIds": excludeIds,
                "partnerIds": partnerIds,
                "role": role,
                "includeNonRecommended": includeNonRecommended
            ]
        )
        return res.candidates
    }

    public func exportLineMessageResult(
        year: Int,
        month: Int,
        lang: LineExportLang = .both,
        range: LineExportRange = .oneMonth
    ) async throws -> LineMessageResponseDTO {
        try await callTool(
            name: "export_line_message",
            arguments: [
                "year": year,
                "month": month,
                "lang": lang.rawValue,
                "range": range.rawValue
            ]
        )
    }

    public func exportLineMessage(
        year: Int,
        month: Int,
        lang: String = "ja",
        range: LineExportRange = .oneMonth
    ) async throws -> String {
        let res: LineMessageResponseDTO = try await callTool(
            name: "export_line_message",
            arguments: [
                "year": year,
                "month": month,
                "lang": lang,
                "range": range.rawValue
            ]
        )
        return res.text
    }

    // MARK: - Write Tools

    public func registerMember(
        name: String,
        gender: String,
        language: String,
        gradeGroup: String,
        memberType: String,
        sameGenderOnly: Bool = false,
        excludeFromAutoAssign: Bool = false,
        notes: String = ""
    ) async throws -> MemberDTO {
        try await callTool(
            name: "register_member",
            arguments: [
                "name": name,
                "gender": gender,
                "language": language,
                "gradeGroup": gradeGroup,
                "memberType": memberType,
                "sameGenderOnly": sameGenderOnly,
                "excludeFromAutoAssign": excludeFromAutoAssign,
                "notes": notes
            ]
        )
    }

    public func updateMember(
        id: String,
        name: String? = nil,
        gender: String? = nil,
        language: String? = nil,
        gradeGroup: String? = nil,
        memberType: String? = nil,
        sameGenderOnly: Bool? = nil,
        excludeFromAutoAssign: Bool? = nil,
        notes: String? = nil
    ) async throws -> MemberDTO {
        var args: [String: Any] = ["id": id]
        if let name { args["name"] = name }
        if let gender { args["gender"] = gender }
        if let language { args["language"] = language }
        if let gradeGroup { args["gradeGroup"] = gradeGroup }
        if let memberType { args["memberType"] = memberType }
        if let sameGenderOnly { args["sameGenderOnly"] = sameGenderOnly }
        if let excludeFromAutoAssign { args["excludeFromAutoAssign"] = excludeFromAutoAssign }
        if let notes { args["notes"] = notes }
        return try await callTool(name: "update_member", arguments: args)
    }

    public func deactivateMember(id: String) async throws -> MemberDTO {
        try await callTool(name: "deactivate_member", arguments: ["id": id])
    }

    public func reactivateMember(id: String) async throws -> MemberDTO {
        try await callTool(name: "reactivate_member", arguments: ["id": id])
    }

    public func generateMonthlySchedule(year: Int, month: Int) async throws -> [ScheduleDTO] {
        let res: ScheduleListResponse = try await callTool(
            name: "generate_monthly_schedule",
            arguments: ["year": year, "month": month]
        )
        return res.schedules
    }

    public func toggleScheduleFlag(id: String, flag: String) async throws -> ScheduleDTO {
        try await callTool(
            name: "toggle_schedule_flag",
            arguments: ["id": id, "flag": flag]
        )
    }

    public func setScheduleEventName(id: String, eventNameJa: String?, eventNameEn: String?) async throws -> ScheduleDTO {
        var args: [String: Any] = ["id": id]
        args["eventNameJa"] = eventNameJa ?? NSNull()
        args["eventNameEn"] = eventNameEn ?? NSNull()
        return try await callTool(name: "set_schedule_event_name", arguments: args)
    }

    public func updateScheduleLeaderCount(id: String, leaderCount: Int) async throws -> ScheduleDTO {
        try await callTool(
            name: "update_schedule_leader_count",
            arguments: ["id": id, "leaderCount": leaderCount]
        )
    }

    public func generateMonthlyAssignments(year: Int, month: Int) async throws -> AssignmentsResponseDTO {
        try await callTool(
            name: "generate_monthly_assignments",
            arguments: ["year": year, "month": month]
        )
    }

    public func adjustAssignment(
        assignmentId: String,
        oldMemberId: String,
        newMemberId: String
    ) async throws -> AdjustAssignmentResponseDTO {
        try await callTool(
            name: "adjust_assignment",
            arguments: [
                "assignmentId": assignmentId,
                "oldMemberId": oldMemberId,
                "newMemberId": newMemberId
            ]
        )
    }

    public func unassignMember(assignmentId: String, memberId: String) async throws -> UnassignMemberResponseDTO {
        try await callTool(
            name: "unassign_member",
            arguments: ["assignmentId": assignmentId, "memberId": memberId]
        )
    }

    public func assignToVacantSlot(assignmentId: String, memberId: String) async throws -> AdjustAssignmentResponseDTO {
        try await callTool(
            name: "assign_to_vacant_slot",
            arguments: ["assignmentId": assignmentId, "memberId": memberId]
        )
    }

    public func createAssignmentGroup(
        scheduleId: String,
        groupNumber: Int,
        memberId: String
    ) async throws -> AdjustAssignmentResponseDTO {
        try await callTool(
            name: "create_assignment_group",
            arguments: [
                "scheduleId": scheduleId,
                "groupNumber": groupNumber,
                "memberId": memberId
            ]
        )
    }

    // MARK: - History Tools

    public func listHistory(limit: Int = 50) async throws -> [HistoryEntryDTO] {
        let res: HistoryListResponseDTO = try await callTool(
            name: "list_history",
            arguments: ["limit": limit]
        )
        return res.entries
    }

    public func restoreHistory(id: Int) async throws -> RestoreHistoryResponseDTO {
        try await callTool(
            name: "restore_history",
            arguments: ["id": id]
        )
    }
}
