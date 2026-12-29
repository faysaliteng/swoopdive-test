// Standalone generated test of the additional hover veto. No UI, browser or
// screen content. Compile with the free inverseHoverText function only.
@main struct InverseHoverChecks {
    static func main() {
        var count=0
        func check(_ actual:Bool,_ expected:Bool=false,_ line:Int = #line){
            precondition(actual==expected,"inverse label test failed at line \(line)")
            count+=1
        }
        let bands=[42..<100,112..<182,197..<278]
        for (index,columns) in bands.enumerated() {
            var reference=[UInt8](repeating:175,count:320*258)
            for y in 169..<188 {
                for x in columns where (x+y/7)%7<3 {
                    reference[y*320+x]=40
                }
            }
            var inverted=[UInt8](repeating:255,count:320*258*4)
            for k in reference.indices {inverted[4*k]=reference[k]}
            let start=columns.lowerBound-2,end=columns.upperBound+2
            for y in 158..<199 {
                for x in start..<end {
                    let k=y*320+x
                    inverted[k*4]=215-reference[k]
                }
            }
            check(inverseHoverText(reference,inverted,index),true)
            for other in 0...2 where other != index {check(inverseHoverText(reference,inverted,other))}
            for blank in [UInt8(40),110,175] {
                var covered=inverted
                for y in 158..<199 {
                    for x in start..<end {
                        covered[4*(y*320+x)]=blank
                    }
                }
                check(inverseHoverText(reference,covered,index))
            }
            var noMiddle=inverted
            for y in 158..<199 {
                for x in columns where 3*(x-columns.lowerBound)/columns.count==1 {
                    noMiddle[4*(y*320+x)]=40
                }
            }
            check(inverseHoverText(reference,noMiddle,index))
            var moved=inverted
            for y in 158..<199 {
                for x in start..<end {
                    moved[4*(y*320+x)]=inverted[4*(y*320+x-3)]
                }
            }
            check(inverseHoverText(reference,moved,index))
            check(inverseHoverText(reference,[],index))
            check(inverseHoverText([],inverted,index))
            check(inverseHoverText(reference,inverted,-1))
            check(inverseHoverText(reference,inverted,3))
        }
        print("generated inverse hover checks",count)
    }
}
