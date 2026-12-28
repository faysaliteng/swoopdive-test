'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMotionEye}=require('../src/motion-eye');
const {createMotionCoach}=require('../src/motion-coach');
function frame(at,left,second) {
  const data=new Uint8ClampedArray(320*180*4);
  for(const x of [left,second])if(Number.isFinite(x)){
    for(let y=55;y<71;y++)data.fill(255,(y*320+x)*4,(y*320+x+16)*4);
  }
  return {at,width:320,height:180,data};
}
test('steady slow video learns a unique fast solid target over straddled deadlines',()=>{
  for(const interval of [100,125,150]){
    const eye=createMotionEye(),coach=createMotionCoach();
    for(let i=0;i<12;i++){
      const x=22+19*i;
      const scene=eye.update(frame(interval*i,x));
      const pred=coach.update(scene,{delayMs:65});
      if(i>=6){
        assert.equal(scene.tracks.length,1);
        assert.equal(scene.tracks[0].id,1);
        assert.equal(pred.tracks.length,1);
        assert.ok(pred.tracks[0].usable);
        assert.ok(Math.abs(pred.tracks[0].px-x-8-19*pred.horizonMs/interval)<1);
      }
    }
  }
});
test('first-velocity expansion is unavailable to ambiguous same-color components',()=>{
  const eye=createMotionEye();
  eye.update(frame(0,10,220));
  const initial=eye.update(frame(100,33,243));
  const later=eye.update(frame(200,56,266));
  assert.equal(initial.tracks.length,2);
  for(const first of initial.tracks){
    assert.equal(later.tracks.find(t=>t.id===first.id).state,'lost');
  }
});
test('a capture gap invalidates the slow-cadence confidence history',()=>{
  const eye=createMotionEye(),coach=createMotionCoach();
  for(let i=0;i<10;i++)coach.update(eye.update(frame(i*100,10+7*i)));
  const packet=coach.update(eye.update(frame(1300,101)));
  assert.equal(packet.reset,true);
  assert.deepEqual(packet.tracks,[]);
});
test('large color changes reject stale tracks even when early cut detection skips image rows',()=>{
  const eye=createMotionEye();
  eye.update(frame(0,30));
  eye.update(frame(40,34));
  const white=frame(80,38);white.data.fill(255);
  assert.equal(eye.update(white).cut,true);
  const black=frame(120,0);black.data.fill(0);
  assert.equal(eye.update(black).cut,true);
  assert.equal(eye.update(frame(160,45)).tracks.length,1);
});
