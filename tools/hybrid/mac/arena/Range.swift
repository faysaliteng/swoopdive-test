// SwoopDive's local, interactive motion fixture. Never reads the desktop,
// receives external key events or posts events outside this view.
import AppKit
import QuartzCore

private let field = CGRect(x: 0, y: 0, width: 320, height: 180)
private let keys: [String: UInt16] = ["left": 123, "right": 124, "up": 126, "down": 125, "space": 49]
private let modes = ["catch-x", "catch-y", "dodge-x", "dodge-y", "jump", "follow", "tap"]
private let sizes = ["smallest","middle","largest"]
private let inks: [(String,Double,Double,Double)] = [
    ("red",235,43,47), ("green",41,215,102), ("blue",46,91,245),
    ("gold",244,184,30), ("pink",233,58,162)
]
private func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e6 }
private struct Sequence32 {
    var state: UInt32
    mutating func next() -> Double {
        state = state &* 1664525 &+ 1013904223
        return Double(state) / 4294967296.0
    }
}
@MainActor private final class Passive: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}
private struct FallingObject {
    var u: Double, v: Double, drift: Double, approach: Double, change: Double
}
@MainActor private final class Board: NSView {
    override var isFlipped: Bool { true }
    let mode: String
    let level: Int
    let rank: Int?
    let incoming: Bool
    let pattern: Bool
    private var group=[FallingObject]()
    private var palette = Array(inks.indices)
    private var places = [60.0,160,260]
    var rng: Sequence32
    var pointer: Bool { mode == "follow" || mode == "tap" }
    var jumping: Bool { mode == "jump" }
    var vertical: Bool { mode.hasSuffix("-y") }
    var dodge: Bool { mode.hasPrefix("dodge") }
    var span: Double { vertical ? 180 : 320 }
    var depth: Double { vertical ? 320 : 180 }
    var extent: Double { (dodge ? 9 : 19) * (level == 2 ? 0.8 : 1) }
    func size(_ i: Int) -> Double { [6.0,10,15][i] }
    var radius: Double { pattern ? (incoming ? 6 : 9) : rank.map { size($0) } ?? (level == 2 ? 4 : 6) }
    var answer: String? { rank.map { inks[palette[$0]].0 } }
    var direction = 0
    var jumpTime = -1.0, elapsed = 0.0
    var nextTurn = 0.0, hiddenUntil = 0.0
    var x = 70.0, y = 16.0, vx = 200.0, vy = 180.0, pad = 160.0
    var cursor = CGPoint(x: 10, y: 10)
    var attempts = 0, hits = 0, hiddenActions = 0, turns = 0, jumps = 0
    var ballHidden: Bool { elapsed < hiddenUntil }
    var lift: Double {
        let age = elapsed - jumpTime
        return age >= 0 && age < 0.44 ? 50 * (1 - pow(age / 0.22 - 1, 2)) : 0
    }
    init(mode: String, level: Int, seed: UInt32, rank: Int?, incoming: Bool, pattern: Bool) {
        self.mode = mode
        self.level = level
        self.rank = rank
        self.incoming = incoming
        self.pattern = pattern
        self.rng = Sequence32(state: seed)
        super.init(frame: field)
        pad = span / 2
        if incoming {
            for phase in [0.0,1.0/3,2.0/3] { group.append(falling(phase)) }
            nextTurn = 0.6
        } else { spawn() }
        if let rank {
            for i in stride(from: palette.count-1, through: 1, by: -1) {
                let j=Int(rng.next()*Double(i+1))
                palette.swapAt(i,j)
            }
            for i in stride(from: places.count-1, through: 1, by: -1) {
                let j=Int(rng.next()*Double(i+1))
                places.swapAt(i,j)
            }
            x=places[rank]
            y=90
        }
    }
    required init?(coder: NSCoder) { nil }
    func spawn() {
        let speed = Double(level)
        if jumping {
            x = 305
            y = 145
            vx = -(220 + speed * 110 + rng.next() * 50)
            vy = 0
        } else {
            x = 18 + rng.next() * (span - 36)
            y = pointer ? (20 + rng.next() * 140) : 11
            vx = (rng.next() > 0.5 ? 1 : -1) * (105 + speed * 80 + rng.next() * 40)
            vy = pointer ? (rng.next() > 0.5 ? 1 : -1) * (92 + speed * 63)
                         : depth / (1.06 - 0.22 * speed + rng.next() * 0.11)
        }
        nextTurn = elapsed + 0.18 + rng.next() * 0.23
    }
    private func bounce(_ v: inout Double, _ speed: inout Double, _ edge: Double) {
        let edgeSpace=max(9,radius+1)
        if v < edgeSpace { v = 2*edgeSpace - v; speed = abs(speed) }
        if v > edge - edgeSpace { v = 2 * (edge - edgeSpace) - v; speed = -abs(speed) }
    }
    private func falling(_ phase: Double) -> FallingObject {
        let start = dodge ? max(15,min(span-15,pad+(rng.next()-0.5)*104)) : 18+rng.next()*(span-36)
        let travel=depth-30
        let sideways=(dodge ? 46.0 : 68.0)+Double(level)*27
        return FallingObject(u:start,v:11+phase*travel,drift:(rng.next()*2-1)*sideways,
            approach:travel/(1.59-Double(level)*0.27+rng.next()*0.10),
            change:elapsed+0.19+rng.next()*0.27)
    }
    private func advanceGroup(_ dt: Double) {
        if level==2 && elapsed>=nextTurn {
            hiddenUntil=elapsed+0.08
            nextTurn=elapsed+0.82+rng.next()*0.38
        }
        for i in group.indices {
            var a=group[i]
            a.u+=a.drift*dt
            a.v+=a.approach*dt
            bounce(&a.u,&a.drift,span)
            if level>0 && elapsed>=a.change {
                a.change=elapsed+0.18+rng.next()*0.37
                if rng.next()<0.45 { a.drift = -a.drift; turns+=1 }
            }
            if a.v>=depth-19 {
                attempts+=1
                if (abs(pad-a.u)<=extent+radius) != dodge { hits+=1 }
                a=falling(0)
            }
            group[i]=a
        }
    }
    func tick(_ dt: Double) {
        elapsed += dt
        pad = max(extent + 2, min(span - extent - 2, pad + dt * Double(direction) * (vertical ? 354 : 416)))
        if incoming { advanceGroup(dt); return }
        x += vx * dt
        y += vy * dt
        if jumping {
            if x < 61 {
                attempts += 1
                if lift > 15 { hits += 1 }
                spawn()
            }
            return
        }
        bounce(&x, &vx, span)
        if pointer { bounce(&y, &vy, depth) }
        if level > 0 && elapsed >= nextTurn {
            nextTurn = elapsed + 0.11 + rng.next() * 0.25
            if rng.next() < 0.66 { vx *= -1; turns += 1 }
            if pointer && rng.next() < 0.38 { vy *= -1; turns += 1 }
            if level == 2 && rng.next() < 0.27 { hiddenUntil = elapsed + 0.085 }
        }
        if !pointer && y >= depth - 19 {
            let contact = abs(pad - x) <= extent + radius
            if contact != dodge { hits += 1 }
            attempts += 1
            spawn()
        }
    }
    override func keyDown(with event: NSEvent) {
        if ballHidden { hiddenActions += 1 }
        switch event.keyCode {
        case 123 where !vertical, 126 where vertical: direction = -1
        case 124 where !vertical, 125 where vertical: direction = 1
        case 49 where jumping:
            if elapsed - jumpTime >= 0.44 { jumpTime = elapsed; jumps += 1 }
        default: break
        }
    }
    override func keyUp(with event: NSEvent) { direction = 0 }
    func aim(_ event: NSEvent) {
        let pos = convert(event.locationInWindow, from: nil)
        cursor = pos
        attempts += 1
        if ballHidden { hiddenActions += 1; return }
        if hypot(pos.x - x, pos.y - y) <= radius { hits += 1 }
    }
    override func mouseMoved(with event: NSEvent) { aim(event) }
    override func mouseDown(with event: NSEvent) { aim(event) }
    override func mouseUp(with event: NSEvent) {}
    private func ink(_ r: Double, _ g: Double, _ b: Double) {
        NSColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: 1).setFill()
    }
    private func dot(_ x: Double, _ y: Double, _ r: Double) {
        NSBezierPath(ovalIn: NSRect(x:x - r,y:y - r,width:2 * r,height:2 * r)).fill()
    }
    override func draw(_ dirty: NSRect) {
        ink(10, 21, 40)
        field.fill()
        ink(21, 38, 63)
        for i in stride(from: 0, to: 320, by: 20) {
            NSRect(x: i, y: 0, width: 1, height: 180).fill()
        }
        for i in stride(from: 0, to: 180, by: 20) {
            NSRect(x: 0, y: i, width: 320, height: 1).fill()
        }
        if let rank {
            // The visual task starts with three disks of shuffled colors
            // and positions. The goal is chosen by size alone. Nothing
            // in a frame message identifies the correct color.
            for i in 0..<3 where i != rank {
                let t=elapsed * (1.7 + Double(i) * 0.41)
                let (_,r,g,b)=inks[palette[i]]
                ink(r,g,b)
                dot(160+(places[i]-160)*cos(t)+32*sin(t),90+sin(t*1.7)*64,size(i))
            }
        } else if level > 0 {
            for i in 1...4 {
                let t = elapsed * (1.7 + Double(i) / 2) + 2 * Double(i)
                ink(123, 92, 178)
                dot(156 + cos(t) * 131, 90 + sin(t * 0.92) * 69, pattern ? 1 + Double(i) * 0.5 : 3.5 + Double(i))
            }
        }
        if !ballHidden {
            if let rank {
                let (_,r,g,b)=inks[palette[rank]]
                ink(r,g,b)
            } else { ink(244, 184, 30) }
            if pattern && incoming {
                // Three matching moving shapes with changing brightness.
                // Neither their appearance nor their coordinates are sent to the tracker.
                for a in group {
                    let cx = vertical ? a.v : a.u, cy = vertical ? a.u : a.v
                    let shade=218+24*cos(7*elapsed)
                    ink(shade,shade,shade)
                    dot(cx,cy,radius)
                    ink(145,145,145)
                    for i in -1...1 {
                        NSRect(x:cx+Double(i)*3-1,y:cy-4,width:2,height:8).fill()
                    }
                }
            } else if pattern {
                // Achromatic and textured. The controller gets no color hint.
                let shade=218+24*cos(7*elapsed)
                ink(shade,shade,shade)
                let cx = vertical ? y : x, cy = vertical ? x : y
                dot(cx,cy,radius)
                ink(142,142,142)
                for i in -1...1 {
                    NSRect(x:cx+Double(i)*4-1,y:cy-6,width:2,height:12).fill()
                }
            } else if incoming {
                for a in group { dot(vertical ? a.v : a.u, vertical ? a.u : a.v, radius) }
            } else { dot(vertical ? y : x, vertical ? x : y, radius) }
        }
        ink(28, 190, 242)
        if pointer && rank != nil && elapsed == 0 {
            return
        } else if pointer {
            let p = cursor
            // Leave the central target unobscured. The ring also lets the
            // evaluator verify motion from the pixels in a subsequent frame.
            let outer = NSBezierPath(ovalIn: NSRect(x:p.x - 9, y:p.y - 9, width:18, height:18))
            outer.appendOval(in: NSRect(x:p.x - 7, y:p.y - 7, width:14, height:14))
            outer.windingRule = .evenOdd
            outer.fill()
        } else if jumping {
            NSRect(x:54,y:138 - lift,width:14,height:14).fill()
        } else {
            let paddle = vertical ? NSRect(x:305, y:pad-extent, width:8, height:extent*2)
                                  : NSRect(x:pad-extent, y:165, width:extent*2, height:8)
            NSBezierPath(roundedRect:paddle, xRadius:3, yRadius:3).fill()
        }
    }
}

private func emit(_ fields: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: fields, options: [.withoutEscapingSlashes]) else { exit(70) }
    data.append(10)
    do { try FileHandle.standardOutput.write(contentsOf: data) } catch { exit(71) }
}
@MainActor private final class Session {
    let board: Board, window: Passive, label: NSTextField
    var cache: NSBitmapImageRep?
    let parent = getppid()
    var began = 0.0, drawn = 0.0, sampled = 0.0, renewed = 0.0
    var serial = 0, sampledID = 0, held: String?
    var timer: Timer?, releases = 0, drawnFrames = 0, issued = false
    var previews = 0
    var stoppedFor: String?
    init(mode: String, seed: UInt32, level: Int, screen: NSScreen, rank: Int?, incoming: Bool, pattern: Bool) {
        board = Board(mode: mode, level: level, seed: seed, rank: rank, incoming: incoming, pattern: pattern)
        let rect = screen.visibleFrame
        let box = NSRect(x:rect.minX + 16,y:rect.maxY-230,width:320,height:210)
        window = Passive(contentRect:box, styleMask:[.borderless,.nonactivatingPanel],
                         backing:.buffered,defer:false)
        window.isReleasedWhenClosed = false
        window.ignoresMouseEvents = true
        window.hidesOnDeactivate = false
        window.hasShadow = true
        window.isOpaque = true
        window.level = .floating
        window.collectionBehavior = [.transient,.ignoresCycle,.moveToActiveSpace,.fullScreenAuxiliary]
        let wrapper = NSView(frame: NSRect(x:0,y:0,width:320,height:210))
        wrapper.wantsLayer = true
        wrapper.layer?.backgroundColor = NSColor(srgbRed:0.03,green:0.08,blue:0.15,alpha:1).cgColor
        label = NSTextField(labelWithString: "SwoopDive    " + (rank.map { "Find the " + sizes[$0] + " disk" } ?? (incoming ? mode+" × 3"+(pattern ? " · motion" : "") : pattern ? "Follow by motion" : mode)))
        label.frame = NSRect(x:10,y:185,width:300,height:18)
        label.font = .monospacedSystemFont(ofSize:12,weight:.medium)
        label.textColor = .white
        wrapper.addSubview(label)
        wrapper.addSubview(board)
        window.contentView = wrapper
    }
    func visible() -> Bool {
        getppid() == parent && parent > 1 && window.isVisible && window.occlusionState.contains(.visible) &&
        !window.isKeyWindow && !window.isMainWindow && window.screen != nil
    }
    func key(_ name: String, down: Bool) -> Bool {
        guard let code = keys[name],
              let event = NSEvent.keyEvent(with:down ? .keyDown : .keyUp, location:.zero,
                    modifierFlags:[], timestamp:ProcessInfo.processInfo.systemUptime,
                    windowNumber:window.windowNumber, context:nil, characters:"", charactersIgnoringModifiers:"",
                    isARepeat:false,keyCode:code) else { return false }
        if down { board.keyDown(with:event); held=name }
        else { board.keyUp(with:event); held=nil; releases+=1 }
        return true
    }
    func release() {
        if let name=held { _=key(name,down:false) }
        board.direction=0
        held=nil
    }
    func halt() {
        release()
        timer?.invalidate()
        window.orderOut(nil)
    }
    func present(_ t: Double) {
        let dt=(t-drawn)/1000
        if dt < 0.001 { return }
        if !visible() || dt > 0.15 || t-renewed>150 {
            release()
            if !visible() || dt>0.15 || t-renewed>1500 || t-began>32000 {
                stoppedFor = visible() ? "delayed" : "obscured"
                halt()
                return
            }
        }
        var rest = dt
        while rest>0 {
            let step=min(1.0/240,rest)
            board.tick(step)
            rest-=step
        }
        drawn=t
        serial+=1
        drawnFrames+=1
        label.stringValue="SwoopDive  ·  \(board.mode)     \(board.hits)/\(board.attempts)"
        board.needsDisplay=true
        board.displayIfNeeded()
        CATransaction.flush()
    }
    func prepare() async -> Bool {
        guard began==0, getppid()==parent, parent>1 else { return false }
        if cache != nil { return visible() }
        window.orderFrontRegardless()
        board.display()
        CATransaction.flush()
        for _ in 0..<80 {
            if visible() { break }
            try? await Task.sleep(nanoseconds:5_000_000)
        }
        // Render into a known, one-point-per-pixel sRGB destination. This
        // avoids a Retina 2x allocation and a second ColorSync conversion.
        guard visible(), let backing=NSBitmapImageRep(bitmapDataPlanes:nil,
                pixelsWide:320,pixelsHigh:180,bitsPerSample:8,samplesPerPixel:4,
                hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bitmapFormat:[],
                bytesPerRow:320*4,bitsPerPixel:32),
              let rep=backing.retagging(with:.sRGB),
              rep.bytesPerRow==320*4,rep.bitsPerPixel==32,rep.bitmapFormat.isEmpty,
              rep.pixelsWide==320,rep.pixelsHigh==180,!rep.isPlanar else { return false }
        rep.size=field.size
        cache=rep
        return true
    }
    func begin() async -> Bool {
        guard began==0, (previews==0 && board.rank==nil) || previews==2, await prepare() else { return false }
        began=now()
        drawn=began
        renewed=began
        serial=1
        let t=Timer(timeInterval:1.0/60, repeats:true) { [weak self] _ in
            MainActor.assumeIsolated { self?.present(now()) }
        }
        timer=t
        RunLoop.main.add(t,forMode:.common)
        return true
    }
    func readback() -> (key: String, text: String)? {
        guard let cache else { return nil }
        board.cacheDisplay(in:field,to:cache)
        guard let rgba=cache.bitmapData else { return nil }
        var b=[UInt8](repeating:0,count:320*180*3)
        for i in 0..<(320*180) {
            b[3*i]=rgba[4*i]; b[3*i+1]=rgba[4*i+1]; b[3*i+2]=rgba[4*i+2]
        }
        return GameSample.wire(b,columns:320,rows:180,compact:true)
    }
    func snapshot(_ after: Int) async -> Bool {
        guard after==sampledID, began>0 else { return false }
        for _ in 0..<75 {
            if serial>sampledID { break }
            try? await Task.sleep(nanoseconds:1_000_000)
        }
        let start=now()
        guard visible(), serial>sampledID, start-drawn<=120, let rgb=readback(), visible() else { return false }
        sampled=drawn
        sampledID=serial
        renewed=now()
        issued=false
        // Only pixels and timestamps. All scores and the random path remain private until stop.
        emit(["ok":true,"id":sampledID,"at":drawn,"read":start,"end":renewed,rgb.key:rgb.text])
        return true
    }
    func act(_ args: [String]) -> Bool {
        guard args.count>=3, let frame=Int(args[1]), frame==sampledID, sampledID>0, !issued,
              visible(), now()-sampled<=120, held==nil else { return false }
        issued=true
        if args[0]=="keydown" && args.count==3 {
            guard !board.pointer, (board.jumping ? args[2]=="space" :
                  (board.vertical ? ["up","down"] : ["left","right"]).contains(args[2])) else { return false }
            return key(args[2],down:true)
        }
        guard board.pointer, args.count==4, let x=Int(args[2]), let y=Int(args[3]),
              (0..<320).contains(x), (0..<180).contains(y), args[0]==(board.mode=="tap" ? "click":"move")
        else { return false }
        let pos=board.convert(CGPoint(x:x,y:y),to:nil)
        func mouse(_ type: NSEvent.EventType) -> NSEvent? {
            NSEvent.mouseEvent(with:type,location:pos,modifierFlags:[],timestamp:ProcessInfo.processInfo.systemUptime,
                 windowNumber:window.windowNumber,context:nil,eventNumber:0,clickCount:type == .mouseMoved ? 0 : 1,pressure:0)
        }
        if args[0]=="move", let event=mouse(.mouseMoved) { board.mouseMoved(with:event); return true }
        if args[0]=="click", let down=mouse(.leftMouseDown), let up=mouse(.leftMouseUp) {
            board.mouseDown(with:down); board.mouseUp(with:up); return true
        }
        return false
    }
    // End the sample before exposing counters. A guard may end the run
    // without the caller getting another opportunity to request "stop".
    func finish(_ failure: String? = nil) {
        halt()
        var outcome: [String:Any]=["ok":failure == nil, "answer":board.answer ?? "",
            "attempts":board.attempts,"hits":board.hits,"turns":board.turns,
            "hiddenActions":board.hiddenActions,"releases":releases,"drawn":drawnFrames,
            "released":held==nil && board.direction==0,"jumps":board.jumps,"elapsedMs":board.elapsed*1000]
        if let failure { outcome["failure"]=failure }
        emit(outcome)
    }
    func command(_ line: String) async -> Bool {
        if line=="clock" && began==0 { emit(["ok":true,"at":now()]); return true }
        if line=="preview", began==0, previews<2, await prepare(),
            let rgb=readback(), visible() {
            previews+=1
            emit(["ok":true,"preview":previews,rgb.key:rgb.text])
            return true
        }
        if line=="start", await begin() { emit(["ok":true]); return true }
        if line=="off" || line=="keyup" { release(); emit(["ok":true]); return true }
        if line=="stop" {
            finish(stoppedFor)
            return false
        }
        let parts=line.split(separator:" ").map(String.init)
        if parts.count==2,parts[0]=="next",let prev=Int(parts[1]), await snapshot(prev) { return true }
        // Even a valid, timely lease may now describe the previous draw.
        // Do not inspect the game state to make this decision. Refuse all
        // actions on an older frame and consume its single input permit.
        if parts.count>=3, ["click","move","keydown"].contains(parts[0]), visible(),
            Int(parts[1])==sampledID, sampledID>0, !issued, held==nil,
            serial>sampledID, now()-sampled<=120 {
            issued=true
            emit(["ok":true,"superseded":sampledID,"delivered":false])
            return true
        }
        if act(parts) { emit(["ok":true,"at":now()]); return true }
        release()
        let failure: String
        if let stoppedFor { failure = stoppedFor }
        else if began == 0 { failure = "launch" }
        else if getppid() != parent || window.isKeyWindow || window.isMainWindow { failure = "inactive" }
        else if !visible() { failure = "obscured" }
        else if parts.first == "next" { failure = "capture" }
        else if sampledID > 0 && now()-sampled > 120 { failure = "expired" }
        else { failure = "malformed" }
        finish(failure)
        return false
    }
}
// Reading a queued preview before AppKit finishes launching can bring
// this helper to the front for one event loop, tripping the host's focus
// guard. Start accepting frames after launch, including a cold first read.
@MainActor private final class Launcher: NSObject, NSApplicationDelegate {
    let session: Session
    init(_ session: Session) { self.session=session }
    func applicationDidFinishLaunching(_ notification: Notification) {
        DispatchQueue.main.async { [session] in
            Task.detached {
                while let line=readLine(), line.utf8.count<=64 {
                    if !(await session.command(line)) { break }
                }
                await session.halt()
                exit(0)
            }
        }
    }
}
@main private struct SwoopDiveRange {
    @MainActor static func main() {
        let args=CommandLine.arguments
        if args.count==2 && args[1]=="--check" {
            emit(["ok":true,"desktop":false,"network":false])
            return
        }
        guard (4...5).contains(args.count), modes.contains(args[1]), let seed=UInt32(args[2]),
              let level=Int(args[3]),(0...2).contains(level), let screen=NSScreen.main else { exit(64) }
        let rank=args.count==5 ? sizes.firstIndex(of:args[4]) : nil
        let pattern=args.count==5 && ["pattern","pattern-incoming"].contains(args[4])
        let incoming=args.count==5 && ["incoming","pattern-incoming"].contains(args[4])
        if incoming {
            guard ["catch-x","catch-y","dodge-x","dodge-y"].contains(args[1]) else { exit(64) }
        } else if pattern {
            guard args[1] != "tap" else { exit(64) }
        } else if args.count==5 && (rank==nil || args[1] != "follow") { exit(64) }
        DispatchQueue.global().asyncAfter(deadline:.now()+(rank==nil ? 38 : 54)) { Darwin._exit(124) }
        let app=NSApplication.shared
        // Inside a UI-element test bundle the helper can already be an accessory.
        guard app.activationPolicy() == .accessory || app.setActivationPolicy(.accessory) else { exit(70) }
        let session=Session(mode:args[1],seed:seed,level:level,screen:screen,rank:rank,incoming:incoming,pattern:pattern)
        let launcher=Launcher(session)
        app.delegate=launcher
        withExtendedLifetime(launcher) { app.run() }
    }
}
