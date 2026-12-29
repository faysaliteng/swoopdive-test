import AppKit
import Darwin

// Use the very same nonactivating pointer and click waves as the main app.
// This process can draw but has no control input. Brave gets the real events
// from BraveWindow. The stream captures only the selected Brave window.
@MainActor final class BraveGuide {
    private static weak var current:BraveGuide?
    private let helper=Process(), commands=Pipe(), receipts=Pipe()
    private var ready=false
    private var lastMove=0.0
    private var reply=Data()
    private(set) var clicks=0, moves=0
    private(set) var pointerSeen=false
    private var overlays=Set<UInt32>()
    static func pointer(_ item:[String:Any],box:CGRect)->Bool {
        let screen=CGDisplayBounds(CGMainDisplayID())
        guard let g=current,g.ready,g.helper.isRunning,
              item[kCGWindowOwnerPID as String] as? Int32==g.helper.processIdentifier,
              item[kCGWindowLayer as String] as? Int==Int(CGWindowLevelForKey(.screenSaverWindow)),
              let id=item[kCGWindowNumber as String] as? UInt32,id != 0,
              g.overlays.contains(id) || g.overlays.count<2,
              abs(box.minX-screen.minX)<=2,abs(box.maxX-screen.maxX)<=2,
              abs(box.minY-screen.minY)<=2,abs(box.maxY-screen.maxY)<=2
        else{return false}
        // runBadge always brings up two full-screen, click-through panels.
        // DivePointer shows the arrow. DiveDrawing stays blank in this mode.
        // The small sign, any third surface and all other owners still block.
        g.overlays.insert(id);g.pointerSeen=g.overlays.count==2
        return true
    }
    private func send(_ message:[String:Any]){
        guard ready,helper.isRunning,var data=try? JSONSerialization.data(withJSONObject:message) else{return}
        data.append(10)
        do{try commands.fileHandleForWriting.write(contentsOf:data)}
        catch{ready=false}
    }
    private func readEvents(){
        var buffer=[UInt8](repeating:0,count:1024)
        let fd=receipts.fileHandleForReading.fileDescriptor
        let n=Darwin.read(fd,&buffer,buffer.count)
        guard n>0 else{return}
        reply.append(contentsOf:buffer.prefix(n))
        while let i=reply.firstIndex(of:10){
            let line=reply.prefix(upTo:i)
            defer{reply.removeSubrange(...i)}
            guard let obj=(try? JSONSerialization.jsonObject(with:line)) as? [String:Any] else{continue}
            if obj["evt"] as? String=="ready",obj["pid"] as? Int32==helper.processIdentifier {ready=true}
            if obj["evt"] as? String=="click",ready {clicks+=1}
        }
        if reply.count>4096{reply.removeAll()}
    }
    func start() async throws {
        let own=URL(fileURLWithPath:CommandLine.arguments[0]).standardizedFileURL.resolvingSymlinksInPath()
        let contents=own.deletingLastPathComponent().deletingLastPathComponent()
        let tool=contents.appendingPathComponent("Resources/app/build/computer-helper/akron-computer-helper")
        guard own.lastPathComponent=="swoopdive-play",contents.lastPathComponent=="Contents",
              Self.current==nil,tool==tool.resolvingSymlinksInPath(),
              FileManager.default.isExecutableFile(atPath:tool.path) else{throw Refusal.move}
        let fd=receipts.fileHandleForReading.fileDescriptor
        let flags=fcntl(fd,F_GETFL)
        guard flags>=0,fcntl(fd,F_SETFL,flags|O_NONBLOCK)==0 else{throw Refusal.move}
        helper.executableURL=tool;helper.arguments=["--badge"]
        helper.environment=["PATH":"/usr/bin:/bin:/usr/sbin:/sbin"]
        helper.standardInput=commands;helper.standardOutput=receipts;helper.standardError=FileHandle.nullDevice
        do{try helper.run()}catch{throw Refusal.move}
        Self.current=self
        for _ in 0..<90 {
            guard helper.isRunning else{throw Refusal.move}
            readEvents()
            if ready {
                send(["cursor":true,"text":"Press Esc or move the mouse to stop"])
                return
            }
            try await pause(15)
        }
        throw Refusal.move
    }
    func stop(){
        if Self.current===self {
            readEvents()
            send(["cursor":false,"sign":false])
            try? commands.fileHandleForWriting.close()
            Self.current=nil
        }
        ready=false
    }
    var available:Bool{Self.current !== self || (ready && helper.isRunning)}
    func move(_ at:CGPoint,ms:Int=120){
        guard at.x.isFinite,at.y.isFinite,CGDisplayBounds(CGMainDisplayID()).contains(at) else{return}
        send(["move":[at.x,at.y],"ms":ms]);moves+=1
    }
    func click(_ at:CGPoint){
        readEvents()
        send(["click":[at.x,at.y]])
    }
    func pulse(){send(["pulse":true])}
    func track(_ index:Int,region:CGRect){
        guard (0..<315).contains(index) else{return}
        move(CGPoint(x:region.minX+CGFloat(20+14*(index%21))*region.width/320,
                     y:region.minY+CGFloat(22+14*(index/21))*region.height/258),ms:32)
    }
    // Point at the paddle that was actually seen, never a forecast or score.
    // These display coordinates do not affect decisions or move the OS cursor.
    func paddle(_ rgba:[UInt8],in box:CGRect){
        let now=uptime()
        guard now-lastMove>=32,rgba.count==320*180*4 else{return}
        var left=320,right=0,n=0
        for x in 0..<320 {
            let i=(168*320+x)*4
            if rgba[i]<95 && rgba[i+1]>152 && rgba[i+2]>202 && rgba[i+3]>=248 {
                n+=1;left=min(left,x);right=x
            }
        }
        guard n>=40,n<=46,right-left+1==n else{return}
        move(CGPoint(x:box.minX+CGFloat(left+right+1)*box.width/640,
                     y:box.minY+172*box.height/180),ms:24)
        lastMove=now
    }
}
