import Foundation

struct Reading {
    let motion: GlintMotion
    let stamp: TimeInterval
    // Never use a stale projected location as the current target. Idle
    // reports may arrive only every 320 ms with the reviewed pacer.
    var lifetime: TimeInterval { motion.detected != 0 ? 0.125 : 0.6 }
    func isCurrent(at now: TimeInterval) -> Bool {
        motion.fresh != 0 && glint_recent(stamp, now, 0, lifetime) != 0
    }

    var words: String {
        guard motion.detected != 0 else {
            return motion.changed > 52 ? "The whole scene is changing" : "No distinct motion"
        }
        let horizontal = motion.predicted_x < 0.34 ? "left" : motion.predicted_x > 0.66 ? "right" : "center"
        let vertical = motion.predicted_y < 0.34 ? "upper" : motion.predicted_y > 0.66 ? "lower" : "middle"
        return "Motion at \(vertical) \(horizontal)"
    }
}

// Keep normal reports paced. A detected-to-lost transition is a withdrawal,
// not a new aim point. Clear it on the first empty frame even if the next
// routine telemetry update is still several frames away.
struct PreviewGate {
    private var pace = ScreenPacing()
    private var showing = false

    mutating func shouldPublish(_ reading: Reading, snapshot: Bool = false) -> Bool {
        guard reading.motion.fresh != 0 else { return false }
        let visible = reading.motion.detected != 0
        let tick = Date(timeIntervalSince1970: reading.stamp)
        if pace.shouldRender(tick, urgent: visible || snapshot) {
            pace.rendered(duplicate: reading.motion.changed == 0)
        } else if !showing || visible {
            return false
        }
        showing = visible
        return true
    }
}

// One slot per capture generation. A stalled main thread should receive only
// the most recent report, never a sequence of outdated positions.
final class PendingReading {
    typealias Event = Result<Reading, Error>
    private let lock = NSLock()
    private var pending: Event?

    // True means that the caller must schedule one main-thread delivery.
    func offer(_ event: Event) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if case .failure? = pending { return false }
        let schedule = pending == nil
        pending = event
        return schedule
    }

    func take() -> Event? {
        lock.lock()
        defer { lock.unlock() }
        let value = pending
        pending = nil
        return value
    }
}
