'use strict';
require('./helpers/seal');
const test=require('node:test');
const assert=require('node:assert/strict');
const {createFruit}=require('../src/game-fruit');
const model=require('../src/game-fruit.json');

function image(x,y,at,foreground=[227,47,28],background=[166,99,53]){
  const width=300,height=160,data=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){
    const color=(i%width-x)**2+((i/width|0)-y)**2<100?foreground:background;
    data.set(color,i*4);data[i*4+3]=255;
  }
  return {width,height,at,data};
}
test('fruit suggestion follows the segmentation across the image without modifying pixels',()=>{
  const infer=createFruit();
  for(const [at,x,y] of [[1,70,100],[2,219,37],[3,141,77]]){
    const f=image(x,y,at),copy=f.data.slice(),r=infer(f);
    assert.deepEqual(f.data,copy);
    assert.equal(r.state,'suggest');
    assert.equal(r.kind,'drag');
    assert.deepEqual(r.keys,[]);
    assert.ok(Math.abs((r.x+r.x2)/2-x)<1&&Math.abs((r.y+r.y2)/2-y)<1);
    assert.ok(r.y>y&&r.y2<y&&r.value>0&&r.value<=1);
    assert.deepEqual([r.ms,r.rest],model.stroke.slice(4));
  }
});
test('fruit policy depends on fitted weights, rejects blank, clipped, stale and malformed samples',()=>{
  const infer=createFruit(),f=image(120,100,10);
  assert.equal(createFruit({...model,palette:[]})(f).state,'hold');
  assert.equal(infer(f).state,'suggest');
  for(const input of [f,image(80,50,9),image(-100,-100,11),image(3,45,12),
    image(120,80,13,[227,47,28],[160,160,160]),{...f,at:14,data:new Uint8Array(1)},null]){
    assert.equal(infer(input).state,'hold');
  }
  assert.throws(()=>createFruit({...model,palette:[[40000,1]]}),/palette/);
});
