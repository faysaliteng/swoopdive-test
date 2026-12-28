'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createMotionCoach,observation}=require('../src/motion-coach');
const track=(at,opts={})=>({at,width:320,height:180,tracks:[{id:1,x:20+.2*at,y:60,
  w:20,h:20,vx:200,vy:0,confidence:.85,uncertainty:2,state:'visible',ageMs:at+50,lastSeenAt:at,...opts}]});
function warm(opts={},config={}) {
  const model=createMotionCoach(config);
  let out;
  for(let i=0;i<21;i++) out=model.update(track(20*i,opts),{delayMs:60,computeMs:0});
  return {model,out};
}
test('prediction uses the p90 cadence and measured cost, and learns from late errors',()=>{
  const {model,out}=warm();
  assert.equal(out.horizonMs,80); assert.equal(out.tracks[0].mode,1);
  assert.equal(out.tracks[0].px,116);
  assert.equal(out.tracks[0].usable,true);
  assert.equal(model.update(track(420),{delayMs:500,computeMs:5}).horizonMs,220);
  assert.equal(warm({x:33}).out.tracks[0].mode,0);
});
test('uncertain identity, lost tracks, cuts, reordered timestamps and missed frames abstain',()=>{
  for(const opts of [{ambiguous:true},{identityUncertain:true},{state:'lost'},{lastSeenAt:0},{confidence:.2},{vx:NaN}]) {
    const {model}=warm();
    assert.deepEqual(model.update(track(420,opts)).tracks,[]);
    assert.equal(model.update(track(440)).tracks[0].usable,false);
  }
  for(const frame of [track(400),track(200),track(820),{...track(420),cut:true},{...track(420),width:315}]) {
    const {model}=warm();
    assert.equal(model.update(frame).reset,true);
  }
});
test('a practice wall is opt-in, ordinary projections beyond the preview are withheld',()=>{
  const pos=at=>track(at,{x:220+.2*at});
  for(const reflect of [false,true]) {
    const c=createMotionCoach({reflect});
    let p;
    for(let i=0;i<=21;i++) p=c.update(pos(20*i),{delayMs:70});
    assert.equal(p.tracks[0].usable,reflect);
  }
});
test('model projection rejects free text, stale and non-numeric observations',()=>{
  const {out}=warm();
  out.tracks[0].extra='source title';
  out.caption='directions';
  assert.doesNotMatch(JSON.stringify(observation(out)),/title|directions/);
  assert.deepEqual(observation(observation(out)),observation(out));
  out.tracks[0].id='command';
  assert.equal(observation(out),null);
  assert.equal(observation(null),null);
});
test('the packaged browser script is identical to the tested modules',()=>{
  const bytes=require('node:fs').readFileSync(require.resolve('../app/ui/vision-api.js'),'utf8');
  assert.equal(bytes,require('../practice/build-vision').bundle());
});
