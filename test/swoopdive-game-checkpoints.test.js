'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGameView}=require('../src/game-view');
const {createGameTiming}=require('../src/latency');
const {createWallClock,virtualPlan}=require('../practice/game-bench/wall-clock.cjs');
const {checkpoints,playObserved}=require('../practice/game-bench/checkpoints.cjs');

const args=[0,0,299,159,[],40,[],'Drone Delivery'];
function aircraft(){
  const p=Buffer.alloc(300*160*3);
  const paint=(x,y,w,h,r,g,b)=>{
    for(let i=y;i<y+h;i++)for(let j=x;j<x+w;j++)p.set([r,g,b],3*(300*i+j));
  };
  paint(0,0,300,160,189,169,150);
  paint(140,73,20,6,255,210,25);
  paint(143,89,14,7,232,99,31);
  paint(144,0,12,24,235,191,70);
  return p;
}
function rig(opts={}) {
  let n=0,s={now:20,at:20,active:true,answer:null,events:[],image:aircraft().toString('base64')};
  const view=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,
    active:()=>s.active,now:()=>s.now,practiceObserver:true,timing:createGameTiming(),
    observe:v=>s.events.push(v.frame),
    capture:async q=>{
      const answer=s.answer;
      const record={frame:++n,at:s.at,saw:[{...q.ask[0].part,rgb:s.image}]};
      return answer?answer(record):record;
    },...opts});
  return {view,s,step:delta=>{s.at+=delta;s.now=s.at;}};
}
test('passive samples never become a suggestion, skip the adviser and revoke the previous lease',async()=>{
  for(const practiceObserver of [false,null,1,'yes'])assert.equal(rig({practiceObserver}).view.observeOnly,undefined);
  const {s,view:v,step}=rig();
  assert.equal((await v.gameView(...args)).advice.state,'hold');
  assert.ok(v.valid());
  assert.ok(v.trace());
  step(40);
  let deliver;
  s.answer=record=>new Promise(r=>{deliver=()=>r(record);});
  const read=v.observeOnly();
  assert.equal(v.valid(),false);
  assert.equal(v.trace(),null);
  await assert.rejects(v.gameView(),/in flight/);
  deliver();
  assert.deepEqual(await read,{frame:2,ageMs:0});
  assert.equal(v.valid(),false);
  assert.equal(v.trace(),null);
  assert.deepEqual(s.events,[1]);
  // The checkpoint contains no aircraft. Running the adviser there would
  // have reset its two-frame precondition before the next suggestion.
  s.answer=r=>{r.saw[0].rgb=Buffer.alloc(300*160*3,Buffer.from([189,169,150])).toString('base64');return r;};
  step(25);
  await v.observeOnly();
  s.answer=null;
  step(35);
  const next=await v.gameView();
  assert.equal(next.advice.state,'suggest');
  assert.deepEqual(next.advice.keys,['w','up']);
  assert.ok(v.valid(next.advice));
  assert.deepEqual(s.events,[1,4]);
});
test('a passive sample cannot revive a lost view or hide a real scene cut',async()=>{
  for(const kind of ['stale','repeat','masked','moved','clock','cut','gap','canceled','budget']){
    const {view:v,step,s}=rig({endsAt:kind==='budget'?50:Infinity});
    await v.gameView(...args);
    step(kind==='gap'?220:40);
    if(kind==='stale')s.now+=121;
    if(kind==='clock')s.now--;
    if(kind==='cut')s.image=Buffer.alloc(300*160*3).toString('base64');
    s.answer=r=>{
      if(kind==='masked')delete r.saw[0].rgb;
      if(kind==='moved')r.saw[0].x++;
      if(kind==='repeat')r.frame--;
      if(kind==='canceled')s.active=false;
      return r;
    };
    await assert.rejects(v.observeOnly(),kind==='cut'?/scene cut/:kind==='gap'?/discontinuity/:Error);
    assert.equal(v.valid(),false);
    assert.equal(v.trace(),null);
    await assert.rejects(v.gameView(),/First call/);
    assert.deepEqual(s.events,[1]);
  }
});
test('only an established automatic unseeded practice adviser has checkpoints',async()=>{
  for(const start of [null,[...args.slice(0,4),[[10,11]],...args.slice(5)],[...args.slice(0,7),'Rail Runner'],[...args.slice(0,7),'Coast Race'],
    [...args.slice(0,7),'@motion/follow/green'],[...args,[5,6]]]){
    const {view:v,step}=rig();
    if(start)await v.gameView(...start);
    step(40);
    await assert.rejects(v.observeOnly(),/established/);
    assert.equal(v.valid(),false);
  }
});
test('physics, input order and release ticks stay fixed even when observation refuses the rest',async()=>{
  const plan=virtualPlan({kind:'keys',keys:['left'],ms:100,rest:125});
  for(const fail of [false,true]){
    const events=[];
    let time=0;
    const game={
      apply(q){events.push([q.keys.length?'down':'up',time]);return q.keys.length;},
      tick(n){time+=n;}
    };
    const observing=playObserved(plan,game,checkpoints(6,async()=>{
      events.push(['passive',time]);
      if(fail)throw Error('observation refused');
    }));
    if(fail)await assert.rejects(observing,/refused/);
    else assert.equal(await observing,1);
    assert.deepEqual(events,[['down',0],['up',12],['passive',12],...fail?[]:[['passive',18],['passive',24]]]);
    assert.equal(time,fail?12:plan.ticks);
  }
  for(const interval of [0,-5,1,1.5,13,'6',NaN])assert.throws(()=>checkpoints(interval,()=>{}));
});
test('elapsed checkpoints never delay release or queue missed samples',async()=>{
  const events=[];
  let time=0;
  const pace=createWallClock({tick(){},done:false},1,{now:()=>time,sleep:async d=>{time+=d;}});
  const observe=checkpoints(4,async()=>{
    events.push(['passive',time]);
    assert.equal(pace.capture(),time);
    time+=115;
  });
  assert.equal(pace.capture(),0);
  const plan=virtualPlan({kind:'keys',keys:['up'],ms:100,rest:100});
  await pace.play(plan,q=>{events.push([q.keys.length?'down':'up',time]);return 1;},observe);
  assert.deepEqual(events,[['down',0],['up',100],['passive',100]]);
  assert.equal(time,215);
  pace.capture();
  await pace.hold(12,observe);
  assert.deepEqual(events.slice(3),[['passive',249]]);
  assert.equal(pace.report().releaseLatenessMs.p99,0);
});
