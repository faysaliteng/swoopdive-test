// Top-down, 320 × 180 BGRA. The caller keeps at least 180 rows readable.
// Reads only the visible white scoreboard. No game state, OCR service or input.
// FINAL means 22 seconds were completed. An interrupted STOP is not a finish.
func rainScore(_ p: UnsafeRawPointer, bytesPerRow: Int) -> (hits: Int, attempts: Int, finished: Bool)? {
    guard (1280...65536).contains(bytesPerRow) else { return nil }
    // Check the union of all permitted offsets before trying any one of
    // them. A shift may not sidestep a transparent or saturated overlay.
    for y in 4..<20 {
        for xs in [7..<31,71..<95,251..<311] {
            for x in xs {
                let at = y*bytesPerRow + x*4
                let c = UInt32(littleEndian: p.loadUnaligned(fromByteOffset: at, as: UInt32.self))
                let b = c & 255, g = (c >> 8) & 255, r = (c >> 16) & 255
                guard c >> 24 >= 248, max(r,g,b) - min(r,g,b) <= 96 else { return nil }
            }
        }
    }

    // One 5 × 7 letter uses 2 × 2 pixels per cell at the reduced resolution.
    // Average each cell, tolerating mild filtering and color management.
    // Ambiguous, transparent or saturated cells are never rounded to a digit.
    func glyph(_ left: Int, _ top: Int, _ phase: Int) -> UInt64? {
        let area = phase < 0 ? 4 : 9
        var mask: UInt64 = 0
        for y in 0..<7 {
            for x in 0..<5 {
                let base = (top + 2*y) * bytesPerRow + 4*(left + 2*x)
                var r = 0, g = 0, b = 0
                for j in 0..<2 {
                    for i in 0..<2 {
                        let at = base + j*bytesPerRow + 4*i
                        let c = UInt32(littleEndian: p.loadUnaligned(fromByteOffset: at, as: UInt32.self))
                        let weight = phase < 0 ? 1 : (i == phase%2 ? 2 : 1) * (j == phase/2 ? 2 : 1)
                        b += weight * Int(c & 255)
                        g += weight * Int((c >> 8) & 255)
                        r += weight * Int((c >> 16) & 255)
                    }
                }
                let lo = min(r,g,b), hi = max(r,g,b)
                mask <<= 1
                if lo >= area*145 && hi-lo <= area*65 {
                    mask |= 1
                } else if hi > area*137 || lo > area*106 {
                    return nil
                }
            }
        }
        return mask
    }

    // A one-pixel shift can result from centering in an odd-sized viewport.
    // A match requires all four digits and all five status slots in alignment.
    func read(_ dx: Int, _ dy: Int, _ phase: Int) -> (Int,Int,Bool)? {
        func number(_ left: Int) -> Int? {
            guard let a = glyph(left+dx,5+dy,phase), let tens = RainGlyph.digits[a],
                  let b = glyph(left+12+dx,5+dy,phase), let ones = RainGlyph.digits[b] else { return nil }
            return 10*tens + ones
        }
        guard let hits = number(8), let attempts = number(72), hits <= attempts else { return nil }
        var state = [UInt64]()
        state.reserveCapacity(5)
        for i in 0..<5 {
            guard let ch = glyph(252+12*i+dx,5+dy,phase) else { return nil }
            state.append(ch)
        }
        if state == RainGlyph.final { return (hits,attempts,true) }
        if state == RainGlyph.live { return (hits,attempts,false) }
        if state == RainGlyph.ready && attempts == 0 { return (0,0,false) }
        return nil
    }
    // At a half-pixel translation in BOTH axes, the diagonal corner
    // of a 2 × 2 cell can be dominated by its neighbours. Retry by
    // weighting one common corner across the entire visible score.
    // Keep every sample, alpha check and exact glyph requirement.
    for phase in -1...3 {
        if let score = read(0,0,phase) { return score }
        for y in -1...1 {
            for x in -1...1 where x != 0 || y != 0 {
                if let score = read(x,y,phase) { return score }
            }
        }
    }
    return nil
}

private enum RainGlyph {
    // Each number is one visible row, with the left pixel in bit 4.
    static func pack(_ rows: UInt64...) -> UInt64 { rows.reduce(0) { ($0 << 5) | $1 } }
    static let digits: [UInt64:Int] = [
        pack(14,17,19,21,25,17,14):0, pack(4,12,4,4,4,4,14):1,
        pack(14,17,1,2,4,8,31):2, pack(30,1,1,14,1,1,30):3,
        pack(2,6,10,18,31,2,2):4, pack(31,16,16,30,1,1,30):5,
        pack(14,16,16,30,17,17,14):6, pack(31,1,2,4,8,8,8):7,
        pack(14,17,17,14,17,17,14):8, pack(14,17,17,15,1,1,14):9
    ]
    static let a = pack(14,17,17,31,17,17,17), d = pack(30,17,17,17,17,17,30)
    static let e = pack(31,16,16,30,16,16,31), f = pack(31,16,16,30,16,16,16)
    static let i = pack(14,4,4,4,4,4,14), l = pack(16,16,16,16,16,16,31)
    static let n = pack(17,25,25,21,19,19,17), o = pack(14,17,17,17,17,17,14)
    static let p = pack(30,17,17,30,16,16,16), r = pack(30,17,17,30,20,18,17)
    static let s = pack(15,16,16,14,1,1,30), t = pack(31,4,4,4,4,4,4)
    static let v = pack(17,17,17,17,17,10,4), y = pack(17,17,10,4,4,4,4)
    static let ready: [UInt64] = [r,e,a,d,y]
    static let live: [UInt64] = [0,l,i,v,e]
    static let stop: [UInt64] = [0,s,t,o,p]
    static let final: [UInt64] = [f,i,n,a,l]
}
