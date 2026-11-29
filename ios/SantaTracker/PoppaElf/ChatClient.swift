import Foundation

/// Text chat with Poppa Elf through the same `/api/poppa-elf/chat` route the website uses.
enum ChatClient {
    struct Message: Encodable {
        let role: String
        let content: String
    }

    static let greetingPrompt = "Hello! Please introduce yourself with a warm, friendly greeting."

    /// Streams Poppa Elf's reply as it arrives
    static func reply(to messages: [Message]) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    var request = URLRequest(url: AppEnvironment.url("/api/poppa-elf/chat"))
                    request.httpMethod = "POST"
                    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    request.httpBody = try JSONEncoder().encode(["messages": messages])
                    request.timeoutInterval = 90

                    let (bytes, response) = try await URLSession.shared.bytes(for: request)
                    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                        throw URLError(.badServerResponse)
                    }

                    // Decode UTF-8 as it streams in, holding back a partial multi-byte character
                    var pending = Data()
                    for try await byte in bytes {
                        pending.append(byte)
                        if byte == 0x20 || byte == 0x0A || pending.count > 64, let text = String(data: pending, encoding: .utf8) {
                            continuation.yield(text)
                            pending.removeAll()
                        }
                    }
                    if !pending.isEmpty, let text = String(data: pending, encoding: .utf8) {
                        continuation.yield(text)
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}
