// Fresh, local board pixels. Window geometry is verified on both sides
// of capture. Only one selected game area may be delivered to Rust.
import AppKit
import CryptoKit
import CoreMedia
import CoreVideo
import ScreenCaptureKit

private let millisecondsPerTick:Double = {
    var time=mach_timebase_info_data_t()
    mach_timebase_info(&time)
    return Double(time.numer)/Double(time.denom)/1e6
}()

struct BoardPicture {
    let serial:Int, at:Double, received:Double, finished:Double, region:CGRect
    var rgba:[UInt8]
    var score:(hits:Int,attempts:Int,finished:Bool)?=nil
    mutating func clear(){rgba.withUnsafeMutableBufferPointer{$0.update(repeating:0)}}
}

final class BraveCamera:NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let gate=NSLock()
    private let video=DispatchQueue(label:"SwoopDive.game.camera",qos:.userInteractive)
    private var stream:SCStream?
    private var last:BoardPicture?,failed=false,serial=0,invalid=0
    private var skipped=0,complete=0
    // A redraw with identical calibrated pixels and bounds need not cancel
    // a grid press. A missing, different or in-progress image breaks this
    // chain. The deadline is always charged to the original capture.
    private var digest:SHA256.Digest?,bounds=CGRect.zero
    private var firstMatching=0,finishedGrid=0
    private var rejected=[String:Int]()
    let crop:CGRect
    let rain:Bool
    private var width:Int{rain ? 320:Int(crop.width)}
    private var height:Int{rain ? 180:Int(crop.height)}
    init(_ zone:CGRect,rain:Bool=false){crop=zone;self.rain=rain}

    @MainActor func connect(_ session:BraveWindow) async throws {
        guard session.offline==rain, !rain || (crop.width==640 && crop.height==360) else{throw Refusal.layout}
        try session.checked(true)
        try reportPermission()
        var match:SCWindow?
        for _ in 0..<12 {
            let windows=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true).windows
            try session.checked(true)
            if let w=windows.first(where:{$0.windowID==session.number}),w.owningApplication?.processID==session.pid,
               w.isOnScreen,sameBox(session.area,w.frame){match=w;break}
            try await pause(20)
        }
        guard let window=match, session.game.contains(crop) else{throw Refusal.layout}
        // The omnibox suggestion window can survive the first committed
        // navigation. Do not start capture until the crop stays fully clear.
        var stable=0
        for _ in 0..<45 {
            try session.checked(true)
            stable=screenClear(crop,id:session.number,pid:session.pid) ? stable+1:0
            if stable>=4{break}
            try await pause(25)
        }
        guard stable>=4 else{throw Refusal.covered}
        let filter=SCContentFilter(desktopIndependentWindow:window)
        let config=SCStreamConfiguration()
        config.sourceRect=crop.offsetBy(dx:-session.area.minX,dy:-session.area.minY)
        config.width=width;config.height=height
        config.pixelFormat=kCVPixelFormatType_32BGRA
        config.colorSpaceName=CGColorSpace.sRGB
        config.capturesAudio=false;config.showsCursor=false
        if #available(macOS 14.0,*){config.ignoreShadowsSingleWindow=true}
        if #available(macOS 14.2,*){config.includeChildWindows=false}
        config.queueDepth=3
        config.minimumFrameInterval=CMTime(value:1,timescale:120)
        let feed=SCStream(filter:filter,configuration:config,delegate:self)
        try feed.addStreamOutput(self,type:.screen,sampleHandlerQueue:video)
        stream=feed
        try await feed.startCapture()
    }
    func stop(){
        gate.lock();failed=true;last?.clear();last=nil;gate.unlock()
        stream?.stopCapture(completionHandler:{_ in})
        stream=nil
    }
    func receipt()->[String:Int]{
        gate.lock();defer{gate.unlock()}
        return ["complete":complete,"unrecognized":invalid,"replaced":skipped].merging(rejected){a,_ in a}
    }
    func latest() throws -> BoardPicture? {
        gate.lock();defer{gate.unlock()}
        guard !failed else{throw Refusal.capture}
        let item=last;last=nil
        return item
    }
    func current(_ id:Int)->Bool{
        gate.lock();defer{gate.unlock()}
        guard !failed,id>0,id<=serial else{return false}
        if rain{return serial==id}
        return finishedGrid==serial && id>=firstMatching
    }
    func stream(_ stream:SCStream,didStopWithError error:Error){
        gate.lock();failed=true;last?.clear();last=nil;gate.unlock()
    }
    func stream(_ stream:SCStream,didOutputSampleBuffer sample:CMSampleBuffer,of type:SCStreamOutputType){
        let now=uptime()
        guard type == .screen,sample.isValid,
           let info=(CMSampleBufferGetSampleAttachmentsArray(sample,createIfNecessary:false) as? [[SCStreamFrameInfo:Any]])?.first,
           let state=info[.status] as? Int else{return}
        if state==SCFrameStatus.idle.rawValue{return}
        guard state==SCFrameStatus.complete.rawValue else{
            gate.lock();serial+=1;last?.clear();last=nil;gate.unlock();return
        }
        guard let showing=info[.displayTime] as? UInt64,showing>0
        else{return}
        let clock=mach_absolute_time()
        guard showing<=clock else{return}
        let at=now-Double(clock-showing)*millisecondsPerTick
        gate.lock();serial+=1;complete+=1;let ticket=serial
        if last != nil {skipped+=1;last?.clear();last=nil}
        let available = !failed
        gate.unlock()
        guard available,now-at<120,let buffer=sample.imageBuffer,
            CVPixelBufferGetWidth(buffer)==width,CVPixelBufferGetHeight(buffer)==height,
            CVPixelBufferGetPixelFormatType(buffer)==kCVPixelFormatType_32BGRA,
            CVPixelBufferLockBaseAddress(buffer,.readOnly)==kCVReturnSuccess else{return}
        defer{CVPixelBufferUnlockBaseAddress(buffer,.readOnly)}
        guard let pointer=CVPixelBufferGetBaseAddress(buffer) else{return}
        if rain {
            let stride=CVPixelBufferGetBytesPerRow(buffer)
            guard let score=rainScore(pointer,bytesPerRow:stride)
            else{gate.lock();invalid+=1;gate.unlock();return}
            var data=[UInt8](repeating:0,count:320*180*4)
            let valid=data.withUnsafeMutableBytes { raw -> Bool in
                for y in 0..<180 {
                    for x in 0..<320 {
                        let c=pointer.loadUnaligned(fromByteOffset:y*stride+x*4,as:UInt32.self)
                        if c>>24<248{return false}
                        let word=(c & 0xff00ff00)|((c & 255)<<16)|((c>>16)&255)
                        raw.storeBytes(of:word,toByteOffset:(y*320+x)*4,as:UInt32.self)
                    }
                }
                return true
            }
            gate.lock();defer{gate.unlock()}
            if valid && !failed && serial==ticket {
                last=BoardPicture(serial:ticket,at:at,received:now,finished:uptime(),region:crop,rgba:data,score:score)
            }
            return
        }
        guard let pixels=calibrateBoard(pointer,width:Int(crop.width),height:Int(crop.height),bytesPerRow:CVPixelBufferGetBytesPerRow(buffer),
             rejected:{ details in
                self.gate.lock();defer{self.gate.unlock()}
                for (key,n) in details {
                    if key.hasSuffix("Min"){self.rejected[key]=min(n,self.rejected[key] ?? n)}
                    else if ["missingBorder","horizontal","vertical","menuVeto","uncertain"].contains(key){self.rejected[key,default:0]+=n}
                    else{self.rejected[key]=max(n,self.rejected[key] ?? 0)}
                }
             })
        else{gate.lock();invalid+=1;gate.unlock();return}
        let region=pixels.rect.offsetBy(dx:crop.minX,dy:crop.minY)
        guard crop.contains(region),pixels.rgba.count==320*258*4 else{return}
        var hash=SHA256()
        pixels.rgba.withUnsafeBytes{hash.update(bufferPointer:$0)}
        let fingerprint=hash.finalize()
        gate.lock();defer{gate.unlock()}
        if !failed && serial==ticket {
            if ticket != finishedGrid+1 || bounds != region || digest != fingerprint {
                firstMatching=ticket
            }
            digest=fingerprint;bounds=region;finishedGrid=ticket
            last=BoardPicture(serial:ticket,at:at,received:now,finished:uptime(),region:region,rgba:pixels.rgba)
        }
    }
}
