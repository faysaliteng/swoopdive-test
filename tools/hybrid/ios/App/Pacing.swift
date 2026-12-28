import Foundation

// Independent fallback for offline builds. The compatibility build compiles the reviewed
// Apache-2.0 ScreenPacing component instead. These intervals affect telemetry, never capture.
#if !USE_UPSTREAM_PACE
struct ScreenPacing {
    private var tick: TimeInterval?
    private var idleCount = 0
    mutating func shouldRender(_ stamp: Date, urgent: Bool) -> Bool {
        let time = stamp.timeIntervalSinceReferenceDate
        let period: TimeInterval = urgent ? 1.0 / 20 : idleCount < 3 ? 1.0 / 8 : 0.32
        if let tick, time - tick < period { return false }
        tick = time
        return true
    }
    mutating func rendered(duplicate: Bool) {
        if duplicate { idleCount = min(idleCount + 1, 3) } else { idleCount = 0 }
    }
}
#endif
