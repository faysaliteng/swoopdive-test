'use strict';
// Verify the Swift encoder against the production JavaScript decoder.
const {execFileSync}=require('node:child_process');
const {decodeGameRGB,decodeGameRGBA}=require('../../../../src/game-pixels');
const assert=require('node:assert/strict');
const lines=execFileSync(process.argv[2],['--rows'],{encoding:'utf8',timeout:20000,maxBuffer:6000000}).trim().split('\n');
const seen=new Set();
let compact=0,raw=0;
for(const s of lines){
  const p=JSON.parse(s);
  const {w,h,variant}=p;
  assert.ok([10,127,128,129,257,320].includes(w)&&[10,180].includes(h));
  assert.ok([0,1,2].includes(variant));
  seen.add([w,h,variant].join(' '));
  const decoded=decodeGameRGB(p,w,h);
  const rgba=decodeGameRGBA(p,w,h,new Uint8ClampedArray(4*w*h));
  let k=0,q=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const m=variant===0?0:variant===1?(x===(y*5)%w?127:0):y;
    for(let i=0;i<3;i++){
      assert.equal(rgba[q++],decoded[k]);
      assert.equal(decoded[k++],(m*23+x*3+i)&255);
    }
    assert.equal(rgba[q++],255);
  }
  if(p.rgbRows){compact++;assert.ok(p.rgbRows.length<4*h*w);}
  else raw++;
}
assert.equal(lines.length,36);
assert.equal(seen.size,36);
assert.ok(compact>=12 && raw>=12);
console.log(JSON.stringify({frames:lines.length,compact,raw,exact:true}));
