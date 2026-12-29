// Own-process visual benchmark. No input posting, screen enumeration, user files or recording.
import AppKit
import CoreGraphics
import Foundation
import QuartzCore
import ScreenCaptureKit

private let width = 320, height = 180, count = 270
private let size = CGRect(x: 0, y: 0, width: width, height: height)
private let hz = 60
private let pixels = width * height * 4
private let clock = { DispatchTime.now().uptimeNanoseconds }
private let magic: UInt32 = 0x47574E31
private enum Fault: Error { case invalid, active }

private struct Seed {
    var state: UInt64
    mutating func sample() -> Double {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return Double(state >> 11) / 9007199254740992.0
    }
}

private struct Point: Codable {
    let x, y, vx: Double
    let hidden, duplicate, skip: Bool
}

// The scorer receives this table after the panel has closed. The tracker sees pixels only.
private func trajectory(_ seed: UInt64) -> [Point] {
    var rng = Seed(state: seed)
    var x = 64.0, y = 90.0, vx = 0.0, vy = 0.0, turn = 12
    var path: [Point] = []
    let phase = rng.sample()*6
    for i in 0..<count {
        if i >= 12 {
            if i == turn {
                vx = (vx > 0 ? -1 : 1) * (185 + 180*rng.sample())
                turn = i + 25 + Int(25*rng.sample())
            }
            vx += (rng.sample() - 0.5) * 11
            x += vx / Double(hz)
            if x < 12 { x = 24-x; vx = abs(vx) }
            if x > 308 { x = 616-x; vx = -abs(vx) }
            vy += (145*sin(phase + Double(i)*0.073)-vy)*0.14 + (rng.sample() - 0.5)*18
            y += vy / Double(hz)
            if y < 36 { y = 72-y; vy = abs(vy) }
            if y > 144 { y = 288-y; vy = -abs(vy) }
        }
        path.append(Point(x:x, y:y, vx:vx, hidden:(74...80).contains(i) || (181...185).contains(i),
                          duplicate:i >= 248, skip:(145...147).contains(i)))
    }
    return path
}

@MainActor private final class PassivePanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

@MainActor private final class Scene: NSView {
    var tick = 0
    var point: Point!
    override var isOpaque: Bool { true }
    override var isFlipped: Bool { true }
    private func ink(_ r: Double, _ g: Double, _ b: Double) {
        NSColor(srgbRed:r/255, green:g/255, blue:b/255, alpha:1).setFill()
    }
    private func disc(_ x: Double, _ y: Double, _ r: Double) {
        NSBezierPath(ovalIn:CGRect(x:x-r, y:y-r, width:2*r, height:2*r)).fill()
    }
    override func draw(_ dirtyRect: NSRect) {
        guard let p = point else { return }
        ink(20,29,44)
        bounds.fill()
        ink(30,43,61)
        for x in stride(from:0, to:width, by:32) {
            CGRect(x:x,y:18,width:1,height:144).fill()
        }
        for y in stride(from:18, to:height, by:24) {
            CGRect(x:0,y:y,width:width,height:1).fill()
        }
        let t = Double(tick)
        ink(243,151,78)
        disc(160+133*cos(t/20), 90+38*sin(t/15), 9)
        ink(100,145,250)
        disc(160+125*sin(t/21), 90+54*sin(t/19), 8)
        ink(50,224,169)
        disc(160+120*sin(t/16), 158, 3.5)
        disc(p.x,p.y,8)
        if p.duplicate { disc(p.x+(p.x < 160 ? 25 : -25), p.y, 8) }
        if p.hidden {
            ink(43,54,76)
            CGRect(x:0,y:24,width:width,height:132).fill()
        }
        ink(75,128,150)
        CGRect(x:0,y:177,width:Double(width)*(t+1)/Double(count),height:3).fill()
        // A small fixed GLINT mark is independent of installed fonts.
        ink(182,202,229)
        for (column, glyph) in [[7,4,5,5,7],[4,4,4,4,7],[7,2,2,2,7],
                                [5,7,7,7,5],[7,2,2,2,2]].enumerated() {
            for (row,bits) in glyph.enumerated() {
                for bit in 0..<3 where (bits >> bit) & 1 == 1 {
                    CGRect(x:282+column*8-bit*2,y:4+row*2,width:2,height:2).fill()
                }
            }
        }
        // A frame sequence marker is decoded and removed before any pixel enters the tracker.
        let word = 0xa000 | tick
        for bit in 0..<16 {
            if (word >> bit) & 1 == 1 { ink(200,218,237) } else { ink(43,54,76) }
            CGRect(x:bit*4,y:0,width:4,height:5).fill()
        }
    }
}

private struct Drawn: Codable {
    let tick: Int
    let start, drawn: UInt64
}
private struct Report: Codable {
    let seed: UInt64
    let mode, reason: String
    let hz: Int
    let points: [Point]
    let drawn: [Drawn]
    let preflight: Bool
    let stale, badMarker: Int
    let emitted: Int
    let ended: UInt64
    let becameKey, becameActive: Bool
}

@available(macOS 14.4, *)
@MainActor private final class OwnCapture {
    private let filter: SCContentFilter
    private let config: SCStreamConfiguration
    private let panel: PassivePanel
    private let id: CGWindowID
    private let window: SCWindow
    init?(_ panel: PassivePanel) async throws {
        guard CGPreflightScreenCaptureAccess(), panel.isVisible, panel.windowNumber > 0 else { return nil }
        let id = CGWindowID(panel.windowNumber)
        let content = try await SCShareableContent.currentProcess
        let matches = content.windows.filter {
            $0.windowID == id && $0.owningApplication?.processID == getpid()
        }
        guard matches.count == 1, let window = matches.first else { return nil }
        self.id = id
        self.window = window
        self.panel = panel
        filter = SCContentFilter(desktopIndependentWindow:window)
        filter.includeMenuBar = false
        let c = SCStreamConfiguration()
        c.width = width
        c.height = height
        c.showsCursor = false
        c.capturesAudio = false
        c.includeChildWindows = false
        c.ignoreShadowsSingleWindow = true
        c.scalesToFit = true
        if #available(macOS 15.0, *) {
            c.captureMicrophone = false
            c.showMouseClicks = false
        }
        config = c
    }
    func image() async throws -> CGImage {
        guard panel.isVisible, panel.windowNumber == Int(id), window.windowID == id,
              window.owningApplication?.processID == getpid(), CGPreflightScreenCaptureAccess() else {
            throw Fault.invalid
        }
        return try await SCScreenshotManager.captureImage(contentFilter:filter, configuration:config)
    }
}

private func pack(_ image: CGImage) throws -> (Int, Data) {
    var bytes = Data(count:pixels)
    try bytes.withUnsafeMutableBytes { raw in
        let options = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        guard let space = CGColorSpace(name:CGColorSpace.sRGB),
              let ctx = CGContext(data:raw.baseAddress, width:width, height:height,
                                  bitsPerComponent:8, bytesPerRow:4*width, space:space,
                                  bitmapInfo:options) else { throw Fault.invalid }
        ctx.interpolationQuality = .low
        ctx.draw(image, in:size)
    }
    var marker = 0
    for bit in 0..<16 {
        let j = 4*(2*width+bit*4+2)
        if bytes[j] > 128 { marker |= 1 << bit }
    }
    // A solid strip carries no information about the test or sequence number.
    bytes.resetBytes(in:0..<(8*width*4))
    return (marker & 0xf000 == 0xa000 ? marker & 0xfff : -1, bytes)
}

@MainActor private func trial(seed: UInt64) async throws {
    guard let screen = NSScreen.main else { throw Fault.invalid }
    let path = trajectory(seed)
    let view = Scene(frame:size)
    view.point = path[0]
    let rect = screen.visibleFrame
    let box = CGRect(x:rect.maxX-size.width-12,y:rect.minY+12,width:size.width,height:size.height)
    let panel = PassivePanel(contentRect:box, styleMask:[.borderless,.nonactivatingPanel],
                             backing:.buffered, defer:false)
    panel.isReleasedWhenClosed = false
    panel.ignoresMouseEvents = true
    panel.hidesOnDeactivate = false
    panel.hasShadow = false
    panel.isOpaque = true
    panel.collectionBehavior = [.transient,.ignoresCycle]
    panel.contentView = view
    panel.orderFrontRegardless()
    defer { panel.orderOut(nil); panel.close() }
    view.display()
    CATransaction.flush()
    guard panel.isVisible else { throw Fault.invalid }
    guard !panel.isKeyWindow, !panel.isMainWindow, !NSApp.isActive else { throw Fault.active }
    guard let backing = view.bitmapImageRepForCachingDisplay(in:view.bounds) else { throw Fault.invalid }
    let preflight = CGPreflightScreenCaptureAccess()
    var read: @MainActor () async throws -> CGImage = {
        view.cacheDisplay(in:view.bounds,to:backing)
        guard let image = backing.cgImage else { throw Fault.invalid }
        return image
    }
    var mode = "appkit-view-cache"
    var reason = preflight ? "own-window-filter-unavailable" : "no-preexisting-capture-grant"
    if #available(macOS 14.4, *), preflight {
        if let source = try? await OwnCapture(panel),
           let image = try? await source.image(),
           let preview = try? pack(image), preview.0 == 0 {
            read = { try await source.image() }
            mode = "sck-own-window"
            reason = "verified-process-and-window"
        }
    }
    let probe = try await read()
    guard try pack(probe).0 == 0 else { throw Fault.invalid }
    var shown: [Int:Drawn] = [:]
    var prior = -1, published = -1, bad = 0, stale = 0, emitted = 0
    let begin = clock()
    while true {
        let now = clock()
        let tick = Int((now-begin)*UInt64(hz)/1_000_000_000)
        if tick >= count { break }
        if tick <= prior {
            let due = begin + (UInt64(prior+1)*1_000_000_000+UInt64(hz-1))/UInt64(hz)
            if due > now { try await Task.sleep(nanoseconds:due-now) }
            continue
        }
        prior = tick
        if path[tick].skip { continue }
        guard panel.isVisible else { throw Fault.invalid }
        guard !panel.isKeyWindow, !panel.isMainWindow, !NSApp.isActive else { throw Fault.active }
        let start = clock()
        view.tick = tick
        view.point = path[tick]
        view.display()
        CATransaction.flush()
        let drawn = clock()
        shown[tick] = Drawn(tick:tick,start:start,drawn:drawn)
        let request = clock()
        let image = try await read()
        var (index, bytes) = try pack(image)
        let received = clock()
        guard let source = shown[index] else { bad += 1; continue }
        if index <= published { stale += 1; continue }
        published = index
        var header: [UInt64] = [UInt64(magic) | (UInt64(index) << 32),source.start,source.drawn,request,received]
        let reply = header.withUnsafeMutableBytes { Data($0) }
        try FileHandle.standardOutput.write(contentsOf:reply)
        try FileHandle.standardOutput.write(contentsOf:bytes)
        bytes.resetBytes(in:0..<pixels)
        emitted += 1
    }
    let info = Report(seed:seed, mode:mode, reason:reason, hz:hz, points:path,
                      drawn:shown.values.sorted{$0.tick < $1.tick}, preflight:preflight, stale:stale,
                      badMarker:bad, emitted:emitted, ended:clock(), becameKey:panel.isKeyWindow,
                      becameActive:NSApp.isActive)
    panel.orderOut(nil)
    guard emitted > 0 else { throw Fault.invalid }
    try FileHandle(fileDescriptor:3,closeOnDealloc:false).write(contentsOf:JSONEncoder().encode(info))
}

@main private struct WindowMotion {
    @MainActor static func main() {
        guard CommandLine.arguments.count == 2, let seed = UInt32(CommandLine.arguments[1]) else { exit(2) }
        DispatchQueue.global().asyncAfter(deadline:.now()+14) { Darwin._exit(124) }
        // The parent estimates the clock offset from the fastest measured round trip.
        // This happens before the window is displayed and conveys no scene information.
        let calibration = FileHandle(fileDescriptor:4,closeOnDealloc:false)
        do {
            for _ in 0..<24 {
                guard try FileHandle.standardInput.read(upToCount:1) == Data([0x71]) else { exit(2) }
                var now = clock().littleEndian
                try calibration.write(contentsOf:withUnsafeBytes(of:&now){ Data($0) })
            }
        } catch { exit(2) }
        let app = NSApplication.shared
        guard app.setActivationPolicy(.accessory) else { exit(3) }
        Task { @MainActor in
            do {
                try await trial(seed:UInt64(seed))
                exit(0)
            } catch Fault.active {
                exit(4)
            } catch {
                exit(1)
            }
        }
        // NSApplication.run sends activation events even for some accessory executables.
        // The main run loop is enough for the passive panel and asynchronous readback.
        RunLoop.main.run()
    }
}
