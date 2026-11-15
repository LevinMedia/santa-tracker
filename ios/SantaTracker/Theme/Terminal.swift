import SwiftUI

/// The green-phosphor terminal look shared by every native screen.
enum Terminal {
    static let green = Color(red: 0.2, green: 1.0, blue: 0.2)
    static let dimGreen = green.opacity(0.5)
    static let liveRed = Color(red: 0.86, green: 0.15, blue: 0.15)

    static func font(_ size: CGFloat = 15, weight: Font.Weight = .regular) -> Font {
        .system(size: size, weight: weight, design: .monospaced)
    }
}

extension View {
    /// Soft phosphor glow around green text
    func phosphorGlow(strong: Bool = false) -> some View {
        self
            .shadow(color: Terminal.green.opacity(strong ? 0.9 : 0.7), radius: strong ? 5 : 3)
            .shadow(color: Terminal.green.opacity(0.35), radius: strong ? 14 : 9)
    }
}

/// Scanlines, vignette and a faint green bloom over a terminal screen.
struct CRTOverlay: View {
    var body: some View {
        ZStack {
            Canvas { context, size in
                var y: CGFloat = 0
                while y < size.height {
                    context.fill(Path(CGRect(x: 0, y: y + 2, width: size.width, height: 1)), with: .color(.black.opacity(0.18)))
                    y += 3
                }
            }
            RadialGradient(colors: [Terminal.green.opacity(0.06), .clear], center: .center, startRadius: 0, endRadius: 500)
            RadialGradient(colors: [.clear, .clear, .black.opacity(0.55)], center: .center, startRadius: 0, endRadius: 700)
        }
        .allowsHitTesting(false)
        .ignoresSafeArea()
    }
}

/// A menu command: underlined key, then the label, in a green box.
struct CommandButtonStyle: ButtonStyle {
    enum Kind { case normal, primary, live, disabled }
    var kind: Kind = .normal

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        configuration.label
            .font(Terminal.font(14))
            .tracking(1.8)
            .textCase(.uppercase)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(foreground(pressed: pressed))
            .background(background(pressed: pressed))
            .overlay(
                Rectangle()
                    .strokeBorder(border, style: StrokeStyle(lineWidth: 1, dash: kind == .disabled ? [4, 3] : []))
            )
            .shadow(color: glow, radius: kind == .normal ? 6 : 10)
            .opacity(kind == .disabled ? 0.5 : 1)
    }

    private func foreground(pressed: Bool) -> Color {
        switch kind {
        case .primary: return .black
        case .live: return .white
        case .normal: return pressed ? .black : Terminal.green
        case .disabled: return Terminal.green
        }
    }

    private func background(pressed: Bool) -> Color {
        switch kind {
        case .primary: return pressed ? Terminal.green.opacity(0.8) : Terminal.green
        case .live: return pressed ? Terminal.liveRed.opacity(0.8) : Terminal.liveRed
        case .normal: return pressed ? Terminal.green : .black
        case .disabled: return .black
        }
    }

    private var border: Color {
        switch kind {
        case .live: return Terminal.liveRed
        case .disabled: return Terminal.dimGreen
        default: return Terminal.green
        }
    }

    private var glow: Color {
        switch kind {
        case .primary: return Terminal.green.opacity(0.5)
        case .live: return Terminal.liveRed.opacity(0.5)
        case .normal: return Terminal.green.opacity(0.25)
        case .disabled: return .clear
        }
    }
}

/// Key and label laid out the way the web command menu does it
struct CommandLabel: View {
    let key: String
    let label: String

    var body: some View {
        HStack(spacing: 12) {
            Text(key).bold().underline()
            Text(label).lineLimit(1).minimumScaleFactor(0.6)
        }
    }
}
