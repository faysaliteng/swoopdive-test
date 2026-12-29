'use strict';
// A synthetic 3-target task. Raster → controller CPU time is measured locally.
// All draw, input and motion times on the game clock are simulated.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {createHash}=require('node:crypto');
const {createPractice}=require('../src/reflex-practice');
const sets={
  development:[7919,17659,32411],
  validation:[23711,35269,46727,58189,69709,82643]
};
const modes=['catch-x','catch-y','dodge-x','dodge-y'];
const delays=[0,45,90];
const digest=v=>createHash('sha256').update(v).digest('hex');
function plan(split){
  if(!Object.prototype.hasOwnProperty.call(sets,split))throw Error('Use development or validation');
  const files=[__filename,'../src/reflex-practice','../src/game-reflex','../src/game-incoming','../src/motion-target','../src/motion-eye','../src/assignment','../src/visual-decision'];
  const sources=Object.fromEntries(files.map(f=>{
    const file=require.resolve(f);
    return [path.basename(file),digest(fs.readFileSync(file))];
  }));
  const cases=sets[split].flatMap(seed=>delays.flatMap(delayMs=>modes.map(mode=>({seed,delayMs,mode,incoming:true}))));
  return {split,study:'Generated 120 Hz physics and 3 targets. Simulated input, no OS controls, model or screen.',
    ranking:'Earliest crossing compared after each steering decision. Ties within one simulated physics tick excluded. Dodge plans consider several hazards.',
    clock:'Nominal 60 Hz with deterministic jitter, skips and one forced 150 ms gap. CPU times use performance.now().',
    cases,protocol:digest(JSON.stringify(cases)),sources};
}
function measure(spec){
  const game=createPractice({...spec,now:()=>performance.now()});
  let state=spec.seed^0x12519,t=0;
  const start=performance.now();
  for(let i=0;i<1000;i++){
    const row=game.step(t);
    if(row.done){
      const r=row.report;
      assert.equal(r.gaps,1);
      assert.ok(r.rankErrors<=r.rankChecks&&r.rankChecks+r.ties<=r.frames);
      assert.ok(r.score<=r.opportunities&&r.opportunities>0);
      assert.equal(r.frames,r.decisionMs.n);
      return {...row.report,wallMs:Math.round((performance.now()-start)*1000)/1000};
    }
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    t+=i===339?150:i%29===7?1000/30:1000/60+4*(state/2**32-.5);
  }
  throw Error('Game clock did not end');
}
function summarize(rows){
  const sum=k=>rows.reduce((total,row)=>total+row[k],0);
  return {runs:rows.length,...Object.fromEntries(['score','opportunities','frames','holds','commands','gaps','rankChecks','rankErrors','ties'].map(k=>[k,sum(k)])),
    maxTrialDecisionP95Ms:Math.max(...rows.map(r=>r.decisionMs.p95))};
}
function report(split){
  const protocol=plan(split);
  const rows=protocol.cases.map(measure);
  const byMode=Object.fromEntries(modes.map(mode=>[mode,summarize(rows.filter(r=>r.mode===mode))]));
  const byDelay=Object.fromEntries(delays.map(ms=>[ms,summarize(rows.filter(r=>r.delayMs===ms))]));
  return {...protocol,node:process.version,platform:process.platform,arch:process.arch,byMode,byDelay,rows};
}
module.exports={plan,measure,report};
if(require.main===module){
  const [, ,split='development',flag]=process.argv;
  if(flag!==undefined&&flag!=='--plan')throw Error('Optional --plan only');
  console.log(JSON.stringify(flag?plan(split):report(split)));
}
