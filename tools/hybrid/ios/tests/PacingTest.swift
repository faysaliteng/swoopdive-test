import Foundation
@main
struct Tests {
    static func main() {
        var p = ScreenPacing()
        let epoch = Date(timeIntervalSince1970: 0)
        for n in 0...2 {
            let t = epoch.addingTimeInterval(0.15 * Double(n))
            precondition(p.shouldRender(t, urgent: false))
            precondition(!p.shouldRender(t.addingTimeInterval(0.02), urgent: true))
            p.rendered(duplicate: true)
        }
        precondition(!p.shouldRender(epoch.addingTimeInterval(0.5), urgent: false))
        precondition(p.shouldRender(epoch.addingTimeInterval(0.51), urgent: true))
        p.rendered(duplicate: false)
        precondition(p.shouldRender(epoch.addingTimeInterval(0.66), urgent: false))
        print("Pacing and urgent wake-up passed")
    }
}
