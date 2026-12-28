import AVFoundation
import CoreImage
import CoreMedia
import Foundation

struct Reading {
    let motion: GlintMotion
    let stamp: TimeInterval
    var words: String {
        guard motion.detected != 0 else {
            return motion.changed > 52 ? "The whole scene is changing" : "No distinct motion"
        }
        let horizontal = motion.predicted_x < 0.34 ? "left" : motion.predicted_x > 0.66 ? "right" : "center"
        let vertical = motion.predicted_y < 0.34 ? "upper" : motion.predicted_y > 0.66 ? "lower" : "middle"
        return "Motion at \(vertical) \(horizontal)"
    }
}

// Serialize capture, tracking, compression and teardown. Only the capture preview runs at full rate.
final class Camera: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "org.glintmotion.lab.camera", qos: .userInitiated)
    private var history = GlintTrack()
    private var pace = ScreenPacing()
    private var report: ((Result<Reading, Error>) -> Void)?
    private var photo: (id: UUID, after: TimeInterval, reply: (Data?, TimeInterval) -> Void)?
    private var started: TimeInterval = 0
    static var now: TimeInterval { CMTimeGetSeconds(CMClockGetTime(CMClockGetHostTimeClock())) }
    private let context = CIContext(options: [.cacheIntermediates: false])

    func start(_ callback: @escaping (Result<Reading, Error>) -> Void) {
        queue.async {
            self.started = Self.now
            self.report = callback
            self.history = GlintTrack()
            self.pace = ScreenPacing()
            if self.session.inputs.isEmpty {
                guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                      let input = try? AVCaptureDeviceInput(device: device) else {
                    callback(.failure(CameraError.unavailable))
                    return
                }
                self.session.beginConfiguration()
                self.session.sessionPreset = .vga640x480
                let output = AVCaptureVideoDataOutput()
                output.alwaysDiscardsLateVideoFrames = true
                output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String:
                                            kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
                guard self.session.canAddInput(input) else {
                    self.session.commitConfiguration()
                    callback(.failure(CameraError.unavailable))
                    return
                }
                self.session.addInput(input)
                guard self.session.canAddOutput(output) else {
                    self.session.removeInput(input)
                    self.session.commitConfiguration()
                    callback(.failure(CameraError.unavailable))
                    return
                }
                self.session.addOutput(output)
                if let link = output.connection(with: .video), link.isVideoRotationAngleSupported(90) {
                    link.videoRotationAngle = 90
                }
                output.setSampleBufferDelegate(self, queue: self.queue)
                self.session.commitConfiguration()
            }
            self.session.startRunning()
            if !self.session.isRunning { callback(.failure(CameraError.unavailable)) }
        }
    }

    enum CameraError: Error { case unavailable }

    func stop() {
        queue.async {
            self.report = nil
            self.photo = nil
            if self.session.isRunning { self.session.stopRunning() }
            self.history = GlintTrack()
        }
    }

    func oneFrame(id: UUID, _ completion: @escaping (Data?, TimeInterval) -> Void) {
        let after = Self.now
        queue.async {
            guard self.session.isRunning, self.photo == nil else { completion(nil, 0); return }
            self.photo = (id, after, completion)
        }
    }

    func cancelFrame(id: UUID) {
        queue.async { if self.photo?.id == id { self.photo = nil } }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        guard let report, let pixel = CMSampleBufferGetImageBuffer(sampleBuffer),
              CVPixelBufferGetPlaneCount(pixel) == 2 else { return }
        guard let clock = session.synchronizationClock else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        let now = CMTimeGetSeconds(CMSyncConvertTime(pts, from: clock, to: CMClockGetHostTimeClock()))
        guard glint_recent(now, Self.now, started, 0.25) != 0 else { return }
        guard CVPixelBufferLockBaseAddress(pixel, .readOnly) == kCVReturnSuccess else { return }
        guard let ptr = CVPixelBufferGetBaseAddressOfPlane(pixel, 0) else {
            CVPixelBufferUnlockBaseAddress(pixel, .readOnly)
            return
        }
        let m = glint_step(&history, ptr.assumingMemoryBound(to: UInt8.self),
                           CVPixelBufferGetWidthOfPlane(pixel, 0), CVPixelBufferGetHeightOfPlane(pixel, 0),
                           CVPixelBufferGetBytesPerRowOfPlane(pixel, 0), now)
        CVPixelBufferUnlockBaseAddress(pixel, .readOnly)
        guard m.fresh != 0 else { return }
        if pace.shouldRender(Date(timeIntervalSince1970: now), urgent: m.detected != 0 || photo != nil) {
            pace.rendered(duplicate: m.changed == 0)
            report(.success(Reading(motion: m, stamp: now)))
        }
        if let pending = photo, now > pending.after {
            photo = nil
            let image = CIImage(cvPixelBuffer: pixel)
            pending.reply(context.jpegRepresentation(of: image, colorSpace: CGColorSpaceCreateDeviceRGB()), now)
        }
    }
}
