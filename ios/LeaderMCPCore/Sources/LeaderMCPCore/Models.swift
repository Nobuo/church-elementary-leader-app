import Foundation

public struct MemberDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let notes: String
    public let gender: String
    public let language: String
    public let gradeGroup: String
    public let memberType: String
    public let sameGenderOnly: Bool
    public let spouseId: String?
    public let availableDates: [String]?
    public let isActive: Bool
    public let excludeFromAutoAssign: Bool

    public init(
        id: String,
        name: String,
        notes: String = "",
        gender: String,
        language: String,
        gradeGroup: String,
        memberType: String,
        sameGenderOnly: Bool = false,
        spouseId: String? = nil,
        availableDates: [String]? = nil,
        isActive: Bool = true,
        excludeFromAutoAssign: Bool = false
    ) {
        self.id = id
        self.name = name
        self.notes = notes
        self.gender = gender
        self.language = language
        self.gradeGroup = gradeGroup
        self.memberType = memberType
        self.sameGenderOnly = sameGenderOnly
        self.spouseId = spouseId
        self.availableDates = availableDates
        self.isActive = isActive
        self.excludeFromAutoAssign = excludeFromAutoAssign
    }

    enum CodingKeys: String, CodingKey {
        case id, name, notes, gender, language, gradeGroup, memberType, sameGenderOnly, spouseId, availableDates, isActive, excludeFromAutoAssign
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.notes = try c.decodeIfPresent(String.self, forKey: .notes) ?? ""
        self.gender = try c.decode(String.self, forKey: .gender)
        self.language = try c.decode(String.self, forKey: .language)
        self.gradeGroup = try c.decode(String.self, forKey: .gradeGroup)
        self.memberType = try c.decode(String.self, forKey: .memberType)
        self.sameGenderOnly = try c.decodeIfPresent(Bool.self, forKey: .sameGenderOnly) ?? false
        self.spouseId = try c.decodeIfPresent(String.self, forKey: .spouseId)
        self.availableDates = try c.decodeIfPresent([String].self, forKey: .availableDates)
        self.isActive = try c.decodeIfPresent(Bool.self, forKey: .isActive) ?? true
        self.excludeFromAutoAssign = try c.decodeIfPresent(Bool.self, forKey: .excludeFromAutoAssign) ?? false
    }
}

public struct MemberListResponse: Codable, Equatable, Sendable {
    public let members: [MemberDTO]
}

public struct ScheduleDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let date: String
    public let isExcluded: Bool
    public let isEvent: Bool
    public let isEbt: Bool
    public let isSplitClass: Bool
    public let splitType: String?
    public let eventNameJa: String?
    public let eventNameEn: String?
    public let noteJa: String?
    public let noteEn: String?
    public let leaderCount: Int
    public let year: Int

    public init(
        id: String,
        date: String,
        isExcluded: Bool = false,
        isEvent: Bool = false,
        isEbt: Bool = false,
        isSplitClass: Bool = false,
        splitType: String? = nil,
        eventNameJa: String? = nil,
        eventNameEn: String? = nil,
        noteJa: String? = nil,
        noteEn: String? = nil,
        leaderCount: Int = 2,
        year: Int = 2026
    ) {
        self.id = id
        self.date = date
        self.isExcluded = isExcluded
        self.isEvent = isEvent
        self.isEbt = isEbt
        self.isSplitClass = isSplitClass
        self.splitType = splitType
        self.eventNameJa = eventNameJa
        self.eventNameEn = eventNameEn
        self.noteJa = noteJa
        self.noteEn = noteEn
        self.leaderCount = leaderCount
        self.year = year
    }

    public func localizedNote(isJapanese: Bool) -> String? {
        let primary = (isJapanese ? noteJa : noteEn)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let fallback = (isJapanese ? noteEn : noteJa)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let primary, !primary.isEmpty { return primary }
        if let fallback, !fallback.isEmpty { return fallback }
        return nil
    }
}

public struct ScheduleListResponse: Codable, Equatable, Sendable {
    public let schedules: [ScheduleDTO]
}

public struct AssignmentMemberDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let notes: String
    public let gradeGroup: String

    public init(
        id: String,
        name: String,
        notes: String = "",
        gradeGroup: String = "ANY"
    ) {
        self.id = id
        self.name = name
        self.notes = notes
        self.gradeGroup = gradeGroup
    }
}

public struct AssignmentDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String?
    public let scheduleId: String
    public let date: String
    public let groupNumber: Int
    public let gradeGroup: String
    public let members: [AssignmentMemberDTO]
    public let vacantSlots: Int

    public init(
        id: String? = nil,
        scheduleId: String,
        date: String,
        groupNumber: Int,
        gradeGroup: String,
        members: [AssignmentMemberDTO],
        vacantSlots: Int = 0
    ) {
        self.id = id
        self.scheduleId = scheduleId
        self.date = date
        self.groupNumber = groupNumber
        self.gradeGroup = gradeGroup
        self.members = members
        self.vacantSlots = vacantSlots
    }

    public var stableId: String {
        id ?? "\(scheduleId)-g\(groupNumber)"
    }
}

public struct ConstraintViolationDTO: Codable, Equatable, Sendable {
    public let type: String
    public let severity: String
    public let message: String?
    public let messageKey: String?
    public let messageParams: [String: String]?
    public let date: String?

    public init(
        type: String,
        severity: String,
        message: String? = nil,
        messageKey: String? = nil,
        messageParams: [String: String]? = nil,
        date: String? = nil
    ) {
        self.type = type
        self.severity = severity
        self.message = message
        self.messageKey = messageKey
        self.messageParams = messageParams
        self.date = date
    }

    public func localizedMessage(isJapanese: Bool) -> String {
        guard let key = messageKey,
              let template = Self.templates(isJapanese: isJapanese)[key] else {
            return message ?? type
        }
        var params = messageParams ?? [:]
        if let dir = params["direction"] {
            let dirKey = "violations.\(dir)"
            if let localizedDir = Self.templates(isJapanese: isJapanese)[dirKey] {
                params["direction"] = localizedDir
            }
        }
        if isJapanese {
            for field in ["registered", "assigned"] {
                if let val = params[field] {
                    switch val {
                    case "UPPER": params[field] = "高学年"
                    case "LOWER": params[field] = "低学年"
                    case "ANY": params[field] = "どちらでも"
                    default: break
                    }
                }
            }
        }
        var result = template
        for (k, v) in params {
            result = result.replacingOccurrences(of: "{\(k)}", with: v)
        }
        return result
    }

    private static func templates(isJapanese: Bool) -> [String: String] {
        if isJapanese {
            return [
                "violations.languageCoverage": "{missing}の言語カバーがありません",
                "violations.sameGender": "{name}は同性ペアが必要です",
                "violations.monthlyDuplicate": "当月に既に割り当てられています",
                "violations.spouseSameGroup": "{name1}と{name2}は配偶者で同じグループです",
                "violations.minInterval": "2週間以内に割り当てがあります",
                "violations.excessiveCount": "{name}: {count}回（目安 ~{expected}回、{direction}）",
                "violations.notEnoughMembers": "{date}のメンバーが不足: 高学年{upper}名、低学年{lower}名",
                "violations.notEnoughMembersCombined": "{date}の合同日メンバーが不足（{count}名のみ）",
                "violations.cannotFormGroup": "{date}のグループ{group}を編成できません",
                "violations.monthlyDuplicateNamed": "{name}は当月に既に割り当てられています",
                "violations.spousesPaired": "{name1}と{name2}（配偶者）が同じグループです",
                "violations.sameGenderViolated": "{name1}または{name2}の同性ペア制約に違反しています",
                "violations.classLanguageCoverage": "分級日にバイリンガル担当者が不足しています（必要: 2名、実際: {count}名）",
                "violations.helperOnEventDay": "イベント日にはヘルパーを割り当てできません",
                "violations.helperOnlyGroup": "ヘルパーのみのグループは編成できません（保護者が最低1名必要です）",
                "violations.minParentsCombined": "合同日（3名以上）は保護者が2名以上必要です（現在: {count}名）",
                "violations.languageCommunication": "英語のみと日本語のみの組み合わせです（日英両対応のメンバーが必要です）",
                "violations.rotationSkip": "{name}さんが優先割当されました（制約競合により{skipped}さんのローテーションを一周飛ばし）",
                "violations.gradeGroupMismatch": "{name}さんは{registered}ですが{assigned}枠に割り当てられています",
                "violations.tooMany": "多すぎ",
                "violations.tooFew": "少なすぎ",
            ]
        } else {
            return [
                "violations.languageCoverage": "Group lacks {missing} language coverage",
                "violations.sameGender": "{name} requires same-gender pairing",
                "violations.monthlyDuplicate": "Member is already assigned this month",
                "violations.spouseSameGroup": "Spouses {name1} and {name2} are in the same group",
                "violations.minInterval": "Member was assigned within the last 2 weeks",
                "violations.excessiveCount": "{name}: {count} assignments (expected ~{expected}, {direction})",
                "violations.notEnoughMembers": "Not enough members for {date}: {upper} upper, {lower} lower",
                "violations.notEnoughMembersCombined": "Not enough members for combined day {date} ({count} available)",
                "violations.cannotFormGroup": "Could not form group {group} for {date}",
                "violations.monthlyDuplicateNamed": "{name} is already assigned this month",
                "violations.spousesPaired": "Spouses {name1} and {name2} paired together",
                "violations.sameGenderViolated": "Same-gender constraint violated for {name1} or {name2}",
                "violations.classLanguageCoverage": "Not enough bilingual leaders for split-class day (required: 2, actual: {count})",
                "violations.helperOnEventDay": "HELPER members cannot be assigned on event days",
                "violations.helperOnlyGroup": "Group cannot consist only of helpers (at least 1 parent is required)",
                "violations.minParentsCombined": "Combined day (3+ leaders) requires at least 2 parents (actual: {count})",
                "violations.languageCommunication": "Group mixes English-only and Japanese-only members without a bilingual leader",
                "violations.rotationSkip": "{name} was assigned ahead of rotation (skipped {skipped} due to constraint conflict)",
                "violations.gradeGroupMismatch": "{name} is registered as {registered} but assigned to {assigned} slot",
                "violations.tooMany": "too many",
                "violations.tooFew": "too few",
            ]
        }
    }
}

public struct AssignmentsResponseDTO: Codable, Equatable, Sendable {
    public let assignments: [AssignmentDTO]
    public let violations: [ConstraintViolationDTO]
    public let message: String?

    public init(
        assignments: [AssignmentDTO],
        violations: [ConstraintViolationDTO] = [],
        message: String? = nil
    ) {
        self.assignments = assignments
        self.violations = violations
        self.message = message
    }
}

public struct AdjustAssignmentResponseDTO: Codable, Equatable, Sendable {
    public let assignment: AssignmentDTO
    public let violations: [ConstraintViolationDTO]
}

public struct UnassignMemberResponseDTO: Codable, Equatable, Sendable {
    public let assignment: AssignmentDTO?
    public let deleted: Bool
}

public struct AssignmentCandidateDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let notes: String
    public let count: Int
    public let warnings: [String]
    public let recommended: Bool
    public let gradeGroup: String
    public let isCrossover: Bool
    public let hiddenByDefault: Bool
    public let excludeFromAutoAssign: Bool

    enum CodingKeys: String, CodingKey {
        case id, name, notes, count, warnings, recommended, gradeGroup, isCrossover, hiddenByDefault, excludeFromAutoAssign
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.notes = try c.decodeIfPresent(String.self, forKey: .notes) ?? ""
        self.count = try c.decode(Int.self, forKey: .count)
        self.warnings = try c.decodeIfPresent([String].self, forKey: .warnings) ?? []
        self.recommended = try c.decode(Bool.self, forKey: .recommended)
        self.gradeGroup = try c.decode(String.self, forKey: .gradeGroup)
        self.isCrossover = try c.decodeIfPresent(Bool.self, forKey: .isCrossover) ?? false
        self.hiddenByDefault = try c.decodeIfPresent(Bool.self, forKey: .hiddenByDefault) ?? false
        self.excludeFromAutoAssign = try c.decodeIfPresent(Bool.self, forKey: .excludeFromAutoAssign) ?? false
    }

    public func localizedWarnings(isJapanese: Bool) -> [String] {
        warnings.map { key in
            Self.localizeWarning(key, isJapanese: isJapanese)
        }
    }

    public static func localizeWarning(_ key: String, isJapanese: Bool) -> String {
        if isJapanese {
            switch key {
            case "unavailableDate": return "出席不可日"
            case "helperOnEventDay": return "イベント日にヘルパー"
            case "ebtEnglish": return "EBT日に英語のみ"
            case "gradeGroupMismatch": return "担当学年不一致"
            case "language": return "言語カバー不足"
            case "languageCommunication": return "日英の疎通不可（バイリンガル不足）"
            case "helperOnlyGroup": return "ヘルパーのみの組"
            case "minParentsCombined": return "合同日は保護者2名以上必要"
            case "helperMonthlyLimit": return "ヘルパー月1回上限"
            case "sameGender": return "同性ペア制約"
            case "spouse": return "配偶者と同グループ"
            case "monthlyDuplicate": return "当月重複"
            case "minInterval": return "2週間以内に担当あり"
            case "classLanguageCoverage": return "分級日バイリンガル不足"
            case "excessiveCount": return "担当回数が平均超過"
            default: return key
            }
        } else {
            switch key {
            case "unavailableDate": return "Unavailable date"
            case "helperOnEventDay": return "Helper on event day"
            case "ebtEnglish": return "English-only on EBT day"
            case "gradeGroupMismatch": return "Grade group mismatch"
            case "language": return "Language coverage"
            case "languageCommunication": return "No bilingual bridge (EN+JA)"
            case "helperOnlyGroup": return "Helpers-only group"
            case "minParentsCombined": return "Combined day needs 2+ parents"
            case "helperMonthlyLimit": return "Helper monthly limit"
            case "sameGender": return "Same-gender constraint"
            case "spouse": return "Spouse in same group"
            case "monthlyDuplicate": return "Monthly duplicate"
            case "minInterval": return "Assigned within 2 weeks"
            case "classLanguageCoverage": return "Bilingual needed (split class)"
            case "excessiveCount": return "Above average count"
            default: return key
            }
        }
    }
}

public struct CandidateListResponse: Codable, Equatable, Sendable {
    public let candidates: [AssignmentCandidateDTO]
}

public struct AssignedDateEntryDTO: Codable, Equatable, Sendable {
    public let date: String
    public let groupNumber: Int
}

public struct AssignmentCountMemberDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let count: Int
    public let excludeFromAutoAssign: Bool
    public let assignedDates: [AssignedDateEntryDTO]?

    enum CodingKeys: String, CodingKey {
        case id, name, count, excludeFromAutoAssign, assignedDates
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.count = try c.decode(Int.self, forKey: .count)
        self.excludeFromAutoAssign = try c.decodeIfPresent(Bool.self, forKey: .excludeFromAutoAssign) ?? false
        self.assignedDates = try c.decodeIfPresent([AssignedDateEntryDTO].self, forKey: .assignedDates)
    }
}

public struct AssignmentCountExtremeDTO: Codable, Equatable, Sendable {
    public let count: Int
    public let memberName: String
}

public struct AssignmentCountSummaryDTO: Codable, Equatable, Sendable {
    public let max: AssignmentCountExtremeDTO
    public let min: AssignmentCountExtremeDTO
    public let average: Double
}

public struct AssignmentCountsResponseDTO: Codable, Equatable, Sendable {
    public let fiscalYear: Int
    public let summary: AssignmentCountSummaryDTO
    public let members: [AssignmentCountMemberDTO]
    public let unassignedWeeks: Int
}

public enum LineExportRange: String, CaseIterable, Identifiable, Codable, Sendable {
    case oneMonth = "1m"
    case threeMonths = "3m"
    case sixMonths = "6m"
    case allFuture = "all_future"

    public var id: String { rawValue }

    public func localizedTitle(isJapanese: Bool) -> String {
        if isJapanese {
            switch self {
            case .oneMonth: return "1ヶ月"
            case .threeMonths: return "3ヶ月"
            case .sixMonths: return "6ヶ月"
            case .allFuture: return "未来全部"
            }
        } else {
            switch self {
            case .oneMonth: return "1 mo"
            case .threeMonths: return "3 mos"
            case .sixMonths: return "6 mos"
            case .allFuture: return "All future"
            }
        }
    }
}

public enum LineExportLang: String, CaseIterable, Identifiable, Codable, Sendable {
    case both = "both"
    case ja = "ja"
    case en = "en"

    public var id: String { rawValue }

    public func localizedTitle(isJapanese: Bool) -> String {
        if isJapanese {
            switch self {
            case .both: return "英語＋日本語"
            case .ja: return "日本語のみ"
            case .en: return "英語のみ"
            }
        } else {
            switch self {
            case .both: return "EN + JA"
            case .ja: return "Japanese"
            case .en: return "English"
            }
        }
    }
}

public struct LineMessageResponseDTO: Codable, Equatable, Sendable {
    public let text: String
    public let startYear: Int?
    public let startMonth: Int?
    public let endYear: Int?
    public let endMonth: Int?
    public let monthCount: Int?

    public init(
        text: String,
        startYear: Int? = nil,
        startMonth: Int? = nil,
        endYear: Int? = nil,
        endMonth: Int? = nil,
        monthCount: Int? = nil
    ) {
        self.text = text
        self.startYear = startYear
        self.startMonth = startMonth
        self.endYear = endYear
        self.endMonth = endMonth
        self.monthCount = monthCount
    }

    public func localizedRangeSummary(isJapanese: Bool) -> String? {
        guard let monthCount else { return nil }
        if monthCount == 0 {
            return isJapanese ? "選択した期間に割り当てがありません" : "No assignments found in this period"
        }
        guard let sy = startYear, let sm = startMonth, let ey = endYear, let em = endMonth else {
            return nil
        }
        if isJapanese {
            if sy == ey && sm == em {
                return "対象: \(sy)年\(sm)月（1ヶ月分）"
            }
            if sy == ey {
                return "対象: \(sy)年\(sm)月〜\(em)月（\(monthCount)ヶ月分）"
            }
            return "対象: \(sy)年\(sm)月〜\(ey)年\(em)月（\(monthCount)ヶ月分）"
        } else {
            if sy == ey && sm == em {
                return "Included: \(sy)/\(sm) (1 month)"
            }
            if sy == ey {
                return "Included: \(sy)/\(sm)-\(em) (\(monthCount) months)"
            }
            return "Included: \(sy)/\(sm)-\(ey)/\(em) (\(monthCount) months)"
        }
    }
}

public struct SuccessResponseDTO: Codable, Equatable, Sendable {
    public let success: Bool
}

public struct MCPServerInfo: Codable, Equatable, Sendable {
    public let name: String
    public let version: String
}

public struct MCPInitializeResult: Codable, Equatable, Sendable {
    public let protocolVersion: String
    public let serverInfo: MCPServerInfo
}

public struct MCPToolInfo: Codable, Identifiable, Equatable, Sendable {
    public var id: String { name }
    public let name: String
    public let description: String
}

public struct MCPToolListResult: Codable, Equatable, Sendable {
    public let tools: [MCPToolInfo]
}

public struct HistorySummaryDTO: Codable, Equatable, Sendable {
    public let members: Int
    public let schedules: Int
    public let assignments: Int
}

public struct HistoryEntryDTO: Codable, Identifiable, Equatable, Sendable {
    public let id: Int
    public let createdAt: String
    public let action: String
    public let source: String
    public let summary: HistorySummaryDTO

    public func localizedAction(isJapanese: Bool) -> String {
        if action.hasPrefix("restore_backup:#") {
            let targetId = String(action.dropFirst("restore_backup:#".count))
            return isJapanese
                ? "版 #\(targetId) へ復元する直前のバックアップ"
                : "Auto-backup before restoring #\(targetId)"
        }

        let base: String
        let detail: String?
        if let openIdx = action.firstIndex(of: "("),
           let closeIdx = action.lastIndex(of: ")"),
           openIdx < closeIdx {
            base = action[..<openIdx].trimmingCharacters(in: .whitespaces)
            detail = String(action[action.index(after: openIdx)..<closeIdx])
        } else {
            base = action
            detail = nil
        }

        let label = Self.actionLabel(base, isJapanese: isJapanese)
        if let detail, !detail.isEmpty {
            return "\(label) (\(detail))"
        }
        return label
    }

    public func formattedCreatedAt(isJapanese: Bool) -> String {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: createdAt) ?? ISO8601DateFormatter().date(from: createdAt)
        guard let date else { return createdAt }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: isJapanese ? "ja_JP" : "en_US")
        formatter.dateFormat = isJapanese ? "yyyy/MM/dd HH:mm:ss" : "yyyy-MM-dd HH:mm:ss"
        return formatter.string(from: date)
    }

    private static func actionLabel(_ base: String, isJapanese: Bool) -> String {
        if isJapanese {
            switch base {
            case "register_member": return "メンバー追加の前"
            case "update_member": return "メンバー編集の前"
            case "deactivate_member": return "メンバー無効化の前"
            case "reactivate_member": return "メンバー有効化の前"
            case "generate_monthly_schedule": return "スケジュール生成の前"
            case "toggle_schedule_exclusion": return "除外日切替の前"
            case "toggle_schedule_event": return "イベント日切替の前"
            case "toggle_schedule_ebt": return "EBT日切替の前"
            case "toggle_schedule_split_class", "toggle_schedule_splitClass": return "分級日切替の前"
            case "set_schedule_event_name": return "イベント名変更の前"
            case "update_schedule_split_type": return "分級タイプ変更の前"
            case "update_schedule_leader_count": return "リーダー人数変更の前"
            case "generate_monthly_assignments": return "割り当て自動生成の前"
            case "adjust_assignment": return "メンバー交代の前"
            case "unassign_member": return "担当解除の前"
            case "assign_to_vacant_slot": return "空き枠割り当ての前"
            case "create_assignment_group": return "グループ作成の前"
            case "delete_assignments_by_date": return "日別割り当てクリアの前"
            case "delete_monthly_assignments": return "月一括クリアの前"
            default: return base
            }
        } else {
            switch base {
            case "register_member": return "Before adding member"
            case "update_member": return "Before editing member"
            case "deactivate_member": return "Before deactivating member"
            case "reactivate_member": return "Before reactivating member"
            case "generate_monthly_schedule": return "Before generating schedule"
            case "toggle_schedule_exclusion": return "Before toggling exclusion"
            case "toggle_schedule_event": return "Before toggling event"
            case "toggle_schedule_ebt": return "Before toggling EBT"
            case "toggle_schedule_split_class", "toggle_schedule_splitClass": return "Before toggling split class"
            case "set_schedule_event_name": return "Before updating event name"
            case "update_schedule_split_type": return "Before updating split type"
            case "update_schedule_leader_count": return "Before updating leader count"
            case "generate_monthly_assignments": return "Before auto-generating assignments"
            case "adjust_assignment": return "Before replacing member"
            case "unassign_member": return "Before unassigning member"
            case "assign_to_vacant_slot": return "Before assigning to vacant slot"
            case "create_assignment_group": return "Before creating assignment group"
            case "delete_assignments_by_date": return "Before clearing daily assignments"
            case "delete_monthly_assignments": return "Before clearing monthly assignments"
            default: return base
            }
        }
    }
}

public struct HistoryListResponseDTO: Codable, Equatable, Sendable {
    public let entries: [HistoryEntryDTO]
}

public struct RestoreHistoryResponseDTO: Codable, Equatable, Sendable {
    public let restoredId: Int
    public let backupId: Int
    public let summary: HistorySummaryDTO
}
