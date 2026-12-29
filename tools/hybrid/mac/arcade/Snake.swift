// Scoped native bridge for the Rust visual controller. This process never
// receives messages, state or screenshots from another browser or application.
import Cocoa
import WebKit

@_silgen_name("grid_read") func gridRead(
  _ pixels: UnsafePointer<UInt8>, _ count: Int, _ values: UnsafeMutablePointer<UInt32>,
  _ capacity: Int, _ budget: Int
) -> Int32
@_silgen_name("grid_menu") func gridMenu(_ pixels: UnsafePointer<UInt8>, _ count: Int) -> Int32
@_silgen_name("grid_reset") func gridReset()
@_silgen_name("grid_forced_turns") func gridForcedTurns() -> UInt32
func ticks() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }
func metric(_ a: [Double]) -> [String: Any] {
  let b = a.sorted()
  guard b.count > 0 else { return ["n": 0] }
  func at(_ q: Double) -> Double {
    (b[max(0, Int(ceil(q * Double(b.count))) - 1)] * 1000).rounded() / 1000
  }
  return ["n": b.count, "p50": at(0.5), "p95": at(0.95), "p99": at(0.99)]
}
func encode(_ d: [String: Any]) {
  if let data = try? JSONSerialization.data(withJSONObject: d, options: [.sortedKeys]) {
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([10]))
  }
}
final class Session: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  NSWindowDelegate
{
  let parent = getppid()
  var lastUpdate = 0.0, lastSample = 0.0, triedMenu = 0
  var observer: Any?
  let speed = ["Slug", "Worm", "Python"]
  var win: NSWindow!
  var web: WKWebView!
  var running = false, done = false, loaded = false
  #if SWOOP_BENCH
  // Only short-lived numerical cell counts, no snapshots or account data.
  var checks = [[Int]]()
  var occupied = Set<Int>()
  func checkpoint(_ t: Double, _ turn: Int32, _ wait: Double) {
    var count=0,target=0,ambiguous=0,giant=0,food = -1
    var fresh = Set<Int>()
    for k in 0..<315 {
      let x=20+(k%21)*14
      let y=22+(k/21)*14
      var dark=0
      for dy in (y-6)...(y+6) {
        for dx in (x-6)...(x+6) {
          let i=4*(320*dy+dx)
          if rgba[i]<99 && rgba[i+1]<130 && rgba[i+2]<85 && rgba[i+3]>252 { dark+=1 }
        }
      }
      if dark>=141 {count+=1;fresh.insert(k);if dark>166 {giant+=1}}
      else if dark>=24 {target+=1;food=k}
      else if dark>6 {ambiguous+=1}
    }
    let h=fresh.subtracting(occupied).min() ?? -1
    let r=occupied.subtracting(fresh).min() ?? -1
    if turn >= 0 {occupied=fresh}
    checks.append([Int(t-armed),Int(stats[1]),count,target,ambiguous,giant,food,h,r,Int(turn),Int(stats[5]),Int(wait)])
    if checks.count>24 {checks.removeFirst()}
  }
  #endif
  var start = 0.0, armed = 0.0, first = 0.0, last = 0.0, lastStep = 0.0
  var stats = [UInt32](repeating: 0, count: 7), keys = 0, stale = 0, unknown = 0
  var capture = [Double](), logic = [Double](), dispatch = [Double](), stepMs = [Double](),
    age = [Double](), confirmation = [Double]()
  var sentEvent: NSEvent?
  var expected: Int32 = 0, matched = 0, missed = 0
  var consecutive = 0, snapshotMs = [Double](), priorCapture = 0.0
  var previousValid = 0.0
  var lateReads = 0, discarded = 0, droppedCapture = [Double]()
  var longResamples = 0
  var pending = 0.0, prior: UInt32 = 0, pickups = 0
  var rgba = [UInt8](repeating: 0, count: 320 * 258 * 4)
  let level = Int(CommandLine.arguments[1])!
  let limit = Double(CommandLine.arguments[2])!
  let goal = UInt32(CommandLine.arguments[3])!
  let site = "https://playsnake.org/"
  func safe(_ url: URL?) -> Bool {
    guard let u = url else { return false }
    return u.scheme == "https" && ["playsnake.org", "www.playsnake.org"].contains(u.host ?? "")
      && u.path == "/" && u.port == nil && u.user == nil && u.password == nil && u.query == nil
      && u.fragment == nil
  }
  func finish(_ why: String) {
    if done { return }
    done = true
    running = false
    let report: [String: Any] = [
      "result": why, "site": site, "speed": speed[level], "local": true,
      "frameSpacingMs": metric(snapshotMs), "input": "AppKit keyDown/up to private WKWebView",
      "confirmedTurns": matched, "wrongTurns": missed, "pendingTurn": pending > 0,
      "skippedSteps": stats[6], "apples": stats[2], "length": stats[3], "steps": stats[1],
      "validatedFrames": stats[0], "captures": capture.count, "arrowPairs": keys,
      "unknown": unknown, "stale": stale, "rejected": stats[4], "wallMs": ticks() - start,
      "discarded": discarded, "discardedCaptureMs": metric(droppedCapture),
      "longResamples": longResamples,
      "forcedPickupTurns": gridForcedTurns(),
      "captureMs": metric(capture), "policyMs": metric(logic), "dispatchMs": metric(dispatch),
      "captureToKeyMs": metric(age), "nextChangeMs": metric(confirmation),
      "movementMs": metric(stepMs),
    ]
    if let observer { NSEvent.removeMonitor(observer) }
    web?.stopLoading()
    win?.delegate = nil
    win?.orderOut(nil)
    gridReset()
    #if SWOOP_BENCH
      encode(["observations":checks])
    #endif
    encode(report)
    NSApp.terminate(nil)
  }
  func applicationDidFinishLaunching(_ note: Notification) {
    start = ticks()
    gridReset()
    watch()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.mediaTypesRequiringUserActionForPlayback = .all
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    let rules = #"""
      [{"trigger":{"url-filter":".*"},"action":{"type":"block"}},{"trigger":{"url-filter":"^https://(www\\.)?playsnake\\.org/"},"action":{"type":"ignore-previous-rules"}},{"trigger":{"url-filter":".*","resource-type":["media"]},"action":{"type":"block"}}]
      """#
    WKContentRuleListStore.default().compileContentRuleList(
      forIdentifier: "SwoopDive.Practice.SingleOrigin", encodedContentRuleList: rules
    ) { list, error in
      guard !self.done, let list = list else {
        self.finish("policy unavailable")
        return
      }
      config.userContentController.add(list)
      #if SWOOP_BENCH
        self.win = NSPanel(
          contentRect: NSRect(x: 24, y: 80, width: 360, height: 296),
          styleMask: [.nonactivatingPanel, .titled, .closable], backing: .buffered, defer: false)
      #else
        self.win = NSWindow(
          contentRect: NSRect(x: 24, y: 80, width: 900, height: 600),
          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
      #endif
      self.win.title = "SwoopDive · playsnake.org · Close to stop"
      self.web = WKWebView(
        frame: NSRect(x: 0, y: 0, width: 900, height: 600), configuration: config)
      self.web.navigationDelegate = self
      self.web.uiDelegate = self
      self.web.allowsLinkPreview = false
      self.win.delegate = self
      self.win.isReleasedWhenClosed = false
      self.win.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
      #if SWOOP_BENCH
        // The separate, non-activating local bench shows only the game
        // region. A completely covered WKWebView suspends animation.
        let content = NSView(frame: NSRect(x: 0, y: 0, width: 360, height: 296))
        self.web.frame.origin = NSPoint(x: -270, y: -152)
        content.addSubview(self.web)
        self.win.contentView = content
        self.win.hidesOnDeactivate = false
        self.win.level = .floating
        if let frame = NSScreen.main?.visibleFrame {
          self.win.setFrameOrigin(NSPoint(x: frame.maxX - 385, y: frame.minY + 30))
        }
        self.win.orderFrontRegardless()
      #else
        self.win.contentView = self.web
        self.win.center()
        self.win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
      #endif
      self.web.load(
        URLRequest(
          url: URL(string: self.site)!, cachePolicy: .reloadIgnoringLocalCacheData,
          timeoutInterval: 16))
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
      if !self.loaded { self.finish("load timeout") }
    }
    observer = NSEvent.addLocalMonitorForEvents(matching: [
      .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel,
    ]) { e in
      if self.win != nil && e.window === self.win && !self.done {
        if let s = self.sentEvent,
          e.type == .keyDown && e.keyCode == s.keyCode && e.timestamp == s.timestamp
        {
          self.sentEvent = nil
          return nil
        }
        self.finish(
          e.type == .keyDown
            ? (e.keyCode == 53 ? "stopped" : "keyboard takeover") : "mouse takeover")
        return nil
      }
      return e
    }
  }
  func webView(
    _ view: WKWebView, decidePolicyFor a: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard !loaded, safe(a.request.url), a.request.httpMethod == "GET",
      a.targetFrame?.isMainFrame == true
    else {
      decisionHandler(.cancel)
      if loaded && a.targetFrame?.isMainFrame == true { finish("navigation blocked") }
      return
    }
    decisionHandler(.allow)
  }
  func webView(
    _ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
    initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
    decisionHandler: @escaping (WKPermissionDecision) -> Void
  ) {
    decisionHandler(.deny)
  }
  func webView(
    _ view: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    guard !loaded, response.isForMainFrame, safe(response.response.url), response.canShowMIMEType,
      let r = response.response as? HTTPURLResponse, r.statusCode == 200, r.mimeType == "text/html"
    else {
      decisionHandler(.cancel)
      if response.isForMainFrame { finish("unexpected page") }
      return
    }
    decisionHandler(.allow)
  }
  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    guard safe(view.url), !loaded else {
      finish("unexpected navigation")
      return
    }
    loaded = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { self.sample() }
  }
  func webView(
    _ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError err: Error
  ) { finish("navigation failed") }
  func webViewWebContentProcessDidTerminate(_ view: WKWebView) { finish("renderer ended") }
  func windowWillClose(_ n: Notification) { finish("closed") }
  func windowDidMiniaturize(_ n: Notification) { finish("minimized") }
  func windowDidResignKey(_ n: Notification) { if !done { finish("focus lost") } }
  func applicationDidResignActive(_ n: Notification) { if !done { finish("focus lost") } }
  func watch() {
    if done { return }
    if getppid() != parent || parent <= 1 {
      finish("parent closed")
      return
    }
    if ticks() - start > 20000 && !running {
      finish("start timeout")
      return
    }
    if running && ticks() - armed > limit * 1000 {
      finish("time limit")
      return
    }
    if lastSample > 0 && ticks() - lastSample > 1000 {
      finish("capture timeout")
      return
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.watch() }
  }
  func valid() -> Bool {
    guard !done, win.isVisible, !win.isMiniaturized, safe(web.url), web.window === win,
      web.bounds.size == NSSize(width: 900, height: 600),
      win.backingScaleFactor >= 1, win.backingScaleFactor <= 3, parent > 1, getppid() == parent
    else { return false }
    #if SWOOP_BENCH
      return win.occlusionState.contains(.visible) && win.isOnActiveSpace
    #else
      return NSApp.isActive && win.isKeyWindow && win.occlusionState.contains(.visible)
    #endif
  }
  func begin() {
    guard valid() else {
      finish("window changed")
      return
    }
    let p = web.convert(NSPoint(x: [360.0,439.0,525.0][level],y: web.isFlipped ? 347 : 253), to: nil)
    guard let h = win.contentView?.hitTest(p), h.isDescendant(of: web) || h === web else {
      finish("missing view")
      return
    }
    win.makeFirstResponder(web)
    for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
      guard
        let e = NSEvent.mouseEvent(
          with: kind, location: p, modifierFlags: [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
          context: nil, eventNumber: 1, clickCount: 1, pressure: 1.0)
      else {
        finish("cannot select level")
        return
      }
      if kind == .leftMouseDown { h.mouseDown(with: e) } else { h.mouseUp(with: e) }
    }
    running = true
    armed = ticks()
    lastSample = 0
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.75) { self.sample() }
  }
  func arrow(_ command: Int32) -> Bool {
    guard running, valid(), (1...4).contains(command) else { return false }
    let code = Int(command) - 1
    let key = String(
      UnicodeScalar(
        [
          NSLeftArrowFunctionKey, NSRightArrowFunctionKey, NSUpArrowFunctionKey,
          NSDownArrowFunctionKey,
        ][code])!)
    let events = [NSEvent.EventType.keyDown, .keyUp].compactMap { k in
      NSEvent.keyEvent(
        with: k, location: .zero, modifierFlags: [.function, .numericPad],
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: win.windowNumber,
        context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false,
        keyCode: [123, 124, 126, 125][code])
    }
    guard events.count == 2 else { return false }
    sentEvent = events[0]
    web.keyDown(with: events[0])
    web.keyUp(with: events[1])
    return true
  }
  func sample() {
    guard valid() else {
      finish("window changed")
      return
    }
    if running && ticks() - armed > limit * 1000 {
      finish("time limit")
      return
    }
    let c = WKSnapshotConfiguration()
    c.rect = NSRect(x: 290, y: 168, width: 320, height: 258)
    c.snapshotWidth = NSNumber(value: Double(320 / win.backingScaleFactor))
    let t = ticks()
    lastSample = t
    web.takeSnapshot(with: c) { im, e in
      guard self.valid(), let i = im,
        let cg = i.cgImage(forProposedRect: nil, context: nil, hints: nil)
      else {
        self.finish("no game pixels")
        return
      }
      self.process(cg, t)
    }
  }
  func process(_ image: CGImage, _ t: Double) {
    let ready = rgba.withUnsafeMutableBytes { p -> Bool in
      guard
        let ctx = CGContext(
          data: p.baseAddress, width: 320, height: 258, bitsPerComponent: 8, bytesPerRow: 320 * 4,
          space: CGColorSpaceCreateDeviceRGB(),
          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            | CGBitmapInfo.byteOrder32Big.rawValue)
      else { return false }
      ctx.draw(image, in: CGRect(x: 0, y: 0, width: 320, height: 258))
      return true
    }
    guard ready else {
      finish("pixel buffer failed")
      return
    }
    let got = ticks()
    if !running {
      triedMenu += 1
      if gridMenu(rgba, rgba.count) == 1 && got - t <= 80 {
        begin()
        return
      }
      if triedMenu >= 12 {
        finish("menu not recognized")
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.16) { self.sample() }
      return
    }
    let tick = [150.0, 100.0, 50.0][level]
    let maxAge = min(52, tick * 0.78)
    // Drop delayed pixels *before* they can update the route or confirm a
    // turn. Re-read the same visible window. The normal continuity checks
    // still apply to that new snapshot, including the three-cell gap limit.
    if got - t > maxAge - 1 {
      discarded += 1
      lateReads += 1
      droppedCapture.append(got - t)
      // A late read never authorizes a key. Even a gap just longer than
      // three nominal periods may span only three physical moves. Ask
      // for fresh pixels, with an independent wall-clock outage cap.
      // Rust must still prove a unique path of at most three steps.
      guard lateReads <= 2, valid(), first == 0 || got - last < min(460, 5 * tick) else {
        stale += 1
        finish("stale frame")
        return
      }
      if first > 0 && got - last > 3 * tick { longResamples += 1 }
      DispatchQueue.main.async { self.sample() }
      return
    }
    lateReads = 0
    let budget = lastStep == 0 ? 1 : max(1, min(3, Int((got - lastStep) / tick + 0.58)))
    if priorCapture > 0 { snapshotMs.append(got - priorCapture) }
    priorCapture = got
    let turn = gridRead(rgba, rgba.count, &stats, 7, budget)
    let decided = ticks()
    capture.append(got - t)
    logic.append(decided - got)
    #if SWOOP_BENCH
      if turn == -3 && [0,2,7,17,30].contains(consecutive) {checkpoint(decided,turn,decided-lastStep)}
    #endif
    if turn == -3 {
      unknown += 1
      consecutive += 1
      if first == 0 && decided - armed > 4800 {
        finish("no board")
        return
      }
      if first > 0 && decided - last > 460 {
        finish("board no longer visible")
        return
      }
    } else if turn < 0 && !(turn == -2 && stats[2] >= goal && stats[1] > prior) {
      finish(turn == -1 ? "board discontinuity" : "no safe move")
      return
    } else {
      if first == 0 {
        first = decided
        lastStep = decided
      }
      last = decided
      if stats[1] > prior {
        let gap = decided - lastStep
        if prior > 0 { stepMs.append(gap) }
        lastStep = decided
        prior = stats[1]
        if pending > 0 {
          if Int32(stats[5]) == expected {
            matched += 1
            confirmation.append(decided - pending)
          } else {
            missed += 1
            encode([
              "missStep": stats[1], "expected": expected, "actual": stats[5],
              "msSinceKey": decided - pending, "age": age.last ?? 0,
              "validGap": got - previousValid, "gap": gap, "lastCapture": got - t,
              "bad": consecutive,
            ])
          }
          pending = 0
        }
        if stats[2] >= goal {
          finish("target reached")
          return
        }
        if turn > 0 {
          if decided - t > maxAge {
            stale += 1
            finish("stale frame")
            return
          }
          if !arrow(turn) {
            finish("dispatch refused")
            return
          }
          keys += 1
          expected = turn
          pending = ticks()
          dispatch.append(pending - decided)
          age.append(pending - t)
        }
        #if SWOOP_BENCH
          checkpoint(decided,turn,gap)
        #endif
        if stats[1] == 1 || decided - lastUpdate >= 300 || stats[2] > UInt32(pickups) {
          lastUpdate = decided
          pickups = Int(stats[2])
          encode([
            "step": stats[1], "length": stats[3], "apples": stats[2], "keys": keys,
            "ms": Int(decided - armed),
          ])
          win.title =
            "SwoopDive · \(speed[level]) · \(stats[2]) food · \(stats[1]) moves · Esc to stop"
        }
      }
      consecutive = 0
      previousValid = got
      if decided - lastStep > 1100 {
        finish("board stalled")
        return
      }
    }
    // Do less work immediately after an observed step. Poll closer together
    // near the next possible turn and after a missed or uncertain sample.
    let phase = (decided - lastStep) / tick
    let delay: Double
    if consecutive > 0 || lastStep == 0 { delay = 0.004 }
    else if phase < 0.42 { delay = min(0.022, tick * 0.00019) }
    else if phase < 0.68 { delay = min(0.011, tick * 0.00009) }
    else { delay = level == 2 ? 0.0025 : 0.006 }
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { self.sample() }
  }
}
let args = CommandLine.arguments
if args.count == 2 && args[1] == "--check" {
  gridReset()
  var stats = [UInt32](repeating: 0, count: 7)
  let blank = [UInt8](repeating: 0, count: 320 * 258 * 4)
  guard gridMenu(blank, blank.count) == 0, gridRead(blank, blank.count, &stats, 7, 1) == -3,
    stats.allSatisfy({ $0 == 0 })
  else { exit(1) }
  encode(["ready": true, "network": false])
  exit(0)
}
guard args.count == 4, let level = Int(args[1]), (0...2).contains(level),
  let runtime = Int(args[2]), (10...900).contains(runtime),
  let target = UInt32(args[3]), (1...312).contains(target)
else { exit(64) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let probe = Session()
app.delegate = probe
app.run()
