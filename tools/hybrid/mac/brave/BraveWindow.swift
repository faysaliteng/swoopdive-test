// SwoopDive on macOS. This adapter can open a fresh private window in
// the installed Brave and operate one fixed site. No browser extension,
// DevTools, page scripts, other tabs, system-wide keys or clipboard.
import AppKit
import ApplicationServices
import Carbon
import CoreGraphics

enum Refusal:String,Error {
    case trust="device control unavailable", capture="screen recording unavailable", browser="open Brave first"
    case open="private window unavailable", window="window changed", focus="focus lost"
    case layout="play area unavailable", menu="menu not recognized", page="unexpected page"
    case user="keyboard takeover", mouse="mouse takeover", parent="parent closed"
    case guarded="dispatch refused", stale="stale frame", visibility="board no longer visible"
}

func attr(_ e:AXUIElement,_ k:String)->CFTypeRef?{
    var t:CFTypeRef?
    guard AXUIElementCopyAttributeValue(e,k as CFString,&t) == .success else{return nil}
    return t
}
func element(_ e:AXUIElement,_ k:String)->AXUIElement?{
    guard let v=attr(e,k),CFGetTypeID(v)==AXUIElementGetTypeID() else{return nil}
    return (v as! AXUIElement)
}
func rect(_ e:AXUIElement)->CGRect?{
    var p=CGPoint.zero,s=CGSize.zero
    guard let a=attr(e,kAXPositionAttribute),let b=attr(e,kAXSizeAttribute),
        CFGetTypeID(a)==AXValueGetTypeID(),CFGetTypeID(b)==AXValueGetTypeID(),
        AXValueGetValue(a as! AXValue,.cgPoint,&p),AXValueGetValue(b as! AXValue,.cgSize,&s),
        p.x.isFinite,p.y.isFinite,s.width>0,s.height>0,s.width<16000,s.height<16000 else{return nil}
    return CGRect(origin:p,size:s)
}
func role(_ e:AXUIElement)->String{attr(e,kAXRoleAttribute) as? String ?? ""}
func sameBox(_ x:CGRect,_ y:CGRect)->Bool{
    abs(x.minX-y.minX)<=1 && abs(x.minY-y.minY)<=1 && abs(x.width-y.width)<=1 && abs(x.height-y.height)<=1
}
func sameSite(_ x:String)->Bool{
    ["https://playsnake.org","https://playsnake.org/","https://www.playsnake.org","https://www.playsnake.org/"].contains(x)
}
let braveID="com.brave.Browser"
func existingBrave()->NSRunningApplication?{
    let candidates=NSRunningApplication.runningApplications(withBundleIdentifier:braveID).filter{
        $0.executableURL?.path=="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" &&
        !$0.isTerminated && $0.isFinishedLaunching
    }
    guard candidates.count==1 else{return nil}
    return candidates.first
}
func privateItem(_ app:AXUIElement)->AXUIElement? {
    guard let bar=element(app,kAXMenuBarAttribute),let entries=attr(bar,kAXChildrenAttribute) as? [AXUIElement] else{return nil}
    for entry in entries.prefix(5){
        guard let menu=(attr(entry,kAXChildrenAttribute) as? [AXUIElement])?.first,
              let items=attr(menu,kAXChildrenAttribute) as? [AXUIElement] else{continue}
        for item in items.prefix(14) where role(item)==kAXMenuItemRole {
            let name=attr(item,kAXTitleAttribute) as? String ?? ""
            let letter=attr(item,kAXMenuItemCmdCharAttribute) as? String ?? ""
            if ["New Private Window","New Incognito Window"].contains(name),letter.uppercased()=="N",
               attr(item,kAXEnabledAttribute) as? Bool == true{return item}
        }
    }
    return nil
}
func windows(_ pid:pid_t)->[(CGWindowID,CGRect)]{
    guard let info=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else{return []}
    return info.compactMap{d in
        guard d[kCGWindowOwnerPID as String] as? Int==Int(pid),d[kCGWindowLayer as String] as? Int==0,
              let id=d[kCGWindowNumber as String] as? UInt32,id>0,
              let box=d[kCGWindowBounds as String] as? [String:NSNumber],
              let x=box["X"],let y=box["Y"],let w=box["Width"],let h=box["Height"]
        else{return nil}
        return (id,CGRect(x:x.doubleValue,y:y.doubleValue,width:w.doubleValue,height:h.doubleValue))
    }
}
func rootBox(_ window:AXUIElement,_ pid:pid_t)->(CGWindowID,CGRect)?{
    guard let box=rect(window) else{return nil}
    let list=windows(pid)
    guard let first=list.first,sameBox(first.1,box) else{return nil}
    return first
}
func screenClear(_ area:CGRect,id:CGWindowID,pid:pid_t)->Bool{
    guard !area.isEmpty,let info=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else{return false}
    for d in info{
        guard let raw=d[kCGWindowBounds as String] as? [String:NSNumber],
              let x=raw["X"],let y=raw["Y"],let w=raw["Width"],let h=raw["Height"] else{return false}
        let box=CGRect(x:x.doubleValue,y:y.doubleValue,width:w.doubleValue,height:h.doubleValue)
        if d[kCGWindowNumber as String] as? UInt32==id{
            return d[kCGWindowOwnerPID as String] as? Int==Int(pid) && box.contains(area) &&
                (d[kCGWindowAlpha as String] as? Double ?? 0)>=0.98
        }
        if (d[kCGWindowAlpha as String] as? Double ?? 1)>0.01 && area.intersects(box){return false}
    }
    return false
}

func sameOwner(_ e:AXUIElement,_ pid:pid_t)->Bool{
    var owner:pid_t=0
    return AXUIElementGetPid(e,&owner) == .success && owner==pid
}
func belongs(_ field:AXUIElement,to window:AXUIElement,pid:pid_t)->Bool{
    guard sameOwner(field,pid),let parent=element(field,kAXWindowAttribute) else{return false}
    return CFEqual(parent,window)
}
func handsClear()->Bool {
    let mods=CGEventSource.flagsState(.hidSystemState)
    let risk:CGEventFlags=[.maskCommand,.maskAlternate,.maskControl,.maskShift]
    return mods.intersection(risk).isEmpty &&
      ![CGMouseButton.left,.right,.center].contains(where:{CGEventSource.buttonState(.hidSystemState,button:$0)})
}
func siteURL(_ el:AXUIElement)->Bool {
    if let url=attr(el,kAXURLAttribute) as? URL {return sameSite(url.absoluteString)}
    if let s=attr(el,kAXURLAttribute) as? String {return sameSite(s)}
    return false
}
func reportPermission() throws {
    guard AXIsProcessTrusted(),CGPreflightPostEventAccess() else{throw Refusal.trust}
    guard CGPreflightScreenCaptureAccess() else{throw Refusal.capture}
}
func pause(_ ms:Int) async throws {
    try await Task.sleep(nanoseconds:UInt64(ms)*1_000_000)
}

@MainActor final class BraveWindow {
    let parent=getppid(),pid:pid_t,process:NSRunningApplication,app:AXUIElement
    let launched:Date
    let token=Int64.random(in:100...2_000_000_000)
    let source=CGEventSource(stateID:.privateState)
    var takeover:Refusal?
    var monitor:Any?, browser:AXUIElement?, surface:AXUIElement?
    var number:CGWindowID=0, area:CGRect = .zero, game:CGRect = .zero
    let address="https://playsnake.org/"

    init() throws {
        try reportPermission()
        guard let target=existingBrave(),let date=target.launchDate else{throw Refusal.browser}
        launched=date
        pid=target.processIdentifier
        process=target
        app=AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app,0.06)
        guard pid>1,parent>1,source != nil else{throw Refusal.guarded}
    }
    func watch() throws {
        guard monitor==nil else{throw Refusal.guarded}
        monitor=NSEvent.addGlobalMonitorForEvents(matching:[.keyDown,.flagsChanged,.leftMouseDown,.rightMouseDown,.otherMouseDown,.scrollWheel,.mouseMoved,.leftMouseDragged,.rightMouseDragged,.otherMouseDragged]){[weak self] event in
            let type=event.type,tag=event.cgEvent?.getIntegerValueField(.eventSourceUserData)
            let src=event.cgEvent?.getIntegerValueField(.eventSourceUnixProcessID)
            let delta=abs(event.deltaX)+abs(event.deltaY)
            MainActor.assumeIsolated {
                guard let self, self.takeover==nil,tag != self.token && src != Int64(getpid()) else{return}
                if type == .mouseMoved && delta<2{return}
                self.takeover = (type == .keyDown || type == .flagsChanged) ? .user : .mouse
            }
        }
        guard monitor != nil else{throw Refusal.trust}
    }
    func close(){
        if let m=monitor{NSEvent.removeMonitor(m)}
        monitor=nil;browser=nil;surface=nil
    }
    func active() throws {
        if let takeover{throw takeover}
        guard getppid()==parent,parent>1 else{throw Refusal.parent}
        guard handsClear() else{throw Refusal.user}
        guard !process.isHidden,!process.isTerminated,process.isActive,process.launchDate==launched,
            NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,!IsSecureEventInputEnabled()
        else{throw Refusal.focus}
    }
    func checked(_ gameReady:Bool=false) throws{
        try active()
        guard let browser,let front=element(app,kAXFocusedWindowAttribute),CFEqual(browser,front),sameOwner(front,pid),
              let box=rect(front),sameBox(box,area),
              attr(front,kAXMinimizedAttribute) as? Bool != true else{throw Refusal.window}
        if gameReady {
            guard let surface,let el=element(app,kAXFocusedUIElementAttribute),
                CFEqual(surface,el),role(el)==kAXWebAreaRoleName,siteURL(el),belongs(el,to:browser,pid:pid),
                let now=rect(el),sameBox(now,game)
            else{throw Refusal.page}
        }
    }
    func post(_ event:CGEvent){
        event.setIntegerValueField(.eventSourceUserData,value:token)
        event.postToPid(pid)
    }
    // A matched key-up is always sent to the same process, with no waits.
    func key(_ code:UInt16,letters:String="",mods:CGEventFlags=[], field:AXUIElement?=nil,
             text:String?=nil,authorize:()throws->Void={}) throws{
        guard let source,
              let down=CGEvent(keyboardEventSource:source,virtualKey:code,keyDown:true),
              let up=CGEvent(keyboardEventSource:source,virtualKey:code,keyDown:false) else{throw Refusal.guarded}
        for e in [down,up]{
            e.flags=mods
            if !letters.isEmpty {
                let text=Array(letters.utf16)
                e.keyboardSetUnicodeString(stringLength:text.count,unicodeString:text)
            }
        }
        try reportPermission()
        try checked()
        if let field {
            guard let browser,let focus=element(app,kAXFocusedUIElementAttribute),CFEqual(focus,field),
                belongs(focus,to:browser,pid:pid),
                text==nil || attr(focus,kAXValueAttribute) as? String==text else{throw Refusal.focus}
        }
        try authorize()
        post(down);post(up)
    }
    func click(_ at:CGPoint,in zone:CGRect,playing:Bool=false,expires:Double = .infinity,
               authorize:()throws->Void={}) async throws {
        try checked(playing)
        let patch=CGRect(x:at.x-2,y:at.y-2,width:4,height:4)
        guard zone.contains(patch),area.contains(zone),screenClear(patch,id:number,pid:pid),
              CGPreflightPostEventAccess(),let source else{throw Refusal.guarded}
        guard let move=CGEvent(mouseEventSource:source,mouseType:.mouseMoved,mouseCursorPosition:at,mouseButton:.left),
              let down=CGEvent(mouseEventSource:source,mouseType:.leftMouseDown,mouseCursorPosition:at,mouseButton:.left),
              let up=CGEvent(mouseEventSource:source,mouseType:.leftMouseUp,mouseCursorPosition:at,mouseButton:.left)
        else{throw Refusal.guarded}
        try reportPermission()
        guard CGWarpMouseCursorPosition(at) == .success else{throw Refusal.guarded}
        post(move)
        try await pause(playing ? 2:110)
        try checked(playing)
        let here=CGEvent(source:nil)?.location
        guard let here,abs(here.x-at.x)<3,abs(here.y-at.y)<3,
              screenClear(patch,id:number,pid:pid),uptime()<=expires else{throw Refusal.guarded}
        try reportPermission()
        try authorize()
        down.setIntegerValueField(.mouseEventClickState,value:1)
        up.setIntegerValueField(.mouseEventClickState,value:1)
        post(down);post(up)
    }
    func arrow(_ command:Int32,expires:Double,clear:CGRect,current:()->Bool) throws{
        guard (1...4).contains(command),game.contains(clear) else{throw Refusal.guarded}
        try checked(true)
        guard screenClear(clear,id:number,pid:pid),CGPreflightPostEventAccess(),CGPreflightScreenCaptureAccess() else{throw Refusal.window}
        guard uptime()<=expires else{throw Refusal.stale}
        try key([123,124,126,125][Int(command)-1],mods:[.maskNumericPad,.maskSecondaryFn]){
            try checked(true)
            guard current(),uptime()<=expires else{throw Refusal.stale}
        }
    }
    func open(_ stage:(String)->Void) async throws {
        guard let old=attr(app,kAXWindowsAttribute) as? [AXUIElement] else{throw Refusal.open}
        guard let item=privateItem(app) else{throw Refusal.open}
        let oldIDs=Set(windows(pid).map{$0.0})
        guard handsClear() else{throw Refusal.user}
        try watch()
        process.activate(options:[])
        for _ in 0..<90 {
            if process.isActive && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid{break}
            try await pause(20)
        }
        try active()
        try reportPermission()
        guard AXUIElementPerformAction(item,kAXPressAction as CFString) == .success else{throw Refusal.open}
        for _ in 0..<120{
            try await pause(25)
            try active()
            if let root=element(app,kAXFocusedWindowAttribute),
               !old.contains(where:{CFEqual($0,root)}),sameOwner(root,pid),
               let current=attr(app,kAXWindowsAttribute) as? [AXUIElement],
               current.filter({w in !old.contains(where:{CFEqual($0,w)})}).count==1,
               let (id,box)=rootBox(root,pid),!oldIDs.contains(id),box.width>590,box.height>430 {
                browser=root;number=id;area=box;break
            }
        }
        guard let browser else{throw Refusal.open}
        stage("private")
        AXUIElementSetMessagingTimeout(browser,0.045)
        // Keep a consistent, fully visible play area. Only resize the
        // new window. Never touch the geometry of the user's old windows.
        let screen=CGDisplayBounds(CGMainDisplayID())
        if screen.width>=930 && screen.height>=760{
            var at=CGPoint(x:floor(screen.midX-450),y:max(52,floor(screen.midY-336)))
            var size=CGSize(width:900,height:672)
            if let s=AXValueCreate(.cgSize,&size),let p=AXValueCreate(.cgPoint,&at){
                _=AXUIElementSetAttributeValue(browser,kAXSizeAttribute as CFString,s)
                _=AXUIElementSetAttributeValue(browser,kAXPositionAttribute as CFString,p)
                try await pause(200)
                guard let f=element(app,kAXFocusedWindowAttribute),CFEqual(f,browser),
                    let (id,box)=rootBox(f,pid),id==number else{throw Refusal.window}
                area=box
            }
        }
        try checked()
        try key(37,mods:.maskCommand)
        try await pause(240)
        try checked()
        guard let bar=element(app,kAXFocusedUIElementAttribute),
              belongs(bar,to:browser,pid:pid),[kAXTextFieldRole,kAXComboBoxRole].contains(role(bar)),
              (attr(bar,kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole,
              let empty=attr(bar,kAXValueAttribute) as? String,
              ["","brave://newtab/","chrome://newtab/","about:blank"].contains(empty),
              let box=rect(bar),box.width>150,box.height>12,box.height<68,
              box.minY>=area.minY,box.midY<area.minY+130
        else{throw Refusal.open}
        stage("address")
        try await click(CGPoint(x:box.midX,y:box.midY),in:box)
        try await pause(120)
        try checked()
        guard let focus=element(app,kAXFocusedUIElementAttribute),CFEqual(focus,bar),
            (attr(focus,kAXValueAttribute) as? String)==empty
        else{throw Refusal.focus}
        try key(37,mods:.maskCommand,field:bar,text:empty)
        try await pause(60)
        try checked()
        guard let target=element(app,kAXFocusedUIElementAttribute),CFEqual(target,bar) else{throw Refusal.focus}
        // Type only into the verified new, empty location bar. A changed
        // field, autocompletion or host must be confirmed before Return.
        let codes:[UInt16]=[4,17,17,35,1,41,44,44,35,37,0,16,1,45,0,40,14,47,31,15,5,44]
        guard codes.count==address.count else{throw Refusal.guarded}
        var prefix=""
        for (c,code) in zip(address,codes){
            try checked()
            guard let here=element(app,kAXFocusedUIElementAttribute),CFEqual(here,bar),
                  let now=rect(here),area.contains(now),abs(now.midY-box.midY)<6,
                  let shown=attr(here,kAXValueAttribute) as? String,
                  (prefix.isEmpty ? shown==empty : shown.hasPrefix(prefix))
            else{throw Refusal.focus}
            try key(code,letters:String(c),mods:c==":" ? .maskShift:[],field:bar,text:shown)
            prefix.append(c)
            try await pause(25)
        }
        stage("typed")
        try await pause(200)
        try checked()
        guard let typed=element(app,kAXFocusedUIElementAttribute),CFEqual(typed,bar),
            let value=attr(typed,kAXValueAttribute) as? String,value==address
        else{throw Refusal.page}
        try key(36,field:bar,text:address)
        stage("website")
        for _ in 0..<200 {
            try await pause(55)
            try checked()
            if let view=element(app,kAXFocusedUIElementAttribute),role(view)==kAXWebAreaRoleName,
               siteURL(view),belongs(view,to:browser,pid:pid),let box=rect(view),box.width>=600,box.height>=360,area.contains(box){
                surface=view;game=box
                AXUIElementSetMessagingTimeout(view,0.023)
                return
            }
        }
        throw Refusal.page
    }
}
private let kAXWebAreaRoleName="AXWebArea"
func uptime()->Double{ProcessInfo.processInfo.systemUptime*1000}
