import CoreGraphics
// Visible, bounded pixel samples for a foreground game. No OCR, game
// internals, frame files or guessed display transforms are used here.
import Foundation

struct GameSample: Equatable {
  let box: CGRect
  let columns, rows: Int

  static func integer(_ value: Any?, _ range: ClosedRange<Int>) -> Int? {
    guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
      let i = Int(exactly: n.doubleValue), range.contains(i)
    else { return nil }
    return i
  }

  init?(_ request: [String: Any]) {
    guard let asks = request["ask"] as? [[String: Any]], asks.count == 1, asks[0].count == 1,
      let part = asks[0]["part"] as? [String: Any], part.count == 6,
      let x = Self.integer(part["x"], -1_000_000...1_000_000),
      let y = Self.integer(part["y"], -1_000_000...1_000_000),
      let w = Self.integer(part["w"], 10...16384),
      let h = Self.integer(part["h"], 10...16384),
      let cols = Self.integer(part["sampleW"], 10...320),
      let rows = Self.integer(part["sampleH"], 10...180),
      cols <= w, rows <= h
    else { return nil }
    self.box = CGRect(x: x, y: y, width: w, height: h)
    self.columns = cols
    self.rows = rows
  }

  func visible(in bounds: CGRect, masks: [CGRect]) -> Bool {
    bounds.contains(box) && !masks.contains { !$0.intersection(box).isEmpty }
  }

  func inside(_ p: CGPoint) -> Bool {
    p.x >= box.minX && p.x < box.maxX && p.y >= box.minY && p.y < box.maxY
  }

  // Sample at pixel centres in each axis separately. This handles Retina,
  // a secondary monitor with a negative origin, and non-square scaling.
  // Out-of-viewport samples are rejected, never clamped to a screen edge.
  func pixels(_ bytes: [UInt8], width: Int, height: Int, viewport: CGRect) -> [String: Any]? {
    guard (1...32768).contains(width), (1...32768).contains(height),
      bytes.count == width * height * 4, viewport.width > 0, viewport.height > 0,
      viewport.contains(box), !viewport.isInfinite
    else { return nil }
    let scaleX = CGFloat(width) / viewport.width
    let scaleY = CGFloat(height) / viewport.height
    func centres(_ n: Int, _ start: CGFloat, _ length: CGFloat, _ scale: CGFloat, _ limit: Int)
      -> [Int]?
    {
      var offsets = [Int]()
      offsets.reserveCapacity(n)
      for i in 0..<n {
        let v = (start + (CGFloat(i) + 0.5) * length / CGFloat(n)) * scale
        if !v.isFinite || v < 0 || v >= CGFloat(limit) { return nil }
        offsets.append(Int(v))
      }
      return offsets
    }
    guard let xs = centres(columns, box.minX - viewport.minX, box.width, scaleX, width),
      let ys = centres(rows, box.minY - viewport.minY, box.height, scaleY, height)
    else { return nil }
    var rgb = [UInt8](repeating: 0, count: columns * rows * 3)
    var k = 0
    for y in ys {
      let base = y * width
      for x in xs {
        let i = (base + x) * 4
        rgb[k] = bytes[i + 2]
        rgb[k + 1] = bytes[i + 1]
        rgb[k + 2] = bytes[i]
        k += 3
      }
    }
    return [
      "x": Int(box.minX), "y": Int(box.minY), "w": Int(box.width), "h": Int(box.height),
      "sampleW": columns, "sampleH": rows, "rgb": Data(rgb).base64EncodedString(),
    ]
  }
}

// One authorization per observed frame. A later model reply has no power to
// extend it. Window identity, geometry, masks and a monotonic clock are checked
// again by the input path after any scheduling or permission checks.
struct GameFrameLease {
  let token: String
  let pid: Int32, windowID: Int, windowBounds: CGRect
  let run: Int, frame: Int, displayed: UInt64
  let viewport: CGRect, width: Int, height: Int
  let sample: GameSample

  func valid(
    now: UInt64, msPerTick: Double, currentRun: Int, latest: Int,
    currentViewport: CGRect, currentWidth: Int, currentHeight: Int,
    masks: [CGRect]
  ) -> Bool {
    guard currentRun == run, frame > 0, latest >= frame, displayed > 0, now >= displayed,
      msPerTick.isFinite, msPerTick > 0, Double(now - displayed) * msPerTick <= 120,
      viewport == currentViewport, width == currentWidth, height == currentHeight
    else { return false }
    return sample.visible(in: viewport, masks: masks)
  }

  func permits(_ input: [String: Any], key: Bool) -> Bool {
    guard input["game"] as? Bool == true, (input["gameWindow"] as? String) == token,
      GameSample.integer(input["gameFrame"], 1...Int.max) == frame,
      GameSample.integer(input["pid"], 1...Int(Int32.max)) == Int(pid)
    else { return false }
    if key {
      guard input["do"] as? String == "keydown", let name = input["key"] as? String else {
        return false
      }
      if ["left", "right", "up", "down", "space"].contains(name) { return true }
      return name.utf8.count == 1
        && name.utf8.allSatisfy { (97...122).contains($0) || (48...57).contains($0) }
    }
    guard let action = input["do"] as? String, ["move", "click", "down", "up"].contains(action),
      let x = GameSample.integer(input["x"], -1_000_000...1_000_000),
      let y = GameSample.integer(input["y"], -1_000_000...1_000_000)
    else { return false }
    return sample.inside(CGPoint(x: x, y: y))
  }
}
