import SwiftUI

/// Poppa Elf opens as an incoming call (the design from PR #107): accept to
/// talk out loud, or chat by typing. Calls can be restarted from the chat.
struct PoppaElfView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var conversation = PoppaElfConversation()
    @State private var draft = ""
    @State private var showIncomingCall = true
    @FocusState private var inputFocused: Bool

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                header
                Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)
                if conversation.isVoiceActive {
                    callStage
                    Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)
                    voiceControls
                } else if showIncomingCall {
                    incomingCall
                } else {
                    transcript
                    Rectangle().fill(Terminal.green.opacity(0.5)).frame(height: 1)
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
                acceptCall()
            }
            #endif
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

    // MARK: - Incoming call

    private var incomingCall: some View {
        VStack(spacing: 14) {
            Spacer()
            Text("INCOMING CALL FROM:")
                .font(Terminal.font(11))
                .tracking(1.5)
                .foregroundStyle(Terminal.green.opacity(0.8))
            PoppaPortrait()
                .ringing()
            VStack(spacing: 12) {
                Button(action: acceptCall) {
                    Label("ACCEPT CALL", systemImage: "phone.fill")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                }
                .buttonStyle(CommandButtonStyle(kind: .primary))

                Button(action: startChat) {
                    Label("CHAT WITH POPPA ELF", systemImage: "bubble.left.and.bubble.right")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                }
                .buttonStyle(CommandButtonStyle())
            }
            .padding(.top, 6)
            Spacer()
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity)
        .sensoryFeedback(.impact(weight: .medium), trigger: showIncomingCall)
    }

    private func acceptCall() {
        showIncomingCall = false
        inputFocused = false
        conversation.startVoice()
    }

    private func startChat() {
        showIncomingCall = false
        conversation.greetIfNeeded()
    }

    // MARK: - Call in progress

    /// The portrait, pulsing while Poppa Elf talks, with a caption of the latest line
    private var callStage: some View {
        VStack(spacing: 18) {
            Spacer()
            PoppaPortrait()
                .talking(conversation.voiceStatus == .talking)
            Text(statusLabel)
                .font(Terminal.font(12))
                .tracking(1.5)
                .phaseAnimator([0.55, 1.0]) { view, opacity in view.opacity(opacity) } animation: { _ in .easeInOut(duration: 0.75) }
            if let caption {
                Text(caption)
                    .font(Terminal.font(13))
                    .multilineTextAlignment(.center)
                    .lineLimit(5)
                    .truncationMode(.head)
                    .foregroundStyle(caption.hasPrefix("YOU") ? Color.white.opacity(0.8) : Terminal.green)
                    .phosphorGlow()
                    .frame(maxWidth: 360)
                    .animation(.easeOut(duration: 0.2), value: caption)
            }
            if let error = conversation.voiceError {
                Text(error)
                    .font(Terminal.font(13))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Color(red: 1, green: 0.45, blue: 0.45))
            }
            Spacer()
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity)
    }

    /// The newest thing said on the call
    private var caption: String? {
        guard let last = conversation.messages.last(where: { $0.role != .tool && !$0.text.isEmpty }) else { return nil }
        return last.role == .user ? "YOU: \(last.text)" : last.text
    }

    // MARK: - Chat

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
                Button(action: acceptCall) {
                    Image(systemName: "phone.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .frame(width: Self.controlHeight - 18, height: Self.controlHeight - 18)
                }
                .buttonStyle(CommandButtonStyle(kind: .primary))
                .fixedSize()
                .accessibilityLabel("Call Poppa Elf")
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
        .padding(.vertical, 14)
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

/// Poppa Elf's pixel portrait from PR #107
private struct PoppaPortrait: View {
    var body: some View {
        Image("PoppaElf")
            .resizable()
            .aspectRatio(contentMode: .fill)
            .frame(width: 168, height: 168)
            .clipped()
            .accessibilityLabel("Poppa Elf")
    }
}

private extension View {
    /// Shakes like a ringing phone: a quick wobble, then a pause (PR #107's ring-tilt)
    func ringing() -> some View {
        keyframeAnimator(initialValue: 0.0, repeating: true) { view, angle in
            view.rotationEffect(.degrees(angle))
        } keyframes: { _ in
            KeyframeTrack {
                for angle in [-10.0, 10, -8, 8, -5, 5, 0] {
                    CubicKeyframe(angle, duration: 0.108)
                }
                LinearKeyframe(0, duration: 1.044)
            }
        }
    }

    /// Breathes in while Poppa Elf is talking (PR #107's speech-pulse)
    func talking(_ isTalking: Bool) -> some View {
        phaseAnimator([1.0, 0.94]) { view, scale in
            view.scaleEffect(isTalking ? scale : 1)
        } animation: { _ in .easeInOut(duration: 0.9) }
    }
}
