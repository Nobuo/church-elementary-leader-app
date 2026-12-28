import Foundation

public enum MCPClientError: Error, LocalizedError, Equatable {
    case invalidEndpointURL
    case unauthorized
    case networkError(Int, String)
    case httpError(Int, String)
    case rpcError(Int, String)
    case toolError(String)
    case decodingError(String)

    public var isConnectionError: Bool {
        switch self {
        case .networkError:
            return true
        default:
            return false
        }
    }

    public var errorDescription: String? {
        switch self {
        case .invalidEndpointURL:
            return "Invalid MCP server URL"
        case .unauthorized:
            return "Unauthorized: check your shared MCP auth token"
        case .networkError(_, let message):
            return message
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

    public func localizedMessage(isJapanese: Bool, endpoint: String? = nil) -> String {
        let targetSuffix: String
        if let endpoint, !endpoint.isEmpty {
            targetSuffix = isJapanese ? "（接続先: \(endpoint)）" : " (URL: \(endpoint))"
        } else {
            targetSuffix = ""
        }

        switch self {
        case .invalidEndpointURL:
            return isJapanese
                ? "サーバーURLの形式が正しくありません。設定画面で http:// または https:// から始まるURLを確認してください。"
                : "Invalid server URL. Check that the URL in Settings starts with http:// or https://."
        case .unauthorized:
            return isJapanese
                ? "サーバーの認証に失敗しました。設定画面の共有トークン（Bearer Token）を確認してください。"
                : "Authentication failed. Check your shared auth token in Settings."
        case .networkError(let code, let detail):
            let reason = Self.localizedNetworkReason(code: code, detail: detail, isJapanese: isJapanese)
            if isJapanese {
                return "サーバーに接続できませんでした\(targetSuffix)。自宅Wi-FiまたはTailscaleの接続状態と、設定画面のサーバーURLを確認して再試行してください。\n詳細: \(reason)"
            } else {
                return "Could not connect to the server\(targetSuffix). Check your Wi-Fi or Tailscale connection and the server URL in Settings, then retry.\nDetails: \(reason)"
            }
        case .httpError(let status, let body):
            let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
            if status == 404 {
                return isJapanese
                    ? "サーバーに接続できましたがエンドポイントが見つかりませんでした（HTTP 404）\(targetSuffix)。設定画面のURL末尾（/mcp）を確認してください。"
                    : "Endpoint not found on server (HTTP 404)\(targetSuffix). Check that the URL ends with /mcp in Settings."
            }
            if isJapanese {
                return trimmed.isEmpty
                    ? "サーバーからエラー応答が返されました（HTTP \(status)）\(targetSuffix)。"
                    : "サーバーからエラー応答が返されました（HTTP \(status)）\(targetSuffix): \(trimmed)"
            } else {
                return trimmed.isEmpty
                    ? "Server returned HTTP \(status)\(targetSuffix)."
                    : "Server returned HTTP \(status)\(targetSuffix): \(trimmed)"
            }
        case .rpcError(let code, let message):
            return isJapanese
                ? "サーバー処理エラー（RPC \(code)）: \(message)"
                : "MCP RPC error (\(code)): \(message)"
        case .toolError(let message):
            return message
        case .decodingError(let message):
            return isJapanese
                ? "サーバー応答の読み込みに失敗しました: \(message)"
                : "Failed to decode server response: \(message)"
        }
    }

    public static func userFacingMessage(
        for error: Error,
        endpoint: String? = nil,
        isJapanese: Bool
    ) -> String {
        if let mcpError = error as? MCPClientError {
            return mcpError.localizedMessage(isJapanese: isJapanese, endpoint: endpoint)
        }
        if let urlError = error as? URLError {
            return MCPClientError.networkError(urlError.code.rawValue, urlError.localizedDescription)
                .localizedMessage(isJapanese: isJapanese, endpoint: endpoint)
        }
        return error.localizedDescription
    }

    private static func localizedNetworkReason(code: Int, detail: String, isJapanese: Bool) -> String {
        let urlCode = URLError.Code(rawValue: code)
        if isJapanese {
            switch urlCode {
            case .timedOut:
                return "接続がタイムアウトしました"
            case .cannotConnectToHost:
                return "ホストに接続できませんでした"
            case .cannotFindHost, .dnsLookupFailed:
                return "サーバーのホスト名が見つかりませんでした"
            case .notConnectedToInternet:
                return "インターネットに接続されていません"
            case .networkConnectionLost:
                return "通信中にネットワーク接続が切断されました"
            case .appTransportSecurityRequiresSecureConnection:
                return "HTTP接続がiOSのセキュリティ設定でブロックされました"
            default:
                return detail
            }
        } else {
            switch urlCode {
            case .timedOut:
                return "Request timed out"
            case .cannotConnectToHost:
                return "Cannot connect to host"
            case .cannotFindHost, .dnsLookupFailed:
                return "Cannot find server host"
            case .notConnectedToInternet:
                return "Not connected to the internet"
            case .networkConnectionLost:
                return "Network connection was lost"
            case .appTransportSecurityRequiresSecureConnection:
                return "Plain HTTP blocked by App Transport Security"
            default:
                return detail
            }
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

    public static func normalizeEndpointURL(from endpointString: String) throws -> URL {
        let trimmed = endpointString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              var components = URLComponents(string: trimmed),
              let scheme = components.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              let host = components.host,
              !host.isEmpty else {
            throw MCPClientError.invalidEndpointURL
        }
        components.scheme = scheme
        let path = components.path
        if path.isEmpty || path == "/" {
            components.path = "/mcp"
        } else if path.hasSuffix("/mcp/") {
            components.path = String(path.dropLast())
        }
        guard let normalized = components.url else {
            throw MCPClientError.invalidEndpointURL
        }
        return normalized
    }

    public convenience init(endpointString: String, authToken: String, session: URLSession = .shared) throws {
        let url = try Self.normalizeEndpointURL(from: endpointString)
        self.init(endpointURL: url, authToken: authToken, session: session)
    }

    /// プライマリURLへの接続がネットワークエラーで失敗した場合、設定されていれば予備URLへフォールバックする。
    public static func executeWithFallback<T>(
        primaryURLString: String,
        fallbackURLString: String?,
        authToken: String,
        session: URLSession = .shared,
        operation: (MCPClient) async throws -> T
    ) async throws -> T {
        let primaryClient = try MCPClient(
            endpointString: primaryURLString,
            authToken: authToken,
            session: session
        )
        do {
            return try await operation(primaryClient)
        } catch let error as MCPClientError where error.isConnectionError {
            guard let fallbackRaw = fallbackURLString?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !fallbackRaw.isEmpty,
                  let fallbackClient = try? MCPClient(
                      endpointString: fallbackRaw,
                      authToken: authToken,
                      session: session
                  ),
                  fallbackClient.endpointURL != primaryClient.endpointURL else {
                throw error
            }
            return try await operation(fallbackClient)
        }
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
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 15
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let urlError as URLError {
            if urlError.code == .cancelled && Task.isCancelled {
                throw CancellationError()
            }
            throw MCPClientError.networkError(urlError.code.rawValue, urlError.localizedDescription)
        }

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

    public func setScheduleNote(id: String, noteJa: String?, noteEn: String?) async throws -> ScheduleDTO {
        var args: [String: Any] = ["id": id]
        args["noteJa"] = noteJa ?? NSNull()
        args["noteEn"] = noteEn ?? NSNull()
        return try await callTool(name: "set_schedule_note", arguments: args)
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
