import Foundation
import Observation
import UIKit

/// One conversation with Poppa Elf, shared by text chat and voice.
@MainActor
@Observable
final class PoppaElfConversation {
    struct Message: Identifiable, Equatable {
        enum Role { case user, assistant, tool }
        let id: String
        let role: Role
        var text: String
    }

    private(set) var messages: [Message] = []
    private(set) var isReplying = false
    private(set) var voiceStatus: VoiceSession.Status?
    private(set) var voiceSecondsLeft: Int?
    var voiceError: String?

    private var voiceSession: VoiceSession?
    private var replyTask: Task<Void, Never>?

    var isVoiceActive: Bool {
        guard let voiceStatus else { return false }
        return voiceStatus != .ended
    }

    // MARK: - Text chat

    func greetIfNeeded() {
        guard messages.isEmpty, replyTask == nil else { return }
        reply(history: [ChatClient.Message(role: "user", content: ChatClient.greetingPrompt)])
    }

    func send(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isReplying, !isVoiceActive else { return }
        messages.append(Message(id: UUID().uuidString, role: .user, text: trimmed))
        reply(history: chatHistory)
    }

    /// Text turns in the shape the chat route and voice context expect
    private var chatHistory: [ChatClient.Message] {
        messages.compactMap { message in
            switch message.role {
            case .user: return ChatClient.Message(role: "user", content: message.text)
            case .assistant: return message.text.isEmpty ? nil : ChatClient.Message(role: "assistant", content: message.text)
            case .tool: return nil
            }
        }
    }

    private func reply(history: [ChatClient.Message]) {
        isReplying = true
        let id = UUID().uuidString
        messages.append(Message(id: id, role: .assistant, text: ""))
        replyTask = Task {
            do {
                for try await chunk in ChatClient.reply(to: history) {
                    append(chunk, to: id)
                }
                // Cancelling can also just end the stream rather than throw
                if Task.isCancelled { removeIfEmpty(id) }
            } catch {
                if Task.isCancelled || error is CancellationError {
                    // Cancelled on purpose (a call started): keep any partial reply, drop an empty one
                    removeIfEmpty(id)
                } else {
                    setText("Oh my snowflakes, my workshop radio crackled. Could you ask me that again?", for: id)
                }
            }
            isReplying = false
            replyTask = nil
        }
    }

    // MARK: - Voice

    func startVoice() {
        guard !isVoiceActive else { return }
        replyTask?.cancel()
        isReplying = false
        // Drop the empty placeholder now, so the call isn't given a blank reply as context
        if let last = messages.last, last.role == .assistant, last.text.isEmpty {
            messages.removeLast()
        }
        voiceError = nil
        voiceSecondsLeft = nil

        let session = VoiceSession(priorConversation: chatHistory)
        session.onEvent = { [weak self] event in self?.handle(event) }
        voiceSession = session
        voiceStatus = .connecting
        UIApplication.shared.isIdleTimerDisabled = true
        Task { await session.start() }
    }

    func stopVoice() {
        voiceSession?.stop()
    }

    private func handle(_ event: VoiceSession.Event) {
        switch event {
        case .status(let status):
            voiceStatus = status
            if status == .ended {
                voiceSession = nil
                voiceSecondsLeft = nil
                UIApplication.shared.isIdleTimerDisabled = false
            }
        case .userTranscript(let id, let text):
            guard !text.isEmpty else { return }
            upsert(id: "user-\(id)", role: .user, text: text)
        case .assistantDelta(let id, let text):
            if messages.contains(where: { $0.id == "assistant-\(id)" }) {
                append(text, to: "assistant-\(id)")
            } else {
                upsert(id: "assistant-\(id)", role: .assistant, text: text)
            }
        case .toolCall(let name):
            messages.append(Message(id: UUID().uuidString, role: .tool, text: Self.toolDescription(name)))
        case .secondsLeft(let seconds):
            voiceSecondsLeft = seconds
        case .failed(let message):
            voiceError = message
        }
    }

    private static func toolDescription(_ name: String) -> String {
        switch name {
        case "get_stops_by_time": return "checking the flight clock..."
        case "calculate_statistics": return "crunching flight numbers..."
        case "search_stops_by_region": return "scanning the map..."
        default: return "checking the flight records..."
        }
    }

    // MARK: - Transcript helpers

    private func upsert(id: String, role: Message.Role, text: String) {
        if let index = messages.firstIndex(where: { $0.id == id }) {
            messages[index].text = text
        } else {
            // A user's transcript can finish after Poppa Elf has started answering, so keep it above his reply
            if role == .user, let last = messages.last, last.role == .assistant, last.id.hasPrefix("assistant-") {
                messages.insert(Message(id: id, role: role, text: text), at: messages.count - 1)
            } else {
                messages.append(Message(id: id, role: role, text: text))
            }
        }
    }

    private func append(_ chunk: String, to id: String) {
        guard let index = messages.firstIndex(where: { $0.id == id }) else { return }
        messages[index].text += chunk
    }

    private func removeIfEmpty(_ id: String) {
        guard let index = messages.firstIndex(where: { $0.id == id }), messages[index].text.isEmpty else { return }
        messages.remove(at: index)
    }

    private func setText(_ text: String, for id: String) {
        guard let index = messages.firstIndex(where: { $0.id == id }) else { return }
        messages[index].text = text
    }
}
