import XCTest
@testable import LeaderMCPCore

private final class MockURLProtocol: URLProtocol {
    static var requestHandler: ((URLRequest) throws -> (HTTPURLResponse, Data))?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.requestHandler else {
            client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
            return
        }
        do {
            let (response, data) = try handler(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}

final class MCPClientTests: XCTestCase {
    private func makeMockSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MockURLProtocol.self]
        return URLSession(configuration: config)
    }

    func testInitializeSendsBearerTokenAndDecodesServerInfo() async throws {
        let session = makeMockSession()
        MockURLProtocol.requestHandler = { request in
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer secret-123")
            let body = """
            {
              "jsonrpc": "2.0",
              "id": 1,
              "result": {
                "protocolVersion": "2025-03-26",
                "serverInfo": { "name": "church-elementary-leader-app", "version": "1.2.0" }
              }
            }
            """.data(using: .utf8)!
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, body)
        }

        let client = try MCPClient(endpointString: "http://192.168.1.10:3000/mcp", authToken: "secret-123", session: session)
        let result = try await client.initialize()
        XCTAssertEqual(result.serverInfo.name, "church-elementary-leader-app")
        XCTAssertEqual(result.protocolVersion, "2025-03-26")
    }

    func testUnauthorizedThrowsUnauthorizedError() async throws {
        let session = makeMockSession()
        MockURLProtocol.requestHandler = { request in
            let response = HTTPURLResponse(url: request.url!, statusCode: 401, httpVersion: nil, headerFields: nil)!
            return (response, Data())
        }

        let client = try MCPClient(endpointString: "http://192.168.1.10:3000/mcp", authToken: "wrong", session: session)
        do {
            _ = try await client.listMembers()
            XCTFail("Expected unauthorized error")
        } catch let error as MCPClientError {
            XCTAssertEqual(error, .unauthorized)
        }
    }

    func testListMembersDecodesToolCallPayload() async throws {
        let session = makeMockSession()
        MockURLProtocol.requestHandler = { request in
            let inner = #"{"members":[{"id":"m1","name":"田中太郎","notes":"","gender":"MALE","language":"JAPANESE","gradeGroup":"UPPER","memberType":"PARENT_SINGLE","sameGenderOnly":false,"spouseId":null,"availableDates":null,"isActive":true}]}"#
            let envelope: [String: Any] = [
                "jsonrpc": "2.0",
                "id": 1,
                "result": [
                    "content": [["type": "text", "text": inner]],
                    "isError": false
                ]
            ]
            let data = try JSONSerialization.data(withJSONObject: envelope)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, data)
        }

        let client = try MCPClient(endpointString: "http://192.168.1.10:3000/mcp", authToken: "secret-123", session: session)
        let members = try await client.listMembers()
        XCTAssertEqual(members.count, 1)
        XCTAssertEqual(members[0].name, "田中太郎")
    }

    func testLocalCacheSavesAndLoads() {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let cache = LocalCache(directoryURL: tempDir)
        let member = MemberDTO(id: "m1", name: "佐藤花子", gender: "FEMALE", language: "BOTH", gradeGroup: "LOWER", memberType: "HELPER")
        cache.save([member], forKey: "members")
        let loaded = cache.load([MemberDTO].self, forKey: "members")
        XCTAssertEqual(loaded, [member])
        cache.clearAll()
        XCTAssertNil(cache.load([MemberDTO].self, forKey: "members"))
    }

    func testConstraintViolationLocalizationJapaneseAndEnglish() {
        let violation = ConstraintViolationDTO(
            type: "EXCESSIVE_COUNT",
            severity: "WARNING",
            message: "Isimhenmen: 1 assignments (expected ~5.9, too few)",
            messageKey: "violations.excessiveCount",
            messageParams: [
                "name": "Isimhenmen",
                "count": "1",
                "expected": "5.9",
                "direction": "tooFew"
            ]
        )

        XCTAssertEqual(
            violation.localizedMessage(isJapanese: true),
            "Isimhenmen: 1回（目安 ~5.9回、少なすぎ）"
        )
        XCTAssertEqual(
            violation.localizedMessage(isJapanese: false),
            "Isimhenmen: 1 assignments (expected ~5.9, too few)"
        )
        XCTAssertEqual(
            AssignmentCandidateDTO.localizeWarning("monthlyDuplicate", isJapanese: true),
            "当月重複"
        )
    }

    private func readRequestBody(_ request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 1024)
        while stream.hasBytesAvailable {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count > 0 {
                data.append(buffer, count: count)
            } else {
                break
            }
        }
        return data
    }

    func testExportLineMessageResultSendsLangAndRangeAndDecodesMetadata() async throws {
        let session = makeMockSession()
        MockURLProtocol.requestHandler = { [self] request in
            let bodyData = readRequestBody(request)
            let json = try JSONSerialization.jsonObject(with: bodyData) as? [String: Any]
            let params = json?["params"] as? [String: Any]
            let args = params?["arguments"] as? [String: Any]
            XCTAssertEqual(params?["name"] as? String, "export_line_message")
            XCTAssertEqual(args?["year"] as? Int, 2027)
            XCTAssertEqual(args?["month"] as? Int, 1)
            XCTAssertEqual(args?["lang"] as? String, "both")
            XCTAssertEqual(args?["range"] as? String, "all_future")

            let inner = #"{"text":"📅 2027/1-3 Leader Schedule","startYear":2027,"startMonth":1,"endYear":2027,"endMonth":3,"monthCount":3}"#
            let envelope: [String: Any] = [
                "jsonrpc": "2.0",
                "id": 1,
                "result": [
                    "content": [["type": "text", "text": inner]],
                    "isError": false
                ]
            ]
            let data = try JSONSerialization.data(withJSONObject: envelope)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, data)
        }

        let client = try MCPClient(endpointString: "http://192.168.1.10:3000/mcp", authToken: "secret-123", session: session)
        let result = try await client.exportLineMessageResult(year: 2027, month: 1, lang: .both, range: .allFuture)
        XCTAssertEqual(result.text, "📅 2027/1-3 Leader Schedule")
        XCTAssertEqual(result.startYear, 2027)
        XCTAssertEqual(result.startMonth, 1)
        XCTAssertEqual(result.endYear, 2027)
        XCTAssertEqual(result.endMonth, 3)
        XCTAssertEqual(result.monthCount, 3)
        XCTAssertEqual(result.localizedRangeSummary(isJapanese: true), "対象: 2027年1月〜3月（3ヶ月分）")
        XCTAssertEqual(result.localizedRangeSummary(isJapanese: false), "Included: 2027/1-3 (3 months)")
    }

    func testLineMessageResponseDTOBackwardsCompatibleWithoutMetadata() throws {
        let json = #"{"text":"📅 2027年1月 リーダー担当表"}"#.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(LineMessageResponseDTO.self, from: json)
        XCTAssertEqual(decoded.text, "📅 2027年1月 リーダー担当表")
        XCTAssertNil(decoded.monthCount)
        XCTAssertNil(decoded.localizedRangeSummary(isJapanese: true))

        let crossYear = LineMessageResponseDTO(
            text: "",
            startYear: 2026,
            startMonth: 12,
            endYear: 2027,
            endMonth: 2,
            monthCount: 3
        )
        XCTAssertEqual(crossYear.localizedRangeSummary(isJapanese: true), "対象: 2026年12月〜2027年2月（3ヶ月分）")
        XCTAssertEqual(crossYear.localizedRangeSummary(isJapanese: false), "Included: 2026/12-2027/2 (3 months)")

        let empty = LineMessageResponseDTO(
            text: "",
            startYear: 2027,
            startMonth: 4,
            endYear: 2027,
            endMonth: 4,
            monthCount: 0
        )
        XCTAssertEqual(empty.localizedRangeSummary(isJapanese: true), "選択した期間に割り当てがありません")
    }

    func testScheduleDTODecodesNotesAndFallsBackAcrossLanguages() throws {
        let withNote = #"{"id":"s1","date":"2027-01-31","isExcluded":false,"isEvent":false,"isEbt":false,"isSplitClass":false,"splitType":null,"eventNameJa":null,"eventNameEn":null,"noteJa":"献血サンデーでサブホールが使えない","noteEn":null,"leaderCount":3,"year":2026}"#.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(ScheduleDTO.self, from: withNote)
        XCTAssertEqual(decoded.localizedNote(isJapanese: true), "献血サンデーでサブホールが使えない")
        XCTAssertEqual(decoded.localizedNote(isJapanese: false), "献血サンデーでサブホールが使えない")

        let legacyWithoutNotes = #"{"id":"s2","date":"2027-01-24","isExcluded":false,"isEvent":false,"isEbt":true,"isSplitClass":true,"splitType":"senior_discussion","eventNameJa":null,"eventNameEn":null,"leaderCount":3,"year":2026}"#.data(using: .utf8)!
        let decodedLegacy = try JSONDecoder().decode(ScheduleDTO.self, from: legacyWithoutNotes)
        XCTAssertNil(decodedLegacy.noteJa)
        XCTAssertNil(decodedLegacy.localizedNote(isJapanese: true))
    }

    func testNormalizeEndpointURLAppendsMissingMcpPathAndValidates() throws {
        XCTAssertEqual(
            try MCPClient.normalizeEndpointURL(from: "http://100.91.83.26:3456").absoluteString,
            "http://100.91.83.26:3456/mcp"
        )
        XCTAssertEqual(
            try MCPClient.normalizeEndpointURL(from: "  http://100.91.83.26:3456/  ").absoluteString,
            "http://100.91.83.26:3456/mcp"
        )
        XCTAssertEqual(
            try MCPClient.normalizeEndpointURL(from: "http://192.168.1.241:3456/mcp/").absoluteString,
            "http://192.168.1.241:3456/mcp"
        )
        XCTAssertEqual(
            try MCPClient.normalizeEndpointURL(from: "https://leader.example.com/custom/mcp").absoluteString,
            "https://leader.example.com/custom/mcp"
        )

        XCTAssertThrowsError(try MCPClient.normalizeEndpointURL(from: "")) { error in
            XCTAssertEqual(error as? MCPClientError, .invalidEndpointURL)
        }
        XCTAssertThrowsError(try MCPClient.normalizeEndpointURL(from: "100.91.83.26:3456/mcp")) { error in
            XCTAssertEqual(error as? MCPClientError, .invalidEndpointURL)
        }
    }

    func testNetworkErrorWrapsURLErrorWithActionableLocalizedMessage() async throws {
        let session = makeMockSession()
        MockURLProtocol.requestHandler = { _ in
            throw URLError(.timedOut)
        }

        let client = try MCPClient(endpointString: "http://192.168.1.241:3456", authToken: "secret", session: session)
        XCTAssertEqual(client.endpointURL.absoluteString, "http://192.168.1.241:3456/mcp")

        do {
            _ = try await client.exportLineMessageResult(year: 2027, month: 1, lang: .both, range: .threeMonths)
            XCTFail("Expected network error")
        } catch let error as MCPClientError {
            XCTAssertTrue(error.isConnectionError)
            let jaMsg = error.localizedMessage(isJapanese: true, endpoint: client.endpointURL.absoluteString)
            XCTAssertTrue(jaMsg.contains("サーバーに接続できませんでした"))
            XCTAssertTrue(jaMsg.contains("Tailscale"))
            XCTAssertTrue(jaMsg.contains("http://192.168.1.241:3456/mcp"))
            XCTAssertTrue(jaMsg.contains("タイムアウト"))

            let enMsg = error.localizedMessage(isJapanese: false, endpoint: client.endpointURL.absoluteString)
            XCTAssertTrue(enMsg.contains("Could not connect to the server"))
            XCTAssertTrue(enMsg.contains("Tailscale"))
            XCTAssertTrue(enMsg.contains("Request timed out"))
        }
    }

    func testExecuteWithFallbackRetriesFallbackOnConnectionErrorOnly() async throws {
        let session = makeMockSession()
        var requestedURLs: [String] = []
        MockURLProtocol.requestHandler = { request in
            let urlStr = request.url?.absoluteString ?? ""
            requestedURLs.append(urlStr)
            if urlStr.contains("192.168.1.241") {
                throw URLError(.cannotConnectToHost)
            }
            let inner = #"{"text":"📅 2027/1-3 Leader Schedule","startYear":2027,"startMonth":1,"endYear":2027,"endMonth":3,"monthCount":3}"#
            let envelope: [String: Any] = [
                "jsonrpc": "2.0",
                "id": 1,
                "result": [
                    "content": [["type": "text", "text": inner]],
                    "isError": false
                ]
            ]
            let data = try JSONSerialization.data(withJSONObject: envelope)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (response, data)
        }

        let res = try await MCPClient.executeWithFallback(
            primaryURLString: "http://192.168.1.241:3456",
            fallbackURLString: "http://100.91.83.26:3456",
            authToken: "secret",
            session: session
        ) { client in
            try await client.exportLineMessageResult(year: 2027, month: 1, lang: .both, range: .threeMonths)
        }

        XCTAssertEqual(res.monthCount, 3)
        XCTAssertEqual(requestedURLs, [
            "http://192.168.1.241:3456/mcp",
            "http://100.91.83.26:3456/mcp"
        ])

        // 401 unauthorized should NOT trigger fallback
        requestedURLs.removeAll()
        MockURLProtocol.requestHandler = { request in
            requestedURLs.append(request.url?.absoluteString ?? "")
            let response = HTTPURLResponse(url: request.url!, statusCode: 401, httpVersion: nil, headerFields: nil)!
            return (response, Data())
        }

        do {
            _ = try await MCPClient.executeWithFallback(
                primaryURLString: "http://192.168.1.241:3456/mcp",
                fallbackURLString: "http://100.91.83.26:3456/mcp",
                authToken: "wrong",
                session: session
            ) { client in
                try await client.listMembers()
            }
            XCTFail("Expected unauthorized error")
        } catch let error as MCPClientError {
            XCTAssertEqual(error, .unauthorized)
            XCTAssertEqual(requestedURLs, ["http://192.168.1.241:3456/mcp"])
        }
    }
}
