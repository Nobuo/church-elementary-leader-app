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
}
