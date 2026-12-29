// Guard the native, foreground-only fast path. Never post to the whole
// desktop when the originating game has gone away.
import AppKit
import ApplicationServices
import Carbon

final class GameWindow {
  private struct Focus {
    let window: ScreenWindow
    let processStart: Double
    let control: AXUIElement
    func same(_ other: Focus) -> Bool {
      window.pid == other.window.pid && window.id == other.window.id
        && window.box == other.window.box && processStart == other.processStart
        && CFEqual(control, other.control)
    }
  }
  private struct Binding {
    let focus: Focus
    let lease: GameFrameLease
    let masks: [CGRect]
    let patch: GamePatch
  }
  private var current: Binding?
  private var superseded = false
  private var generation: UInt64 = 0
  private let guardLock = NSLock()

  func clear() {
    guardLock.lock()
    generation &+= 1
    current = nil
    guardLock.unlock()
  }

  private func denied() -> Error {
    bad("elsewhere", "Game window, focus or fresh visible area unavailable")
  }

  private func focused(_ pid: pid_t, area: GameSample) throws -> Focus {
    guard !beside, AXIsProcessTrusted(), !IsSecureEventInputEnabled(),
      let active = NSWorkspace.shared.frontmostApplication,
      active.processIdentifier == pid, active.isActive, !active.isHidden, !active.isTerminated,
      let began = active.launchDate?.timeIntervalSince1970, began > 0
    else { throw denied() }
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.024)
    guard let w = axAttr(app, kAXFocusedWindowAttribute), CFGetTypeID(w) == AXUIElementGetTypeID(),
      let control = axAttr(app, kAXFocusedUIElementAttribute),
      CFGetTypeID(control) == AXUIElementGetTypeID()
    else { throw denied() }
    let el = control as! AXUIElement
    AXUIElementSetMessagingTimeout(el, 0.024)
    var owner: pid_t = 0
    guard AXUIElementGetPid(el, &owner) == .success, owner == pid,
      let role = axAttr(el, kAXRoleAttribute) as? String,
      ![
        kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole, kAXButtonRole,
        kAXMenuItemRole, kAXMenuRole, kAXSheetRole,
      ].contains(role),
      (axAttr(el, kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole
    else { throw denied() }
    let id = windowIdOf(w as! AXUIElement)
    if let one = kept {
      guard one.pid == pid, one.id == id, one.alive, one.lost.isEmpty else { throw denied() }
    }
    let list = windowsNow(clear: true, all: true)
    guard id > 0,
      let index = list.firstIndex(where: { $0.id == id && $0.pid == pid && $0.layer == 0 }),
      list[index].alpha >= 0.98, area.visible(in: list[index].box, masks: []),
      !list.prefix(index).contains(where: { !$0.box.intersection(area.box).isEmpty })
    else { throw denied() }
    return Focus(window: list[index], processStart: began, control: el)
  }

  private func valid(_ item: Binding) -> Bool {
    valid(item.lease, item.masks)
  }

  private func valid(_ lease: GameFrameLease, _ masks: [CGRect]) -> Bool {
    watch.lock.lock()
    defer { watch.lock.unlock() }
    return validLocked(lease, masks)
  }

  private func validLocked(_ lease: GameFrameLease, _ masks: [CGRect]) -> Bool {
    let view = CGRect(
      x: watch.originX, y: watch.originY, width: watch.pointsW, height: watch.pointsH)
    return watch.ended.isEmpty
      && lease.valid(
        now: mach_absolute_time(), msPerTick: Reflex.tick,
        currentRun: watchRuns, latest: watch.keptFrame, currentViewport: view,
        currentWidth: watch.width, currentHeight: watch.height,
        masks: veiled().map { $0.box } + masks)
  }

  func read(_ req: [String: Any]) throws -> [String: Any] {
    guardLock.lock()
    generation &+= 1
    let ticket = generation
    let previous = current
    current = nil
    guardLock.unlock()
    guard let area = GameSample(req),
      let who = GameSample.integer(req["pid"], 1...Int(Int32.max))
    else { throw denied() }
    let pid = pid_t(who)
    let first = try focused(pid, area: area)
    let token: String
    if let requested = req["gameWindow"] {
      guard let old = previous, requested as? String == old.lease.token, first.same(old.focus)
      else { throw denied() }
      token = old.lease.token
    } else {
      token = UUID().uuidString
    }
    watch.lock.lock()
    let run = watchRuns
    let frame = watch.keptFrame
    let stamp = watch.shownAt
    let ticks = watch.shownTicks
    let w = watch.width
    let h = watch.height
    let pixels = watch.bgra
    let bounds = CGRect(
      x: watch.originX, y: watch.originY, width: watch.pointsW, height: watch.pointsH)
    watch.lock.unlock()
    // A timed-out wait, including the first request before a window token
    // exists, never turns a duplicate frame into a new input authorization.
    guard let after = GameSample.integer(req["after"] ?? -1, -1...Int.max), frame > after
    else { throw denied() }
    if req["gameWindow"] != nil {
      guard let prev = previous?.lease, prev.run == run, prev.width == w, prev.height == h,
        prev.viewport == bounds, prev.frame < frame
      else { throw denied() }
    }
    let lease = GameFrameLease(
      token: token, pid: pid, windowID: first.window.id, windowBounds: first.window.box,
      run: run, frame: frame, displayed: ticks, viewport: bounds, width: w, height: h, sample: area)
    let masks = wanted(req)
    let compact = GameSample.integer(req["rowPack"], 1...1) == 1
    var evidence: GamePatch?
    guard valid(lease, masks), let sample = area.pixels(pixels, width: w, height: h, viewport: bounds, compact: compact,
      inspected: { evidence = $0 }), let evidence
    else { throw denied() }
    let binding = Binding(focus: first, lease: lease, masks: masks, patch: evidence)
    guard valid(binding), first.same(try focused(pid, area: area)), valid(binding)
    else { throw denied() }
    guardLock.lock()
    defer { guardLock.unlock() }
    guard generation == ticket else { throw denied() }
    current = binding
    superseded = false
    return [
      "ok": true, "gameWindow": token, "frame": frame,
      "at": Int(stamp.timeIntervalSince1970 * 1000),
      "now": Int(Date().timeIntervalSince1970 * 1000), "saw": [sample],
    ]
  }

  // A nil result is reserved for a changed destination before an unheld
  // move. The frame stays linked to the window for the next read, but
  // cannot be used for any more input.
  func approve(_ req: [String: Any], point: CGPoint? = nil, canSkip: Bool = false) throws -> pid_t? {
    guardLock.lock()
    let state = superseded ? nil : current
    let ticket = generation
    guardLock.unlock()
    let key = text(req["do"]) == "keydown"
    guard let state, state.lease.permits(req, key: key),
      point.map({ state.lease.sample.inside($0) }) ?? true,
      valid(state), state.focus.same(try focused(state.lease.pid, area: state.lease.sample)),
      valid(state), !calledOff()
    else { throw denied() }
    guardLock.lock()
    defer { guardLock.unlock() }
    guard generation == ticket, !superseded else { throw denied() }
    if let point, text(req["do"]) != "up" {
      watch.lock.lock()
      defer { watch.lock.unlock() }
      guard validLocked(state.lease, state.masks) else { throw denied() }
      let lease = state.lease
      if watch.keptFrame > lease.frame && !state.patch.matches(watch.bgra, at: point, in: lease.sample) {
        superseded = true
        guard canSkip, text(req["do"]) == "move", validLocked(state.lease, state.masks), !calledOff() else {
          throw denied()
        }
        return nil
      }
      guard validLocked(state.lease, state.masks), !calledOff() else { throw denied() }
    }
    return state.lease.pid
  }
}
