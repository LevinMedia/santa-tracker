import Foundation
import UserNotifications

/// "Santa's sleigh has launched!" scheduled locally for the flight start time.
/// No push server: the time comes from app-config.
enum LaunchNotification {
    private static let idPrefix = "santa-launch-"

    /// Asks for permission. Called after the first menu appears, not at launch.
    static func requestPermissionIfNeeded(for flight: AppConfig.Flight) {
        guard flight.startDate > .now else { return }
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .notDetermined else {
                reschedule(for: flight)
                return
            }
            center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
                if granted { reschedule(for: flight) }
            }
        }
    }

    /// Replaces any pending launch notification with one for this flight window
    static func reschedule(for flight: AppConfig.Flight) {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
            center.getPendingNotificationRequests { pending in
                let stale = pending.map(\.identifier).filter { $0.hasPrefix(idPrefix) }
                center.removePendingNotificationRequests(withIdentifiers: stale)

                let seconds = flight.startDate.timeIntervalSinceNow
                guard seconds > 60 else { return }

                let content = UNMutableNotificationContent()
                content.title = "Santa's sleigh has launched! 🎅"
                content.body = "Elevated magic detected at the North Pole. Tap to track Santa live."
                content.sound = .default

                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
                let request = UNNotificationRequest(identifier: "\(idPrefix)\(Int(flight.start))", content: content, trigger: trigger)
                center.add(request)
            }
        }
    }
}
