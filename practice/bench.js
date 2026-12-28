'use strict';
const os = require('node:os');
const { distribution } = require('../src/latency');
const { createGateway } = require('../src/stream-gateway');
const { evaluate, drive, crossing, paths } = require('./scenes');
const { paired } = require('./study');
const { toScreen } = require('../src/scene');
const { micProfile } = require('../app/lib/mic-profile');
const { createEars } = require('../app/lib/ears');

async function load(n) {
  const g=createGateway(); let delivered=0,canceled=0,late=0;
  const sessions=Array.from({length:n},()=>{
    let stopped=false;
    const take=()=>{ if (stopped) late++; else delivered++; };
    const s=g.open({adapter:{sendText:take,sendFrame:take,interrupt(){stopped=true;canceled++;},close(){}}});
    for (let i=0;i<5;i++) s.sendFrame('synthetic '+i);
    s.sendText('event'); s.correct('revision'); return s;
  });
  await Promise.all(sessions.map(s=>s.flush()));
  const stops=[];
  for (const s of sessions) {
    s.sendFrame('queued'); const start=performance.now(); s.interrupt();
    stops.push(performance.now()-start); await s.flush(); s.close();
  }
  return {n,delivered,canceled,late,drops:sessions.reduce((a,s)=>a+s.stats().dropped,0),cost:0,
    sessionQueueP95Ms:distribution(sessions.map(s=>s.stats().delay.p95)), interruptCallMs:distribution(stops)};
}
function trackBench(seeds,kind) {
  const out={}; const cases=seeds.map(s=>paths(s,kind));
  for (const mode of ['greedy','global']) {
    const cpu=[]; const l=cases.map(p=>crossing(p,mode,cpu));
    out[mode]={switches:l.reduce((s,x)=>s+x.switches,0),wrong:l.reduce((s,x)=>s+x.wrong,0),
      meanFraction:l.reduce((s,x)=>s+x.fraction,0)/l.length,wallMsPerFrame:distribution(cpu)};
  }
  return out;
}
// Geometric error in desktop points on a padded synthetic remote display.
function mapping() {
  const m={width:1400,height:900,pad:{left:60,right:60,top:50,bottom:50},originX:-1600,originY:0,pointsWidth:1024,pointsHeight:640,scale:1.25};
  const out={};
  for (const kind of ['old','new']) {
    const errors=[],elapsed=[];
    for (let i=0;i<=100;i++) for (let j=0;j<=10;j++) {
      const px=60+i*12.8,py=50+j*80; const start=performance.now();
      const p=kind==='old' ? {x:Math.round(px/m.scale+m.originX),y:Math.round(py/m.scale)} : toScreen(px,py,m);
      elapsed.push(performance.now()-start); errors.push(Math.hypot(p.x+1600-i*10.24,p.y-j*64));
    }
    out[kind]={errorPoints:distribution(errors),wallMs:distribution(elapsed)};
  }
  return out;
}
// These are pipeline timings at a synthetic 16 kHz sample clock with fake VAD
// and transcription. They do not measure speech recognition or echo rejection.
async function audio(profile) {
  const events=[]; let time=0;
  const ears=createEars({clock:()=>time,profile:micProfile(profile),
    vad:{accept:s=>s[0]>0.01,reset(){}},write:async()=>'new tab',emit:m=>events.push({event:m.kind,time})});
  ears.begin('hold',1);
  for (let i=0;i<30;i++) {
    time+=32; ears.hear(new Float32Array(512).fill(0.05)); await new Promise(y=>setImmediate(y));
  }
  ears.finish(1); await new Promise(y=>setImmediate(y));
  return {profile,firstPartialMs:events.find(e=>e.event==='partial')?.time ?? null,finalMs:events.find(e=>e.event==='final')?.time ?? null};
}
// Extra, disjoint seeds. Rotate and perturb the visible coordinates. In
// 'indistinguishable' there is no lateral evidence for which way a target went.
function stress(kind, seeds) {
  const data = seeds.map(seed => {
    const rand = require('./scenes').rng(seed);
    const angle = rand()*Math.PI, c = Math.cos(angle), s = Math.sin(angle);
    return paths(seed,kind === 'indistinguishable' ? 'turn' : kind).map(f => ({
      ...f, items:f.items.map(p=>{
        const y=kind === 'indistinguishable' ? 20 : p.y;
        const noise = () => kind === 'indistinguishable' ? 0 : 2*(rand()-0.5);
        return {...p, x:p.x*c-y*s+noise(), y:p.x*s+y*c+noise()};
      }),
    }));
  });
  const scores = {};
  for (const method of ['greedy','global']) {
    const a=data.map(t=>crossing(t,method));
    scores[method]={pass:a.filter(r=>r.pass).length, switches:a.reduce((n,r)=>n+r.switches,0),
      wrong:a.reduce((n,r)=>n+r.wrong,0)};
  }
  return scores;
}
async function bench() {
  const seeds=Array.from({length:24},(_,i)=>(71933+i*2654435761)>>>0);
  const runs=seeds.map(seed=>({seed,...evaluate(seed),waypoint:drive(seed,'waypoint'),planner:drive(seed,'planner')}));
  const extraSeeds=Array.from({length:32},(_,i)=>(33019271+i*1013904223)>>>0);
  const outcomes=k=>runs.map(r=>({id:r.seed,attempt:1,status:r[k].pass?'pass':'fail'}));
  const passCounts=Object.fromEntries(Object.keys(runs[0]).slice(1).map(k=>[k,outcomes(k).filter(x=>x.status==='pass').length]));
  const loads=[]; for (const n of [1,10,100]) loads.push(await load(n));
  const audioFixtures=[]; for (const p of ['balanced','soft','noisy','headset']) audioFixtures.push(await audio(p));
  return { environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,parallelism:os.availableParallelism()},
    scope:'Offline synthetic simulation only. No UI, audio device, model, or official benchmark.',seeds,passCounts,
    extraSeeds,stress:Object.fromEntries(['cross','turn','bounce','indistinguishable'].map(k=>[k,stress(k,extraSeeds)])),
    pairedPlannerMinusWaypoint:paired(outcomes('planner'),outcomes('waypoint')),
    tracker:Object.fromEntries(['cross','bounce','turn'].map(k=>[k,trackBench(seeds,k)])),
    loads,audioFixtures,mapping:mapping(),runs};
}
if (require.main===module) bench().then(r=>console.log(JSON.stringify(r,null,2)));
module.exports={load,bench};
