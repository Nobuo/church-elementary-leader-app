import SwiftUI
import LeaderMCPCore

struct MembersView: View {
    @Environment(AppState.self) private var state
    @State private var searchText = ""
    @State private var showInactive = false
    @State private var showingAddSheet = false

    private var filteredMembers: [MemberDTO] {
        state.members.filter { member in
            (showInactive || member.isActive) &&
            (searchText.isEmpty || member.name.localizedCaseInsensitiveContains(searchText))
        }
    }

    var body: some View {
        NavigationStack {
            List {
                Toggle(state.isJapanese ? "無効メンバーも表示" : "Show inactive members", isOn: $showInactive)

                ForEach(filteredMembers) { member in
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(member.name)
                                    .font(.headline)
                                    .foregroundStyle(member.isActive ? .primary : .secondary)
                                if !member.isActive {
                                    Text(state.isJapanese ? "無効" : "Inactive")
                                        .font(.caption2)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.secondary.opacity(0.2))
                                        .clipShape(Capsule())
                                }
                                if member.excludeFromAutoAssign {
                                    Text(state.isJapanese ? "手動のみ" : "Manual only")
                                        .font(.caption2)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.orange.opacity(0.2))
                                        .foregroundStyle(.orange)
                                        .clipShape(Capsule())
                                }
                            }
                            Text(memberMetaLabel(member))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            if !member.notes.isEmpty {
                                Text(member.notes).font(.caption2).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        Menu {
                            Button(
                                member.excludeFromAutoAssign
                                    ? (state.isJapanese ? "自動割り当て対象に戻す" : "Include in auto-assign")
                                    : (state.isJapanese ? "自動割り当てから除外（手動のみ）" : "Exclude from auto-assign (manual only)")
                            ) {
                                Task { await state.toggleMemberExcludeFromAutoAssign(member) }
                            }
                            Button(
                                member.isActive
                                    ? (state.isJapanese ? "無効化" : "Deactivate")
                                    : (state.isJapanese ? "有効化" : "Reactivate"),
                                role: member.isActive ? .destructive : nil
                            ) {
                                Task { await state.toggleMemberActive(member) }
                            }
                        } label: {
                            Image(systemName: "ellipsis.circle")
                                .font(.title3)
                        }
                    }
                }
            }
            .searchable(text: $searchText, prompt: state.isJapanese ? "名前で検索" : "Search by name")
            .navigationTitle(state.isJapanese ? "メンバー" : "Members")
            .refreshable {
                await state.refreshMembers(activeOnly: false)
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingAddSheet = true
                    } label: {
                        Image(systemName: "person.badge.plus")
                    }
                }
            }
            .task {
                await state.refreshMembers(activeOnly: false)
            }
            .sheet(isPresented: $showingAddSheet) {
                AddMemberSheet()
                    .environment(state)
            }
        }
    }

    private func memberMetaLabel(_ member: MemberDTO) -> String {
        let grade: String
        switch member.gradeGroup {
        case "UPPER": grade = state.isJapanese ? "高学年" : "Upper"
        case "LOWER": grade = state.isJapanese ? "低学年" : "Lower"
        case "ANY": grade = state.isJapanese ? "どちらでも" : "Any"
        default: grade = member.gradeGroup
        }

        let lang: String
        switch member.language {
        case "JAPANESE": lang = state.isJapanese ? "日本語" : "Japanese"
        case "ENGLISH": lang = state.isJapanese ? "英語" : "English"
        case "BOTH": lang = state.isJapanese ? "両方" : "Both"
        default: lang = member.language
        }

        let gender: String
        switch member.gender {
        case "MALE": gender = state.isJapanese ? "男性" : "Male"
        case "FEMALE": gender = state.isJapanese ? "女性" : "Female"
        default: gender = member.gender
        }

        return "\(grade) / \(lang) / \(gender)"
    }
}

private struct AddMemberSheet: View {
    @Environment(AppState.self) private var state
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var gender = "MALE"
    @State private var language = "JAPANESE"
    @State private var gradeGroup = "UPPER"
    @State private var memberType = "PARENT_SINGLE"
    @State private var sameGenderOnly = false
    @State private var excludeFromAutoAssign = false
    @State private var notes = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField(state.isJapanese ? "氏名" : "Name", text: $name)

                Picker(state.isJapanese ? "性別" : "Gender", selection: $gender) {
                    Text(state.isJapanese ? "男性" : "Male").tag("MALE")
                    Text(state.isJapanese ? "女性" : "Female").tag("FEMALE")
                }

                Picker(state.isJapanese ? "言語" : "Language", selection: $language) {
                    Text(state.isJapanese ? "日本語" : "Japanese").tag("JAPANESE")
                    Text(state.isJapanese ? "英語" : "English").tag("ENGLISH")
                    Text(state.isJapanese ? "両方" : "Both").tag("BOTH")
                }

                Picker(state.isJapanese ? "担当区分" : "Grade Group", selection: $gradeGroup) {
                    Text(state.isJapanese ? "高学年" : "Upper").tag("UPPER")
                    Text(state.isJapanese ? "低学年" : "Lower").tag("LOWER")
                    Text(state.isJapanese ? "どちらでも" : "Any").tag("ANY")
                }

                Picker(state.isJapanese ? "メンバー種別" : "Member Type", selection: $memberType) {
                    Text(state.isJapanese ? "保護者（単身）" : "Parent (Single)").tag("PARENT_SINGLE")
                    Text(state.isJapanese ? "保護者（夫婦）" : "Parent (Couple)").tag("PARENT_COUPLE")
                    Text(state.isJapanese ? "ヘルパー" : "Helper").tag("HELPER")
                }

                Toggle(state.isJapanese ? "同性ペア制限" : "Same-gender only", isOn: $sameGenderOnly)
                Toggle(state.isJapanese ? "自動割り当てから除外（手動のみ）" : "Exclude from auto-assign (manual only)", isOn: $excludeFromAutoAssign)
                TextField(state.isJapanese ? "備考" : "Notes", text: $notes)
            }
            .navigationTitle(state.isJapanese ? "メンバー追加" : "Add Member")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(state.isJapanese ? "キャンセル" : "Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(state.isJapanese ? "登録" : "Save") {
                        Task {
                            await state.registerMember(
                                name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                                gender: gender,
                                language: language,
                                gradeGroup: gradeGroup,
                                memberType: memberType,
                                sameGenderOnly: sameGenderOnly,
                                excludeFromAutoAssign: excludeFromAutoAssign,
                                notes: notes
                            )
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }
}
