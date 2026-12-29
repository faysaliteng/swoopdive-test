import AppKit
import CoreGraphics

// Raincatch only. A matching release is created before each press and can
// run off the main actor even if capture, AX validation or the caller stalls.
final class BravePaddle: @unchecked Sendable {
    private struct Hold {
        let code: CGKeyCode
        let up: CGEvent
        let process: NSRunningApplication
        let launched: Date
        let pid, parent: pid_t
        let token: Int64
        var deadline: Double
    }

    private let gate = NSLock()
    private var held: Hold?
    private var generation: UInt64 = 0
    private let watch = DispatchSource.makeTimerSource(
        queue: DispatchQueue(label: "SwoopDive.Raincatch.release", qos: .userInteractive))

    init() {
        watch.schedule(deadline: .now(), repeating: .milliseconds(5), leeway: .milliseconds(1))
        watch.setEventHandler { [weak self] in self?.checkLease() }
        watch.activate()
    }

    deinit {
        watch.cancel()
        release()
    }

    // No focus, freshness, permission or parent preconditions for key-up.
    // Never redirect it to another process after the original has exited.
    private func liftLocked() {
        guard let old = held else { return }
        held = nil
        if !old.process.isTerminated && old.process.processIdentifier == old.pid &&
            old.process.launchDate == old.launched {
            old.up.postToPid(old.pid)
        }
    }

    func release() {
        gate.lock()
        defer { gate.unlock() }
        generation &+= 1
        liftLocked()
    }

    private func checkLease() {
        gate.lock()
        defer { gate.unlock() }
        guard let old = held else { return }
        if uptime() >= old.deadline || getppid() != old.parent ||
            old.process.isTerminated || old.process.isHidden || !old.process.isActive {
            generation &+= 1
            liftLocked()
        }
    }

    // A non-nil result means this call actually posted key-down. The timer
    // can release a held key between two identical direction requests.
    @MainActor func set(_ direction: Int, view: BraveWindow, clear: CGRect,
                        expires: Double, current: () -> Bool) throws -> Double? {
        if direction == 0 { release(); return nil }
        var committed = false
        defer { if !committed { release() } }
        guard direction == -1 || direction == 1, view.offline, view.monitor != nil,
              view.number != 0, !clear.isEmpty, view.game.contains(clear), view.area.contains(clear)
        else { throw Refusal.guarded }
        let code: CGKeyCode = direction == -1 ? 123 : 124
        gate.lock()
        let ticket = generation
        if let old = held, old.code != code || old.pid != view.pid || old.token != view.token {
            liftLocked()
        }
        // An existing hold which covers this frame's whole authorization
        // window already owns a matching release. No event pair is needed
        // unless we can reach a fresh press before this frame expires.
        let renewOnly = held.map { $0.deadline >= expires } ?? false
        gate.unlock()

        // Run every potentially blocking authorization outside the lease lock.
        // Each refresh must be authorized exactly like a first press.
        let now = uptime()
        guard expires.isFinite, expires > now, expires - now <= 75, current() else { throw Refusal.stale }
        guard let source = view.source else { throw Refusal.keyEvent }
        var events: (down: CGEvent, up: CGEvent)?
        if !renewOnly {
            guard let down = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: true),
                  let up = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: false)
            else { throw Refusal.keyEvent }
            down.flags = [.maskNumericPad, .maskSecondaryFn]
            up.flags = down.flags
            up.setIntegerValueField(.eventSourceUserData, value: view.token)
            events = (down, up)
        }
        try reportPermission()
        try view.checked(true)
        guard screenClear(clear, id: view.number, pid: view.pid) else { throw Refusal.covered }
        try view.active()
        guard current() else { throw Refusal.stale }

        gate.lock()
        defer { gate.unlock() }
        let stamp = uptime()
        guard ticket == generation, !Task.isCancelled, stamp < expires else { throw Refusal.stale }
        guard getppid() == view.parent, view.parent > 1 else { throw Refusal.parent }
        // expires is frame time + 75 ms. The final bound is frame time + 120 ms,
        // never a new timeout relative to repeated reads of the same frame.
        let deadline = expires + 45
        if let old = held, old.deadline <= stamp {
            liftLocked()
            // Sending the overdue release can itself block.
            guard current(), uptime() < expires, !Task.isCancelled else { throw Refusal.stale }
            guard getppid() == view.parent else { throw Refusal.parent }
        }
        if held != nil {
            held?.deadline = deadline
            committed = true
            return nil
        }
        guard let pair = events else { throw Refusal.stale }
        held = Hold(code: code, up: pair.up, process: view.process, launched: view.launched,
                    pid: view.pid, parent: view.parent, token: view.token, deadline: deadline)
        view.post(pair.down)
        committed = true
        return uptime()
    }
}
