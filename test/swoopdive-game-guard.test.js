'use strict';
require('./helpers/seal');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createGameView} = require('../src/game-view');
const {createGameTiming} = require('../src/latency');
const {createPlay} = require('../src/plays');
const {computer} = require('./helpers/computer');

function setup() {
  let id=0;
  const f={time:100,live:true,value:0};
  f.capture=async q=>{
    const part=q.ask[0].part;
    const at=f.time, frame=++id, rgb=Buffer.alloc(part.sampleW*part.sampleH*3,f.value).toString('base64');
    await f.gate;
    return {ok:true,at,frame,saw:[{...part,rgb}]};
  };
  f.view=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,
    now:()=>f.time,capture:f.capture,active:()=>f.live});
  f.begin=()=>f.view.gameView(0,0,79,49,[],40);
  return f;
}

test('a full scene cut revokes automatic input even without a manually selected target',async()=>{
  const f=setup();
  await f.begin();
  assert.ok(f.view.valid({x:10,y:12}));
  f.time+=17;f.value=255;
  await assert.rejects(f.view.gameView(),/scene cut/i);
  assert.equal(f.view.valid(),false);
  await assert.rejects(f.view.gameView(),/first call/i);
  f.time+=17;
  await f.begin();
  assert.ok(f.view.valid());
});

test('no stale authority after focus loss, time reversal or invalid current time',async()=>{
  for(const mode of ['focus','clock','rollback']){
    const f=setup();await f.begin();
    if(mode==='focus') f.live=false;
    else f.time=mode==='clock'?NaN:99;
    assert.equal(f.view.valid(),false,mode);
  }
  const f=setup();f.time=NaN;
  await assert.rejects(f.begin(),/stale/i);
  assert.equal(f.view.valid(),false);
});

test('a second request cannot queue extra captures behind a stalled frame',async()=>{
  const f=setup();
  let release;
  f.gate=new Promise(q=>{release=q});
  const a=f.begin();
  try {
    const other=f.view.gameView();
    const refused=await Promise.race([other.then(()=>false,e=>/in flight/.test(e.message)),
      new Promise(resolve=>setImmediate(()=>resolve(false)))]);
    assert.equal(refused,true);
    f.view.clear();
    assert.equal(f.view.valid(),false);
  } finally { release(); }
  await assert.rejects(a,/cancel/);
  assert.equal(f.view.valid(),false);
});

test('a dropped frame gap removes forecasts, advice and permission to dispatch',async()=>{
  const f=setup();
  await f.begin();
  f.time+=250;
  const gap=await f.view.gameView();
  assert.equal(f.view.valid(),false);
  assert.equal(gap.advice,null);
  assert.equal(gap.flow.intervalMs,0);
  f.time+=20;
  await f.view.gameView();
  assert.equal(f.view.valid(),true);
});

test('a held key and mouse are released on the first scene cut',async()=>{
  const f=setup(), events=[];
  const play=createPlay({
    source:'gameView(0,0,79,49,[],40);hold("left");down(12,20);gameView();move(21,22)',
    eyes:q=>{f.time+=17;const r=f.capture(q);f.value=255;return r},
    hand:async q=>{events.push(q.do);return {ok:true}},
    now:()=>f.time,toPoint:(x,y)=>({x,y}),toSeen:p=>p
  });
  const result=await play.run;
  assert.equal(result.ok,false);
  assert.match(result.why,/scene cut/i);
  assert.deepEqual(events,['keydown','down','off']);
});

test('only a verified later observation may fill the visible outcome stage',()=>{
  let t=0;
  const log=createGameTiming({clock:()=>t,limit:2});
  const mark=log.begin();
  assert.equal(mark('dispatch'),false);
  t=2;mark('pixels');t=5;mark('inferred');t=9;mark('dispatch');
  assert.equal(mark('dispatch'),false);
  t=14;mark('ack');
  assert.equal(log.report().stages.visibleOutcome.n,0);
  t=20;mark('visible');
  assert.deepEqual(Object.values(log.report().stages).map(x=>x.p50),[2,3,4,5,6]);
  const late=log.begin();t-=1;
  assert.equal(late('pixels'),false);
  log.begin();
  const r=log.report();
  assert.equal(r.started,3);
  assert.equal(r.retained,2);
  assert.equal(r.stages.visibleOutcome.missing,2);
  assert.equal(r.stages.visibleOutcome.p99,null);
});

test('a delayed model program cannot adopt another foreground window or a moved viewport',async()=>{
  for(const change of [p=>{p.titled='Other'},p=>{p.window={x:4,y:1,w:800,h:500}},
    p=>{p.focus={role:'textbox',frame:{x:1,y:2,w:20,h:10}}}, p=>{p.front={...p.front,pid:91}}]){
    const sent=[];
    const pc=computer({native:{eyes:async()=>({ok:true}),hand:async q=>{sent.push(q.do);return {ok:true}}},deps:{platform:'win32'}});
    try {
      await pc.begin('Play a local practice game');
      const fid=pc.frames.at(-1).frameId;
      change(pc);
      const result=await pc.do('react',{frame_id:fid,when:'program',program:'hold("left")',ms:2000});
      assert.equal(result.ok,false);
      assert.ok(result.stale,result.reason);
      assert.ok(sent.every(k=>k==='off'));
    } finally {await pc.end();}
  }
});

test('preview watches media time, original geometry and broad cuts without retaining pixels',()=>{
  const guard=require('../src/tile-eye').createSceneGuard();
  const data=new Uint8ClampedArray(80*50*4).fill(255);
  const check=(at,media,w=800)=>guard.observe({at,width:80,height:50,data},w,500,media);
  assert.equal(check(0,0),'');
  data.fill(0,0,4*80);
  assert.equal(check(16,.016),'');
  data.fill(0);
  assert.equal(check(32,.032),'scene cut');
  assert.equal(check(48,.048,801),'viewport changed');
  assert.equal(check(64,0,801),'capture discontinuity');
  assert.equal(check(265,.2,801),'capture discontinuity');
  assert.equal(check(281,.3,0),'source unavailable');
  guard.reset();
  assert.equal(check(0,0),'');
});

test('weak observations reset motion learning and cannot keep a detector selection alive',()=>{
  const b=require('../src/visual-decision').createBoxDecision(320,180);
  const target={id:1,x:40,y:40,w:16,h:16,score:.9};
  assert.equal(b.select([target],45,45,0,121),false);
  assert.ok(b.select([target],45,45,0,20));
  const read=(t,score=.9,delay=45)=>b.update([{...target,score}],t,t+20,delay);
  read(20);read(40);
  assert.equal(read(60).action,'aim');
  assert.equal(read(80,.2).why,'weak detection');
  assert.equal(read(100).action,'hold');
  assert.equal(read(120,.9,-1).why,'invalid delay');
  assert.equal(read(180,NaN).why,'weak detection');
  assert.equal(read(300,.2).why,'weak detection');
  assert.equal(read(421).why,'select a new box');
});

test('a linked numeric observation is advisory and speech suspends and revokes it',async()=>{
  const pc=computer(),id='a'.repeat(36);
  const packet={kind:'focus',ageMs:10,width:320,height:180,x:85,y:57,px:90,py:57,
    vx:50,vy:0,confidence:.9,horizonMs:100,radius:7,privateText:'never disclose'};
  try {
    await pc.begin('Watch a practice target');
    assert.equal(pc.loop.observeMotion(packet),false);
    assert.equal(pc.loop.motionLink(id),true);
    assert.equal(pc.loop.observeMotion(packet,id),true);
    assert.match(pc.texts.at(-1),/Advisory sample/);
    assert.doesNotMatch(pc.texts.at(-1),/never disclose/);
    assert.equal(pc.clicks(),0);
    const release=pc.loop.voiceHold();
    assert.equal(pc.loop.observeMotion(packet,id),false);
    assert.equal(pc.loop.motionLink(id),false);
    release();
    assert.equal(pc.loop.motionLink(id,true),false);
    assert.equal(pc.clicks(),0);
  } finally {await pc.end();}
});

test('an observed focus change invalidates the old reply even after the window comes back',async()=>{
  const sent=[];
  const pc=computer({native:{eyes:async()=>({ok:true}),hand:async q=>{sent.push(q.do);return {ok:true}}},deps:{platform:'win32'}});
  try{
    await pc.begin('Play a local game');
    const req={frame_id:pc.frames.at(-1).frameId,when:'program',program:'hold("left")',ms:2000};
    const old=pc.titled;pc.titled='Other';
    assert.equal((await pc.do('react',req)).ok,false);
    pc.titled=old;
    assert.equal((await pc.do('react',req)).ok,false);
    assert.ok(sent.every(k=>k==='off'));
  }finally{await pc.end();}
});

test('post-gap lane evidence helps turns and bounces but indistinguishable paths never authorize a lead',()=>{
  const sample=require('../practice/occlusion-stress.cjs').compare(32,702053,2.5);
  for(const key of ['turn','bounce']){
    assert.ok(sample[key].passes>=28);
    assert.equal(sample[key].trustedWrong,0);
    assert.ok(sample[key].trustedTotal>0);
  }
  assert.equal(sample.indistinguishable.trustedTotal,0);
});
