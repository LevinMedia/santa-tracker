import SwiftUI

/// "About this project" over the menu: a fixed header with a close button and
/// the about copy scrolling underneath.
struct AboutSheet: View {
    let text: String
    let githubURL: URL?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("ABOUT THIS PROJECT")
                    .tracking(2)
                    .phosphorGlow()
                Spacer()
                Button { dismiss() } label: {
                    Text("[X] CLOSE").font(Terminal.font(12))
                }
                .buttonStyle(CommandButtonStyle())
                .fixedSize()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)

            Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(paragraphs.enumerated()), id: \.offset) { _, line in
                        lineView(line)
                    }
                }
                .padding(16)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .font(Terminal.font(14))
        .foregroundStyle(Terminal.green)
        .background(Color.black.ignoresSafeArea())
        .overlay(CRTOverlay())
        .presentationDragIndicator(.visible)
        .presentationBackground(.black)
    }

    /// The about copy without its title block, which the header already shows
    private var paragraphs: [String] {
        var lines = text.components(separatedBy: "\n")
        if let titleIndex = lines.firstIndex(where: { $0.hasPrefix("ABOUT THE") }) {
            lines.removeSubrange(0...min(titleIndex + 2, lines.count - 1))
        }
        while lines.first?.trimmingCharacters(in: .whitespaces).isEmpty == true { lines.removeFirst() }
        // The copy is shared with the website; in the app, David created an app
        if !lines.isEmpty {
            lines[0] = lines[0].replacingOccurrences(of: "creator of this site", with: "creator of this app")
        }
        return lines
    }

    @ViewBuilder
    private func lineView(_ line: String) -> some View {
        if line == "---" {
            Rectangle()
                .fill(Terminal.green.opacity(0.7))
                .frame(height: 1)
                .padding(.vertical, 14)
        } else if line.contains("[GITHUB]") {
            HStack(spacing: 0) {
                Text(line.replacingOccurrences(of: "[GITHUB]", with: ""))
                if let githubURL {
                    Link("GitHub", destination: githubURL).underline()
                }
                Text(".")
            }
            .phosphorGlow()
        } else if line.isEmpty {
            Color.clear.frame(height: 14)
        } else {
            Text(line)
                .fixedSize(horizontal: false, vertical: true)
                .phosphorGlow()
        }
    }
}
