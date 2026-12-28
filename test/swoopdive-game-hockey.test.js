'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHockey}=require('../src/game-hockey');
const policy=require('../src/game-hockey.json');

// Draw only pixels. No labels or positions are passed into the model.
function frame(at,x=150,y=91){
  const width=300,height=160,data=new Uint8ClampedArray(width*height*4);
  function patch(cx,cy,w,h,r,g,b){
    for(let j=cy-h;j<cy+h;j++)for(let i=cx-w;i<cx+w;i++)
      data.set([r,g,b,255],4*(width*j+i));
  }
  patch(150,80,55,64,242,242,242);
  patch(140,36,6,5,230,48,74);
  patch(126,124,7,6,40,130,244);
  if(x!==null)patch(x,y,4,4,238,186,42);
  return {width,height,at,data};
}
function suggestion(a){
  assert.equal(a.state,'suggest');assert.equal(a.kind,'move');
  assert.deepEqual(a.keys,[]);
  assert.equal(a.ms,policy.ms);assert.equal(a.rest,0);assert.equal(a.value,policy.value);
  assert.ok(a.x>=0&&a.x<300&&a.y>=0&&a.y<160);
}
function hold(a){
  assert.equal(a.state,'hold');assert.ok(a.reason);
  assert.deepEqual(Object.keys(a).sort(),['reason','state']);
}
test('frozen affine weights decide the coordinate from observed pixels and elapsed time',()=>{
  const f=createHockey(),w=policy.weights;
  const a=f(frame(0,150,80)),b=f(frame(100,159,84));
  suggestion(a);suggestion(b);
  assert.ok(Math.abs(b.x-a.x-9*(w[0]+10*w[1]))<1e-6);
  assert.ok(Math.abs(b.y-a.y-4*(w[3]+10*w[4]))<1e-6);
  // Same current picture, different history. The temporal term must matter.
  const c=createHockey()(frame(100,159,84));
  suggestion(c);
  assert.ok(Math.hypot(b.x-c.x,b.y-c.y)>1);
  assert.deepEqual(f(frame(1000,159,84)),c);
});
test('unavailable, ambiguous, stale and hidden pixels give no coordinate',()=>{
  const f=createHockey();
  hold(f(null));
  hold(f({...frame(0),data:new Uint8Array(40)}));
  suggestion(f(frame(1)));
  hold(f(frame(1)));hold(f(frame(0)));
  hold(f(frame(101,null)));
  const hidden=frame(201);
  for(let i=3;i<hidden.data.length;i+=4)hidden.data[i]=0;
  hold(f(hidden));
  const duplicate=frame(301,110,70);
  for(let y=88;y<96;y++)for(let x=186;x<194;x++)
    duplicate.data.set([238,186,42,255],4*(y*300+x));
  hold(f(duplicate));
  const plain=frame(401);plain.data.fill(255);hold(f(plain));
  assert.deepEqual(f(frame(501)),createHockey()(frame(501)));
});
test('invalid model parameters are rejected before inference',()=>{
  assert.throws(()=>createHockey({...policy,weights:[]}),/Invalid hockey model/);
  assert.throws(()=>createHockey({...policy,ms:NaN}),/Invalid hockey model/);
});
