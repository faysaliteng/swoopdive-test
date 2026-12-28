'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createGameVision}=require('../src/game-vision');
const cyan=[45,208,245,255],lime=[80,240,105,255],black=[10,19,31,255];
function frame(at,items=[],bg=black,w=320,h=180){
  const data=new Uint8ClampedArray(4*w*h);
  const row=new Uint8ClampedArray(w*4);
  for(let i=0;i<w;i++)row.set(bg,4*i);
  for(let y=0;y<h;y++)data.set(row,4*y*w);
  for(const [x,y,rgb=cyan] of items)
    for(let j=y-7;j<y+7;j++)for(let i=x-7;i<x+7;i++)data.set(rgb,4*(j*w+i));
  return {width:w,height:h,at,data};
}
function hold(t){
  assert.equal(t.state,'hold');
  assert.ok(t.reason);
  for(const k of ['x','y','px','py'])assert.ok(!Object.hasOwn(t,k),k);
}
function track(v,i,options={}){
  return v.update(frame(i*20,[[40+i*3,40],[210-2*i,95,lime]]),options);
}
test('selected slots are stable, train independently, and include frame age exactly once',()=>{
  const v=createGameVision();
  const seeds=[{x:40,y:40},{x:210,y:95}];
  const first=track(v,0,{seeds});
  first.targets.forEach(hold);
  seeds[0].x=280;
  track(v,1).targets.forEach(hold);
  const {targets:[a,b],motion,cue}=track(v,2,{ageMs:13,delayMs:42});
  assert.equal(a.state,'aim');assert.equal(a.slot,0);assert.equal(a.x,46);
  assert.ok(a.px>a.x);assert.ok(a.activeTiles>=1);assert.equal(a.horizonMs,55);
  assert.equal(b.state,'aim');assert.equal(b.slot,1);assert.equal(b.x,206);
  assert.equal(b.horizonMs,55);assert.ok(b.px<b.x);
  assert.deepEqual(motion,[]);assert.equal(cue,null);
  assert.equal(track(v,3,{delayMs:260}).targets[0].horizonMs,220);
  const gone=v.update(frame(80,[[202,95,lime]]));
  hold(gone.targets[0]);assert.equal(gone.targets[1].state,'aim');
  track(v,5,{seeds:[{x:55,y:40}]}).targets.forEach(hold);
  assert.deepEqual(track(v,6,{seeds:[]}),{targets:[],motion:[],cue:null,onset:null});
});
test('age, scene change, stale timestamps and discontinuity suppress coordinates',()=>{
  const v=createGameVision();
  const start=()=>{
    track(v,0,{seeds:[{x:40,y:40}]});track(v,1);
    assert.equal(track(v,2).targets[0].state,'aim');
  };
  start();hold(track(v,2).targets[0]);
  assert.equal(track(v,3).targets[0].state,'aim');
  hold(track(v,4,{ageMs:121}).targets[0]);
  for(let i=5;i<10;i++)hold(track(v,i).targets[0]);
  start();hold(track(v,22).targets[0]);
  start();hold(v.update(frame(60,[[49,40]], [240,240,240,255])).targets[0]);
  start();hold(v.update(frame(60,[[49,40]],black,300,170)).targets[0]);
  v.reset();
  assert.deepEqual(track(v,4),{targets:[],motion:[],cue:null,onset:null});
});
test('auto separates measured tracks from forecasts and revokes locks when pixels disappear',()=>{
  const v=createGameVision();
  const step=i=>v.update(frame(i*20,[[35+3*i,40]]),{delayMs:40});
  v.update(frame(0));
  const onset=step(1);
  assert.equal(onset.motion.length,1);
  assert.equal(onset.motion[0].usable,false);
  assert.ok(!('px' in onset.motion[0])&&!('py' in onset.motion[0]));
  assert.ok(onset.cue&&Number.isFinite(onset.cue.x));
  let result;
  for(let i=2;i<13;i++)result=step(i);
  assert.ok(result.motion[0].usable);assert.ok(result.motion[0].px>result.motion[0].x);
  assert.ok(result.targets.some(t=>t.state==='aim'&&t.activeTiles>0));
  const lost=v.update(frame(260));
  assert.deepEqual(lost.motion,[]);assert.equal(lost.cue,null);
  assert.ok(lost.targets.length);lost.targets.forEach(hold);
  const empty=v.update(frame(280));assert.deepEqual(empty,{targets:[],motion:[],cue:null,onset:null});
});
test('auto cues expire immediately, static popups never become actionable pursuits',()=>{
  const v=createGameVision();
  v.update(frame(0));
  for(let i=1;i<25;i++){
    const p=v.update(frame(i*20,[[32,36]]));
    if(i===1)assert.ok(p.cue);else assert.equal(p.cue,null);
    assert.deepEqual(p.targets,[]);
    assert.ok(p.motion.every(t=>!t.usable&&!('px' in t)));
  }
  assert.deepEqual(v.update(frame(500,[],[255,255,255,255])),{targets:[],motion:[],cue:null,onset:null});
});
test('bounds reject oversized crops, malformed inputs and too many seeds',()=>{
  const v=createGameVision();
  const s={x:5,y:5};
  assert.throws(()=>v.update(frame(0),{seeds:Array(7).fill(s)}),/six/);
  assert.throws(()=>v.update(frame(0),{seeds:[{x:320,y:10}]}),/outside/);
  assert.throws(()=>v.update(frame(0),{ageMs:-1}),/nonnegative/);
  assert.throws(()=>v.update(frame(0,[],black,321)),/RGBA/);
  assert.throws(()=>v.update({...frame(0),data:new Uint8Array(4)}),/RGBA/);
  assert.deepEqual(v.update(frame(0,[],black,10,10)),{targets:[],motion:[],cue:null,onset:null});
});
test('six-lane throughput probe uses actual 320x180 frames and bounded outputs',t=>{
  const v=createGameVision(),colors=[cyan,lime,[242,59,64,255],[235,158,82,255],[58,58,245,255],[216,65,209,255]];
  const make=i=>colors.map((color,k)=>[32+(k%3)*102+(i%32),50+Math.floor(k/3)*80,color]);
  const seeds=make(0).map(([x,y])=>({x,y}));
  const samples=[];
  let aims=0;
  for(let i=0;i<96;i++){
    const f=frame(i*1000/60,make(i)),start=performance.now();
    const p=v.update(f,{seeds:i===0?seeds:undefined});
    if(i>=16)samples.push(performance.now()-start);
    assert.equal(p.targets.length,6);
    aims+=p.targets.filter(x=>x.state==='aim').length;
  }
  assert.ok(aims>420);
  samples.sort((a,b)=>a-b);
  t.diagnostic('Six selected slots. Simulated 60 Hz timestamps, excluding frame generation. Median '+
    samples[39].toFixed(3)+' ms, p95 '+samples[75].toFixed(3)+' ms.');
});
