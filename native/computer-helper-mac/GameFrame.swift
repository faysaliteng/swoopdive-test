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
  func pixels(_ bytes: [UInt8], width: Int, height: Int, viewport: CGRect, compact: Bool = false,
    inspected: ((GamePatch) -> Void)? = nil
  ) -> [String: Any]? {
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
    inspected?(GamePatch(bytes, width: width, xs: xs, ys: ys))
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
    var reply: [String: Any] = [
      "x": Int(box.minX), "y": Int(box.minY), "w": Int(box.width), "h": Int(box.height),
      "sampleW": columns, "sampleH": rows,
    ]
    let payload = Self.wire(rgb, columns: columns, rows: rows, compact: compact)
    reply[payload.key] = payload.text
    return reply
  }

  // Every packet stands alone. The high bit copies pixels from the row
  // immediately above in THIS frame. A literal packet carries its RGB bytes.
  // The other seven bits hold length minus one. Never cross a scan line.
  // Textured scenes fall back to the original RGB format without expansion.
  static func wire(_ rgb: [UInt8], columns: Int, rows: Int, compact: Bool) -> (key: String, text: String) {
    func plain() -> (String, String) { ("rgb", Data(rgb).base64EncodedString()) }
    guard compact, (10...320).contains(columns), (10...180).contains(rows),
      rgb.count == 3 * columns * rows else { return plain() }
    let stride = columns * 3, limit = rgb.count * 7 / 8
    var output = [UInt8]()
    output.reserveCapacity(min(8192, limit))
    func same(_ k: Int) -> Bool {
      k >= stride && rgb[k] == rgb[k - stride] && rgb[k + 1] == rgb[k - stride + 1]
        && rgb[k + 2] == rgb[k - stride + 2]
    }
    var start = 0
    for row in 1...rows {
      let end = row * stride
      while start < end {
        let repeatAbove = same(start)
        let maxEnd = min(end, start + 384)
        var k = start + 3
        while k < maxEnd && same(k) == repeatAbove { k += 3 }
        let count = UInt8((k - start) / 3 - 1)
        output.append(repeatAbove ? 128 | count : count)
        if !repeatAbove { output.append(contentsOf: rgb[start..<k]) }
        if output.count >= limit { return plain() }
        start = k
      }
      // Avoid scanning an entire photograph when rows rarely repeat.
      if row == 12 && output.count > end * 19 / 20 { return plain() }
    }
    return ("rgbRows", Data(output).base64EncodedString())
  }
}

// A 10 by 10 map of the approved samples, kept only until the next
// observation or release. A newer display frame can arrive between eyes
// and hand. Check the destination and its eight neighboring tiles without
// serializing another picture or retaining a second screen buffer.
struct GamePatch {
  private let xs, ys, tiles: [Int]
  private let stride, byteCount: Int

  fileprivate init(_ bytes: [UInt8], width: Int, xs: [Int], ys: [Int]) {
    self.xs = xs
    self.ys = ys
    self.stride = width
    self.byteCount = bytes.count
    var hashes = [Int]()
    hashes.reserveCapacity(100)
    for y in 0..<10 {
      for x in 0..<10 {
        hashes.append(Self.tile(bytes, width, xs, ys, x, y))
      }
    }
    self.tiles = hashes
  }

  private static func tile(
    _ bytes: [UInt8], _ width: Int, _ xs: [Int], _ ys: [Int], _ col: Int, _ row: Int
  ) -> Int {
    var tag = Hasher()
    let x0 = col * xs.count / 10, x1 = (col + 1) * xs.count / 10
    let y0 = row * ys.count / 10, y1 = (row + 1) * ys.count / 10
    for j in y0..<y1 {
      let start = ys[j] * width
      for i in x0..<x1 {
        let p = (start + xs[i]) * 4
        // Match exactly the three channels in the sample, ignoring alpha.
        let rgb = UInt32(bytes[p]) | (UInt32(bytes[p + 1]) << 8) | (UInt32(bytes[p + 2]) << 16)
        tag.combine(rgb)
      }
    }
    return tag.finalize()
  }

  func matches(_ bytes: [UInt8], at point: CGPoint, in sample: GameSample) -> Bool {
    guard byteCount == bytes.count, sample.inside(point),
      xs.count == sample.columns, ys.count == sample.rows
    else { return false }
    let area = sample.box
    let col = min(9, Int(10 * (point.x - area.minX) / area.width))
    let row = min(9, Int(10 * (point.y - area.minY) / area.height))
    for j in max(0, row - 1)...min(9, row + 1) {
      for i in max(0, col - 1)...min(9, col + 1) {
        if Self.tile(bytes, stride, xs, ys, i, j) != tiles[j * 10 + i] { return false }
      }
    }
    return true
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
