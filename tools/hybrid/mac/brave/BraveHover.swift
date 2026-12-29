// Extra veto for an already verified menu at its original position.
func inverseHoverText(_ original:[UInt8],_ next:[UInt8],_ level:Int)->Bool {
    guard (0...2).contains(level), original.count==320*258, next.count==320*258*4 else{return false}
    let columns=[42..<100,112..<182,197..<278][level]
    var pairs=[0,0,0], flipped=[0,0,0]
    for y in 166..<191 {
        for x in columns {
            let k=y*320+x
            guard original[k]<88 else{continue}
            let part=3*(x-columns.lowerBound)/columns.count
            for offset in [-640,-2,2,640] {
                let j=k+offset
                guard original[j]>127 else{continue}
                pairs[part]+=1
                let ink=Int(next[k*4]),paper=Int(next[j*4])
                if ink-paper>=30 && ink-Int(original[k])>=28 &&
                   Int(original[j])-paper>=28 {flipped[part]+=1}
            }
        }
    }
    return (0...2).allSatisfy{pairs[$0]>=30 && flipped[$0]*4>=pairs[$0]*3}
}
