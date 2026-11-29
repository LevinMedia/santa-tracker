import AVFoundation
import Foundation
import WebRTC

/// A live voice call with Poppa Elf over the OpenAI Realtime API.
///
/// The app makes a WebRTC offer and sends it to our server, which starts the
/// call with OpenAI using the server's key and session config. Audio flows
/// directly over WebRTC (with echo cancellation, so you can talk over him).
/// Events, transcripts and tool calls travel on the "oai-events" data channel;
/// tool calls are run by our server and the results sent back to the model.
@MainActor
final class VoiceSession: NSObject {
    enum Status: Equatable {
        case connecting, listening, hearing, thinking, talking, ended
    }

    enum Event {
        case status(Status)
        case userTranscript(id: String, text: String)
        case assistantDelta(id: String, text: String)
        case toolCall(name: String)
        case secondsLeft(Int)
        case failed(String)
    }

    var onEvent: (Event) -> Void = { _ in }

    /// Recent text-chat turns, passed in so Poppa Elf knows what was already said
    private let priorConversation: [ChatClient.Message]

    private static let factory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        return RTCPeerConnectionFactory(
            encoderFactory: RTCDefaultVideoEncoderFactory(),
            decoderFactory: RTCDefaultVideoDecoderFactory()
        )
    }()

    private var peerConnection: RTCPeerConnection?
    private var dataChannel: RTCDataChannel?
    private var toolToken: String?
    private var capTask: Task<Void, Never>?
    private var idleTask: Task<Void, Never>?
    /// The goodbye response is underway; the call ends when its audio finishes
    private var isSigningOff = false
    /// A goodbye is due but Poppa Elf or the child is mid-turn; sent at the next quiet moment
    private var pendingSignOff = false
    /// The goodbye `response.create` was sent and we're waiting for its `response.created`
    private var awaitingGoodbye = false
    private var iceGraceTask: Task<Void, Never>?
    private var greeted = false
    private(set) var status: Status = .connecting

    /// Hang up after this long with nobody talking
    private static let idleTimeout: Duration = .seconds(45)

    init(priorConversation: [ChatClient.Message]) {
        self.priorConversation = priorConversation
    }

    // MARK: - Lifecycle

    func start() async {
        setStatus(.connecting)
        #if DEBUG
        // The simulator's audio server can abort while starting voice processing,
        // so -VoiceNoAudioDevice YES runs the call (events, transcripts, tools) with no audio I/O
        if UserDefaults.standard.bool(forKey: "VoiceNoAudioDevice") {
            RTCAudioSession.sharedInstance().useManualAudio = true
            RTCAudioSession.sharedInstance().isAudioEnabled = false
        }
        #endif
        guard await AVAudioApplication.requestRecordPermission() else {
            fail("Poppa Elf can't hear you without the microphone. You can turn it on in Settings.")
            return
        }

        do {
            if !RTCAudioSession.sharedInstance().useManualAudio {
                try configureAudioSession()
            }

            let configuration = RTCConfiguration()
            configuration.sdpSemantics = .unifiedPlan
            let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
            guard let peerConnection = Self.factory.peerConnection(with: configuration, constraints: constraints, delegate: self) else {
                throw VoiceError.setup
            }
            self.peerConnection = peerConnection

            let audioSource = Self.factory.audioSource(with: constraints)
            let micTrack = Self.factory.audioTrack(with: audioSource, trackId: "poppa-mic")
            peerConnection.add(micTrack, streamIds: ["poppa"])

            guard let dataChannel = peerConnection.dataChannel(forLabel: "oai-events", configuration: RTCDataChannelConfiguration()) else {
                throw VoiceError.setup
            }
            dataChannel.delegate = self
            self.dataChannel = dataChannel

            let offer = try await makeOffer(peerConnection)
            let session = try await startCall(offerSDP: offer.sdp)
            toolToken = session.toolToken
            try await setRemoteAnswer(peerConnection, sdp: session.sdp)

            startSessionCap(seconds: session.maxSessionSeconds)
        } catch let error as VoiceError {
            fail(error.message)
        } catch {
            fail("Poppa Elf's radio is a little frosty. Try again in a moment.")
        }
    }

    func stop() {
        capTask?.cancel()
        idleTask?.cancel()
        iceGraceTask?.cancel()
        dataChannel?.close()
        peerConnection?.close()
        dataChannel = nil
        peerConnection = nil

        let audioSession = RTCAudioSession.sharedInstance()
        audioSession.lockForConfiguration()
        try? audioSession.setActive(false)
        audioSession.unlockForConfiguration()

        setStatus(.ended)
    }

    // MARK: - Setup helpers

    private func configureAudioSession() throws {
        let configuration = RTCAudioSessionConfiguration.webRTC()
        configuration.category = AVAudioSession.Category.playAndRecord.rawValue
        // voiceChat turns on the system's echo cancellation
        configuration.mode = AVAudioSession.Mode.voiceChat.rawValue
        configuration.categoryOptions = [.defaultToSpeaker, .allowBluetoothHFP, .allowBluetoothA2DP]
        RTCAudioSessionConfiguration.setWebRTC(configuration)

        let audioSession = RTCAudioSession.sharedInstance()
        audioSession.lockForConfiguration()
        defer { audioSession.unlockForConfiguration() }
        try audioSession.setConfiguration(configuration, active: true)
    }

    private func makeOffer(_ peerConnection: RTCPeerConnection) async throws -> RTCSessionDescription {
        let constraints = RTCMediaConstraints(mandatoryConstraints: ["OfferToReceiveAudio": "true"], optionalConstraints: nil)
        let offer: RTCSessionDescription = try await withCheckedThrowingContinuation { continuation in
            peerConnection.offer(for: constraints) { sdp, error in
                if let sdp { continuation.resume(returning: sdp) } else { continuation.resume(throwing: error ?? VoiceError.setup) }
            }
        }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            peerConnection.setLocalDescription(offer) { error in
                if let error { continuation.resume(throwing: error) } else { continuation.resume() }
            }
        }
        return offer
    }

    private func setRemoteAnswer(_ peerConnection: RTCPeerConnection, sdp: String) async throws {
        let answer = RTCSessionDescription(type: .answer, sdp: sdp)
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            peerConnection.setRemoteDescription(answer) { error in
                if let error { continuation.resume(throwing: error) } else { continuation.resume() }
            }
        }
    }

    private struct SessionResponse: Decodable {
        let sdp: String
        let toolToken: String
        let maxSessionSeconds: Int
    }

    private func startCall(offerSDP: String) async throws -> SessionResponse {
        var request = URLRequest(url: AppEnvironment.url("/api/poppa-elf/realtime-session"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["sdp": offerSDP, "deviceId": AppEnvironment.deviceId])
        request.timeoutInterval = 20

        let (data, response) = try await URLSession.shared.data(for: request)
        let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
        if statusCode == 429 { throw VoiceError.rateLimited }
        guard statusCode == 200 else { throw VoiceError.server }
        return try JSONDecoder().decode(SessionResponse.self, from: data)
    }

    // MARK: - Session cap and idle hang-up

    private func startSessionCap(seconds: Int) {
        capTask = Task { [weak self] in
            var remaining = seconds
            while remaining > 0, !Task.isCancelled {
                self?.onEvent(.secondsLeft(remaining))
                // Early enough that the goodbye finishes before the server's own hang-up
                if remaining == 35 { self?.signOff() }
                try? await Task.sleep(for: .seconds(1))
                remaining -= 1
            }
            if !Task.isCancelled { self?.stop() }
        }
    }

    private func resetIdleTimer() {
        idleTask?.cancel()
        idleTask = Task { [weak self] in
            try? await Task.sleep(for: Self.idleTimeout)
            guard !Task.isCancelled, let self, self.status == .listening else { return }
            self.signOff()
        }
    }

    /// Poppa Elf says a short goodbye, then the call ends once he's done talking
    private func signOff() {
        guard !isSigningOff, !awaitingGoodbye, status != .ended else { return }
        // A second response.create during an active one is rejected, so only
        // ask for the goodbye when nobody is talking and no tool call is running
        guard status == .listening else {
            pendingSignOff = true
            return
        }
        pendingSignOff = false
        awaitingGoodbye = true
        send([
            "type": "response.create",
            "response": [
                "instructions": "Say a warm, very short goodbye in one or two sentences: you need to go have a cocoa break with the reindeer, and they can come back and talk any time.",
            ],
        ])
    }

    // MARK: - Data channel events

    private func send(_ event: [String: Any]) {
        guard let dataChannel, dataChannel.readyState == .open,
              let data = try? JSONSerialization.data(withJSONObject: event) else { return }
        dataChannel.sendData(RTCDataBuffer(data: data, isBinary: false))
    }

    private func sendUserText(_ text: String) {
        send([
            "type": "conversation.item.create",
            "item": ["type": "message", "role": "user", "content": [["type": "input_text", "text": text]]],
        ])
    }

    private func channelOpened() {
        if priorConversation.isEmpty {
            // Same opening as the text chat, so Poppa Elf says hello first
            sendUserText(ChatClient.greetingPrompt)
        } else {
            let transcript = priorConversation.suffix(6)
                .map { "\($0.role == "user" ? "Child" : "Poppa Elf"): \($0.content)" }
                .joined(separator: "\n")
            sendUserText("""
            (We were just texting. Here's what was said:
            \(transcript)
            Now I've switched to talking out loud. Say a quick one-sentence hello and invite me to ask something.)
            """)
        }
        send(["type": "response.create"])
        setStatus(.thinking)
    }

    private func handle(_ event: [String: Any]) {
        guard let type = event["type"] as? String else { return }
        switch type {
        case "input_audio_buffer.speech_started":
            setStatus(.hearing)
            idleTask?.cancel()
        case "input_audio_buffer.speech_stopped":
            setStatus(.thinking)
        case "conversation.item.input_audio_transcription.completed":
            if let id = event["item_id"] as? String, let text = event["transcript"] as? String {
                onEvent(.userTranscript(id: id, text: text.trimmingCharacters(in: .whitespacesAndNewlines)))
            }
        case "response.output_audio_transcript.delta":
            if status != .talking { setStatus(.talking) }
            if let id = event["item_id"] as? String, let delta = event["delta"] as? String {
                onEvent(.assistantDelta(id: id, text: delta))
            }
        case "output_audio_buffer.stopped":
            if isSigningOff {
                stop()
            } else if status == .talking {
                setStatus(.listening)
                resetIdleTimer()
            }
        case "response.done":
            responseDone(event["response"] as? [String: Any] ?? [:])
        case "response.created":
            if awaitingGoodbye {
                awaitingGoodbye = false
                isSigningOff = true
            }
        case "error":
            let error = event["error"] as? [String: Any]
            let message = error?["message"] as? String ?? "unknown"
            print("[Voice] Realtime error:", message)
            if awaitingGoodbye, error?["code"] as? String == "conversation_already_has_active_response" {
                // Lost the race with another response; try again at the next quiet moment
                awaitingGoodbye = false
                pendingSignOff = true
            }
        default:
            break
        }
    }

    private func responseDone(_ response: [String: Any]) {
        let output = response["output"] as? [[String: Any]] ?? []
        let calls = output.filter { $0["type"] as? String == "function_call" }
        if !calls.isEmpty {
            Task { await runTools(calls) }
            return
        }
        if status == .thinking {
            // A response with no audio (or audio already finished) goes straight back to listening
            setStatus(.listening)
            resetIdleTimer()
        }
        #if DEBUG
        if !greeted, let prompt = UserDefaults.standard.string(forKey: "PoppaVoiceTestPrompt") {
            // Lets the simulator exercise the full tool loop without a real voice
            sendUserText(prompt)
            send(["type": "response.create"])
        }
        #endif
        greeted = true
    }

    private func runTools(_ calls: [[String: Any]]) async {
        setStatus(.thinking)
        for call in calls {
            guard let name = call["name"] as? String, let callId = call["call_id"] as? String else { continue }
            let arguments = call["arguments"] as? String ?? "{}"
            onEvent(.toolCall(name: name))
            let output = await runTool(name: name, arguments: arguments)
            send([
                "type": "conversation.item.create",
                "item": ["type": "function_call_output", "call_id": callId, "output": output],
            ])
        }
        send(["type": "response.create"])
    }

    private func runTool(name: String, arguments: String) async -> String {
        let fallback = "The flight records are a bit frosty right now. Try asking another way."
        do {
            var request = URLRequest(url: AppEnvironment.url("/api/poppa-elf/tool"))
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer \(toolToken ?? "")", forHTTPHeaderField: "Authorization")
            request.httpBody = try JSONEncoder().encode(["name": name, "arguments": arguments])
            request.timeoutInterval = 20
            let (data, _) = try await URLSession.shared.data(for: request)
            let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            return body?["output"] as? String ?? body?["error"] as? String ?? fallback
        } catch {
            return fallback
        }
    }

    private func setStatus(_ status: Status) {
        guard self.status != status else { return }
        self.status = status
        onEvent(.status(status))
        if status == .listening, pendingSignOff {
            signOff()
        }
    }

    /// `.disconnected` often recovers by itself (a Wi-Fi blip, switching to cellular),
    /// so only give up if it hasn't come back after a few seconds. `.failed` is final.
    private func iceStateChanged(_ state: RTCIceConnectionState) {
        guard status != .ended else { return }
        switch state {
        case .failed:
            iceGraceTask?.cancel()
            fail("Lost the connection to the North Pole. Try again in a moment.")
        case .disconnected:
            guard iceGraceTask == nil else { return }
            iceGraceTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(5))
                guard !Task.isCancelled, let self, self.status != .ended else { return }
                self.fail("Lost the connection to the North Pole. Try again in a moment.")
            }
        case .connected, .completed:
            iceGraceTask?.cancel()
            iceGraceTask = nil
        default:
            break
        }
    }

    private func fail(_ message: String) {
        onEvent(.failed(message))
        stop()
    }

    private enum VoiceError: Error {
        case setup, server, rateLimited

        var message: String {
            switch self {
            case .setup: return "Poppa Elf's radio wouldn't switch on. Try again in a moment."
            case .server: return "Poppa Elf's radio is a little frosty. Try again in a moment."
            case .rateLimited: return "Poppa Elf needs a little cocoa break. Try again soon!"
            }
        }
    }
}

// MARK: - WebRTC delegates (called off the main thread)

extension VoiceSession: RTCDataChannelDelegate {
    nonisolated func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
        let state = dataChannel.readyState
        Task { @MainActor in
            if state == .open { self.channelOpened() }
        }
    }

    nonisolated func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        guard let event = try? JSONSerialization.jsonObject(with: buffer.data) as? [String: Any] else { return }
        nonisolated(unsafe) let unsafeEvent = event
        Task { @MainActor in self.handle(unsafeEvent) }
    }
}

extension VoiceSession: RTCPeerConnectionDelegate {
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        Task { @MainActor in self.iceStateChanged(newState) }
    }

    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    nonisolated func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    nonisolated func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}
