import CoreGraphics
// Standalone tests. No window enumeration, screen consent or input events.
import Foundation

@main
struct FrameTest {
  static func main() {
    if CommandLine.arguments.last == "--rows" {
      for w in [10,127,128,129,257,320] {
        for h in [10,180] {
          for variant in 0...2 {
            var rgb = [UInt8]()
            for y in 0..<h {
              for x in 0..<w {
                let m = variant == 0 ? 0 : variant == 1 ? (x == y * 5 % w ? 127 : 0) : y
                for i in 0..<3 { rgb.append(UInt8(truncatingIfNeeded: m * 23 + x * 3 + i)) }
              }
            }
            let p = GameSample.wire(rgb, columns: w, rows: h, compact: true)
            let row: [String:Any] = ["w":w,"h":h,"variant":variant,p.key:p.text]
            print(String(decoding: try! JSONSerialization.data(withJSONObject: row), as: UTF8.self))
          }
        }
      }
      return
    }
    var passed = 0
    func check(_ ok: Bool, _ label: String) {
      if !ok { fatalError("Game sample failed: \(label)") }
      passed += 1
    }
    let part: [String: Any] = ["x": -95, "y": 50, "w": 40, "h": 30, "sampleW": 20, "sampleH": 10]
    let ask: ([String: Any]) -> [String: Any] = { ["ask": [["part": $0]]] }
    let sample = GameSample(ask(part))!
    let view = CGRect(x: -100, y: 45, width: 60, height: 50)
    let hidden = CGRect(x: -56, y: 79, width: 12, height: 12)
    check(sample.visible(in: view, masks: []), "contained")
    check(!sample.visible(in: view, masks: [hidden]), "one masked point")
    check(sample.visible(in: view, masks: [hidden.offsetBy(dx: 1, dy: 0)]), "touching edge")
    check(!sample.visible(in: view.offsetBy(dx: 10, dy: 10), masks: []), "window moved")
    check(
      sample.inside(CGPoint(x: -95, y: 50)) && !sample.inside(CGPoint(x: -55, y: 50))
        && !sample.inside(CGPoint(x: -95, y: 80)), "half-open coordinates")
    for (field, v) in [("w", 0), ("sampleW", 41), ("sampleH", 181), ("x", Int.max), ("extra", 1)] {
      var broken = part
      broken[field] = v
      check(GameSample(ask(broken)) == nil, "invalid \(field)")
    }
    for v: Any in [true, "1", NSNull(), 1.5, Double.nan, Double.infinity] {
      var broken = part
      broken["y"] = v
      check(GameSample(ask(broken)) == nil, "non-integer coordinate")
    }
    check(GameSample(["ask": [["part": part], ["part": part]]]) == nil, "multiple views")
    for (sx, sy) in [(1, 1), (2, 2), (2, 3)] {
      let w = 60 * sx
      let h = 50 * sy
      var bgra = [UInt8](repeating: 0, count: w * h * 4)
      for y in 0..<h {
        for x in 0..<w {
          let i = 4 * (y * w + x)
          bgra[i] = 73
          bgra[i + 1] = UInt8(y)
          bgra[i + 2] = UInt8(x)
          bgra[i + 3] = 255
        }
      }
      check(
        sample.pixels(Array(bgra.dropLast()), width: w, height: h, viewport: view) == nil,
        "truncated row")
      check(sample.pixels(bgra, width: w, height: h, viewport: .null) == nil, "no screen")
      let row = sample.pixels(bgra, width: w, height: h, viewport: view)!
      let rgb = [UInt8](Data(base64Encoded: row["rgb"] as! String)!)
      check(rgb.count == 20 * 10 * 3, "packed RGB")
      for y in 0..<10 {
        for x in 0..<20 {
          let i = 3 * (y * 20 + x)
          let red = (6 + x * 2) * sx
          let green = (5 + y * 3) * sy + 3 * sy / 2
          check(Int(rgb[i]) == red && Int(rgb[i + 1]) == green && rgb[i + 2] == 73, "pixel centre")
        }
      }
    }
    let lease = GameFrameLease(
      token: "only", pid: 412, windowID: 901, windowBounds: view,
      run: 7, frame: 3, displayed: 500, viewport: view, width: 120, height: 100, sample: sample)
    func fresh(
      _ now: UInt64, _ run: Int = 7, _ frame: Int = 3, _ box: CGRect? = nil, _ width: Int = 120,
      _ masks: [CGRect] = []
    ) -> Bool {
      lease.valid(
        now: now, msPerTick: 0.5, currentRun: run, latest: frame, currentViewport: box ?? view,
        currentWidth: width, currentHeight: 100, masks: masks)
    }
    check(fresh(500) && fresh(740) && fresh(510, 7, 5), "valid display time")
    check(!fresh(499) && !fresh(741), "backwards and expired")
    check(!fresh(501, 8) && !fresh(501, 7, 2), "new stream or missing frame")
    check(
      !fresh(501, 7, 3, view.offsetBy(dx: 1, dy: 0)) && !fresh(501, 7, 3, nil, 121),
      "crop or resolution changed")
    check(!fresh(502, 7, 3, nil, 120, [hidden]), "mask arrived")
    let hand: [String: Any] = [
      "do": "move", "game": true, "gameFrame": 3, "gameWindow": "only", "pid": 412, "x": -94,
      "y": 50,
    ]
    check(lease.permits(hand, key: false), "same target")
    for (field, v) in [
      ("game", false as Any), ("gameFrame", 2), ("gameWindow", "other"), ("pid", 413),
      ("x", -55), ("y", 80), ("x", -93.2), ("do", "scroll"),
    ] {
      var broken = hand
      broken[field] = v
      check(!lease.permits(broken, key: false), "wrong \(field)")
    }
    for name in [
      "space", "left", "up", "right", "down", "w", "9", "return", "esc", "cmd", "tab", "shift",
      "f12", "cmd+q", "Ω", "",
    ] {
      var k = hand
      k["do"] = "keydown"
      k["key"] = name
      check(
        lease.permits(k, key: true)
          == ["space", "left", "up", "right", "down", "w", "9"].contains(name), "key scope")
    }
    print(
      "Game sample, display clock and input boundaries passed \(passed) checks on generated pixels")
  }
}
