import UIKit

/// Where the app finds the Santa Tracker site and API, plus a stable device id.
enum AppEnvironment {
    /// The SANTA_API_BASE_URL build setting, which is production for both Debug and
    /// Release. Server routes that haven't been deployed yet (app-config, voice) need a
    /// local `npm run dev` and the `-SantaAPIBaseURL` launch argument instead.
    static let baseURL: URL = {
        if let override = UserDefaults.standard.string(forKey: "SantaAPIBaseURL"), let url = URL(string: override) {
            return url
        }
        let value = Bundle.main.object(forInfoDictionaryKey: "SantaAPIBaseURL") as? String ?? ""
        return URL(string: value) ?? URL(string: "https://santatracker.levinmedia.com")!
    }()

    static let shareURL = URL(string: "https://santatracker.levinmedia.com")!

    static func url(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)!.absoluteURL
    }

    /// Sent with voice sessions for rate limiting and as a hashed safety identifier
    static var deviceId: String {
        UIDevice.current.identifierForVendor?.uuidString ?? "unknown-device"
    }
}
