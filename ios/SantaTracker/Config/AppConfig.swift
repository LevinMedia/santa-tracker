import Foundation
import Observation

/// Mirrors /api/app-config: the flight window and the home screen content.
struct AppConfig: Codable, Equatable {
    struct Flight: Codable, Equatable {
        let liveFlightFile: String
        let start: Double
        let end: Double
        let currentYear: Int
        let previousYear: Int

        var startDate: Date { Date(timeIntervalSince1970: start / 1000) }
        var endDate: Date { Date(timeIntervalSince1970: end / 1000) }
    }

    struct Announcements: Codable, Equatable {
        let beforeFlight: String
        let live: String
        let complete: String
    }

    struct BootLine: Codable, Equatable {
        let text: String
        let delay: Int
        let isCommand: Bool?
    }

    struct MenuItem: Codable, Equatable {
        let text: String?
        let delay: Int
        let type: String?
        let isSecurityBypass: Bool?
    }

    struct CommandOption: Codable, Equatable {
        let key: String
        let label: String
        let href: String
        let delay: Int
        let external: Bool?
    }

    struct Links: Codable, Equatable {
        let donate: String
        let github: String
    }

    let version: Int
    let flight: Flight
    let announcements: Announcements
    let asciiTitle: String
    let bootSequence: [BootLine]
    let menuItems: [MenuItem]
    let commandOptions: [CommandOption]
    let aboutText: String
    let links: Links
}

enum FlightPhase {
    case beforeFlight, live, complete
}

/// Loads app config: bundled copy first, then the cached copy, then the server.
@MainActor
@Observable
final class AppConfigStore {
    private(set) var config: AppConfig

    private static var cacheURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("app-config.json")
    }

    init() {
        if let data = try? Data(contentsOf: Self.cacheURL), let cached = try? JSONDecoder().decode(AppConfig.self, from: data) {
            config = cached
        } else {
            config = Self.bundled
        }
    }

    static let bundled: AppConfig = {
        let url = Bundle.main.url(forResource: "app-config", withExtension: "json")!
        return try! JSONDecoder().decode(AppConfig.self, from: Data(contentsOf: url))
    }()

    func refresh() async {
        do {
            var request = URLRequest(url: AppEnvironment.url("/api/app-config"))
            request.cachePolicy = .reloadRevalidatingCacheData
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { return }
            let fresh = try JSONDecoder().decode(AppConfig.self, from: data)
            if fresh != config {
                config = fresh
                try? data.write(to: Self.cacheURL)
            }
            LaunchNotification.reschedule(for: fresh.flight)
        } catch {
            print("[AppConfig] Refresh failed, keeping current copy:", error.localizedDescription)
        }
    }

    /// Same check as the web home page: the device clock against the flight window
    func phase(at date: Date = .now) -> FlightPhase {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "ForceLive") { return .live }
        #endif
        if date < config.flight.startDate { return .beforeFlight }
        if date <= config.flight.endDate { return .live }
        return .complete
    }
}
