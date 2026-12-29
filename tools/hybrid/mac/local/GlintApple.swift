// Local text only. No tools, image access, file paths or remote provider.
import CoreFoundation
import Darwin
import Foundation

#if compiler(>=6.2) && canImport(FoundationModels) && arch(arm64) && !GLINT_NO_MODEL
import FoundationModels
#endif

private let lineLimit = 16_384
private let textLimit = 8_192
private let instructionsLimit = 3_072

private enum Reply {
    case available(Bool)
    case text(String)
    case failure(String)
}

private func available() -> Bool {
    #if compiler(>=6.2) && canImport(FoundationModels) && arch(arm64) && !GLINT_NO_MODEL
    if #available(macOS 26.0, *) {
        return SystemLanguageModel.default.isAvailable
    }
    #endif
    return false
}

private func generate(system: String, text: String) async -> Reply {
    #if compiler(>=6.2) && canImport(FoundationModels) && arch(arm64) && !GLINT_NO_MODEL
    if #available(macOS 26.0, *) {
        let model = SystemLanguageModel.default
        guard model.isAvailable else { return .failure("unavailable") }
        do {
            // One fresh transcript per request. Never select Private Cloud Compute.
            let session = LanguageModelSession(model: model, tools: [], instructions: system)
            #if compiler(>=6.4)
            let options = GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 192)
            #else
            let options = GenerationOptions(sampling: .greedy, maximumResponseTokens: 192)
            #endif
            let response = try await session.respond(to: text, options: options)
            let answer = response.content
            guard !answer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                return .failure("empty_response")
            }
            guard answer.utf8.count <= textLimit else { return .failure("response_too_large") }
            return .text(answer)
        } catch is CancellationError {
            return .failure("cancelled")
        } catch {
            // Framework error descriptions may contain fragments of a request.
            return .failure(model.isAvailable ? "generation_failed" : "unavailable")
        }
    }
    #endif
    return .failure("unavailable")
}

private func validID(_ value: Any?) -> Any? {
    if let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
       !["f", "d"].contains(String(cString: number.objCType)),
       number.doubleValue >= 0, number.doubleValue <= 9_007_199_254_740_991 {
        return number
    }
    if let string = value as? String, (1...64).contains(string.utf8.count),
       string.utf8.allSatisfy({ byte in
           (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte)
           || byte == 45 || byte == 46 || byte == 58 || byte == 95
       }) { return string }
    return nil
}

private func response(id: Any = NSNull(), _ reply: Reply) throws {
    var payload: [String: Any] = ["id": id]
    switch reply {
    case .failure(let code): payload["error"] = code
    case .available(let yes): payload["available"] = yes
    case .text(let answer): payload["text"] = answer
    }
    var data = try JSONSerialization.data(withJSONObject: payload, options: [.withoutEscapingSlashes])
    if data.count > lineLimit {
        data = try JSONSerialization.data(withJSONObject: ["id": id, "error": "response_too_large"])
    }
    data.append(10)
    try FileHandle.standardOutput.write(contentsOf: data)
}

private func handle(_ line: Data) async throws {
    guard !line.contains(0), String(data: line, encoding: .utf8) != nil,
          let fields = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any],
          let id = validID(fields["id"]) else {
        return try response(.failure("invalid_request"))
    }
    if fields.count == 2, let flag = fields["check"] as? NSNumber,
       CFGetTypeID(flag) == CFBooleanGetTypeID(), flag.boolValue {
        return try response(id: id, .available(available()))
    }
    guard fields.count == 3, let system = fields["system"] as? String,
          let text = fields["text"] as? String,
          !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          !text.utf8.contains(0), !system.utf8.contains(0) else {
        return try response(id: id, .failure("invalid_request"))
    }
    guard system.utf8.count <= instructionsLimit, text.utf8.count <= textLimit else {
        return try response(id: id, .failure("request_too_large"))
    }
    let reply = await generate(system: system, text: text)
    try response(id: id, reply)
}

@main
private struct GlintApple {
    static func main() async {
        // Limit memory even on malformed input. Discard overlong records up to
        // their newline and never execute a partial record on EOF.
        var chunk = [UInt8](repeating: 0, count: 4096)
        var line = Data()
        var overflow = false
        do {
            while true {
                let count = chunk.withUnsafeMutableBytes {
                    Darwin.read(STDIN_FILENO, $0.baseAddress, $0.count)
                }
                if count < 0 && errno == EINTR { continue }
                if count <= 0 { return }
                for index in 0..<count {
                    let byte = chunk[index]
                    if byte == 10 {
                        if overflow { try response(.failure("request_too_large")) }
                        else { try await handle(line) }
                        line.removeAll(keepingCapacity: false)
                        overflow = false
                    } else if line.count == lineLimit {
                        overflow = true
                    } else {
                        line.append(byte)
                    }
                }
            }
        } catch {
            // A broken output channel invalidates the process and every reply.
            return
        }
    }
}
