import SwiftUI

@main
struct SantaTrackerApp: App {
    @State private var config = AppConfigStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            HomeView()
                .environment(config)
                .preferredColorScheme(.dark)
                .statusBarHidden(false)
                .task { await config.refresh() }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active {
                        Task { await config.refresh() }
                    }
                }
        }
    }
}
