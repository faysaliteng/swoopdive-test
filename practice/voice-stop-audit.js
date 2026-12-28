'use strict';
// Feed unedited final transcripts from practice/live-speech.js to the
// production dispatcher with a recording service replacing desktop effects.
// The raw recognizer report stays unchanged. No decoder is simulated here.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {rig}=require('./voice-bench');
async function audit(report) {
  assert.equal(report.model,'Quick');
  const required=new Map([['stop','stop'],['do not send','stop'],['wait','route'],['stop the music','route']]);
  const results=[];
  for(const row of report.cases) {
    const expected=required.get(row.text);
    if(!expected) continue;
    assert.ok(typeof row.heard==='string' && row.heard.trim());
    const x=rig(process.platform);
    try {
      const effect=await x.voice.act(row.heard,'win');
      assert.deepEqual(x.effects,[expected==='stop'?'STOP':row.heard]);
      results.push({input:row.text,recognized:row.heard,exact:row.exact,
        activeJobDecision:effect.did==='stop'?'stop':'route',
        ambiguous:!!effect.why});
    } finally { x.voice.close(); }
    required.delete(row.text);
  }
  assert.equal(required.size,0);
  return {source:'Quick output from practice/live-speech.js, replayed with an active job and no real desktop effects',results};
}
module.exports={audit};
if(require.main===module) audit(JSON.parse(fs.readFileSync(process.argv[2]||0,'utf8'))).then(
  x=>console.log(JSON.stringify(x,null,2)),
  err=>{console.error(err);process.exitCode=1;},
);
