'use strict';
// Paired causal replay. A miss or refusal gets no point. Controllers get the same
// accepted tracks and act after exactly the same number of simulated frame ticks.
const {createMotionEye} = require('../src/motion-eye');
const {createMotionCoach} = require('../src/motion-coach');
const {distribution} = require('../src/latency');
const width=320,height=180;
const fold=(p,d)=>10+d-Math.abs((p%(2*d)+2*d)%(2*d)-d);
function replay(hz,delayMs,kind) {
  const data=new Uint8ClampedArray(width*height*4);
  const eye=createMotionEye({horizonMs:80});
  const model=createMotionCoach({reflect:true});
  const ms=1000/hz, lag=Math.max(1,Math.ceil(delayMs/ms));
  const r={hz,delayMs,kind,frames:hz*5,lagFrames:lag,held:0,latest:0,velocity:0,adaptive:0,modes:[0,0,0,0,0]};
  const pending=[],times=[];
  for(let i=0;i<r.frames;i++){
    const at=i*ms, t=at/1000;
    const turn=kind==='curved';
    const novel=kind==='irregular';
    const x=Math.round(fold(31+240*t+(turn?30*Math.sin(8*t):novel?23*Math.sin(3.1*t+1.3*t*t):0),300));
    const y=Math.round(fold(18+114*t+(turn?42*Math.sin(6*t):novel?18*Math.cos(10.45*t)+37*Math.sin(2.2*t):0),160));
    data.fill(0);
    for(let j=-10;j<=10;j++) for(let k=-10;k<=10;k++) {
      if(j*j+k*k>100 || x+k>=width || y+j>=height) continue;
      const idx=((y+j)*width+x+k)*4;
      data.set([75,213,254,255],idx);
    }
    const start=performance.now();
    const scene=eye.update({width,height,at,data});
    // Model action delay plus one tick in the horizon, rounded here to exactly
    // the same actuation time for every method. Runtime measured separately.
    const p=model.update(scene,{delayMs:(lag-1)*ms,computeMs:0});
    times.push(performance.now()-start);
    const a=p.tracks.length===1 && p.tracks[0].usable ? p.tracks[0] : null;
    if(a) r.modes[a.mode]++; else r.held++;
    pending.push(a);
    if(pending.length<=lag) continue;
    const prev=pending.shift();
    if(!prev) continue;
    const isHit=(px,py)=>Number(Math.hypot(px-x,py-y)<=12);
    r.latest+=isHit(prev.x,prev.y);
    r.velocity+=isHit(fold(prev.x+prev.vx*lag/hz-10,300),fold(prev.y+prev.vy*lag/hz-10,160));
    r.adaptive+=isHit(prev.px,prev.py);
  }
  return {...r,processingMs:distribution(times)};
}
if(require.main===module){
  const tests=[];
  for(const hz of [30,60,120]) for(const d of [70,150]) for(const k of (process.argv.includes('--holdout')?['irregular']:['straight','curved'])) tests.push(replay(hz,d,k));
  console.log(JSON.stringify({scope:'Simulated 320x180 frames at nominal rates. Every frame counts, including startup and abstention. Success within 12 pixels. The controllers share a confidence gate and know only that the arena reflects. Processing excludes rendering and capture.',tests},null,2));
}
module.exports={replay};
