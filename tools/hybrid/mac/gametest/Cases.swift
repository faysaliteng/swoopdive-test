// Feed the production Player through its public eyes/hand boundary. All
// requests, foreground metadata and pixels below are generated in this process.
#if !GAME_NATIVE_FIXTURE
#error("Do not include the native game fixture in a shipping helper")
#endif
var player=Player()
let actingPID=Int(testPID)
let part=["x":-310,"y":90,"w":300,"h":160,"sampleW":300,"sampleH":160]
let mask=["x":-280,"y":120,"w":5,"h":5]
let cover=ScreenWindow(id:991,pid:testPID+1,layer:1,box:CGRect(x:-280,y:120,width:5,height:5))
var checks=[Packet](),metrics=Packet()
struct Mismatch: Error { let message:String }
func expect(_ predicate:Bool,_ message:String) throws {
    if !predicate { throw Mismatch(message:message) }
}
func guarded<T>(_ fn:()->T)->T {
    acting.lock()
    defer { acting.unlock() }
    return fn()
}
func delivered()->[Delivered] { guarded { logbook } }
func types()->[CGEventType] { delivered().map{$0.event.type} }
func msSince(_ start:UInt64)->Double { Double(mach_absolute_time()-start)*Reflex.tick }
func timed(_ n:Double)->Double { (n*1000).rounded()/1000 }
func percentiles(_ v:[Double])->[String:Double] {
    let a=v.sorted()
    func p(_ q:Double)->Double { timed(a[Int(ceil(Double(a.count)*q))-1]) }
    return ["p50":p(0.50),"p95":p(0.95),"p99":p(0.99),"max":p(1)]
}
func paint(_ frame:Int,_ age:Double=4,x:Int=20,y:Int=30) {
    // Retina-like BGRA buffer, negative display origin and an off-centre
    // crop. A bright target moves at known integer sample centres.
    var p=[UInt8](repeating:0,count:640*360*4)
    for row in (2*(10+y-2))..<(2*(10+y+3)) {
        for col in (2*(10+x-2))..<(2*(10+x+3)) {
            let i=(row*640+col)*4
            p[i]=47;p[i+1]=91;p[i+2]=249;p[i+3]=255
        }
    }
    watch.lock.lock()
    defer { watch.lock.unlock() }
    watch.bgra=p
    watch.keptFrame=frame
    watch.shownAt=Date().addingTimeInterval(-age/1000)
    watch.shownTicks=mach_absolute_time()-UInt64(age/Reflex.tick)
}
func read(_ prior:Packet?=nil,extra:Packet=[:]) throws -> Packet {
    var request:Packet=["game":true,"pid":actingPID,"ask":[["part":part]],"after":-1,"wait":0]
    if let prior=prior {
        request["gameWindow"]=prior["gameWindow"]
        request["after"]=prior["frame"]
    }
    return try player.eyes(request.merging(extra){_,v in v})
}
@discardableResult
func act(_ row:Packet,_ op:String="move",_ extra:Packet=[:]) throws -> Packet {
    var request:Packet=["game":true,"pid":actingPID,"do":op,"x":-290,"y":120,"key":"left"]
    request["gameWindow"]=row["gameWindow"]
    request["gameFrame"]=row["frame"]
    acting.lock()
    defer { acting.unlock() }
    return try player.hand(request.merging(extra){_,v in v})
}
func refuse<T>(_ fn:() throws -> T) throws {
    do { _=try fn() }
    catch let e as HelperError {
        try expect(["elsewhere","not_trusted","in_the_way","bad_request","system_asks"].contains(e.code),
                   "unexpected rejection \(e.code)")
        return
    }
    throw Mismatch(message:"accepted an invalid request")
}
func reset() {
    guarded {
        player.letGo()
        player=Player()
        watch=Surface()
        watchRuns=1
        visibleWindows=[original]
        foreground=App()
        trusted=true;secure=false;canceled=false;beside=false;blocked=false
        control="canvas";role="AXGroup";subrole="";focusedOwner=testPID
        focusedID=original.id
        occluded=[];kept=nil;onQuery=nil;onPost=nil
        logbook=[]
        paint(1)
    }
}
func trial(_ name:String,_ task:() throws -> Void) {
    reset()
    let started=mach_absolute_time()
    var row:Packet=["name":name]
    do {
        try task()
        try expect(delivered().allSatisfy{$0.pid==testPID},"event escaped original target")
        row["ok"]=true
    } catch {
        row["ok"]=false
        row["failure"]=String(describing:error)
    }
    row["events"]=types().count
    row["elapsedMs"]=timed(msSince(started))
    checks.append(row)
    guarded { onQuery=nil;onPost=nil;player.letGo() }
}
func centroid(_ row:Packet) throws -> (Int,Int) {
    guard let parts=row["saw"] as? [Packet],parts.count==1,
          let encoded=parts.first?["rgb"] as? String,let data=Data(base64Encoded:encoded),
          data.count==300*160*3 else { throw Mismatch(message:"bad packed RGB") }
    var n=0,sx=0,sy=0
    data.withUnsafeBytes { bytes in
        let p=bytes.bindMemory(to:UInt8.self)
        for i in 0..<(300*160) where p[3*i]==249 && p[3*i+1]==91 && p[3*i+2]==47 {
            n+=1;sx+=i%300;sy+=i/300
        }
    }
    try expect(n==25,"target colour, scale or footprint changed")
    return (sx/n,sy/n)
}
trial("moving BGRA targets, turns and targeted key transitions") {
    var prior:Packet?,lastX:Int?,lastDirection:String?
    var sampleTimes=[Double](),roundTrips=[Double](),turns=0
    for i in 0..<120 {
        let phase=i%40
        let x=30+min(phase,40-phase)*10,y=30+(i*7)%91
        paint(i+1,5,x:x,y:y)
        let started=mach_absolute_time(),row=try read(prior)
        sampleTimes.append(msSince(started))
        let age=Int(num(row["now"])-num(row["at"]))
        try expect(age>=4 && age<=120,"unexpected sample age \(age)")
        try expect(Int(num(row["frame"]))==i+1,"frame progression")
        let (u,v)=try centroid(row)
        try expect(x==u && y==v,"transformed pixel location")
        let tx=u-310,ty=v+90
        try act(row,"move",["x":tx,"y":ty])
        roundTrips.append(msSince(started))
        try expect(delivered().last?.event.location==CGPoint(x:tx,y:ty),"lost crop origin")
        if let old=lastX {
            let direction=u>old ? "right" : "left"
            if direction != lastDirection {
                if lastDirection != nil { turns+=1 }
                try act(row,"keydown",["key":direction])
                try act(row,"keyup",["key":direction])
                let pair=delivered().suffix(2)
                try expect(pair.map{$0.event.type}==[.keyDown,.keyUp] &&
                           pair.allSatisfy{$0.event.code==NAMED[direction]},"wrong direction events")
                lastDirection=direction
            }
        }
        lastX=u;prior=row
    }
    try expect(turns==5,"missed a reversal")
    metrics["dynamicFrames"]=sampleTimes.count
    metrics["reversals"]=turns
    metrics["eyesMs"]=percentiles(sampleTimes)
    metrics["eyesToInterceptMs"]=percentiles(roundTrips)
}
trial("a newer moving target revokes this move without an event or replay") {
    let first=try read(extra:["rowPack":1])
    paint(2,x:41)
    let reply=try act(first)
    try expect(reply["ok"] as? Bool == false && reply["delivered"] as? Bool == false &&
               text(reply["code"])=="newer_game_frame" && num(reply["superseded"])==num(first["frame"]) &&
               text(reply["gameWindow"])==text(first["gameWindow"]),"missing superseded identity")
    try expect(types().isEmpty,"skipped move delivered")
    let next=try read(first)
    let good=try act(next,"move",["x":-269])
    try expect(good["ok"] as? Bool == true && types()==[.mouseMoved],"new frame did not restore movement")
}
trial("a rejected move cannot be replayed after the old appearance returns") {
    let first=try read()
    paint(2,x:60)
    _=try act(first)
    paint(3)
    try refuse { try act(first) }
    try expect(types().isEmpty,"replayed movement")
}
trial("a distant redraw leaves the target unchanged") {
    let first=try read()
    paint(2)
    watch.bgra[(281*640+551)*4+2]=185
    let ok=try act(first)
    try expect(ok["ok"] as? Bool==true && types()==[.mouseMoved],"remote animation blocked the target")
}
trial("a change between sampled centers does not change the measured tile") {
    let first=try read()
    paint(2)
    // The sample uses the lower-right center of each two by two block.
    watch.bgra[(2*(10+27)*640+2*(10+55)+1)*4]=196
    let ok=try act(first)
    try expect(ok["ok"] as? Bool==true && types()==[.mouseMoved],"non-sampled data used")
}
trial("a neighboring sampled tile changed after capture") {
    let first=try read()
    paint(2)
    watch.bgra[((2*(10+27)+1)*640+2*(10+55)+1)*4]=196
    let skipped=try act(first)
    try expect(skipped["delivered"] as? Bool==false && types().isEmpty,"neighbor was ignored")
}
trial("a newer frame with the same pixels does not reject a tap") {
    let first=try read()
    paint(2)
    try act(first,"click")
    try expect(types()==[.mouseMoved,.leftMouseDown,.leftMouseUp],"matching tap blocked")
}
trial("changed destination blocks a tap before even the pointer moves") {
    let first=try read()
    paint(2,x:45)
    try refuse { try act(first,"click") }
    try expect(types().isEmpty,"stale click was sent")
}
trial("a redraw caused by hovering cannot authorize a tap") {
    let first=try read()
    onPost={_ in paint(2,x:49)}
    try refuse { try act(first,"click") }
    try expect(types()==[.mouseMoved],"hover change caused a button press")
}
trial("a held key makes a changed destination a hard stop") {
    let first=try read()
    try act(first,"keydown")
    paint(2,x:63)
    try refuse { try act(first) }
    try expect(types()==[.keyDown,.keyUp],"changed destination left a key down")
}
trial("focus loss takes precedence over a superseded move") {
    let first=try read()
    paint(2,x:45)
    foreground=nil
    try refuse { try act(first) }
    try expect(types().isEmpty,"focus loss let an event through")
}
trial("sample age follows displayed time") {
    paint(1,68)
    let row=try read()
    let age=num(row["now"])-num(row["at"])
    try expect(age>=67 && age<=120,"age lost")
    try act(row)
}
trial("stale frame refused before capture") {
    paint(1,130)
    try refuse { try read() }
}
trial("a delayed model answer loses input authorization") {
    let row=try read()
    sleepMs(130)
    try refuse { try act(row) }
    try expect(types().isEmpty,"late movement")
}
trial("reacquiring the same frame is refused") {
    let row=try read()
    try refuse { try read(row) }
    try refuse { try act(row) }
}
trial("explicit after cursor must not return an older sample") {
    try refuse { try read(extra:["after":1]) }
}
trial("an old turn is rejected after the next observation") {
    let first=try read()
    paint(2)
    let second=try read(first)
    try expect(text(first["gameWindow"])==text(second["gameWindow"]),"lost identity")
    try refuse { try act(first,"keydown") }
    try expect(types().isEmpty,"old key accepted")
}
trial("malformed coordinates, game tokens, keys and turns") {
    for changes:Packet in [["x":-311],["x":-10],["y":250],["x":true],["y":95.5],
                           ["pid":actingPID+1],["gameWindow":"old"],["gameFrame":true],
                           ["do":"turn"],["do":"keydown","key":"cmd"],
                           ["do":"keydown","key":"b"],["do":"keydown","key":"escape"]] {
        let row=try read()
        try refuse { try act(row,"move",changes) }
    }
    try expect(types().isEmpty,"unsafe event")
}
trial("invalid request samples and empty pixels") {
    for change:Packet in [["sampleW":321],["sampleH":181],["x":false],["x":1.1],
                          ["x":-400],["w":9],["y":200],["unknown":0]] {
        let p=(part as Packet).merging(change){_,v in v}
        try refuse { try read(extra:["ask":[["part":p]]]) }
    }
    watch.bgra=[]
    try refuse { try read() }
}
trial("explicit mask and existing veil both hide the sample") {
    try refuse { try read(extra:["mask":[mask]]) }
    occluded=[Mask(box:cover.box)]
    try refuse { try read() }
}
trial("overlap behind the target and a nonintersecting mask remain usable") {
    visibleWindows=[original,cover]
    let row=try read(extra:["mask":[["x":-319,"y":81,"w":3,"h":3]]])
    try act(row)
    try expect(types()==[.mouseMoved],"blocked healthy crop")
}
let changes:[(String,()->Void)] = [
    ("foreground absent",{ foreground=nil }),
    ("different foreground process",{ foreground?.processIdentifier+=1 }),
    ("hidden foreground",{ foreground?.isHidden=true }),
    ("process ID reused",{ foreground?.launchDate=Date(timeIntervalSince1970:2_000_000) }),
    ("different control",{ control="second canvas" }),
    ("changed window ID",{ focusedID+=1 }),
    ("text field",{ role=kAXTextFieldRole }),
    ("secure text field",{ subrole=kAXSecureTextFieldSubrole }),
    ("different control owner",{ focusedOwner+=1 }),
    ("secure input",{ secure=true }),
    ("trust withdrawn",{ trusted=false }),
    ("background mode",{ beside=true }),
    ("window became translucent",{ visibleWindows[0].alpha=0.95 }),
    ("window moved",{ visibleWindows=[ScreenWindow(id:original.id,pid:testPID,layer:0,box:testBox.offsetBy(dx:1,dy:0))] }),
    ("foreground overlap",{ visibleWindows.insert(cover,at:0) }),
    ("mask changed",{ occluded=[Mask(box:cover.box)] }),
    ("viewport moved",{ watch.originX+=1 }),
    ("viewport scale changed",{ watch.pointsH-=1 }),
    ("pixel format dimensions changed",{ watch.height-=1 }),
    ("capture run replaced",{ watchRuns+=1 }),
    ("capture stream ended",{ watch.ended="fixture end" }),
    ("watch frame counter moved backward",{ watch.keptFrame=0 }),
    ("retained window lost",{ var k=Kept();k.lost="gone";kept=k }),
]
for (name,change) in changes {
    trial("input gate: "+name) {
        let row=try read()
        change()
        try refuse { try act(row) }
        try expect(types().isEmpty,"unexpected output")
    }
}
trial("input canceled during final focus check") {
    let row=try read()
    onQuery={canceled=true}
    try refuse { try act(row) }
    try expect(types().isEmpty,"event after cancel")
}
trial("lease revoked during read") {
    onQuery={player.letGo()}
    try refuse { try read() }
}
trial("viewport moved between preflight and final dispatch") {
    let row=try read()
    onQuery={watch.originX+=1}
    try refuse { try act(row) }
    try expect(types().isEmpty,"post-validation movement")
}
trial("focus lost between hover and press") {
    let row=try read()
    onPost={_ in foreground=nil}
    try refuse { try act(row,"click") }
    try expect(types()==[.mouseMoved],"click persisted through focus loss")
}
trial("healthy click preserves order") {
    try act(read(),"click")
    try expect(types()==[.mouseMoved,.leftMouseDown,.leftMouseUp],"incomplete click")
}
trial("held button and key released to original target after focus loss") {
    let row=try read()
    try act(row,"keydown")
    try act(row,"down")
    foreground?.processIdentifier+=1
    try refuse { try act(row) }
    try expect(types()==[.keyDown,.mouseMoved,.leftMouseDown,.leftMouseUp,.keyUp],"wrong release")
}
trial("stop clears the lease and releases a held control exactly once") {
    let row=try read()
    try act(row,"keydown")
    try act(row,"off");try act(row,"off")
    try refuse { try act(row) }
    try expect(types()==[.keyDown,.keyUp],"wrong stop release count")
}
trial("a new game may not inherit a held control") {
    try act(read(),"keydown")
    paint(2)
    try refuse { try read() }
    try expect(types()==[.keyDown,.keyUp],"owner leaked")
}
func released(_ since:UInt64,_ final:CGEventType) throws -> Double {
    while msSince(since)<1700 {
        if let event=delivered().last,event.event.type==final {
            let value=Double(event.at-since)*Reflex.tick
            try expect(value>=130 && value<850,"watchdog latency \(value) ms")
            return timed(value)
        }
        sleepMs(2)
    }
    throw Mismatch(message:"no watchdog release")
}
trial("the real hold watchdog releases both key and button without more messages") {
    let row=try read()
    try act(row,"keydown")
    try act(row,"down")
    let since=delivered().last!.at
    foreground=nil
    metrics["watchdogMs"]=try released(since,.keyUp)
    try expect(types()==[.keyDown,.mouseMoved,.leftMouseDown,.leftMouseUp,.keyUp],"wrong timeout release")
    try refuse { try act(row) }
}
trial("a fresh observed frame renews the watchdog but an old timer cannot release early") {
    let row=try read()
    try act(row,"keydown")
    sleepMs(80)
    paint(2)
    _=try read(row)
    let since=mach_absolute_time()
    metrics["renewedWatchdogMs"]=try released(since,.keyUp)
    try expect(types()==[.keyDown,.keyUp],"wrong renewed release count")
}
trial("invalid after values revoke authorization and never trap") {
    let invalid:[Any]=[true,false,-2,0.5,Double.nan,Double.infinity,-Double.infinity,
                       Double.greatestFiniteMagnitude,"0","NaN",NSNull(),[1],["n":1]]
    for value in invalid {
        let row=try read()
        try refuse { try read(extra:["after":value]) }
        try refuse { try act(row) }
    }
    try expect(types().isEmpty,"invalid cursor left an active lease")
}
trial("a real wait timeout cannot return the same sample or keep a key down") {
    let row=try read()
    try act(row,"keydown")
    let started=mach_absolute_time()
    try refuse { try read(row, extra:["after":1,"wait":25]) }
    let elapsed=msSince(started)
    metrics["waitTimeoutMs"]=timed(elapsed)
    try expect(elapsed>=23 && elapsed<850,"wait deadline \(elapsed)")
    try expect(types()==[.keyDown,.keyUp],"wait kept a stale key down")
}
trial("a new frame arriving during the real wait is accepted") {
    let row=try read()
    let complete=DispatchSemaphore(value:0)
    DispatchQueue.global(qos:.userInitiated).asyncAfter(deadline:.now()+0.008) {
        paint(2,3,x:151,y:81)
        complete.signal()
    }
    defer { _=complete.wait(timeout:.now()+1) }
    let next=try read(row,extra:["wait":100])
    let centre=try centroid(next)
    try expect(centre.0==151 && centre.1==81 && num(next["frame"])==2,"wrong new sample")
    try act(next)
}
trial("replayed cursor during an active lease cannot renew the watchdog") {
    let row=try read()
    try act(row,"keydown")
    paint(2)
    try refuse { try read(row,extra:["after":2]) }
    try expect(types()==[.keyDown,.keyUp],"replayed frame retained input")
}
trial("a physically older frame never renews a held key") {
    let row=try read()
    try act(row,"keydown")
    paint(2,142)
    try refuse { try read(row) }
    try expect(types()==[.keyDown,.keyUp],"stale control survived")
}
trial("future or absent display timestamps are invalid") {
    watch.shownTicks=mach_absolute_time()+UInt64(1000/Reflex.tick)
    try refuse { try read() }
    watch.shownTicks=0
    try refuse { try read() }
}
trial("a repeated key cannot suppress focus validation") {
    let row=try read()
    try act(row,"keydown")
    control="different control"
    try refuse { try act(row,"keydown") }
    try expect(types()==[.keyDown,.keyUp],"held key survived changed focus")
}
trial("a trust check failure releases held controls without another message") {
    let row=try read()
    try act(row,"keydown")
    trusted=false
    try refuse { try act(row) }
    try expect(types()==[.keyDown,.keyUp],"held key survived trust failure")
}
trial("stalled controller after several new frames releases once") {
    var row=try read()
    try act(row,"keydown")
    for frame in 2...5 {
        sleepMs(45)
        paint(frame,8)
        row=try read(row)
        try expect(types()==[.keyDown],"watchdog expired during fresh control")
    }
    let since=mach_absolute_time()
    metrics["stalledAfterRenewalsMs"]=try released(since,.keyUp)
    try expect(types()==[.keyDown,.keyUp],"stalled key released incorrectly")
    try refuse { try act(row,"keydown") }
}
trial("a valid duplicate keydown stays idempotent") {
    let row=try read()
    try act(row,"keydown")
    try act(row,"keydown")
    try expect(types()==[.keyDown],"repeated an already held key")
    try act(row,"keyup")
    try expect(types()==[.keyDown,.keyUp],"key did not release")
}
trial("a duplicate keydown cannot use an expired sample") {
    paint(1,75)
    let row=try read()
    try act(row,"keydown")
    sleepMs(55)
    try refuse { try act(row,"keydown") }
    try expect(types()==[.keyDown,.keyUp],"expired repeat kept a key held")
}
trial("a newly blocked second key releases the existing first key") {
    let row=try read()
    try act(row,"keydown")
    blocked=true
    try refuse { try act(row,"keydown",["key":"right"]) }
    try expect(types()==[.keyDown,.keyUp],"old key remained down through a modal")
}
trial("a mask appearing mid-drag stops the very next segment") {
    let row=try read()
    try act(row,"down")
    onPost={ event in
        if event.type == .leftMouseDragged { occluded=[Mask(box:cover.box)] }
    }
    try refuse { try act(row,"move",["x":-190,"y":160,"ms":48]) }
    try expect(types()==[.mouseMoved,.leftMouseDown,.leftMouseDragged,.leftMouseUp],
               "drag survived the mask or failed to release")
}
trial("a held key cannot survive a changed window during observation") {
    let row=try read()
    try act(row,"keydown")
    paint(2)
    visibleWindows[0]=ScreenWindow(id:original.id,pid:testPID,layer:0,box:testBox.offsetBy(dx:2,dy:2))
    try refuse { try read(row) }
    try expect(types()==[.keyDown,.keyUp],"control survived changed window geometry")
}
trial("a superseded token cannot revive a previous held key") {
    let old=try read()
    paint(2)
    let current=try read()
    try act(current,"keydown")
    try refuse { try act(old,"keydown") }
    try expect(types()==[.keyDown,.keyUp],"replayed key remained down")
    try refuse { try act(current) }
}
trial("matching token and incremented frame cannot hide a replaced capture stream") {
    let row=try read()
    try act(row,"down")
    watchRuns+=1
    paint(2)
    try refuse { try read(row) }
    try expect(types()==[.mouseMoved,.leftMouseDown,.leftMouseUp],"replaced stream left a press")
}
trial("the independent watchdog runs while a new frame is awaited") {
    let row=try read()
    try act(row,"keydown")
    let start=delivered()[0].at
    sleepMs(95)
    try refuse { try read(row,extra:["wait":100]) }
    let events=delivered()
    try expect(events.map{$0.event.type}==[.keyDown,.keyUp],"timeout caused a stuck or duplicate release")
    let releasedAt=Double(events.last!.at-start)*Reflex.tick
    metrics["releaseDuringWaitMs"]=timed(releasedAt)
    try expect(releasedAt>=130 && releasedAt<850,"unexpected wait release time")
}
let failures=checks.filter{ $0["ok"] as? Bool != true }
let report:Packet=["mode":"isolated native Swift with generated pixels and in-memory event sink",
                   "systemCapture":false,"systemInput":false,"trials":checks.count,
                   "failed":failures.count,"failures":failures,"metrics":metrics,"checks":checks]
let encoded=try JSONSerialization.data(withJSONObject:report,options:[.sortedKeys])
print(String(decoding:encoded,as:UTF8.self))
