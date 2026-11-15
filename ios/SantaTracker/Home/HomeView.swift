import SwiftUI

/// The terminal home screen: boot intro, then the command menu.
struct HomeView: View {
    @Environment(AppConfigStore.self) private var configStore
    @State private var model: TerminalModel?
    @State private var cursorOn = true
    @State private var askedForNotifications = false
    @FocusState private var keyboardFocused: Bool

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            Snowfall().ignoresSafeArea()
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
            keyboardFocused = true
        }
        .onChange(of: configStore.config) { _, config in
            model?.update(config: config)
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
                    if model.showAboutBack {
                        Button { model.handle("B") } label: { CommandLabel(key: "B", label: "BACK") }
                            .buttonStyle(CommandButtonStyle())
                            .fixedSize()
                            .padding(.top, 20)
                    }
                    if model.activeMenuID != nil || model.isShutdown {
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
        .onTapGesture {
            if model.isShutdown { model.handle("") } else { model.skipIntro() }
        }
        .focusable()
        .focusEffectDisabled()
        .focused($keyboardFocused)
        .onKeyPress(phases: .down) { press in
            let key = press.characters.uppercased()
            guard key.count == 1, key.first?.isLetter == true || key.first?.isNumber == true else { return .ignored }
            model.handle(key)
            return .handled
        }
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
        case .countdown:
            CountdownLine(isLive: model.isLive, isComplete: !model.isLive && model.flight.endDate < .now)
        case .menu:
            MenuEntry(
                model: model,
                isActive: line.id == model.activeMenuID,
                animate: line.id == model.animatedMenuID
            )
        case .github(let prefix):
            HStack(spacing: 0) {
                Text(prefix)
                Link("GitHub", destination: URL(string: "https://github.com/LevinMedia/santa-tracker")!).underline()
                Text(".")
            }
            .frame(minHeight: 22, alignment: .leading)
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
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

/// Counts down to local midnight on Christmas, the same as the web
private struct CountdownLine: View {
    let isLive: Bool
    let isComplete: Bool

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            Text(text(now: context.date))
                .frame(minHeight: 22, alignment: .leading)
        }
    }

    private func text(now: Date) -> String {
        if isLive { return "    IT'S SANTA TIME LET'S GOOOOO 🎅🎄🎁" }
        let calendar = Calendar.current
        let year = calendar.component(.year, from: now)
        var christmas = calendar.date(from: DateComponents(year: year, month: 12, day: 25))!
        if now > christmas { christmas = calendar.date(from: DateComponents(year: year + 1, month: 12, day: 25))! }
        let diff = max(0, Int(christmas.timeIntervalSince(now)))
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
                                Text("L").bold().underline()
                                Circle().fill(.white).frame(width: 7, height: 7)
                                Text("LIVE NOW - TRACK SANTA")
                            }
                        }
                        .buttonStyle(CommandButtonStyle(kind: isActive ? .live : .disabled))
                        .phaseAnimator([1.0, 0.65]) { view, opacity in view.opacity(isActive ? opacity : 1) } animation: { _ in .easeInOut(duration: 0.9) }
                    }
                    ForEach(Array(options.prefix(shownButtons)), id: \.key) { option in
                        Button { model.handle(option.key) } label: {
                            CommandLabel(key: option.key, label: option.label)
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
        if option.key == model.primaryReplayKey { return .primary }
        return .normal
    }
}
