'use strict';
const { createTracks } = require('../src/plays');
const { isStop } = require('../app/lib/words');
const { createPolicy, gridStep, advance, steering } = require('./policies');

function rng(seed) {
  let n = seed >>> 0;
  return () => { n = (Math.imul(n,1664525) + 1013904223) >>> 0; return n/4294967296; };
}
function flash(seed, respond = ({color}) => color === 'teal' ? 'space' : null) {
  const random = rng(seed); const at = Math.floor(400 + random()*900);
  let first = null;
  for (let time = 0; time <= 1600; time += 16) {
    const color = time >= at && time < at + 72 ? 'teal' : random()<0.1 ? 'amber' : 'navy';
    const action = respond(Object.freeze({time,color}));
    if (action) { first = {time,action}; break; }
  }
  const latency = first ? first.time-at : null;
  return {pass:!!first && first.action === 'space' && latency >= 0 && latency < 72, latency};
}
const target = (x,y) => ({x,y,w:12,h:12,size:144});
function coverage(seed) {
  const random = rng(seed); const phase = random()*Math.PI, speed = 0.035 + random()*0.03;
  const track = createTracks(); let covered = 0; let x = 0;
  for (let i=0;i<180;i++) {
    const center = 100+60*Math.sin(phase+i*speed);
    if (Math.abs(x-center)<=8) covered++;
    const [seen] = track([target(Math.round(center),10)],i*20);
    x = seen.x + seen.vx*0.02;
  }
  return {fraction:covered/180, pass:covered>=162};
}
// Identity and the hidden part of each path stay inside the scorer. Both
// algorithms receive the very same immutable, shuffled visible detections.
function paths(seed,kind='cross') {
  const random = rng(seed); const delta = 1.4+random()*1.3;
  return Array.from({length:96},(_,i) => {
    const hidden = i>=43 && i<=50;
    const dx = (i-47)*delta;
    const x = kind === 'bounce' ? -Math.abs(dx) : kind === 'turn' && i>=47 ? -dx*0.6 : dx;
    const items = hidden ? [] : [target(150+x,20),target(150-x,22)];
    const reverse = random()<0.5;
    if (reverse) items.reverse();
    return {time:i*20, oracle:reverse ? 1 : 0, items:Object.freeze(items.map(Object.freeze))};
  });
}
function crossing(frames,method,measure = null) {
  const track = createTracks({method}); let last, initial, switches = 0, wrong = 0, observed = 0;
  for (const {items,time,oracle} of frames) {
    const t = performance.now(); const seen = track(items,time);
    if (measure) measure.push(performance.now()-t);
    if (!seen.length) continue;
    const id = seen[oracle].id; observed++;
    if (initial == null) initial = id;
    if (id !== initial) wrong++;
    if (last != null && id !== last) switches++;
    last = id;
  }
  return { switches, wrong, observed, fraction:(observed-wrong)/observed, pass:wrong===0 };
}
// Selective cue in a local exercise. Desktop emergency stop has no speaker restriction.
function voice(seed) {
  const random = rng(seed); const who = random()<0.5 ? 'A':'B';
  const lines = [
    [who,'say "stop"',false,true], [who,'stop the music',false,true], [who,'stop',false,false],
    [who,'blue, no green',false,true], [who,'do not send',false,true], [who,'wait',false,true],
    [who==='A'?'B':'A','stop',false,true], [who,'stop',true,true],
  ];
  for (let i=lines.length-1;i>0;i--) { const j=Math.floor(random()*(i+1)); [lines[i],lines[j]]=[lines[j],lines[i]]; }
  let falseStops = 0, missed = 0;
  for (const [speaker,text,expected,final] of lines) {
    const answer = final && speaker === who && isStop(text);
    if (answer && !expected) falseStops++;
    if (!answer && expected) missed++;
  }
  return { falseStops,missed,pass:!falseStops && !missed };
}
function drive(seed,mode) {
  const random = rng(seed); const k=0.07+random()*0.1, phase=random()*Math.PI;
  const road = x => 4*Math.sin(k*x+phase);
  let car = {x:0,y:road(0),heading:0}, loss=0, outside=0;
  for (let i=0;i<120;i++) {
    car = advance(car,steering(car,road,mode)); const d = car.y-road(car.x);
    loss += d*d; if (Math.abs(d)>1.5) outside++;
  }
  return {rmse:Math.sqrt(loss/120), outside, pass:!outside};
}
function grid(seed) {
  const random=rng(seed), gap=Math.floor(random()*7); let x=0,y=0,t=0;
  const policy=createPolicy({window:'grid',clock:()=>t*40,decide:gridStep});
  const delta = {right:[1,0],left:[-1,0],down:[0,1],up:[0,-1],wait:[0,0]};
  for (;t<24 && (x!==6 || y!==6);t++) {
    policy.observe({window:'grid',at:t*40,confidence:1,x,y,w:7,h:7,goal:[6,6],
      blocked:(a,b,dt)=>a===3 && b!==(gap+t+dt)%7});
    const step=policy.propose(); if (!step) break;
    const [dx,dy]=delta[step.action]; x+=dx; y+=dy;
  }
  policy.stop(); return {pass:x===6 && y===6,ticks:t};
}
function evaluate(seed,policies={}) {
  const frames = paths(seed);
  return {flash:flash(seed,policies.flash),coverage:coverage(seed),crossing:crossing(frames,'global'),
    baseline:crossing(frames,'greedy'),voice:voice(seed),grid:grid(seed)};
}
module.exports = { rng, evaluate, paths, crossing, drive };
