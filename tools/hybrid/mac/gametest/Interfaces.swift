// Input/output boundaries for the standalone fixture. The real window,
// accessibility, device, capture and keyboard layout frameworks are absent.
#if !GAME_NATIVE_FIXTURE
#error("Do not include fixture interfaces in a shipping helper")
#endif
typealias Packet = [String: Any]
let testPID: pid_t = 424242
let testBox = CGRect(x: -320, y: 80, width: 320, height: 180)
let original = ScreenWindow(id: 137, pid: testPID, layer: 0, box: testBox)
final class Surface {
    let lock = NSLock()
    var width=640, height=360, pointsW=320.0, pointsH=180.0
    var originX = -320.0, originY=80.0
    var keptFrame=1, shownAt=Date(), shownTicks=mach_absolute_time()
    var bgra=[UInt8](), ended=""
}
var watch=Surface(), watchRuns=1
struct Mask { let box: CGRect }
var occluded=[Mask]()
func veiled() -> [Mask] { occluded }

final class App {
    var processIdentifier=testPID
    var isActive=true, isHidden=false, isTerminated=false
    var launchDate:Date?=Date(timeIntervalSince1970:1_000_000)
}
var foreground:App?=App(), visibleWindows=[original], focusedID=original.id
struct NSWorkspace {
    static let shared=NSWorkspace()
    var frontmostApplication:App? { foreground }
}
func frontApp() -> App? { foreground }
var onQuery:(()->Void)?
func windowsNow(clear: Bool, all: Bool) -> [ScreenWindow] {
    onQuery?()
    return visibleWindows
}
var trusted=true, secure=false, focusedOwner=testPID
var role="AXGroup", subrole="", control:NSString="canvas"
typealias AXUIElement=NSString
let kAXFocusedWindowAttribute="window", kAXFocusedUIElementAttribute="control"
let kAXRoleAttribute="role", kAXSubroleAttribute="subrole"
let kAXTextFieldRole="AXTextField", kAXTextAreaRole="AXTextArea", kAXComboBoxRole="AXComboBox"
let kAXButtonRole="AXButton", kAXMenuItemRole="AXMenuItem", kAXMenuRole="AXMenu", kAXSheetRole="AXSheet"
let kAXSecureTextFieldSubrole="AXSecureTextField"
func AXIsProcessTrusted() -> Bool { trusted }
func IsSecureEventInputEnabled() -> Bool { secure }
func AXUIElementCreateApplication(_ pid:pid_t) -> AXUIElement { "fixture" }
func AXUIElementGetTypeID() -> CFTypeID { CFStringGetTypeID() }
func AXUIElementSetMessagingTimeout(_ element:AXUIElement,_ ms:Double) {}
enum Access { case success }
func AXUIElementGetPid(_ element:AXUIElement,_ who:inout pid_t) -> Access {
    who=focusedOwner
    return .success
}
func axAttr(_ element:AXUIElement,_ attribute:String) -> CFTypeRef? {
    switch attribute {
    case kAXFocusedWindowAttribute: return "window" as NSString
    case kAXFocusedUIElementAttribute: return control
    case kAXRoleAttribute: return role as NSString
    case kAXSubroleAttribute: return subrole as NSString
    default: return nil
    }
}
func windowIdOf(_ element:AXUIElement) -> Int { focusedID }

var canceled=false, beside=false, ownApp:pid_t=0
var aimed: ScreenWindow?, targetPid:pid_t?, lastPostedPoint:CGPoint?
var blocked=false
func calledOff() -> Bool { canceled }
func nameAt(_ p: CGPoint) -> String { "" }
func holdOn(_ ms: Double) { sleepMs(ms) }

final class Reflex {
    // PRODUCTION_REFLEX
    func speed(_ fast:Bool) {}
}
let reflex=Reflex()
enum Spots {
    // PRODUCTION_SHADE
}
enum Asker {
    static let why="fixture modal"
    static func at(_ p:CGPoint) -> Int? { blocked ? 1 : nil }
    static func asks(_ pid:pid_t) -> Bool { blocked }
    static func windows(_ layer:Int) -> [Int] { [] }
    static func keyboard() -> Bool { blocked }
    private static var cut=false, cutKey=false
    static var barred=false
    // PRODUCTION_GATES
}

// These types are plain values, not handles. There is no system event source.
typealias CGKeyCode=UInt16
struct CGEventFlags:OptionSet {
    let rawValue:UInt64
    static let maskShift=CGEventFlags(rawValue:1)
}
enum CGEventType:String {
    case leftMouseDown, rightMouseDown, otherMouseDown, leftMouseUp, rightMouseUp, otherMouseUp
    case leftMouseDragged, rightMouseDragged, otherMouseDragged, mouseMoved, scrollWheel, keyDown, keyUp
}
enum CGMouseButton { case left }
enum Field { case mouseEventClickState }
let src=0
var held:CGEventFlags=[]
final class RecordedEvent {
    let type:CGEventType
    var flags:CGEventFlags=[]
    var location=CGPoint.zero
    var code:CGKeyCode?
    init?(mouseEventSource:Int, mouseType:CGEventType, mouseCursorPosition:CGPoint, mouseButton:CGMouseButton) {
        type=mouseType
        location=mouseCursorPosition
    }
    init?(keyboardEventSource:Int, virtualKey:CGKeyCode, keyDown:Bool) {
        type=keyDown ? .keyDown : .keyUp
        code=virtualKey
    }
    func keyboardSetUnicodeString(stringLength:Int,unicodeString:inout [UInt16]) {}
    func setIntegerValueField(_ key:Field,value:Int64) {}
}
struct Delivered {
    let event:RecordedEvent, pid:pid_t?, at:UInt64
}
var logbook=[Delivered]()
var onPost:((RecordedEvent)->Void)?
func record(_ e:RecordedEvent) {
    logbook.append(Delivered(event:e,pid:targetPid,at:mach_absolute_time()))
    onPost?(e)
}
var layoutMap=["a":Stroke(code:0,flags:[]),"b":Stroke(code:11,flags:.maskShift)]
func refreshLayout() {}
func asciiMap() -> [String:Stroke] { [:] }

// Background control is deliberately unavailable in this foreground-only test.
struct Kept {
    var pid=testPID, id=original.id, alive=true, lost=""
    func mayPost(_ e:RecordedEvent)->Bool { alive && lost.isEmpty }
}
var kept:Kept?
struct Arrow {
    func back() {}
    func asks(_ pid:pid_t)->Bool { true }
    func lend(_ p:CGPoint,_ pid:pid_t) { fatalError("unexpected background input") }
    func taken(_ type:CGEventType) {}
}
let arrow=Arrow()
struct Grip {
    let taken:Bool
    init(_ value:Bool) { taken=value }
    func letGo() {}
    func before() {}
    func open() {}
}
func keysOwn() { fatalError("unexpected background keys") }
func aimOwn(_ p:CGPoint,_ pid:pid_t,_ aim:inout Aim?,keep:Double)->String { "fixture blocked" }
func showsPages(_ pid:pid_t)->Bool { false }
func postOwn(_ t:CGEventType,_ p:CGPoint,_ b:CGMouseButton,clicks:Int64,to:ScreenWindow) {
    fatalError("unexpected background event")
}
