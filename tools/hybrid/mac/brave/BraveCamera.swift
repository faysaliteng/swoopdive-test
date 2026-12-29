// Fresh, local board pixels. Window geometry is verified on both sides
// of capture. Only one selected game area may be delivered to Rust.
import AppKit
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
    mutating func clear(){rgba.withUnsafeMutableBufferPointer{$0.update(repeating:0)}}
}

final class BraveCamera:NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let gate=NSLock()
    private let video=DispatchQueue(label:"SwoopDive.game.camera",qos:.userInteractive)
    private var stream:SCStream?
    private var last:BoardPicture?,failed=false,serial=0,invalid=0
    private var skipped=0
    let crop:CGRect
    init(_ zone:CGRect){crop=zone}

    @MainActor func connect(_ session:BraveWindow) async throws {
        try session.checked(true)
        try reportPermission()
        let windows=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true).windows
        try session.checked(true)
        guard let window=windows.first(where:{$0.windowID==session.number}),
              window.owningApplication?.processID==session.pid,sameBox(session.area,window.frame),
              session.game.contains(crop),screenClear(crop,id:session.number,pid:session.pid)
        else{throw Refusal.layout}
        let filter=SCContentFilter(desktopIndependentWindow:window)
        let config=SCStreamConfiguration()
        config.sourceRect=crop.offsetBy(dx:-session.area.minX,dy:-session.area.minY)
        config.width=Int(crop.width);config.height=Int(crop.height)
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
        return ["complete":serial,"unrecognized":invalid,"replaced":skipped]
    }
    func latest() throws -> BoardPicture? {
        gate.lock();defer{gate.unlock()}
        guard !failed else{throw Refusal.capture}
        let item=last;last=nil
        return item
    }
    func current(_ id:Int)->Bool{
        gate.lock();defer{gate.unlock()}
        return !failed && serial==id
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
        gate.lock();serial+=1;let ticket=serial
        if last != nil {skipped+=1;last?.clear();last=nil}
        let available = !failed
        gate.unlock()
        guard available,now-at<120,let buffer=sample.imageBuffer,
            CVPixelBufferGetWidth(buffer)==Int(crop.width),CVPixelBufferGetHeight(buffer)==Int(crop.height),
            CVPixelBufferGetPixelFormatType(buffer)==kCVPixelFormatType_32BGRA,
            CVPixelBufferLockBaseAddress(buffer,.readOnly)==kCVReturnSuccess else{return}
        defer{CVPixelBufferUnlockBaseAddress(buffer,.readOnly)}
        guard let pointer=CVPixelBufferGetBaseAddress(buffer),
            let pixels=calibrateBoard(pointer,width:Int(crop.width),height:Int(crop.height),bytesPerRow:CVPixelBufferGetBytesPerRow(buffer))
        else{gate.lock();invalid+=1;gate.unlock();return}
        let region=pixels.rect.offsetBy(dx:crop.minX,dy:crop.minY)
        guard crop.contains(region),pixels.rgba.count==320*258*4 else{return}
        gate.lock();defer{gate.unlock()}
        if !failed && serial==ticket {
            last=BoardPicture(serial:ticket,at:at,received:now,finished:uptime(),region:region,rgba:pixels.rgba)
        }
    }
}
