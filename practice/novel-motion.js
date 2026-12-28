'use strict';
// Independent, forward-only paired test. Feed the exact same pixel-derived
// observations to two frozen controllers. No trajectory data is supplied.
// Usage: node practice/novel-motion.js PATH_TO_PREVIOUS_MOTION_COACH_JS
const assert=require('node:assert/strict');
const path=require('node:path');
const {createMotionEye}=require('../src/motion-eye');
const current=require('../src/motion-coach');
if (!process.argv[2]) throw Error('Supply a trusted previous motion-coach.js as the first argument.');
const previous=require(path.resolve(process.argv[2]));
assert.notEqual(current.createMotionCoach,previous.createMotionCoach);
const seeds=[671819,443269,572827,184273,793451,937003,224057,320483];
const width=320,height=180,radius=8,hz=60,frames=240;
const timing=[70,150].map(delayMs=>({delayMs,lag:Math.ceil(delayMs*hz/1000)}));
function prng(seed){
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}
function trial(kind,seed) {
  const random=prng(seed);
  const jitter=prng(seed^0x923b);
  const pixels=new Uint8ClampedArray(width*height*4);
  const vision=createMotionEye({horizonMs:80});
  const pairs=timing.map(({delayMs,lag})=>({
    delayMs,lag,agents:[previous,current].map(m=>({
      coach:m.createMotionCoach({reflect:true}),queue:[],hits:0,held:0
    }))
  }));
  let x=70+random()*180,y=48+random()*84,angle=random()*2*Math.PI;
  let speed=170+110*random(),turn=0,next=0;
  for(let i=0;i<frames;i++){
    if(i>=next){
      // Steering acceleration is piecewise constant. Speed shifts have a
      // separate clock in their own trial. The control receives a fresh
      // independent velocity direction every tick, unknown to the estimator.
      next=i+13+Math.floor(29*random());
      if(kind==='kicks') {next=i+1; speed=510+160*random(); angle=2*Math.PI*random();}
      if(kind==='turns'||kind==='mixed') turn=(2*random()-1)*7.5;
      if(kind==='speed'||kind==='mixed') speed=80+335*random();
    }
    angle+=turn/hz;
    x+=speed*Math.cos(angle)/hz;
    y+=speed*Math.sin(angle)/hz;
    if(x<radius || x>width-radius){
      x=x<radius?2*radius-x:2*(width-radius)-x;
      angle=Math.PI-angle;
    }
    if(y<radius || y>height-radius){
      y=y<radius?2*radius-y:2*(height-radius)-y;
      angle=-angle;
    }
    // The renderer adds independent spatial jitter to both coordinates.
    // The scorer keeps the true position separate.
    const noise=kind==='mixed'?2:1;
    const cx=Math.round(x+(2*jitter()-1)*noise),cy=Math.round(y+(2*jitter()-1)*noise);
    pixels.fill(0);
    for(let j=-radius;j<=radius;j++)for(let k=-radius;k<=radius;k++){
      if(j*j+k*k>radius*radius || cy+j<0 || cy+j>=height || cx+k<0 || cx+k>=width)continue;
      const p=((cy+j)*width+cx+k)*4;
      pixels[p]=227; pixels[p+1]=189; pixels[p+2]=84; pixels[p+3]=255;
    }
    const scene=vision.update({width,height,at:1000*i/hz,data:pixels});
    for(const t of scene.tracks) Object.freeze(t);
    Object.freeze(scene.tracks);
    Object.freeze(scene);
    for(const {agents,lag} of pairs)for(const a of agents){
      const packet=a.coach.update(scene,{delayMs:1000*(lag-1)/hz,computeMs:0});
      const target=packet.tracks.length===1&&packet.tracks[0].usable ? packet.tracks[0] : null;
      a.queue.push(target);
      const due=a.queue.length>lag?a.queue.shift():null;
      if(!due)a.held++;
      else if(Math.hypot(x-due.px,y-due.py)<=12)a.hits++;
    }
  }
  return pairs.map(({delayMs,lag,agents})=>({
    kind,seed,delayMs,lag,frames,
    before:agents[0].hits,after:agents[1].hits,
    beforeHeld:agents[0].held,afterHeld:agents[1].held
  }));
}
const trials=[],summary=[];
for(const kind of ['turns','speed','mixed','kicks']){
  for(const seed of seeds)trials.push(...trial(kind,seed));
  for(const {delayMs,lag} of timing){
    const rows=trials.filter(t=>t.kind===kind&&t.delayMs===delayMs);
    const total={kind,delayMs,lag,frames:0,before:0,after:0,beforeHeld:0,afterHeld:0};
    for(const r of rows)for(const k of ['frames','before','after','beforeHeld','afterHeld'])total[k]+=r[k];
    summary.push(total);
  }
}
console.log(JSON.stringify({
  scope:'Synthetic pixel observations shared by both predictors at 60 Hz. Each target is a reflecting disk. Nominal 70 ms rounds up to 5 ticks (83.33 ms), 150 ms is 9 ticks. Hits require center error at most 12 px against true unjittered positions. Startup and abstentions count as misses. Held counts frames with no due usable prediction. Latency is simulated. No online game or hardware used.',
  families:'Seeded angular rate changes, speed steps, both combined, and unpredictable independent velocity kicks each tick. Rendering adds up to 1 px spatial jitter per axis (2 px in mixed).',
  seeds,hz,framesPerTrial:frames,uniqueFrames:frames*seeds.length*4,summary,trials
},null,2));
