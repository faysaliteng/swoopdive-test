'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createMotionCoach, observation} = require('../src/motion-coach');

function input(at, x, y, extra={}) {
  return {at,width:640,height:360,tracks:[{
    id:2, x,y,w:18,h:18,vx:0,vy:0,confidence:.95, uncertainty:1,
    state:'visible', ageMs:at+80,lastSeenAt:at,...extra
  }]};
}

test('shortened deadlines are evaluated without waiting for old slow forecasts',()=>{
  const c=createMotionCoach();
  c.update(input(0,100,100),{delayMs:180});
  for(const t of [16,32,48]) c.update(input(t,100,100),{delayMs:0});
  const ready=c.update(input(64,100,100),{delayMs:0});
  assert.equal(ready.horizonMs,16);
  assert.equal(ready.tracks[0].usable,true);
});

test('the non-reflecting predictor follows a turning target from jittered centers alone',()=>{
  const c=createMotionCoach();
  const point=ms=>[220+42*Math.cos(ms*.008),165+30*Math.sin(ms*.008)];
  let checked=0,hits=0,wave=0;
  for(let i=0,t=0;i<160;i++,t+=i%3===0?18:15){
    const [x,y]=point(t);
    const result=c.update(input(t,Math.round(x),Math.round(y)),{delayMs:90});
    if(t<850)continue;
    checked++;
    const a=result.tracks[0], [futureX,futureY]=point(t+result.horizonMs);
    if(a.mode===4)wave++;
    if(a.usable && Math.hypot(a.px-futureX,a.py-futureY)<=10)hits++;
  }
  assert.ok(wave>checked*.75, 'a turning forecast must beat zero reported velocity');
  assert.ok(hits>checked*.7, 'turning coverage '+hits+'/'+checked);
});

test('a discontinuity or identity warning cannot retain control authority',()=>{
  const coach=createMotionCoach({reflect:true});
  for(let t=0;t<900;t+=20) coach.update(input(t,150+60*Math.sin(t/120),100));
  assert.equal(observation(coach.update(input(900,170,100,{identityUncertain:true}))),null);
  assert.equal(observation(coach.update(input(920,180,110))),null);
  assert.equal(observation(coach.update({...input(940,190,120),cut:true})),null);
  assert.equal(observation(coach.update(input(960,200,130))),null);
});
