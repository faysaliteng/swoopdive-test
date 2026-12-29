import SwiftUI
import AVFoundation
import Foundation

final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@MainActor
final class Lab: ObservableObject {
    let camera = Camera()
    let voice = Voice()
    @Published var running = false
    @Published var waiting = false
    @Published var listening = false
    @Published var reading: Reading?
    @Published var status = "Camera off"
    @Published var endpoint = ""
    @Published var model = ""
    @Published var token = ""
    @Published var question = "What is moving in this scene?"
    @Published var answer = ""
    private var generation = UUID()
    private var request = UUID()
    private var expiry: Task<Void, Never>?
    private var transfer: Task<Void, Never>?
    private var connection: URLSession?
    private var uptime: TimeInterval { Camera.now }
    var currentStatus: String {
        guard running, let reading, reading.isCurrent(at: uptime) else { return "Waiting for a fresh frame" }
        return reading.words
    }

    // The sample timestamp sets the deadline, so time already spent in the
    // capture and main queues is never added to the marker's life.
    private func present(_ next: Reading) {
        expiry?.cancel()
        expiry = nil
        let now = uptime
        guard next.isCurrent(at: now) else { reading = nil; return }
        reading = next
        let delay = max(0, next.lifetime - (now - next.stamp))
        expiry = Task { @MainActor [weak self] in
            do { try await Task.sleep(for: .seconds(delay)) } catch { return }
            guard !Task.isCancelled else { return }
            self?.reading = nil
            self?.expiry = nil
        }
    }

    #if DEBUG
    func verifyPreviewStop() -> Bool {
        guard !running && !listening && !waiting && !camera.session.isRunning else { return false }
        var motion = GlintMotion()
        motion.fresh = 1
        motion.detected = 1
        present(Reading(motion: motion, stamp: uptime))
        let scheduled = expiry != nil && reading != nil
        stop()
        return scheduled && expiry == nil && reading == nil
    }
    #endif

    func start() {
        guard !running else { return }
        running = true
        let id = generation
        status = "Starting camera"
        Task {
            guard running, id == generation else { return }
            let permission = await AVCaptureDevice.requestAccess(for: .video)
            guard id == generation else { return }
            guard permission else { stop(); status = "Camera access required in Settings"; return }
            let mailbox = PendingReading()
            camera.start { event in
                guard mailbox.offer(event) else { return }
                DispatchQueue.main.async {
                    guard self.generation == id, let result = mailbox.take() else { return }
                    switch result {
                    case .failure:
                        self.stop()
                        self.status = "Rear camera unavailable"
                    case .success(let value):
                        self.present(value)
                        if !self.listening && self.status != "Local motion tracking" {
                            self.status = "Local motion tracking"
                        }
                    }
                }
            }
        }
    }

    func stop() {
        generation = UUID()
        request = UUID()
        expiry?.cancel()
        expiry = nil
        transfer?.cancel()
        connection?.invalidateAndCancel()
        connection = nil
        transfer = nil
        waiting = false
        running = false
        listening = false
        voice.stop()
        camera.stop()
        reading = nil
        answer = ""
        token = ""
        status = "Camera off"
    }

    func command() {
        guard running else { return }
        if listening { voice.stop(); listening = false; return }
        listening = true
        status = "Say status, pause or stop"
        voice.listen { word in
            self.listening = false
            switch word {
            case "pause", "stop": self.stop()
            case "status": self.voice.speak(self.currentStatus)
            default: self.answer = "Use on-device US English speech recognition and allow microphone access. Try again."
            }
        }
    }

    func sendOne() {
        guard !waiting, running, !model.isEmpty, !question.isEmpty,
              let url = URL(string: endpoint), url.scheme?.lowercased() == "https",
              url.host != nil, url.user == nil, url.password == nil, url.fragment == nil,
              url.query == nil, !token.contains("\r"), !token.contains("\n") else {
            answer = "Use a complete HTTPS chat completions URL, model and question."
            return
        }
        let id = UUID()
        request = id
        waiting = true
        answer = ""
        let prompt = question, name = model, key = token
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
            if self.request == id && self.waiting && self.transfer == nil {
                self.camera.cancelFrame(id: id)
                self.request = UUID()
                self.waiting = false
                self.answer = "Camera timeout. Stop and restart tracking."
            }
        }
        camera.oneFrame(id: id) { jpeg, captured in
            DispatchQueue.main.async {
                guard self.request == id else { return }
                guard let jpeg else { self.waiting = false; self.answer = "No camera frame"; return }
                self.transfer = Task { @MainActor in
                    defer {
                        if self.request == id { self.waiting = false; self.transfer = nil }
                    }
                    guard self.request == id, self.running, !Task.isCancelled else { return }
                    let config = URLSessionConfiguration.ephemeral
                    config.timeoutIntervalForResource = 30
                    let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
                    self.connection = session
                    defer {
                        session.invalidateAndCancel()
                        if self.connection === session { self.connection = nil }
                    }
                    do {
                        let content: [[String: Any]] = [
                            ["type": "text", "text": prompt],
                            ["type": "image_url", "image_url": ["url": "data:image/jpeg;base64," + jpeg.base64EncodedString()]]
                        ]
                        let body: [String: Any] = ["model": name, "messages": [["role": "user", "content": content]]]
                        var req = URLRequest(url: url, timeoutInterval: 25)
                        req.httpMethod = "POST"
                        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                        if !key.isEmpty { req.setValue("Bearer " + key, forHTTPHeaderField: "Authorization") }
                        req.httpBody = try JSONSerialization.data(withJSONObject: body)
                        try Task.checkCancellation()
                        guard self.request == id, self.running,
                              glint_recent(captured, self.uptime, 0, 0.6) != 0 else {
                            if self.request == id { self.answer = "Frame expired. Send a new frame." }
                            return
                        }
                        let (bytes, response) = try await session.bytes(for: req)
                        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
                            throw URLError(.badServerResponse)
                        }
                        var result = Data()
                        for try await byte in bytes {
                            try Task.checkCancellation()
                            guard result.count < 512_000 else { throw URLError(.dataLengthExceedsMaximum) }
                            result.append(byte)
                        }
                        guard let parsed = try JSONSerialization.jsonObject(with: result) as? [String: Any],
                              let choices = parsed["choices"] as? [[String: Any]],
                              let message = choices.first?["message"] as? [String: Any],
                              let text = message["content"] as? String else { throw URLError(.cannotParseResponse) }
                        guard id == self.request, !Task.isCancelled else { return }
                        self.answer = String(text.prefix(2000))
                    } catch {
                        if self.request == id { self.answer = "Request failed. Check endpoint, model and credentials." }
                    }
                }
            }
        }
    }
}

final class Preview: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
}
struct LiveView: UIViewRepresentable {
    let capture: AVCaptureSession
    func makeUIView(context: Context) -> Preview {
        let view = Preview()
        let layer = view.layer as! AVCaptureVideoPreviewLayer
        layer.session = capture
        layer.videoGravity = .resizeAspect
        return view
    }
    func updateUIView(_ uiView: Preview, context: Context) {}
}

@main
struct MotionApp: App {
    @StateObject private var lab = Lab()
    @Environment(\.scenePhase) var scenePhase
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        Label(lab.status, systemImage: lab.running ? "video.fill" : "video.slash")
                            .font(.subheadline.bold()).foregroundStyle(lab.running ? Color.mint : Color.secondary)
                        ZStack {
                            Color.black
                            if lab.running {
                                LiveView(capture: lab.camera.session)
                                GeometryReader { geo in
                                    if let r = lab.reading, r.motion.detected != 0, r.isCurrent(at: Camera.now) {
                                        Circle().stroke(.mint, lineWidth: 3).frame(width: 38, height: 38)
                                            .position(x: geo.size.width * CGFloat(r.motion.predicted_x),
                                                      y: geo.size.height * CGFloat(r.motion.predicted_y))
                                    }
                                }
                            } else {
                                Label("Rear camera • Portrait", systemImage: "viewfinder").foregroundStyle(.white)
                            }
                        }.aspectRatio(0.75, contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 18))
                        if lab.running {
                            Text(lab.currentStatus).font(.headline)
                            Text("\(lab.reading?.motion.changed ?? 0) of 100 tiles changed · 50 ms projection")
                                .font(.caption.monospacedDigit())
                        }
                        HStack {
                            Button(lab.running ? "Stop" : "Start camera") {
                                if lab.running { lab.stop() } else { lab.start() }
                            }.buttonStyle(.borderedProminent)
                            Button(lab.listening ? "Cancel mic" : "Voice command") { lab.command() }
                                .buttonStyle(.bordered).disabled(!lab.running)
                        }
                        Text("On-device English commands • Status, pause, stop").font(.caption)
                        DisclosureGroup("Ask a vision model") {
                            VStack(alignment: .leading, spacing: 10) {
                                Text("One camera frame and your question go to the HTTPS provider you choose. Use a trusted provider. Charges may apply. Stop clears the key.")
                                    .font(.callout)
                                TextField("https://host/v1/chat/completions", text: $lab.endpoint)
                                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                                TextField("Vision model", text: $lab.model).textInputAutocapitalization(.never).autocorrectionDisabled()
                                SecureField("Provider API key", text: $lab.token)
                                TextField("Your question", text: $lab.question)
                                Button(lab.waiting ? "Waiting…" : "Send one frame") { lab.sendOne() }
                                    .disabled(!lab.running || lab.waiting)
                            }.textFieldStyle(.roundedBorder).padding(.top, 8)
                        }
                        if !lab.answer.isEmpty {
                            Text(lab.answer)
                            Button("Read aloud") { lab.listening = false; lab.voice.speak(lab.answer) }
                        }
                    }.padding()
                }.navigationTitle("SwoopDive")
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { lab.stop() }
            }
            .onAppear {
                #if DEBUG
                if ProcessInfo.processInfo.arguments.contains("--smoke"),
                   !lab.running, !lab.listening, !lab.waiting, !lab.camera.session.isRunning {
                    var checks = glintSimulationCheck()
                    // Exercise the real cancel path while the device is idle.
                    lab.token = "fixture"
                    lab.answer = "fixture"
                    lab.stop()
                    checks["idleStop"] = !lab.running && !lab.listening && !lab.waiting &&
                        lab.reading == nil && lab.token.isEmpty && lab.answer.isEmpty &&
                        !lab.camera.session.isRunning
                    checks["previewStop"] = lab.verifyPreviewStop()
                    let folder = FileManager.default.temporaryDirectory
                    do {
                        let data = try JSONSerialization.data(withJSONObject: checks, options: [.sortedKeys])
                        try data.write(to: folder.appendingPathComponent("glint-checks.json"), options: .atomic)
                        guard checks.values.allSatisfy({ $0 }) else { return }
                        try Data("idle".utf8).write(to: folder.appendingPathComponent("glint-launch-ok"), options: .atomic)
                    } catch { print("Could not save simulator verification") }
                }
                #endif
            }
        }
    }
}
