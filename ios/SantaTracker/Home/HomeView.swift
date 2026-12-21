import SwiftUI

/// The terminal home screen: boot intro, then the command menu.
struct HomeView: View {
    @Environment(AppConfigStore.self) private var configStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var model: TerminalModel?
    @State private var cursorOn = true
    @State private var askedForNotifications = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let model {
                terminal(model)
            }
            CRTOverlay()
        }
        .overlay(alignment: .top) {
            LinearGradient(colors: [.black, .black.opacity(0)], startPoint: .top, endPoint: .bottom)
                .frame(height: 70)
                .ignoresSafeArea(edges: .top)
                .allowsHitTesting(false)
        }
        .onAppear {
            if model == nil {
                let model = TerminalModel(config: configStore.config, phase: { [configStore] in configStore.phase() })
                self.model = model
                model.start()
            }
        }
        .onChange(of: configStore.config) { _, config in
            model?.update(config: config)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { model?.refreshPhase() }
        }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(530))
                cursorOn.toggle()
            }
        }
    }

    @ViewBuilder
    private func terminal(_ model: TerminalModel) -> some View {
        @Bindable var model = model
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(model.lines) { line in
                        lineView(line, model: model)
                            .padding(.bottom, line.spacedBelow ? 28 : 0)
                    }
                    if let typing = model.typingText {
                        Text(typing + (cursorOn ? "█" : " "))
                            .frame(minHeight: 22, alignment: .leading)
                    }
                    if model.activeMenuID != nil {
                        Text("READY. " + (cursorOn ? "█" : " "))
                            .padding(.top, 20)
                    }
                    Color.clear.frame(height: 60).id("bottom")
                }
                .font(Terminal.font(14))
                .foregroundStyle(Terminal.green)
                .phosphorGlow()
                .frame(maxWidth: 650, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.top, 8)
            }
            .scrollIndicators(.hidden)
            .onChange(of: model.lines.count) {
                withAnimation(.easeOut(duration: 0.15)) { proxy.scrollTo("bottom", anchor: .bottom) }
            }
            .onChange(of: model.typingText) {
                proxy.scrollTo("bottom", anchor: .bottom)
            }
            .onChange(of: model.scrollTick) {
                proxy.scrollTo("bottom", anchor: .bottom)
            }
            .onChange(of: model.activeMenuID) {
                proxy.scrollTo("bottom", anchor: .bottom)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { model.skipIntro() }
        .onChange(of: model.activeMenuID) { _, id in
            guard id != nil, !askedForNotifications else { return }
            askedForNotifications = true
            LaunchNotification.requestPermissionIfNeeded(for: model.flight)
        }
        .fullScreenCover(item: mapBinding(model)) { destination in
            if case .map(let flight, let mode) = destination {
                MapScreen(flight: flight, mode: mode) { model.returnToMenu() }
            }
        }
        .fullScreenCover(isPresented: poppaBinding(model)) {
            PoppaElfView()
        }
        .sheet(item: donateBinding(model), onDismiss: { model.returnToMenu() }) { url in
            SafariView(url: url).ignoresSafeArea()
        }
        .sheet(isPresented: aboutBinding(model)) {
            AboutSheet(text: model.aboutText, githubURL: model.githubURL)
        }
        .sheet(isPresented: shareBinding(model), onDismiss: { model.returnToMenu() }) {
            ShareSheet(items: [AppEnvironment.shareURL])
                .presentationDetents([.medium, .large])
        }
    }

    @ViewBuilder
    private func lineView(_ line: TerminalLine, model: TerminalModel) -> some View {
        switch line.kind {
        case .text(let text):
            Text(model.isLive ? text.replacingOccurrences(of: "NOMINAL", with: "ELEVATED").replacingOccurrences(of: "STANDBY", with: "ACTIVE") : text)
                .fixedSize(horizontal: false, vertical: true)
                .frame(minHeight: 22, alignment: .leading)
        case .rule:
            Rectangle()
                .fill(Terminal.green.opacity(0.7))
                .frame(height: 1)
                .frame(minHeight: 22)
        case .ascii:
            AsciiTitle(text: model.asciiTitle)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
                .onLongPressGesture { model.replayIntro() }
                .sensoryFeedback(.impact(weight: .medium), trigger: model.introReplayCount)
                .accessibilityAction(named: "Replay intro") { model.replayIntro() }
        case .countdown:
            CountdownLine(isLive: model.isLive, isComplete: model.phase == .complete, flightStart: configStore.config.flight.startDate)
        case .menu:
            MenuEntry(
                model: model,
                isActive: line.id == model.activeMenuID,
                animate: line.id == model.animatedMenuID
            )
        }
    }

    // MARK: - Destination bindings

    private func mapBinding(_ model: TerminalModel) -> Binding<TerminalDestination?> {
        Binding(
            get: { if case .map = model.destination { return model.destination } else { return nil } },
            set: { if $0 == nil, case .map = model.destination { model.destination = nil } }
        )
    }

    private func poppaBinding(_ model: TerminalModel) -> Binding<Bool> {
        Binding(
            get: { model.destination == .poppaElf },
            set: { if !$0, model.destination == .poppaElf { model.destination = nil } }
        )
    }

    private func donateBinding(_ model: TerminalModel) -> Binding<URL?> {
        Binding(
            get: { if case .donate(let url) = model.destination { return url } else { return nil } },
            set: { _ in }
        )
    }

    private func aboutBinding(_ model: TerminalModel) -> Binding<Bool> {
        Binding(
            get: { model.destination == .about },
            set: { if !$0, model.destination == .about { model.destination = nil } }
        )
    }

    private func shareBinding(_ model: TerminalModel) -> Binding<Bool> {
        Binding(get: { model.destination == .share }, set: { _ in })
    }
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}

/// The big block-letter title, sized so its longest line fills the width
private struct AsciiTitle: View {
    let text: String
    @State private var width: CGFloat = 360

    var body: some View {
        let lines = text.components(separatedBy: "\n")
        let longest = max(lines.map(\.count).max() ?? 1, 1)
        // Menlo's advance is 0.602 of the point size
        let size = min(16, width / (CGFloat(longest) * 0.602))
        Text(text.trimmingCharacters(in: .newlines))
            .font(.custom("Menlo", size: size))
            .lineSpacing(0)
            .fixedSize()
            .phosphorGlow()
            // minWidth 0 so the measured width is the space available, not the text's own width
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .padding(.horizontal, 28)
    }
}

/// Counts down to liftoff before the flight, then to local midnight next Christmas, the same as the web
private struct CountdownLine: View {
    let isLive: Bool
    let isComplete: Bool
    let flightStart: Date

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(text(now: context.date))
                .frame(minHeight: 22, alignment: .leading)
        }
    }

    private func text(now: Date) -> String {
        if isLive { return "    IT'S SANTA TIME LET'S GOOOOO 🎅🎄🎁" }
        // Holds at zero after liftoff until the phase check swaps in the live text
        var target = flightStart
        if isComplete {
            let calendar = Calendar.current
            let year = calendar.component(.year, from: now)
            target = calendar.date(from: DateComponents(year: year, month: 12, day: 25))!
            if now > target { target = calendar.date(from: DateComponents(year: year + 1, month: 12, day: 25))! }
        }
        let diff = max(0, Int(target.timeIntervalSince(now)))
        let d = diff / 86400, h = diff % 86400 / 3600, m = diff % 3600 / 60, s = diff % 60
        let label = isComplete ? "COUNTDOWN TO NEXT SANTA TIME" : "COUNTDOWN TO SANTA TIME"
        return String(format: "    %@ .. %02dD %02dH %02dM %02dS", label, d, h, m, s)
    }
}

/// Announcement, call to action, and the command buttons
private struct MenuEntry: View {
    let model: TerminalModel
    let isActive: Bool
    let animate: Bool

    @State private var typedCount = 0
    @State private var visibleButtons = 0
    @State private var started = false

    var body: some View {
        let announcement = model.announcement
        let options = model.menuOptions
        let typingDone = !animate || typedCount >= announcement.count
        let shownButtons = animate ? visibleButtons : options.count

        VStack(alignment: .leading, spacing: 0) {
            Text(animate ? String(announcement.prefix(typedCount)) : announcement)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 16)
                .contentShape(Rectangle())
                .onTapGesture { typedCount = announcement.count }

            if typingDone {
                Text("Tap a command to continue:")
                    .padding(.bottom, 12)
                VStack(alignment: .leading, spacing: 8) {
                    if model.isLive {
                        Button { model.handle("L") } label: {
                            HStack(spacing: 12) {
                                Circle().fill(.white).frame(width: 7, height: 7)
                                Text("LIVE NOW - TRACK SANTA")
                            }
                        }
                        .buttonStyle(CommandButtonStyle(kind: isActive ? .live : .disabled))
                        .phaseAnimator([1.0, 0.65]) { view, opacity in view.opacity(isActive ? opacity : 1) } animation: { _ in .easeInOut(duration: 0.9) }
                    }
                    ForEach(Array(options.prefix(shownButtons)), id: \.key) { option in
                        Button { model.handle(option.key) } label: {
                            CommandLabel(label: option.label)
                        }
                        .buttonStyle(CommandButtonStyle(kind: kind(for: option)))
                        .transition(.opacity)
                    }
                }
                .disabled(!isActive)
                .sensoryFeedback(.selection, trigger: model.destination)
                .fixedSize(horizontal: true, vertical: false)
            }
        }
        .padding(.top, 8)
        .padding(.bottom, 32)
        .task(id: animate) {
            guard animate, !started else { return }
            started = true
            while typedCount < announcement.count {
                try? await Task.sleep(for: .milliseconds(15))
                typedCount += 1
                if typedCount % 40 == 0 { model.contentGrew() }
            }
            model.contentGrew()
            try? await Task.sleep(for: .milliseconds(150))
            while visibleButtons < options.count {
                try? await Task.sleep(for: .milliseconds(120))
                withAnimation(.easeOut(duration: 0.2)) { visibleButtons += 1 }
                model.contentGrew()
            }
        }
    }

    private func kind(for option: AppConfig.CommandOption) -> CommandButtonStyle.Kind {
        if !isActive { return .disabled }
        return .normal
    }
}
