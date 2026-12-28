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
    return [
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
        precondition(checks.count == 12 && checks.values.allSatisfy { $0 })
        let data = try JSONSerialization.data(withJSONObject: checks, options: [.sortedKeys])
        FileHandle.standardOutput.write(data)
    }
}
#endif
#endif
