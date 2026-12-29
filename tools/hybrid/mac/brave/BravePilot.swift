import AppKit
import ScreenCaptureKit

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

@MainActor final class BravePilot {
    let level:Int,goal:UInt32,seconds:Int
    let speed=["Slug","Worm","Python"]
    var camera:BraveCamera?,window:BraveWindow?
    let start=uptime()
    var progress="starting"
    var stats=[UInt32](repeating:0,count:7)
    var arrows=0,confirmed=0,wrong=0,discarded=0,unknown=0
    var expected:Int32=0,pending=0.0
    var capture=[Double](),logic=[Double](),dispatch=[Double](),total=[Double](),visible=[Double]()
    init(_ level:Int,_ goal:UInt32,_ seconds:Int){
        self.level=level;self.goal=goal;self.seconds=seconds
    }
    func update(_ step:String) {
        progress=step
        encode(["apples":stats[2],"length":stats[3],"step":stats[1],"brave":step])
    }
    func finish(_ why:String){
        camera?.stop();window?.close()
        encode(["result":why,"site":"https://playsnake.org/","speed":speed[level],"local":true,
                "input":"macOS cursor and Arrow events to a fresh Brave private window",
                "brave":progress,"apples":stats[2],"length":stats[3],"steps":stats[1],
                "arrowPairs":arrows,"confirmedTurns":confirmed,"wrongTurns":wrong,
                "pendingTurn":pending>0,"skippedSteps":stats[6],"validatedFrames":stats[0],"captures":capture.count,
                "rejected":stats[4],"discarded":discarded,"unknown":unknown,"camera":camera?.receipt() ?? [:],
                "captureMs":metric(capture),"policyMs":metric(logic),"dispatchMs":metric(dispatch),
                "captureToKeyMs":metric(total),"nextChangeMs":metric(visible),"wallMs":uptime()-start])
        gridReset()
    }
    func run() async throws -> String {
        gridReset()
        update("permissions")
        let view=try BraveWindow()
        window=view
        update("opening")
        try await view.open(update)
        try view.checked(true)
        update("menu")
        let center=view.game
        let halfW=min(360,floor(center.width/2)-1),halfH=min(280,floor(center.height/2)-1)
        let box=CGRect(x:floor(center.midX)-halfW,y:floor(center.midY)-halfH,width:2*halfW,height:2*halfH)
        let feed=BraveCamera(box);camera=feed
        try await feed.connect(view)
        let menuStart=uptime()
        let tick=[150.0,100.0,50.0][level]
        let maxAge=min(60,tick*0.78)
        var armed=0.0,first=0.0,last=0.0,changed=0.0,reported=0.0,prior:UInt32=0
        var playBox:CGRect?,checked=0.0
        while uptime()-start<Double(seconds)*1000 {
            try view.active()
            let clock=uptime()
            if clock-checked>20{
                try view.checked(true)
                try reportPermission()
                checked=clock
            }
            if armed==0 && clock-menuStart>6000{throw Refusal.menu}
            if armed>0 && first==0 && clock-armed>4800{return "no board"}
            if first>0 && clock-last>460{throw Refusal.visibility}
            if changed>0 && clock-changed>1100{return "board stalled"}
            guard var picture=try feed.latest() else{try await pause(2);continue}
            defer{picture.clear()}
            guard clock>=picture.at,clock-picture.at<=(armed>0 ? maxAge:100),feed.current(picture.serial)
            else{discarded+=1;continue}
            try view.checked(true)
            guard feed.current(picture.serial) else{discarded+=1;continue}
            let region=picture.region
            if armed==0 {
                guard gridMenu(picture.rgba,picture.rgba.count)==1 else{continue}
                let at=CGPoint(x:region.minX+[70.0,149.0,235.0][level]*region.width/320,
                               y:region.minY+179*region.height/258)
                guard feed.current(picture.serial) else{continue}
                do {
                    try await view.click(at,in:region,playing:true,expires:picture.at+120){
                        guard feed.current(picture.serial),uptime()-picture.at<=120 else{throw Refusal.stale}
                    }
                } catch Refusal.stale {discarded+=1;continue}
                playBox=region;armed=uptime()
                update("playing")
                continue
            }
            guard let fixed=playBox,sameBox(region,fixed) else{throw Refusal.window}
            let before=uptime()
            guard before-picture.at<maxAge,feed.current(picture.serial) else{discarded+=1;continue}
            let budget=changed==0 ? 1:max(1,min(3,Int((before-changed)/tick+0.58)))
            let turn=gridRead(picture.rgba,picture.rgba.count,&stats,7,budget)
            let decided=uptime()
            if capture.count<60000 {capture.append(before-picture.at);logic.append(decided-before)}
            if turn == -3 {unknown+=1;continue}
            if turn<0 && !(turn == -2 && stats[2]>=goal && stats[1]>prior){return turn == -1 ? "board discontinuity":"no safe move"}
            if first==0 {first=decided;changed=decided}
            last=decided
            guard stats[1]>prior else{continue}
            prior=stats[1];changed=decided
            if pending>0{
                if Int32(stats[5])==expected{confirmed+=1;visible.append(decided-pending)}
                else{wrong+=1;pending=0;return "turn not confirmed"}
                pending=0
            }
            if stats[2]>=goal{return "target reached"}
            if turn>0{
                guard feed.current(picture.serial) else{throw Refusal.stale}
                try view.arrow(turn,expires:picture.at+maxAge,clear:region){feed.current(picture.serial)}
                expected=turn;arrows+=1;pending=uptime()
                dispatch.append(pending-decided);total.append(pending-picture.at)
            }
            if decided-reported>=250{update("playing");reported=decided}
        }
        return "time limit"
    }
}

@MainActor private final class BraveLauncher:NSObject,NSApplicationDelegate {
    let pilot:BravePilot
    init(_ p:BravePilot){pilot=p}
    func applicationDidFinishLaunching(_ note:Notification){
        Task { @MainActor in
            do{let result=try await pilot.run();pilot.finish(result)}
            catch let e as Refusal{pilot.finish(e.rawValue)}
            catch{pilot.finish("capture unavailable")}
            exit(0)
        }
    }
}
@main struct SwoopDiveBrave {
    @MainActor static func main() {
        let args=CommandLine.arguments
        if args.count==2 && args[1]=="--check"{
            gridReset()
            var stats=[UInt32](repeating:0,count:7)
            let blank=[UInt8](repeating:0,count:320*258*4)
            guard gridMenu(blank,blank.count)==0,gridRead(blank,blank.count,&stats,7,1) == -3,
                sameSite("https://playsnake.org/"),!sameSite("https://playsnake.org.evil/"),
                !sameSite("https://user@playsnake.org/"),!sameSite("https://playsnake.org/?q")
            else{exit(1)}
            encode(["ready":true,"network":false,"desktop":false,"brave":true])
            return
        }
        guard args.count==4,let level=Int(args[1]),(0...2).contains(level),
            let seconds=Int(args[2]),(10...900).contains(seconds),let goal=UInt32(args[3]),
            [10,30,50,100,200,250,300,312].contains(goal)
        else{exit(64)}
        let app=NSApplication.shared
        guard app.activationPolicy() == .accessory || app.setActivationPolicy(.accessory) else{exit(70)}
        let launcher=BraveLauncher(BravePilot(level,goal,seconds))
        app.delegate=launcher
        withExtendedLifetime(launcher){app.run()}
    }
}
