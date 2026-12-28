'use strict';
require('./helpers/seal');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMotionEye } = require('../src/motion-eye');

function frame(at, blocks = [], {width=140, height=80, pan=0, noise=0, base=0} = {}) {
  const data = new Uint8ClampedArray(width*height*4);
  const seed = (x,y) => ((Math.imul(x,1373)^Math.imul(y+9,5417))>>>0)%251;
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const i = (y*width+x)*4;
    const v = base + Math.round(noise * seed(x-pan,y)/251);
    data[i] = data[i+1] = data[i+2] = v; data[i+3] = 255;
  }
  for (const [left,top,rgb=[245,35,40],w=12,h=12] of blocks) {
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      if (x+left<0 || y+top<0 || x+left>=width || y+top>=height) continue;
      const i = ((y+top)*width+x+left)*4;
      data.set(rgb==='texture' ? [seed(x+30,y),seed(y,x+20),seed(x+40,y+20)] : rgb,i);
    }
  }
  return {data,width,height,at};
}
const visible = result => result.tracks.filter(t=>t.state==='visible');
const near = (v,w,delta=1) => assert.ok(Math.abs(v-w)<=delta, v+' differs from '+w);

test('pixel eye takes a snapshot, tracks a solid target, forecasts at irregular times and can be reset',()=>{
  const e = createMotionEye({ horizonMs:100 });
  const first = frame(0,[[10,20]]);
  assert.deepEqual(e.update(first).tracks,[]);
  first.data.fill(0);
  let result;
  for (const ms of [40,110,140,210,240]) {
    result = e.update(frame(ms,[[10+ms/10,20]]));
    assert.equal(result.tracks.length,1);
    const [t] = visible(result); assert.equal(t.id,1);
    near(t.x,16+ms/10); near(t.y,26); near(t.w,12); near(t.h,12);
    assert.ok(t.confidence>=0 && t.confidence<=1);
    assert.ok(Number.isFinite(t.uncertainty));
  }
  const [t] = result.tracks;
  near(t.vx,100,8); near(t.vy,0,2); near(t.predicted.x,t.x+10);
  assert.ok(t.confidence>0.65 && !t.ambiguous);
  const stale = e.update(frame(150,[[90,33]]));
  assert.deepEqual(stale.tracks,[]); assert.equal(stale.events[0].kind,'stale');
  result.tracks[0].x = 5000;
  const [next] = e.update(frame(270,[[37,20]])).tracks;
  near(next.x,43); assert.equal(next.id,1);
  e.reset(); assert.deepEqual(e.update(frame(1)).tracks,[]);
});

test('pixel eye loses rather than invents a target, then recovers within the time bound',()=>{
  const e = createMotionEye({ lingerMs:270 });
  for (let i=0;i<7;i++) e.update(frame(i*40,[[10+i*3,25]]));
  let r=e.update(frame(280)); assert.equal(visible(r).length,0);
  assert.equal(r.tracks[0].state,'lost'); assert.ok(r.events.some(s=>s.kind==='lost'));
  r=e.update(frame(320,[[34,25]]));
  assert.equal(visible(r)[0].id,1); assert.ok(r.events.some(s=>s.kind==='recover'));
  e.update(frame(360)); r=e.update(frame(670));
  assert.equal(r.tracks.length,0); assert.ok(r.events.some(s=>s.kind==='exit'));
});

test('same-color merge warns of visual ambiguity and preserves two motion paths after separation',()=>{
  const e = createMotionEye();
  let initial, r;
  for (let i=0;i<=20;i++) {
    r=e.update(frame(i*33,[[20+4*i,26],[100-4*i,26]]));
    if (i===3) initial=visible(r).sort((a,b)=>a.x-b.x)[0].id;
    if (i===10) {
      assert.ok(r.tracks.length===2);
      assert.ok(r.tracks.every(t=>t.ambiguous && t.confidence<=0.5));
    }
  }
  assert.equal(visible(r).length,2);
  near(visible(r).find(t=>t.id===initial).x,106);
});

test('RGB contrast catches equal-luminance motion and camera shifts are separated from local motion',()=>{
  const eye=createMotionEye();
  let r;
  for(let i=0;i<5;i++) {
    r=eye.update(frame(40*i,[[40+i*6,30,[251,33,20]]],{pan:i*3,noise:155}));
    if(i>0) {
      assert.deepEqual(r.shift,{x:3,y:0});
      assert.equal(visible(r).length,1);
    }
  }
  near(visible(r)[0].vx,150,20);
  const e=createMotionEye();
  e.update(frame(0,[[9,5,[255,0,0]]],{base:76}));
  assert.equal(visible(e.update(frame(40,[[13,5,[255,0,0]]],{base:76}))).length,1);
});

test('textured squares are tracked using local patch evidence from pixels',()=>{
  const eye=createMotionEye(); let r;
  for(let i=0;i<8;i++) {
    r=eye.update(frame(i*50,[[10+3*i,20,'texture',34,24]],{noise:160}));
  }
  const t=visible(r).find(x=>x.w>=20);
  assert.ok(t); near(t.x,48,5); near(t.y,32,5); near(t.vx,60,20);
});

test('cuts, long gaps, resolution changes and invalid frames cannot leak stale identities',()=>{
  const e=createMotionEye({maxTracks:2});
  assert.throws(()=>e.update({at:0,width:1,height:2,data:new Uint8ClampedArray(4)}));
  assert.throws(()=>e.update(frame(NaN)));
  e.update(frame(0));
  let r=e.update(frame(42,[[10,5],[45,25],[92,35]])); assert.equal(r.tracks.length,2);
  r=e.update(frame(90,[],{base:210})); assert.deepEqual(r.tracks,[]); assert.ok(r.cut);
  assert.equal(r.events[0].kind,'cut');
  r=e.update(frame(1800,[[30,30]])); assert.deepEqual(r.tracks,[]);
  r=e.update(frame(1840,[[33,30]],{width:260,height:180})); assert.deepEqual(r.tracks,[]);
});

test('browser scripts and CommonJS share behavior without a DOM, device or network',()=>{
  const fs=require('node:fs'), vm=require('node:vm');
  const context=vm.createContext({});
  for(const mod of ['assignment','motion-eye']) vm.runInContext(fs.readFileSync(require.resolve('../src/'+mod),'utf8'),context);
  const a=createMotionEye({maxPixels:24000}), b=context.SwoopMotion.createMotionEye({maxPixels:24000});
  for(let i=0;i<6;i++) {
    const f=frame(i*31,[[12+i*6,40,undefined,24,24]],{width:320,height:180});
    const one=a.update(f); assert.equal(JSON.stringify(one),JSON.stringify(b.update(f)));
    if (i>0) near(visible(one)[0].x,24+i*6,2);
  }
});

test('identical crossings and hidden reversals share the same pictures, so identity must remain flagged',()=>{
  const { scene }=require('../practice/motion-bench');
  const forward=scene(17299,'cross'), reversal=scene(17299,'reverse');
  const eye=createMotionEye(); let last;
  for(let i=0;i<72;i++) {
    const f=forward.render(i), r=reversal.render(i);
    assert.ok(Buffer.from(f.data.buffer).equals(Buffer.from(r.data.buffer)));
    last=eye.update(f);
  }
  assert.notDeepEqual(forward.position(71),reversal.position(71));
  assert.equal(visible(last).length,2);
  assert.ok(visible(last).every(t=>t.identityUncertain));
});

test('the revealed noisy background does not generate duplicate tracks behind the moving subject',()=>{
  const { scene }=require('../practice/motion-bench');
  for(const kind of ['pan','texture']) {
    const movie=scene(17299,kind), eye=createMotionEye();
    for(let i=0;i<16;i++) {
      const r=eye.update(movie.render(i));
      if(i===0)continue;
      const target=movie.position(i);
      assert.equal(visible(r).length,1);
      near(visible(r)[0].x,target.x,4); near(visible(r)[0].y,target.y,4);
    }
  }
});
