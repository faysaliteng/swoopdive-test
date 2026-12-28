'use strict';
// Replay the local Relay board. Controllers only receive visible pixels,
// timestamped track forecasts and their own cursor state.
const {createArena}=require('../src/arena-pilot');
const {createMotionEye}=require('../src/motion-eye');
const {createMotionCoach}=require('../src/motion-coach');
const {distribution}=require('../src/latency');
const {strict:assert}=require('node:assert');
function trial(seed,delayMs,hz=60){
  const local=createArena({seed}),control=createArena({seed});
  const eye=createMotionEye({horizonMs:80,maxTracks:16}),coach=createMotionCoach({reflect:true});
  const timings=[];
  let active,stationary,held=0;
  for(let i=0;i<8*hz;i++){
    const at=1000*i/hz;
    const data=local.render(at);
    const pixels=control.render(at);
    assert.deepEqual(data,pixels);
    const started=performance.now();
    const scene=eye.update({at,width:320,height:180,data});
    const packet=coach.update(scene,{delayMs,frameLocked:true});
    active=local.step({at,packet,data,delayMs});
    timings.push(performance.now()-started);
    if(active.waiting)held++;
    stationary=control.step({at,packet:null,data:pixels,delayMs});
  }
  const stats=({score,catches,crashes})=>({score,catches,crashes});
  return {seed,delayMs,hz,frames:active.frames,held,pilot:stats(active),idle:stats(stationary),processingMs:distribution(timings)};
}
if(require.main===module){
  const results=[];
  for(const delay of [0,70,150])for(const seed of [6521,71291,94633,204587])results.push(trial(seed,delay));
  const summary=[0,70,150].map(delayMs=>{
    const group=results.filter(x=>x.delayMs===delayMs);
    const sum=fn=>group.reduce((v,x)=>v+fn(x),0);
    const stats=which=>({score:sum(x=>x[which].score),catches:sum(x=>x[which].catches),crashes:sum(x=>x[which].crashes)});
    return {delayMs,frames:sum(x=>x.frames),held:sum(x=>x.held),pilot:stats('pilot'),idle:stats('idle')};
  });
  console.log(JSON.stringify({scope:'Local 320 × 180 rendered pixel input, 60 Hz simulated timestamps. Each trial lasts eight seconds. Tag +10 and collision -5, with 650 ms cooldown. Idle ring stays at center. Held means no reliable pursuit command. Processing includes tracking, prediction, planning, physics and scoring, excluding pixel rendering or display.',summary,results},null,2));
}
module.exports={trial};
