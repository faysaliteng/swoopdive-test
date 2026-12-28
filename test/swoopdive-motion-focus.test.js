'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMotionFocus}=require('../src/motion-focus');
function image(at,x=-1,width=120,height=80){
  const data=new Uint8ClampedArray(width*height*4);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  if(x>=0)for(let y=34;y<=46;y++)for(let j=x-6;j<=x+6;j++)data[(y*width+j)*4]=254;
  return {data,width,height,at};
}
test('onsets are transient and UI changes never leave an obsolete point after reset',()=>{
  const f=createMotionFocus();
  const a=image(0);
  assert.equal(f.update(a),null);
  a.data.set(image(30,62).data);a.at=30;
  const cue=f.update(a);
  assert.ok(cue.fresh&&Math.abs(cue.x-62)<2&&Math.abs(cue.y-40)<2);
  assert.equal(f.update(image(70,62)).fresh,false);
  assert.equal(f.update(image(20)),null);
  assert.equal(f.update(image(157,62)),null);
  assert.equal(f.update(image(200,62,100)),null);
  assert.equal(f.update(image(600,-1,100)),null);
  f.reset();
  assert.equal(f.update(image(0)),null);
});
test('onset indicator rejects scene cuts, single pixels and transparent RGB',()=>{
  const f=createMotionFocus();
  f.update(image(0));
  const cut=image(10);cut.data.fill(255);
  assert.equal(f.update(cut),null);
  assert.equal(f.update(image(55)),null);
  const a=image(75,34);
  for(let i=3;i<a.data.length;i+=4)a.data[i]=0;
  assert.equal(f.update(a),null);
  const b=image(100);b.data[40]=255;
  f.update(image(90));assert.equal(f.update(b),null);
  assert.throws(()=>f.update({...b,data:b.data.subarray(10)}),/preview/);
});
test('diagnostic controller is deterministic and sees no hidden state',()=>{
  const {makeProbe}=require('../practice/game-bench/probe.cjs');
  const a=makeProbe('Click the target'),b=makeProbe('Click the target');
  for(let t=0;t<1200;t+=50){
    const frame=image(t,t<500?-1:48);
    const out=a(frame);
    assert.deepEqual(out,b(frame));
    if(t===500)assert.ok(out.cue&&out.action.down&&Math.abs(out.action.x-48)<=2);
  }
});
