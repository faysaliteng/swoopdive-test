import AppKit
import Darwin

// The parent can return a single direction for one frame. It has no way to
// send a key name, coordinate, URL, command, or response for a future frame.
@MainActor final class BraveRain {
    let keys=BravePaddle()
    var hits=0,attempts=0,frames=0,stale=0,pressed=0,steered=0
    var staleAtRead=0,staleAtReply=0
    var times=[Double](),wire=[Double]()
    var stopped=false,ended=false
    var term:DispatchSourceSignal?
    func prepare(){
        signal(SIGPIPE,SIG_IGN)
        signal(SIGTERM,SIG_IGN)
        let hook=DispatchSource.makeSignalSource(signal:SIGTERM,queue:.main)
        hook.setEventHandler { [weak self] in
            self?.stopped=true
            self?.keys.release()
        }
        hook.resume();term=hook
    }
    func command(_ id:Int,_ view:BraveWindow) async throws -> Int{
        var bytes=[UInt8](repeating:0,count:32)
        var used=0
        let until=uptime()+600
        while !stopped && uptime()<until && used<32 {
            let got=bytes.withUnsafeMutableBytes{Darwin.read(STDIN_FILENO,$0.baseAddress!.advanced(by:used),32-used)}
            if got>0 {
                used+=got
                if bytes[used-1]==10 {
                    guard let reply=String(bytes:bytes[0..<used],encoding:.ascii),
                        let d=[-1,0,1].first(where:{reply=="\(id) \($0)\n"}) else{throw Refusal.guarded}
                    return d
                }
            }else if got==0 || !(errno==EAGAIN || errno==EINTR){throw Refusal.parent}
            try view.active()
            try await Task.sleep(nanoseconds:350_000)
        }
        throw Refusal.stale
    }
    static func packet(_ frame:Int,_ at:Double,_ rgba:[UInt8])->Data {
        var out=Data(capacity:rgba.count*4/3+96)
        out.append(contentsOf:"{\"seq\":\(frame),\"t\":\(at),\"rgba\":\"".utf8)
        out.append(contentsOf:Data(rgba).base64EncodedString().utf8)
        out.append(contentsOf:"\"}\n".utf8)
        return out
    }
    func progress(_ stage:String)->[String:Any]{
        ["rain":true,"brave":stage,"hits":hits,"attempts":attempts,"frames":frames,
         "directions":pressed,"steered":steered,"stale":stale]
    }
    func finish(_ why:String,_ stage:String,_ camera:BraveCamera?,_ cursor:[String:Any]){
        keys.release()
        term?.cancel()
        var data=progress(stage)
        data["cursor"]=cursor
        data["result"]=why;data["local"]=true;data["finalScore"]=ended
        data["camera"]=camera?.receipt() ?? [:]
        data["staleAtRead"]=staleAtRead;data["staleAtReply"]=staleAtReply
        data["staleAtDispatch"]=stale-staleAtRead-staleAtReply
        data["unanswered"]=frames-wire.count
        data["captureToKeyMs"]=metric(times); data["roundTripMs"]=metric(wire)
        encode(data)
    }
    func play(_ pilot:BravePilot,_ view:BraveWindow) async throws ->String {
        defer{keys.release()}
        let flags=fcntl(STDIN_FILENO,F_GETFL)
        guard flags>=0,fcntl(STDIN_FILENO,F_SETFL,flags|O_NONBLOCK)==0,view.offline else{throw Refusal.guarded}
        let center=view.game
        let box=CGRect(x:floor(center.midX)-320,y:floor(center.midY)-180,width:640,height:360)
        guard center.contains(box) else{throw Refusal.layout}
        let feed=BraveCamera(box,rain:true);pilot.camera=feed
        try await feed.connect(view)
        let began=uptime()
        var seen=began,reported=0.0,last=0.0,checked=0.0
        while uptime()-began<30000 && !stopped {
            try view.active()
            let before=uptime()
            if before-checked>20 {
                try view.checked(true)
                try reportPermission()
                guard screenClear(box,id:view.number,pid:view.pid) else{throw Refusal.covered}
                checked=before
            }
            if uptime()-seen>(frames>0 ? 500:4500){throw Refusal.visibility}
            guard var picture=try feed.latest() else{try await pause(1);continue}
            defer{picture.clear()}
            // AX and coverage checks can block while a newer frame arrives.
            let now=uptime()
            guard let score=picture.score,picture.at>last,now>=picture.at,now-picture.at<75,feed.current(picture.serial)
            else{keys.release();staleAtRead+=1;stale+=1;continue}
            guard score.hits>=hits,score.attempts>=attempts,score.hits-hits<=score.attempts-attempts,
                score.attempts-attempts<=1,score.attempts<=50 else{throw Refusal.guarded}
            last=picture.at;seen=now;hits=score.hits;attempts=score.attempts
            if score.finished {
                keys.release()
                guard frames>0,attempts>0,now-began>18500 else{throw Refusal.guarded}
                ended=true;return "round complete"
            }
            if now-reported>270 {pilot.update("playing");reported=now}
            if stopped {break}
            frames+=1
            let sent=uptime()
            try FileHandle.standardOutput.write(contentsOf:Self.packet(frames,picture.at,picture.rgba))
            let d=try await command(frames,view)
            let replied=uptime()
            wire.append(replied-sent)
            if stopped {break}
            if d != 0 && (replied>=picture.at+75 || !feed.current(picture.serial)) {
                keys.release();staleAtReply+=1;stale+=1;continue
            }
            do {
                let posted=try keys.set(d,view:view,clear:box,expires:picture.at+75,current:{feed.current(picture.serial)})
                if d != 0 {
                    // set fully rechecks permissions, AX and coverage even
                    // for a lease renewal. Count from before those checks.
                    checked=replied
                    steered+=1
                }
                if let posted {pressed+=1;times.append(posted-picture.at)}
                view.guide.paddle(picture.rgba,in:box)
            }catch Refusal.stale{keys.release();stale+=1}
        }
        return stopped ? "stopped":"time limit"
    }
}
