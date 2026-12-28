'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createPilot,createArena}=require('../src/arena-pilot');
const {trial}=require('../practice/arena-pilot');

function input(at,fields={},delayMs=0){
  const t={id:1,x:260,y:90,px:260,py:90,vx:0,vy:0,radius:3,confidence:.95,w:16,h:16,usable:true,...fields};
  const data=new Uint8ClampedArray(320*180*4);
  for(let i=255;i<=265;i++)for(let j=85;j<=95;j++) data.set([46,206,255,255],4*(j*320+i));
  return {at,packet:{width:320,height:180,tracks:[t],horizonMs:delayMs+16},data,delayMs};
}

test('Relay has no access to hidden targets when pixels, identity or forecasts are missing',()=>{
  const board=createArena({seed:7});
  for(let i=0;i<30;i++){
    const at=i*16;
    board.render(at);
    const args=input(at); args.data.fill(0);
    const result=board.step(args);
    assert.equal(result.waiting,true);
    assert.deepEqual(result.cursor,{x:160,y:90,vx:0,vy:0});
  }
  for(const fields of [{identityUncertain:true},{ambiguous:true},{usable:false},{radius:100},{confidence:.02}]){
    assert.equal(createPilot().step(input(0,fields)).goal,null);
  }
  assert.throws(()=>board.step(input(29*16)),/Render/);
});

test('Relay observes reaction delay, velocity and acceleration caps and clears stale goals',()=>{
  const pilot=createPilot();
  let prev={vx:0,vy:0};
  for(let i=0;i<14;i++){
    const t=pilot.step(input(i*16,{},64));
    assert.equal(t.waiting,i<4);
    assert.ok(Math.hypot(t.cursor.vx,t.cursor.vy)<=290+.0001);
    assert.ok(Math.hypot(t.cursor.vx-prev.vx,t.cursor.vy-prev.vy)<=2450*.016+.0001);
    prev=t.cursor;
  }
  assert.ok(prev.vx>200);
  assert.equal(pilot.step(input(224,{identityUncertain:true},64)).waiting,true);
  assert.equal(pilot.step(input(600,{},64)).waiting,true);
  pilot.reset();
  assert.equal(pilot.step(input(610,{},64)).cursor.x,160);
});

test('Relay uses the browser script without a Node module or native control bindings',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const sandbox={};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/arena-pilot'),'utf8'),sandbox);
  const arena=sandbox.GlintArena.createArena();
  const start=arena.render(0).slice();
  const next=arena.render(33).slice();
  assert.notDeepEqual(start,next);
  arena.reset();
  assert.deepEqual(start,arena.render(0));
});

test('Relay real pixel replay beats an idle ring on the same visible board',()=>{
  const result=trial(6521,70);
  assert.equal(result.frames,480);
  assert.ok(result.held>0 && result.held<result.frames);
  assert.ok(result.pilot.score>result.idle.score);
  assert.ok(result.pilot.catches>0);
});
