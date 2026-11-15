import SwiftUI

/// Chat with Poppa Elf by typing, or tap the mic to talk out loud.
struct PoppaElfView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var conversation = PoppaElfConversation()
    @State private var draft = ""
    @FocusState private var inputFocused: Bool

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                header
                Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)
                transcript
                Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)
                if conversation.isVoiceActive {
                    voiceControls
                } else {
                    textControls
                }
            }
            CRTOverlay()
        }
        .font(Terminal.font(14))
        .foregroundStyle(Terminal.green)
        .onAppear {
            #if DEBUG
            if UserDefaults.standard.string(forKey: "PoppaVoiceTestPrompt") != nil {
                conversation.startVoice()
                return
            }
            #endif
            conversation.greetIfNeeded()
        }
        .onDisappear { conversation.stopVoice() }
        .sensoryFeedback(.impact(weight: .light), trigger: conversation.voiceStatus)
    }

    private var header: some View {
        HStack {
            Text("🧝").shadow(radius: 0)
            Text("POPPA ELF").tracking(2).phosphorGlow()
            Spacer()
            Button {
                conversation.stopVoice()
                dismiss()
            } label: {
                Text("[X] CLOSE").font(Terminal.font(12))
            }
            .buttonStyle(CommandButtonStyle())
            .fixedSize()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }

    private var transcript: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(conversation.messages) { message in
                        MessageRow(message: message)
                    }
                    if let error = conversation.voiceError {
                        Text(error).foregroundStyle(Color(red: 1, green: 0.45, blue: 0.45))
                    }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: conversation.messages) {
                proxy.scrollTo("end", anchor: .bottom)
            }
        }
    }

    private var textControls: some View {
        // The input and the mic/send button share one height (controlHeight)
        HStack(alignment: .bottom, spacing: 10) {
            TextField("", text: $draft, prompt: Text("Ask Poppa Elf...").foregroundStyle(Terminal.dimGreen), axis: .vertical)
                .lineLimit(1...4)
                .focused($inputFocused)
                .submitLabel(.send)
                .onSubmit(send)
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(minHeight: Self.controlHeight)
                .overlay(Rectangle().strokeBorder(Terminal.green.opacity(0.6)))
                .tint(Terminal.green)

            if draft.trimmingCharacters(in: .whitespaces).isEmpty {
                Button {
                    inputFocused = false
                    conversation.startVoice()
                } label: {
                    Image(systemName: "mic.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .frame(width: Self.controlHeight - 18, height: Self.controlHeight - 18)
                }
                .buttonStyle(CommandButtonStyle(kind: .primary))
                .fixedSize()
                .accessibilityLabel("Talk to Poppa Elf")
            } else {
                Button(action: send) {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 18, weight: .bold))
                        .frame(width: Self.controlHeight - 18, height: Self.controlHeight - 18)
                }
                .buttonStyle(CommandButtonStyle(kind: conversation.isReplying ? .disabled : .primary))
                .disabled(conversation.isReplying)
                .fixedSize()
                .accessibilityLabel("Send")
            }
        }
        .padding(12)
    }

    /// Height of the text input and the mic/send button. The button style adds 18pt of vertical padding.
    private static let controlHeight: CGFloat = 52

    private var voiceControls: some View {
        VStack(spacing: 14) {
            VoiceOrb(status: conversation.voiceStatus ?? .connecting)
            Text(statusLabel)
                .tracking(1.5)
                .phosphorGlow()
            HStack(spacing: 16) {
                if let seconds = conversation.voiceSecondsLeft {
                    Text(String(format: "%d:%02d left", seconds / 60, seconds % 60))
                        .font(Terminal.font(11))
                        .foregroundStyle(Terminal.dimGreen)
                }
                Button { conversation.stopVoice() } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "phone.down.fill")
                        Text("HANG UP")
                    }
                }
                .buttonStyle(CommandButtonStyle(kind: .live))
                .fixedSize()
            }
        }
        .padding(.vertical, 18)
        .frame(maxWidth: .infinity)
    }

    private var statusLabel: String {
        switch conversation.voiceStatus ?? .connecting {
        case .connecting: return "CALLING THE NORTH POLE..."
        case .listening: return "LISTENING... JUST TALK!"
        case .hearing: return "I'M LISTENING..."
        case .thinking: return "HMM, LET ME THINK..."
        case .talking: return "POPPA ELF IS TALKING"
        case .ended: return "CALL ENDED"
        }
    }

    private func send() {
        conversation.send(draft)
        draft = ""
    }
}

private struct MessageRow: View {
    let message: PoppaElfConversation.Message

    var body: some View {
        switch message.role {
        case .tool:
            Text("🔧 \(message.text)")
                .font(Terminal.font(11))
                .foregroundStyle(Terminal.dimGreen)
        case .user:
            (Text("YOU > ").foregroundStyle(Terminal.dimGreen) + Text(message.text).foregroundStyle(.white))
                .fixedSize(horizontal: false, vertical: true)
        case .assistant:
            (Text("POPPA ELF > ").foregroundStyle(Terminal.dimGreen) + Text(message.text.isEmpty ? "..." : message.text))
                .fixedSize(horizontal: false, vertical: true)
                .phosphorGlow()
        }
    }
}

/// A pulsing ring that shows whose turn it is
private struct VoiceOrb: View {
    let status: VoiceSession.Status

    var body: some View {
        let color = status == .hearing ? Color.white : Terminal.green
        let speed: Double = switch status {
        case .talking: 0.45
        case .hearing: 0.35
        case .thinking, .connecting: 0.9
        default: 1.6
        }
        ZStack {
            Circle().stroke(color.opacity(0.25), lineWidth: 1).frame(width: 96, height: 96)
            Circle()
                .fill(color.opacity(status == .talking ? 0.9 : 0.5))
                .frame(width: 54, height: 54)
                .phaseAnimator([0.82, 1.12]) { view, scale in view.scaleEffect(scale) } animation: { _ in .easeInOut(duration: speed) }
                .shadow(color: color.opacity(0.8), radius: 16)
            Text(status == .talking ? "🧝" : status == .hearing ? "👂" : "🎙️")
                .font(.system(size: 24))
        }
        .frame(height: 100)
    }
}
