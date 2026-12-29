'use strict';
require('./helpers/seal');
// Controlled clocks only. These are scheduling tests, never real game scores.
const test=require('node:test');
const assert=require('node:assert/strict');
const {evaluate,outcome,wallOption,profileFor}=require('../practice/game-bench/measured.cjs');
const {createWallClock,virtualPlan}=require('../practice/game-bench/wall-clock.cjs');
const {input}=require('../practice/game-bench/learn-r6.cjs');
const {choices}=require('../practice/game-bench/controls-r6.cjs');

function fixture({seconds=1,advance=n=>n,winAt=Infinity}={}){
  let t=1000,frames=0;
  const game={
    get done(){return frames>=winAt;},
    tick(n){
      assert.ok(n>0&&Number.isInteger(n));
      frames=Math.min(frames+n,winAt);
      assert.ok(frames<=Math.floor((t-1000)*.12),'physics ran ahead of the clock');
    }
  };
  const pace=createWallClock(game,seconds,{now:()=>t,sleep:async n=>{
    assert.ok(n>0&&n<=17,'wait skipped an entire service pulse');
    t+=advance(n);
  }});
  return {pace,game,jump(ms){t+=ms;},get frames(){return frames;}};
}
const key=(ms=50,rest=25)=>virtualPlan({kind:'keys',keys:['up'],ms,rest});

test('wall mode requires an explicit positive whole-second budget',async()=>{
  assert.deepEqual(wallOption(),{});
  assert.deepEqual(wallOption('--wall-seconds=30'),{wallSeconds:30});
  for(const flag of ['--wall','--wall-seconds=0','--wall-seconds=1.5','--wall-seconds=601']){
    assert.throws(()=>wallOption(flag));
  }
  for(const wallSeconds of [0,1.5,NaN,null,'30',601]){
    await assert.rejects(evaluate('',2,1,{wallSeconds}),/Invalid wall budget/);
  }
});

test('the 65 control vocabularies use the original callback order and rounded durations',()=>{
  for(let id=1;id<=65;id++){
    for(const choice of choices(id)){
      const events=[];
      let ticks=0;
      input(choice,{tick:n=>{ticks+=n;},apply:action=>{events.push({tick:ticks,action});return 1;}});
      assert.deepEqual(virtualPlan(choice),{ticks,events});
    }
  }
});

test('render and inference consume physics time before dispatch, including early timer wakes',async()=>{
  const f=fixture({advance:n=>Math.max(.5,n-2)}),actions=[];
  const {pace}=f;
  assert.equal(pace.capture(),0);
  f.jump(50.5);
  pace.sync();
  assert.equal(f.frames,6);
  assert.equal(await pace.play(key(),action=>{actions.push([f.frames,action.keys]);return 1;}),2);
  assert.deepEqual(actions,[[6,['ArrowUp']],[12,[]]]);
  assert.equal(f.frames,15);
  f.jump(20);
  pace.capture();
  const r=pace.report();
  assert.equal(r.frameIntervalMs.n,1);
  assert.equal(r.framesLateOverOneTick,1);
  assert.ok(r.frameLatenessMs.p99>=20);
  assert.ok(r.missedServicePulses>=2);
});

test('an overdue release is delivered once, with elapsed catch-up and no frame backlog',async()=>{
  const f=fixture({advance:n=>n+350}),events=[];
  f.pace.capture();
  await f.pace.play(key(100,50),action=>{events.push(action);return 1;});
  f.pace.capture();
  const r=f.pace.report();
  assert.equal(events.length,2);
  assert.equal(f.frames,44);
  assert.equal(r.releaseLatenessMs.n,1);
  assert.ok(r.releaseLatenessMs.p50>=266);
  assert.equal(r.frameLatenessMs.n,2);
  assert.equal(r.framesLateOverOneTick,1);
  assert.ok(r.missedServicePulses>=20);
});

test('a late decision cannot start a gesture beyond the budget or advance past the cap',async()=>{
  const f=fixture();
  f.pace.capture();
  f.jump(960);
  f.pace.sync();
  assert.equal(await f.pace.play(key(100,0),()=>assert.fail('late input')),0);
  assert.equal(f.frames,120);
  assert.equal(f.pace.capture(),null);
  f.jump(1000);
  f.pace.sync();
  assert.equal(f.frames,120);
  assert.ok(f.pace.report().wallOverrunMs>=1000);
});

test('a renderer win during a hold ends the action before any delayed callback',async()=>{
  const f=fixture({winAt:8}),events=[];
  f.pace.capture();
  await f.pace.play(key(850,2925),action=>{events.push(action);return 1;});
  assert.equal(events.length,0,'an action longer than the budget must not start');
  assert.equal(f.frames,8);
  assert.equal(f.pace.active(),false);
  const g=fixture({seconds:5,winAt:8});
  g.pace.capture();
  await g.pace.play(key(850,2925),action=>{events.push(action);return 1;});
  assert.equal(events.length,1);
  assert.equal(g.frames,8);
  assert.equal(g.pace.active(),false);
  assert.ok(g.pace.elapsed()<100);
});

test('a hold waits for a new observation, with no unsolicited virtual input',async()=>{
  const f=fixture();
  f.pace.capture();
  f.jump(33);
  f.pace.sync();
  await f.pace.hold();
  assert.ok(f.pace.capture()>=133);
  assert.equal(f.pace.report().releaseLatenessMs.n,0);
  assert.equal(f.pace.report().framesLateOverOneTick,0);
});

test('fast profiles charge rendering to the next observation interval without a backlog',async()=>{
  const {observationTicks}=require('../src/game-visual-policy');
  const ticks=observationTicks('Rail Runner');
  assert.equal(ticks,4);
  assert.equal(observationTicks('unknown'),12);
  const f=fixture();
  f.pace.capture();
  f.jump(26);
  await f.pace.hold(ticks);
  const second=f.pace.capture();
  assert.ok(second>=1000/30&&second<35);
  f.jump(89);
  await f.pace.hold(ticks);
  assert.equal(f.pace.capture(),second+89);
  await f.pace.hold(ticks);
  assert.ok(f.pace.capture()>=second+89+1000/30);
  assert.equal(f.pace.report().framesLateOverOneTick,1);
  assert.equal(f.pace.report().releaseLatenessMs.n,0);
  for(const n of [0,null,'4',NaN,1.1,13])await assert.rejects(f.pace.hold(n),/interval/);
});

test('input, time and progress alone cannot count as a verified win',()=>{
  assert.equal(outcome({commands:0,win:true}),'no input');
  assert.equal(outcome({commands:10,progress:1,win:false}),'partial');
  assert.equal(outcome({commands:10,win:true,error:'lost frame'}),'failure');
  assert.equal(outcome({commands:10,win:true}),'win');
});

test('cold WebGL setup is charged to physics before a fresh model frame',()=>{
  const f=fixture();
  f.game.pixels=dt=>{assert.equal(dt,0);f.jump(400);};
  f.pace.prime();
  const startup=f.pace.report();
  assert.equal(startup.rendererPrimingMs,400);
  assert.equal(startup.frameLatenessMs.n,0);
  assert.equal(f.frames,48);
  assert.equal(f.pace.capture(),400);
  assert.equal(f.pace.report().frameLatenessMs.p50,400);
  const g=fixture();
  g.game.pixels=()=>g.jump(1100);
  g.pace.prime();
  assert.equal(g.frames,120);
  assert.equal(g.pace.capture(),null);
});

test('practice heuristics and the three frozen weight sources remain distinguishable',()=>{
  assert.equal(profileFor('Air Hockey'),'game-hockey.json');
  assert.equal(profileFor('Fruit Storm'),'game-fruit.json');
  assert.equal(profileFor('Table Tennis'),'game-visual-policy.js');
  const {specialist}=require('../src/game-visual-policy');
  for(const [name,kind] of [['Table Tennis','rapid'],['Slalom','navigation'],['Drone Delivery','flight'],
    ['Brick Breaker','motion'],['Tactics','puzzle'],['Dungeon Crawl','exploration'],['Tower Defense','rapid'],
    ['Marble Maze','path'],['Big Fish, Small Fish','path']]){
    assert.equal(specialist(name).source,'game-'+kind+'-policy.js');
  }
  assert.equal(profileFor('Meteor Belt'),'game-policies.json');
  assert.equal(profileFor('Mole Patrol'),'game-visual-policy.js');
  assert.equal(profileFor('City Shield'),'game-visual-policy.js');
});
