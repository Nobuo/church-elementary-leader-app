import SwiftUI
import LeaderMCPCore

struct SettingsView: View {
    @Environment(AppState.self) private var state
    @State private var showingHistorySheet = false

    var body: some View {
        @Bindable var bindableState = state

        NavigationStack {
            Form {
                Section(
                    header: Text(state.isJapanese ? "MCP サーバー接続（Wi-Fi / Tailscale）" : "MCP Server Connection (Wi-Fi / Tailscale)"),
                    footer: Text(
                        state.isJapanese
                            ? "自宅Wi-FiまたはTailscaleのURL（例: http://100.x.x.x:3456/mcp）と共有トークンを入力してください。予備URLを設定すると、外出先（5G＋Tailscale）と自宅Wi-Fiの間で接続できない場合に自動で切り替えます。末尾の /mcp は省略しても自動補完されます。"
                            : "Enter your Mac server URL over Wi-Fi or Tailscale (e.g. http://100.x.x.x:3456/mcp) and shared auth token. If a fallback URL is set, the app automatically retries it when the primary URL is unreachable. A missing /mcp path is appended automatically."
                    )
                ) {
                    TextField("http://100.x.x.x:3456/mcp", text: $bindableState.endpointURLString)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()

                    TextField(
                        state.isJapanese ? "予備URL（任意・Wi-Fi / Tailscale）" : "Fallback URL (Optional)",
                        text: $bindableState.fallbackEndpointURLString
                    )
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    SecureField(
                        state.isJapanese ? "共有トークン (Bearer Token)" : "Shared Auth Token",
                        text: $bindableState.authToken
                    )
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()

                    Button {
                        Task { await state.testConnection() }
                    } label: {
                        HStack {
                            Text(state.isJapanese ? "接続テスト（MCP initialize）" : "Test Connection (MCP)")
                            Spacer()
                            if state.isLoading {
                                ProgressView()
                            }
                        }
                    }

                    if let status = state.connectionStatusMessage {
                        Label(status, systemImage: "checkmark.circle.fill")
                            .foregroundStyle(.green)
                            .font(.footnote)
                    }
                    if let error = state.lastError {
                        Label(error, systemImage: "xmark.octagon.fill")
                            .foregroundStyle(.red)
                            .font(.footnote)
                    }
                }

                Section(state.isJapanese ? "表示設定" : "Preferences") {
                    Picker(state.isJapanese ? "言語" : "Language", selection: $bindableState.language) {
                        Text("日本語").tag("ja")
                        Text("English").tag("en")
                    }
                }

                Section(
                    header: Text("Apple Watch"),
                    footer: Text(
                        state.isJapanese
                            ? "iPhone で同期した今月・翌月の担当データを Apple Watch と文字盤コンプリケーションへ自動送信します。"
                            : "Automatically syncs cached assignments for this and next month to Apple Watch and complications."
                    )
                ) {
                    Button {
                        state.syncToWatch()
                    } label: {
                        Label(
                            state.isJapanese ? "Apple Watch へ今すぐ同期" : "Sync to Apple Watch Now",
                            systemImage: "applewatch.radiowaves.left.and.right"
                        )
                    }

                    if let status = state.watchSyncStatusMessage {
                        Text(status)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }

                Section(state.isJapanese ? "操作履歴・バックアップ" : "Version History") {
                    Button {
                        showingHistorySheet = true
                    } label: {
                        Label(
                            state.isJapanese ? "操作履歴を見る・版を戻す" : "View History & Restore",
                            systemImage: "clock.arrow.circlepath"
                        )
                    }
                }

                Section(state.isJapanese ? "オフラインキャッシュ" : "Offline Cache") {
                    Button(role: .destructive) {
                        state.clearCache()
                    } label: {
                        Text(state.isJapanese ? "キャッシュを削除" : "Clear Local Cache")
                    }
                }
            }
            .navigationTitle(state.isJapanese ? "設定" : "Settings")
            .sheet(isPresented: $showingHistorySheet) {
                HistorySheet()
                    .environment(state)
            }
        }
    }
}

struct HistorySheet: View {
    @Environment(AppState.self) private var state
    @Environment(\.dismiss) private var dismiss
    @State private var pendingRestore: HistoryEntryDTO?
    @State private var restoreBanner: String?

    var body: some View {
        NavigationStack {
            List {
                if let banner = restoreBanner {
                    Label(banner, systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                        .font(.footnote)
                }

                if let error = state.lastError {
                    Label(error, systemImage: "xmark.octagon.fill")
                        .foregroundStyle(.red)
                        .font(.footnote)
                }

                Section(
                    footer: Text(
                        state.isJapanese
                            ? "変更直前の状態が自動保存されています（最新100件）。復元時も現在の状態が自動バックアップされます。"
                            : "States before each change are auto-saved (up to 100 versions). Current state is also backed up before restoring."
                    )
                ) {
                    if state.historyEntries.isEmpty {
                        ContentUnavailableView(
                            state.isJapanese ? "履歴がありません" : "No History",
                            systemImage: "clock.arrow.circlepath",
                            description: Text(
                                state.isJapanese
                                    ? "メンバー・スケジュール・割り当てを変更すると自動で記録されます。"
                                    : "Changes to members, schedules, or assignments will be recorded automatically."
                            )
                        )
                    } else {
                        ForEach(state.historyEntries) { entry in
                            HStack(alignment: .top, spacing: 10) {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 6) {
                                        Text("#\(entry.id)")
                                            .font(.caption.monospacedDigit().bold())
                                            .foregroundStyle(.secondary)
                                        Text(entry.localizedAction(isJapanese: state.isJapanese))
                                            .font(.subheadline.weight(.medium))
                                    }
                                    HStack(spacing: 6) {
                                        Text(entry.formattedCreatedAt(isJapanese: state.isJapanese))
                                        Text("•")
                                        Text(entry.source == "mcp" ? "iPhone" : "Web")
                                    }
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)

                                    Text(
                                        state.isJapanese
                                            ? "メンバー \(entry.summary.members)名 / 日程 \(entry.summary.schedules)日 / 割当 \(entry.summary.assignments)件"
                                            : "Members: \(entry.summary.members) / Schedules: \(entry.summary.schedules) / Assignments: \(entry.summary.assignments)"
                                    )
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button(state.isJapanese ? "戻す" : "Restore") {
                                    pendingRestore = entry
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }
            }
            .navigationTitle(state.isJapanese ? "操作履歴" : "History")
            .refreshable {
                await state.refreshHistory()
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(state.isJapanese ? "閉じる" : "Close") { dismiss() }
                }
            }
            .task {
                await state.refreshHistory()
            }
            .confirmationDialog(
                state.isJapanese ? "この時点に戻しますか？" : "Restore this version?",
                isPresented: Binding(
                    get: { pendingRestore != nil },
                    set: { if !$0 { pendingRestore = nil } }
                ),
                titleVisibility: .visible
            ) {
                if let target = pendingRestore {
                    Button(
                        state.isJapanese ? "版 #\(target.id) に戻す" : "Restore #\(target.id)",
                        role: .destructive
                    ) {
                        Task {
                            if let res = await state.restoreHistory(id: target.id) {
                                restoreBanner = state.isJapanese
                                    ? "版 #\(res.restoredId) に復元しました（直前の状態は #\(res.backupId) に保存）"
                                    : "Restored #\(res.restoredId) (previous state backed up as #\(res.backupId))"
                            }
                            pendingRestore = nil
                        }
                    }
                }
                Button(state.isJapanese ? "キャンセル" : "Cancel", role: .cancel) {
                    pendingRestore = nil
                }
            } message: {
                if let target = pendingRestore {
                    Text(
                        state.isJapanese
                            ? "「\(target.localizedAction(isJapanese: true))」の時点に戻します。現在の状態は自動でバックアップされます。"
                            : "Restore to \"\(target.localizedAction(isJapanese: false))\". Your current state will be backed up automatically."
                    )
                }
            }
        }
    }
}
