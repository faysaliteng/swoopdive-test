'use strict';
// Reproducible, generated pixel trials. The 120 Hz physics and injected delays
// are simulated. No live screen, system input, provider, microphone or network.
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const {createPractice}=require('../src/reflex-practice');
const sets=Object.freeze({
  development:[4371,1284,21903,88842],
  validation:[112419,66251,32127,17233,55080,47113,91303,62002]
});
const modes=['catch-x','catch-y','dodge-x','dodge-y','jump','follow','tap'];
const delays=[0,24,55,80];
function trials(split){
  if(!Object.prototype.hasOwnProperty.call(sets,split))throw Error('Choose development or validation');
  return modes.flatMap(mode=>sets[split].flatMap(seed=>delays.map(delayMs=>({mode,seed,delayMs}))));
}
function measure(spec) {
  // Decisions are generated from each raster. Keep identical virtual time even
  // on a busy machine. A 150 ms discontinuity should invalidate queued actions.
  const scene=createPractice({...spec,now:()=>0});
  let state=spec.seed^0x317015;
  function random(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;}
  let frame=0,t=0;
  for(;;) {
    const row=scene.step(t);
    if(row.done){
      const {score,opportunities,frames,holds,commands,gaps}=row.report;
      return {...spec,score,opportunities,frames,holds,commands,gaps};
    }
    const jitter=1+Math.floor(random()*4);
    t+=frame===345?150:frame%28===18?1000/30:1000/60+(jitter-2.5);
    frame++;
  }
}
function report(split){
  const digest=v=>createHash('sha256').update(v).digest('hex');
  const deck=trials(split);
  const sources=Object.fromEntries(['../src/reflex-practice','../src/game-reflex','../src/visual-decision',__filename]
    .map(name=>[require('node:path').basename(name),digest(fs.readFileSync(require.resolve(name)))]));
  const rows=deck.map(measure);
  const stats={};
  for(const mode of modes) {
    const a=rows.filter(x=>x.mode===mode);
    const sum=k=>a.reduce((n,x)=>n+x[k],0);
    stats[mode]={runs:a.length,hits:sum('score'),outOf:sum('opportunities'),commands:sum('commands'),holds:sum('holds')};
  }
  return {split,study:'Generated 120 Hz physics, virtual 60 Hz observations with jitter, skips and one gap. No desktop or model.',protocol:digest(JSON.stringify(deck)),sources,stats,rows};
}
module.exports={trials,measure,report};
if(require.main===module)console.log(JSON.stringify(report(process.argv[2]||'development')));
