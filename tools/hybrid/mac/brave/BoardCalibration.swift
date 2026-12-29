import Accelerate
import CoreGraphics

// A tightly selected, top-down BGRA crop only. No acquisition or input.
// The caller owns bytesPerRow * height readable bytes throughout the call.
// rect maps the existing 320 x 258 pilot image back into the crop's pixels.
// This only normalizes pixels. Always run the existing menu / game checks.
func calibrateBoard(
  _ bgra: UnsafeRawPointer, width: Int, height: Int, bytesPerRow: Int,
  rejected: (([String:Int])->Void)?=nil
) -> (rgba: [UInt8], rect: CGRect)? {
  guard (230...720).contains(width), (185...560).contains(height),
        (width * 4...65536).contains(bytesPerRow) else { return nil }
  let crop = BoardCrop(p: bgra, w: width, h: height, stride: bytesPerRow)
  guard let area = crop.locate() else { rejected?(["missingBorder":1]); return nil }
  guard let rgba = crop.sample(area,rejected) else {
    if let rejected { rejected(crop.rejection(area)) }
    return nil
  }
  return (rgba, area)
}

private struct BoardCrop {
  let p: UnsafeRawPointer
  let w, h, stride: Int
  struct Line {
    let x, end, y: Int
  }
  @inline(__always) func green(_ x: Int, _ y: Int) -> Int {
    Int(p.load(fromByteOffset: y * stride + 4 * x + 1, as: UInt8.self))
  }
  @inline(__always) func ink(_ x: Int, _ y: Int) -> Bool {
    let g = green(x, y)
    return g < 140 && g > 24
  }
  // Estimate the half-contrast crossing from the OUTSIDE of a stroke.
  // Interior pieces can touch the border on almost every row of a long game.
  func crossing(_ x: Int, _ y: Int, _ dx: Int, _ dy: Int) -> Double? {
    let start = dx == 0 ? y : x
    let d = dx + dy
    guard start >= 6, start + 6 < (dx == 0 ? h : w) else { return nil }
    var prior = green(x - 6 * dx, y - 6 * dy)
    guard (154...235).contains(prior) else { return nil }
    let cut = Double(prior) * 0.625
    for i in -5...5 {
      let next = green(x + i * dx, y + i * dy)
      if Double(next) <= cut {
        guard next > 24 else { return nil }
        // At integer and nearest-neighbour zoom levels one antialiased
        // shoulder can occupy several pixels. Use the plateau centre.
        if abs(Double(next) - cut) < 1.5 {
          var last = i
          while last < min(i + 2, 5) && green(x + (last + 1) * dx, y + (last + 1) * dy) == next {
            last += 1
          }
          return Double(start) + 0.5 + Double((i + last) * d) / 2
        }
        let mix = (Double(prior) - cut) / Double(prior - next)
        return Double(start + (i - 1) * d) + 0.5 + Double(d) * mix
      }
      prior = next
    }
    return nil
  }
  func fit(_ top: Line, _ bottom: Line) -> CGRect? {
    guard abs(top.x - bottom.x) <= 5, abs(top.end - bottom.end) <= 5,
          abs((top.end - top.x) * 216 - (bottom.y - top.y) * 300) < 3300 else { return nil }
    let x0 = (top.x + bottom.x) / 2, x1 = (top.end + bottom.end) / 2
    var edges = [Double](repeating: 0, count: 4)
    for i in 1...11 {
      let x = x0 + (x1 - x0) * i / 12
      let y = top.y + (bottom.y - top.y) * i / 12
      guard let l = crossing(x0, y, 1, 0), let r = crossing(x1, y, -1, 0),
            let t = crossing(x, top.y, 0, 1), let b = crossing(x, bottom.y, 0, -1) else { return nil }
      for (j, v) in [l, r, t, b].enumerated() {
        if i > 1 && abs(edges[j] / Double(i - 1) - v) > 0.7 { return nil }
        edges[j] += v
      }
    }
    let left = edges[0] / 11, right = edges[1] / 11
    let upper = edges[2] / 11, lower = edges[3] / 11
    let sx = (right - left) / 300, sy = (lower - upper) / 216
    guard (0.71...2.2).contains(sx), abs(sx - sy) <= 0.011 * max(sx, sy) else { return nil }
    // Outer stroke crosses x = 10.5, 310.5 and y = 12.5, 228.5 in the
    // canonical image. Snap raster-rounding noise only. Never pad a crop.
    func snap(_ v: Double) -> Double { v.rounded() }
    let l = snap(left - 10.5 * sx), t = snap(upper - 12.5 * sy)
    let r = snap(right + 9.5 * sx), b = snap(lower + 29.5 * sy)
    guard l >= 0, t >= 0, r <= Double(w), b <= Double(h) else { return nil }
    return CGRect(x: l, y: t, width: r - l, height: b - t)
  }
  func locate() -> CGRect? {
    var lines: [Line] = []
    // Long horizontal dark runs are only proposals. A valid rectangle
    // requires coherent outside transitions on all four sides.
    for y in 6..<(h - 6) {
      var x = 0
      while x < w {
        while x < w && !ink(x, y) { x += 3 }
        let first = x
        while x < w && ink(x, y) { x += 3 }
        let end = x - 3
        if end - first < 206 || first < 6 || end + 6 >= w { continue }
        if let prior = lines.last, y - prior.y <= 5,
           abs(first - prior.x) <= 4 && abs(end - prior.end) <= 4 { continue }
        var above = true, below = true
        for k in 1...11 {
          let u = first + (end - first) * k / 12
          above = above && green(u, y - 6) > 153
          below = below && green(u, y + 6) > 153
        }
        if above || below {
          guard lines.count < 24 else { return nil }
          lines.append(Line(x: first, end: end, y: y))
        }
      }
    }
    var found: CGRect?
    for (i, bottom) in lines.enumerated() {
      for top in lines[..<i] where bottom.y - top.y > 146 {
        guard let rect = fit(top, bottom) else { continue }
        if let old = found, old != rect { return nil }
        found = rect
      }
    }
    return found
  }
  // Distinguish pixel replication from smooth zoom by checking both axes
  // of the border. A replicated source can be read without any filtering.
  func replicated(_ area: CGRect) -> Bool {
    if area.width == 320 && area.height == 258 { return true }
    guard area.width >= 320 && area.height >= 258 else { return false }
    func g(_ x: Int, _ y: Int) -> Int {
      green(Int(area.minX + (Double(x) + 0.5) * area.width / 320),
            Int(area.minY + (Double(y) + 0.5) * area.height / 258))
    }
    let base = g(6, 6)
    return [g(11, 80),g(309, 80),g(80, 13),g(80, 227)].allSatisfy { abs(4 * $0 - base) <= 8 }
      && [g(10, 80),g(310, 80),g(80, 12),g(80, 228)].allSatisfy { abs(8 * $0 - 5 * base) <= 16 }
  }
  // Fixed counters only. No raw pixels or text leave this process.
  func rejection(_ area:CGRect)->[String:Int]{
    var alpha=0,ink=0,color=0,blue=0,bright=0,edge=0
    var bMin=255,gbMin=255,rbMin=255
    for y in Int(area.minY)..<Int(area.maxY) {
      for x in Int(area.minX)..<Int(area.maxX) {
        let c=p.loadUnaligned(fromByteOffset:y*stride+4*x,as:UInt32.self)
        let r=Int((c>>16)&255),g=Int((c>>8)&255),b=Int(c&255)
        if c>>24<=250{alpha+=1}
        if g<140{ink+=1}
        if g<r+2 || r<b+5{color+=1}
        if b<8{blue+=1}
        if g>245{bright+=1}
        if g<r || r<b || (g>110 && b<8){edge+=1}
        bMin=min(bMin,b);gbMin=min(gbMin,g-r);rbMin=min(rbMin,r-b)
      }
    }
    return ["borderWidth":Int(area.width),"borderHeight":Int(area.height),"alpha":alpha,
      "ink":ink,"shade":color,"lowBlue":blue,"bright":bright,"edge":edge,
      "blueMin":bMin,"greenRedMin":gbMin+255,"redBlueMin":rbMin+255]
  }
  func sample(_ area: CGRect,_ rejected: (([String:Int])->Void)?=nil) -> [UInt8]? {
    let a = Int(area.minX), b = Int(area.minY), columns = Int(area.width), rows = Int(area.height)
    let exact = replicated(area)
    // Reject overlays before resampling. A filtered edge must never hide
    // transparency, a dialog or a pointer over the selected field.
    for y in b..<(b + rows) {
      for x in a..<(a + columns) {
        let c = p.loadUnaligned(fromByteOffset: y * stride + x * 4, as: UInt32.self)
        let r = (c >> 16) & 255, g = (c >> 8) & 255, blue = c & 255
        guard c >> 24 > 250, r >= blue + 5, g >= r + 2, blue >= 8, g <= 245 else { return nil }
      }
    }
    var out = [UInt8](repeating: 0, count: 320 * 258 * 4)
    let valid = out.withUnsafeMutableBytes { dst -> Bool in
      if exact && (columns != 320 || rows != 258) {
        let offsets = (0..<320).map { (a + ((2 * $0 + 1) * columns) / 640) * 4 }
        for y in 0..<258 {
          let row = (b + ((2 * y + 1) * rows) / 516) * stride
          for x in 0..<320 {
            let c = p.loadUnaligned(fromByteOffset: row + offsets[x], as: UInt32.self)
            let rgba = (c & 0xff00ff00) | ((c & 255) << 16) | ((c >> 16) & 255)
            dst.storeBytes(of: rgba, toByteOffset: (320 * y + x) * 4, as: UInt32.self)
          }
        }
        return true
      }
      var raw = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: p.advanced(by: b * stride + a * 4)),
        height: UInt(rows), width: UInt(columns), rowBytes: stride)
      var res = vImage_Buffer(data: dst.baseAddress!, height: 258, width: 320, rowBytes: 320 * 4)
      let flags = vImage_Flags(kvImageDoNotTile)
      let order: [UInt8] = [2,1,0,3]
      if exact {
        return vImagePermuteChannels_ARGB8888(&raw, &res, order, flags) == kvImageNoError
      }
      guard vImageScale_ARGB8888(&raw, &res, nil, flags | vImage_Flags(kvImageHighQualityResampling)) == kvImageNoError else { return false }
      return vImagePermuteChannels_ARGB8888(&res, &res, order, flags) == kvImageNoError
    }
    guard valid else { return nil }
    func g(_ x: Int, _ y: Int) -> UInt8 { out[4 * (320 * y + x) + 1] }
    for x in 13...307 {
      if g(x, 13) >= 140 || g(x, 227) >= 140 || g(x, 232) < 154 { rejected?(["horizontal":1]);return nil }
    }
    for y in 15...225 {
      if g(11, y) >= 140 || g(309, y) >= 140 { rejected?(["vertical":1]);return nil }
    }
    // A row of solid boxes must not become a level menu under zoom.
    // These are vetoes only. Rust remains responsible for authorization.
    func signature(_ xs: Range<Int>, _ ys: Range<Int>) -> (ink: Int, strokes: Int) {
      var ink = 0, strokes = 0
      for y in ys {
        var inside = false
        for x in xs {
          let i = (320 * y + x) * 4
          let dark = out[i] < 99 && out[i+1] < 130 && out[i+2] < 85 && out[i+3] > 252
          if dark { ink += 1; if !inside { strokes += 1 } }
          inside = dark
        }
      }
      return (ink, strokes)
    }
    if signature(36..<284, 139..<161).ink < 6 && signature(36..<284, 194..<215).ink < 6 {
      let title = signature(40..<280, 41..<98), prompt = signature(98..<223, 117..<135)
      if title.ink > 750 && prompt.ink > 140 {
        let labels = [42..<100,112..<182,197..<278].map { signature($0,166..<191) }
        if labels.allSatisfy({ (120..<1080).contains($0.ink) }) {
          // A real title has a sparse upper emblem, then a broad line
          // below it. Repeated stripes and dots also pass raw ink counts.
          let upper = signature(40..<280, 45..<61)
          let lower = signature(40..<280, 69..<91)
          guard (60...360).contains(upper.ink), (1200...3200).contains(lower.ink),
                (130...500).contains(title.strokes), (70...300).contains(prompt.strokes),
                labels.allSatisfy({ (45...220).contains($0.strokes) }),
                signature(8..<312, 237..<253).ink == 0 else { rejected?(["menuVeto":1]);return nil }
          return out
        }
      }
    }
    if !exact {
      // Filtering can turn a tiny pickup in transition into empty space.
      // Decline if plausible ink area crosses the pilot's ambiguity interval.
      for cy in Swift.stride(from: 22, through: 218, by: 14) {
        for cx in Swift.stride(from: 20, through: 300, by: 14) {
          var strong = 0, possible = 0
          for v in (cy-3)...(cy+3) {
            for u in (cx-3)...(cx+3) {
              let red = out[4 * (v * 320 + u)]
              if red < 88 { strong += 1 }
              if red < 118 { possible += 1 }
            }
          }
          if possible >= 7 && strong < 24 { rejected?(["uncertain":1]);return nil }
        }
      }
    }
    return out
  }
}
