#if DEBUG
import Foundation

// The Mac build helper and the simulator use this exact Swift/C bridge.
// Draw padded luma rows directly. No camera, microphone, input or network.
func glintSimulationCheck() -> [String: Bool] {
    let rows = 240, stride = 352
    var history = GlintTrack()
    func observe(_ tile: Int?, _ t: Double, width: Int = 320) -> GlintMotion {
        var plane = [UInt8](repeating: 20, count: stride * rows)
        if let tile {
            for y in 72..<96 {
                for x in (tile * 32)..<(tile * 32 + 32) { plane[y * stride + x] = 210 }
            }
        }
        return plane.withUnsafeBufferPointer {
            glint_step(&history, $0.baseAddress, width, rows, stride, t)
        }
    }

    let initial = observe(1, 1)
    let motion = observe(2, 1.05)
    let forward = observe(3, 1.10)
    let duplicate = observe(8, 1.10)
    let reverse = observe(2, 1.15)
    let blank = observe(nil, 1.2)
    let resumed = observe(8, 1.25)
    let resized = observe(1, 1.30, width: 160)
    let gap = observe(2, 2, width: 160)
    // A real C observation, followed 10 ms later by a missing target.
    // Motion updates remain paced, but a withdrawal must be immediate.
    let live = Reading(motion: motion, stamp: 10)
    let empty = Reading(motion: blank, stamp: 10.01)
    let repeatFrame = Reading(motion: duplicate, stamp: 10.02)
    var gate = PreviewGate()
    let started = gate.shouldPublish(live)
    let throttled = !gate.shouldPublish(Reading(motion: forward, stamp: 10.005))
    let retired = gate.shouldPublish(empty)
    let quiet = !gate.shouldPublish(Reading(motion: blank, stamp: 10.02))
    let rejected = !gate.shouldPublish(Reading(motion: duplicate, stamp: 11))
    let woke = gate.shouldPublish(Reading(motion: resumed, stamp: 10.07))
    let mailbox = PendingReading()
    let queued = mailbox.offer(.success(live))
    let replaced = !mailbox.offer(.success(empty))
    let last = try? mailbox.take()?.get()
    let drained = mailbox.take() == nil
    enum FixtureError: Error { case unavailable }
    let failure = mailbox.offer(.failure(FixtureError.unavailable))
    let retained = !mailbox.offer(.success(live))
    let stopped: Bool
    if case .failure? = mailbox.take() { stopped = true } else { stopped = false }

    // Sub-tile centroid and disappearance on a stable patterned image.
    var track = GlintTrack()
    var plane = [UInt8](repeating: 0, count: stride * rows)
    func patterned(_ frame: Int) -> GlintMotion {
        for y in 0..<rows {
            for x in 0..<320 {
                let onTarget = frame == 6 && (56..<72).contains(x) && (78..<90).contains(y)
                plane[y * stride + x] = onTarget ? 245 : ((x / 32 + y / 24) % 2 == 0 ? 30 : 110)
            }
        }
        return plane.withUnsafeBufferPointer {
            glint_step(&track, $0.baseAddress, 320, rows, stride, 1 + Double(frame) * 0.05)
        }
    }
    for i in 0..<6 { _ = patterned(i) }
    let small = patterned(6)
    let hidden = patterned(7)
    return [
        "previewPaced": started && throttled && quiet && rejected && woke,
        "immediateClear": retired,
        "markerExpires": live.isCurrent(at: 10.125) && !live.isCurrent(at: 10.126),
        "invalidPreview": !live.isCurrent(at: 9.99) && !repeatFrame.isCurrent(at: 10.02),
        "latestOnly": queued && replaced && last?.stamp == empty.stamp && drained,
        "errorRetained": failure && retained && stopped,
        "subTileCenter": small.detected != 0 && abs(small.x - 0.20) < 0.001 && abs(small.y - 0.35) < 0.001,
        "texturedDisappearance": hidden.fresh != 0 && hidden.changed != 0 && hidden.detected == 0,
        "initialized": initial.fresh != 0 && initial.detected == 0,
        "geometry": motion.detected != 0 && motion.changed == 2 && abs(motion.y - 0.35) < 0.001,
        "forward": forward.detected != 0 && forward.predicted_x > forward.x,
        "duplicateRejected": duplicate.fresh == 0,
        "reversal": reverse.detected != 0 && reverse.predicted_x < reverse.x,
        "occlusion": blank.changed == 1 && blank.detected == 0,
        "reacquired": resumed.detected != 0 && resumed.x > 0.80 && resumed.predicted_x == resumed.x,
        "resizeReset": resized.fresh != 0 && resized.detected == 0,
        "gapReset": gap.fresh != 0 && gap.detected == 0,
        "expiredRejected": glint_recent(1, 1.26, 0.9, 0.25) == 0,
        "priorConsentRejected": glint_recent(1, 1.1, 1, 0.25) == 0,
        "freshAccepted": glint_recent(1, 1.1, 0.9, 0.25) != 0
    ]
}

#if GLINT_HOST_CHECK
@main
struct GlintHostCheck {
    static func main() throws {
        let checks = glintSimulationCheck()
        precondition(checks.count == 20 && checks.values.allSatisfy { $0 })
        let data = try JSONSerialization.data(withJSONObject: checks, options: [.sortedKeys])
        FileHandle.standardOutput.write(data)
    }
}
#endif
#endif
