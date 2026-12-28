import AVFoundation
import Speech

@MainActor
final class Voice {
    private let player = AVSpeechSynthesizer()
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var recognition: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var tapped = false
    private var generation = UUID()

    func stop() {
        generation = UUID()
        player.stopSpeaking(at: .immediate)
        engine.stop()
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        request?.endAudio()
        recognition?.cancel()
        recognition = nil
        request = nil
        recognizer = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    func speak(_ text: String) {
        stop()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        let utterance = AVSpeechUtterance(string: String(text.prefix(500)))
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        player.speak(utterance)
    }

    func listen(_ completion: @escaping (String?) -> Void) {
        stop()
        let id = generation
        SFSpeechRecognizer.requestAuthorization { status in
            Task { @MainActor in
                guard id == self.generation else { return }
                guard status == .authorized else { completion(nil); return }
                let granted = await AVCaptureDevice.requestAccess(for: .audio)
                guard id == self.generation else { return }
                guard granted, let r = SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
                      r.supportsOnDeviceRecognition, r.isAvailable else { completion(nil); return }
                self.recognizer = r
                let req = SFSpeechAudioBufferRecognitionRequest()
                req.requiresOnDeviceRecognition = true
                req.shouldReportPartialResults = true
                self.request = req
                do {
                    let audio = AVAudioSession.sharedInstance()
                    try audio.setCategory(.record, mode: .measurement)
                    try audio.setActive(true)
                    let input = self.engine.inputNode
                    let format = input.outputFormat(forBus: 0)
                    guard format.sampleRate > 0 && format.channelCount > 0 else {
                        self.stop()
                        completion(nil)
                        return
                    }
                    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buf, _ in req.append(buf) }
                    self.tapped = true
                    try self.engine.start()
                    self.recognition = r.recognitionTask(with: req) { result, error in
                        Task { @MainActor in
                            guard self.generation == id else { return }
                            let words = result?.bestTranscription.formattedString.lowercased() ?? ""
                            let command = words.split(whereSeparator: { !$0.isLetter })
                                .first(where: { ["stop", "status", "pause"].contains(String($0)) })
                            if let command {
                                self.stop()
                                completion(String(command))
                            } else if error != nil || result?.isFinal == true {
                                self.stop()
                                completion(nil)
                            }
                        }
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
                        guard self.generation == id else { return }
                        self.stop()
                        completion(nil)
                    }
                } catch {
                    self.stop()
                    completion(nil)
                }
            }
        }
    }
}
