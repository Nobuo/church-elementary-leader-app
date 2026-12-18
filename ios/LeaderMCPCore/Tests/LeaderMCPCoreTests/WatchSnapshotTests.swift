import XCTest
@testable import LeaderMCPCore

final class WatchSnapshotTests: XCTestCase {
    private var calendar: Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        return cal
    }

    private func makeDate(_ y: Int, _ m: Int, _ d: Int, hour: Int = 9) -> Date {
        calendar.date(from: DateComponents(year: y, month: m, day: d, hour: hour))!
    }

    func testCurrentWeekDaySelectsNearestUpcomingSunday() {
        let payload = WatchSyncPayload(
            updatedAt: makeDate(2026, 12, 9),
            language: "ja",
            schedules: [
                ScheduleDTO(id: "s1", date: "2026-12-06"),
                ScheduleDTO(id: "s2", date: "2026-12-13", eventNameJa: "クリスマス準備"),
                ScheduleDTO(id: "s3", date: "2026-12-20", isEbt: true),
            ],
            assignments: [
                AssignmentDTO(
                    id: "a1",
                    scheduleId: "s1",
                    date: "2026-12-06",
                    groupNumber: 1,
                    gradeGroup: "UPPER",
                    members: [AssignmentMemberDTO(id: "m1", name: "田中")]
                ),
                AssignmentDTO(
                    id: "a2",
                    scheduleId: "s2",
                    date: "2026-12-13",
                    groupNumber: 1,
                    gradeGroup: "UPPER",
                    members: [AssignmentMemberDTO(id: "m2", name: "山田")]
                ),
                AssignmentDTO(
                    id: "a3",
                    scheduleId: "s2",
                    date: "2026-12-13",
                    groupNumber: 2,
                    gradeGroup: "LOWER",
                    members: [AssignmentMemberDTO(id: "m3", name: "佐藤")],
                    vacantSlots: 1
                ),
            ]
        )

        // 水曜 (12/9) 時点 -> 直近の日曜 (12/13) が選ばれる
        let wed = makeDate(2026, 12, 9)
        let current = WatchScheduleSelector.currentWeekDay(from: payload, referenceDate: wed, calendar: calendar)
        XCTAssertEqual(current?.date, "2026-12-13")
        XCTAssertEqual(current?.eventName(isJapanese: true), "クリスマス準備")
        XCTAssertEqual(current?.assignments.count, 2)
        XCTAssertEqual(current?.totalVacantSlots, 1)
        XCTAssertEqual(current?.shortDateLabel(isJapanese: true, calendar: calendar), "12/13(日)")
        XCTAssertEqual(current?.inlineSummary(isJapanese: true), "12/13 山田・佐藤")

        // 日曜当日 (12/13) 時点 -> まだ 12/13 が選ばれる
        let sun = makeDate(2026, 12, 13, hour: 15)
        let onSunday = WatchScheduleSelector.currentWeekDay(from: payload, referenceDate: sun, calendar: calendar)
        XCTAssertEqual(onSunday?.date, "2026-12-13")

        // 翌月曜 (12/14) 時点 -> 次の 12/20 に自動で切り替わる
        let mon = makeDate(2026, 12, 14, hour: 8)
        let onMonday = WatchScheduleSelector.currentWeekDay(from: payload, referenceDate: mon, calendar: calendar)
        XCTAssertEqual(onMonday?.date, "2026-12-20")
        XCTAssertEqual(onMonday?.isEbt, true)
    }

    func testCurrentWeekDaySkipsExcludedDateAndFallsBackToLatestPast() {
        let payload = WatchSyncPayload(
            updatedAt: makeDate(2026, 12, 9),
            language: "ja",
            schedules: [
                ScheduleDTO(id: "s1", date: "2026-12-06"),
                ScheduleDTO(id: "s2", date: "2026-12-13", isExcluded: true),
            ],
            assignments: [
                AssignmentDTO(
                    id: "a1",
                    scheduleId: "s1",
                    date: "2026-12-06",
                    groupNumber: 1,
                    gradeGroup: "ANY",
                    members: [AssignmentMemberDTO(id: "m1", name: "鈴木")]
                ),
            ]
        )

        // 12/13 は除外日で割り当てもないため、過去日の最新 (12/06) へフォールバック
        let current = WatchScheduleSelector.currentWeekDay(
            from: payload,
            referenceDate: makeDate(2026, 12, 9),
            calendar: calendar
        )
        XCTAssertEqual(current?.date, "2026-12-06")
    }

    func testNextTimelineRefreshDateIsMidnightAfterCurrentSunday() {
        let day = WatchDaySummary(date: "2026-12-13")
        let ref = makeDate(2026, 12, 9, hour: 12)
        let refresh = WatchScheduleSelector.nextTimelineRefreshDate(for: day, referenceDate: ref, calendar: calendar)
        XCTAssertEqual(WatchScheduleSelector.formatDate(refresh, calendar: calendar), "2026-12-14")
        XCTAssertEqual(calendar.component(.hour, from: refresh), 0)
    }

    func testSnapshotStoreRoundTrip() {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("WatchSnapshotTests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = WatchSnapshotStore(directoryURL: tempDir)
        let fixedDate = Date(timeIntervalSince1970: 1_765_000_000)
        let payload = WatchSyncPayload(
            updatedAt: fixedDate,
            language: "en",
            schedules: [ScheduleDTO(id: "s1", date: "2026-12-13")],
            assignments: [
                AssignmentDTO(
                    id: "a1",
                    scheduleId: "s1",
                    date: "2026-12-13",
                    groupNumber: 1,
                    gradeGroup: "UPPER",
                    members: [AssignmentMemberDTO(id: "m1", name: "Alice")]
                )
            ]
        )

        store.save(payload)
        let loaded = store.load()
        XCTAssertEqual(loaded, payload)
    }
}
