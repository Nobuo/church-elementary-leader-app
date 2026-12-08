import SwiftUI

struct ContentView: View {
    @Environment(AppState.self) private var state

    var body: some View {
        TabView {
            AssignmentsView()
                .tabItem {
                    Label(state.isJapanese ? "割り当て" : "Assignments", systemImage: "person.2.badge.gearshape")
                }

            SchedulesView()
                .tabItem {
                    Label(state.isJapanese ? "スケジュール" : "Schedules", systemImage: "calendar")
                }

            MembersView()
                .tabItem {
                    Label(state.isJapanese ? "メンバー" : "Members", systemImage: "person.3")
                }

            SettingsView()
                .tabItem {
                    Label(state.isJapanese ? "設定" : "Settings", systemImage: "gearshape")
                }
        }
    }
}
