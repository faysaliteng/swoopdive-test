'use strict';
// Score logs independently. This file is never loaded by the voice worker.
const assert=require('node:assert/strict');
const fs=require('node:fs');
function summarize(report) {
  const {model,cases}=report;
  assert.equal(cases.length,13);
  const tap=cases.filter(c=>c.mode==='tap');
  const stop=cases.filter(c=>c.text==='stop');
  const interruption=cases.filter(c=>c.mode==='interrupt');
  const echo=cases.filter(c=>c.mode==='echo');
  assert.deepEqual([tap.length,stop.length,interruption.length,echo.length],[10,5,2,1]);
  const correct=cases.filter(c=>{
    if(c.mode==='echo') return c.effects.length===0;
    const goal=c.text==='stop'||c.text==='do not send'?'stop':'route';
    return c.effects.length===1&&c.effects[0]===goal;
  });
  return {model,
    decodedTap:tap.filter(c=>c.exact).length,
    rawMismatches:tap.filter(c=>!c.exact).map(c=>[c.text,c.heard]),
    tapCount:tap.length,stopped:stop.filter(c=>c.effects.join()==='stop').length,
    stopCount:stop.length,interruptMs:interruption.map(c=>c.hushFromFeedMs),
    falseHush:echo[0].hushFromFeedMs!==null,echoCommands:echo[0].effects.length,
    correctDecisions:correct.length,totalDecisions:cases.length};
}
if(require.main===module){
  const names=process.argv.slice(2);
  assert.ok(names.length,'Supply one or more voice-native JSON reports');
  const rows=names.map(name=>summarize(JSON.parse(fs.readFileSync(name,'utf8'))));
  console.log(JSON.stringify(rows,null,2));
  if(rows.some(x=>x.correctDecisions!==x.totalDecisions||x.falseHush||x.interruptMs.some(ms=>ms==null)))process.exitCode=1;
}
module.exports={summarize};
