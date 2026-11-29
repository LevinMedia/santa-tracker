import Foundation
import Observation

/// One line in the terminal scrollback
struct TerminalLine: Identifiable, Equatable {
    enum Kind: Equatable {
        case text(String)
        case rule
        case ascii
        case countdown
        case menu
    }

    let id = UUID()
    var kind: Kind
    var spacedBelow = false
}

/// Where the app goes when a command finishes
enum TerminalDestination: Identifiable, Equatable {
    case map(flight: String, mode: String)
    case poppaElf
    case donate(URL)
    case share
    case about

    var id: String {
        switch self {
        case .map(let flight, let mode): return "map-\(flight)-\(mode)"
        case .poppaElf: return "poppa"
        case .donate: return "donate"
        case .share: return "share"
        case .about: return "about"
        }
    }
}

/// Runs the C64-style boot sequence and the command menu, the same timeline
/// and copy as the web home page (`src/app/page.tsx`), driven by app-config.
@MainActor
@Observable
final class TerminalModel {
    private(set) var lines: [TerminalLine] = []
    /// The command currently being typed at the prompt during boot
    private(set) var typingText: String?
    /// The menu that accepts taps; older menus in the scrollback are dimmed
    private(set) var activeMenuID: UUID?
    /// Only the first menu of a launch types out its announcement; later ones appear at once
    private(set) var animatedMenuID: UUID?
    private(set) var isBusy = false
    /// Before, during or after the flight. Re-checked on a timer and on foreground,
    /// so the menu changes when the flight starts or ends while the app is open.
    private(set) var phase: FlightPhase
    /// Bumped on each long-press replay, as a haptic trigger
    private(set) var introReplayCount = 0
    var destination: TerminalDestination?
    /// Bumped when content grows without adding a line, so the view keeps scrolled to the bottom
    private(set) var scrollTick = 0

    private var config: AppConfig
    private let currentPhase: () -> FlightPhase
    private var bootTask: Task<Void, Never>?
    private var phaseTask: Task<Void, Never>?
    #if DEBUG
    private var didAutoCommand = false
    #endif

    private static let hasBootedKey = "hasBooted"

    init(config: AppConfig, phase: @escaping () -> FlightPhase) {
        self.config = config
        self.currentPhase = phase
        self.phase = phase()
    }

    func update(config: AppConfig) {
        self.config = config
        refreshPhase()
    }

    /// Re-reads the flight phase from the clock. When it changes, a menu that's on
    /// screen and idle is rebuilt so the L button and announcement update.
    func refreshPhase() {
        let latest = currentPhase()
        guard latest != phase else { return }
        phase = latest
        if destination == nil, bootTask == nil, activeMenuID != nil, !isBusy {
            quickBoot()
        }
    }

    // MARK: - Boot

    func start() {
        guard lines.isEmpty, bootTask == nil else { return }
        // Same 10 s cadence as the web home page's live check
        phaseTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(10))
                self?.refreshPhase()
            }
        }
        let skipIntro = UserDefaults.standard.bool(forKey: Self.hasBootedKey)
        #if DEBUG
        let forceIntro = UserDefaults.standard.bool(forKey: "ForceIntro")
        #else
        let forceIntro = false
        #endif
        if skipIntro && !forceIntro {
            quickBoot()
        } else {
            bootTask = Task { await runBootSequence() }
        }
    }

    /// Later launches skip straight to the title and menu, like the web's restored history
    private func quickBoot() {
        lines = [TerminalLine(kind: .ascii), TerminalLine(kind: .rule)]
        showMenu()
    }

    /// Plays the full boot intro again (long-press on the title). Doesn't change
    /// `hasBooted`, so later launches still go straight to the menu. Ignored while a
    /// command is running, since its task would keep writing into the new intro.
    func replayIntro() {
        guard destination == nil, !isBusy else { return }
        introReplayCount &+= 1
        bootTask?.cancel()
        typingText = nil
        lines = []
        activeMenuID = nil
        animatedMenuID = nil
        bootTask = Task { await runBootSequence() }
    }

    /// Skips whatever part of the intro is still playing
    func skipIntro() {
        guard bootTask != nil else { return }
        bootTask?.cancel()
        bootTask = nil
        typingText = nil
        UserDefaults.standard.set(true, forKey: Self.hasBootedKey)
        quickBoot()
    }

    private func runBootSequence() async {
        let clock = ContinuousClock()
        let started = clock.now
        func wait(until ms: Int) async {
            let target = started + .milliseconds(ms)
            if target > clock.now { try? await clock.sleep(until: target) }
        }

        for line in config.bootSequence {
            await wait(until: line.delay)
            if Task.isCancelled { return }
            if line.isCommand == true {
                for count in 0...line.text.count {
                    typingText = String(line.text.prefix(count))
                    try? await Task.sleep(for: .milliseconds(50))
                }
                try? await Task.sleep(for: .milliseconds(200))
                typingText = nil
            }
            append(.text(line.text))
        }

        await wait(until: 2000)
        if Task.isCancelled { return }
        append(.ascii)

        for item in config.menuItems {
            await wait(until: item.delay)
            if Task.isCancelled { return }
            switch item.type {
            case "hr": append(.rule)
            case "countdown": append(.countdown)
            default:
                let text = item.text ?? ""
                if item.isSecurityBypass == true {
                    let id = append(.text("\(text) / ..."))
                    let frames = ["/", "—", "\\", "|"]
                    for frame in 1...25 {
                        try? await Task.sleep(for: .milliseconds(120))
                        if Task.isCancelled { return }
                        replace(id, with: .text("\(text) \(frames[frame % 4]) \(String(repeating: ".", count: frame % 3 + 1))"))
                    }
                } else {
                    append(.text(text))
                }
            }
        }

        await wait(until: 8400)
        if Task.isCancelled { return }
        bootTask = nil
        UserDefaults.standard.set(true, forKey: Self.hasBootedKey)
        showMenu()
    }

    // MARK: - Menu

    /// The app shows a single replay: the most recent completed flight.
    /// Once this year's flight is over that's "5", before then it's last year's "R".
    var replayKey: String {
        phase == .complete ? "5" : "R"
    }

    /// Menu options in the web's order, with only the one replay and no Quit
    var menuOptions: [AppConfig.CommandOption] {
        config.commandOptions.filter { option in
            switch option.key {
            case "5", "R": return option.key == replayKey
            case "Q": return false
            default: return true
            }
        }
    }

    var announcement: String {
        switch phase {
        case .beforeFlight: return config.announcements.beforeFlight
        case .live: return config.announcements.live
        case .complete: return config.announcements.complete
        }
    }

    var isLive: Bool { phase == .live }
    var asciiTitle: String { config.asciiTitle }
    var flight: AppConfig.Flight { config.flight }
    var aboutText: String { config.aboutText }
    var githubURL: URL? { URL(string: config.links.github) }

    func contentGrew() {
        scrollTick &+= 1
    }

    private func showMenu() {
        let id = append(.menu)
        activeMenuID = id
        #if DEBUG
        // Lets the simulator drive a command without taps, e.g. -AutoCommand R
        if let command = UserDefaults.standard.string(forKey: "AutoCommand"), !didAutoCommand {
            didAutoCommand = true
            Task {
                try? await Task.sleep(for: .seconds(1))
                self.handle(command)
            }
        }
        #endif
        if animatedMenuID == nil, bootTask == nil, lines.count > 3 {
            animatedMenuID = id
        }
        isBusy = false
    }

    /// Clears the scrollback back to the title and a fresh menu, rather than
    /// growing a continuous feed like the web does
    func returnToMenu() {
        destination = nil
        quickBoot()
    }

    // MARK: - Commands

    func handle(_ rawKey: String) {
        let key = rawKey.uppercased()
        guard !isBusy else { return }

        guard activeMenuID != nil else { return }

        switch key {
        case "L" where isLive:
            launch(command: "L", label: "LIVE NOW - TRACK SANTA",
                   loading: "CONNECTING TO LIVE SANTA FEED", frames: 15, frameMs: 100,
                   ready: "LIVE FEED ESTABLISHED. LAUNCHING TRACKER...",
                   destination: .map(flight: config.flight.liveFlightFile, mode: "live"))
        case "R" where replayKey == "R":
            let year = config.flight.previousYear
            launch(command: "R", label: "\(year) TRACKER REPLAY",
                   loading: "LOADING \(year) TRACKER REPLAY", frames: 18, frameMs: 140,
                   ready: "REPLAY READY. LAUNCHING \(year) MISSION...",
                   destination: .map(flight: "\(year)_santa_tracker", mode: "replay"))
        case "5" where replayKey == "5":
            let year = config.flight.currentYear
            launch(command: "5", label: "\(year) TRACKER REPLAY",
                   loading: "LOADING \(year) TRACKER REPLAY", frames: 18, frameMs: 140,
                   ready: "REPLAY READY. LAUNCHING \(year) MISSION...",
                   destination: .map(flight: "\(year)_santa_tracker", mode: "replay"))
        case "P":
            destination = .poppaElf
        case "D":
            runCommand("D", label: "DONATE FOR PARKINSON'S RESEARCH") {
                self.append(.text("OPENING DONATION PAGE..."), spaced: true)
                self.destination = URL(string: self.config.links.donate).map { .donate($0) }
            }
        case "S":
            runCommand("S", label: "SHARE SANTA TRACKER") {
                self.append(.text("SHARE DIALOG OPENED. SEND SANTA TRACKER FROM YOUR DEVICE."), spaced: true)
                self.destination = .share
            }
        case "A":
            destination = .about
        case "HELP":
            runCommand("HELP", label: "") { self.returnToMenu() }
        default:
            runCommand(key, label: "") {
                self.append(.text("UNKNOWN COMMAND \"\(key)\""))
                Task {
                    try? await Task.sleep(for: .milliseconds(1200))
                    self.returnToMenu()
                }
            }
        }
    }

    private func runCommand(_ key: String, label: String, then: @escaping () -> Void) {
        isBusy = true
        activeMenuID = nil
        append(.text("> \(label.isEmpty ? key : label)"))
        Task {
            try? await Task.sleep(for: .milliseconds(200))
            then()
            if destination == nil { isBusy = false }
        }
    }

    private func launch(command: String, label: String, loading: String, frames: Int, frameMs: Int, ready: String, destination: TerminalDestination) {
        isBusy = true
        activeMenuID = nil
        append(.text("> \(label)"))
        Task {
            try? await Task.sleep(for: .milliseconds(200))
            let spinner = ["/", "-", "\\", "|"]
            let id = append(.text("\(loading) / ..."))
            for frame in 0..<frames {
                replace(id, with: .text("\(loading) \(spinner[frame % 4]) \(String(repeating: ".", count: frame % 3 + 1))"))
                try? await Task.sleep(for: .milliseconds(frameMs))
            }
            append(.text(ready), spaced: true)
            try? await Task.sleep(for: .milliseconds(300))
            self.destination = destination
        }
    }

    // MARK: - Scrollback

    @discardableResult
    private func append(_ kind: TerminalLine.Kind, spaced: Bool = false) -> UUID {
        let line = TerminalLine(kind: kind, spacedBelow: spaced)
        lines.append(line)
        return line.id
    }

    private func replace(_ id: UUID, with kind: TerminalLine.Kind) {
        guard let index = lines.firstIndex(where: { $0.id == id }) else { return }
        lines[index].kind = kind
    }
}
