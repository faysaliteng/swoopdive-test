'use strict';
// A complete sweep is one attempt per catalog ID on a single seed. Local
// practice cannot populate a supervised live trial or claim a paired result.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const catalog=require('./catalog-r6.json');
const pin=require('./pinned.json');
const hash=data=>createHash('sha256').update(data).digest('hex');
const metricKeys=['capture','inference','decision','dispatch','visibleOutcome','frameToSuggestionMs',
  'sampleToVirtualInputMs','nextRenderAfterInputMs'];
const field=v=>v==null?'':'"'+String(v).replace(/^[=+@\t\r-]/,c=>"'"+c).replace(/"/g,'""')+'"';
function outcome(a) {
  return a.error?'failure':!a.commands?'no input':a.win?'win':a.progress>0?'partial':'no progress';
}
function read(dir){
  const count=fs.readdirSync(dir).filter(f=>/^\d+\.json$/.test(f)).length;
  assert.equal(count,catalog.length,'A complete sweep requires exactly one file per game.');
  let seed;
  return catalog.map(entry=>{
    const f=path.join(dir,entry.id+'.json');
    assert.ok(fs.lstatSync(f).isFile());
    const raw=fs.readFileSync(f);
    const a=JSON.parse(raw);
    assert.ok(Number.isInteger(a.seed)&&a.seed>=1&&a.seed<=10000);
    seed??=a.seed;
    assert.equal(a.seed,seed);assert.equal(a.revision,pin.revision);
    for(const k of ['id','name','three'])assert.equal(a[k],entry[k]);
    assert.equal(a.attempt,1);assert.equal(a.mode,'offline virtual game controls');
    assert.equal(typeof a.win,'boolean');
    assert.equal(a.outcome,outcome(a));
    assert.ok(!a.win || (a.commands>0&&!a.error&&a.reason==='game signaled win'));
    for(const k of ['commands','invalid','steps','suggestions','held'])assert.ok(Number.isSafeInteger(a[k])&&a[k]>=0,k);
    assert.ok(Number.isFinite(a.progress)&&a.progress>=0&&a.progress<=1);
    const stages={...a.stages.stages,frameToSuggestionMs:a.frameToSuggestionMs,
      sampleToVirtualInputMs:a.sampleToVirtualInputMs,nextRenderAfterInputMs:a.nextRenderAfterInputMs};
    assert.equal(a.stages.units,'ms');
    for(const k of metricKeys) {
      const m=stages[k];
      assert.ok(Number.isSafeInteger(m.n)&&m.n>=0,k);
      if(!m.n)assert.ok([m.p50,m.p95,m.p99].every(t=>t==null));
      else assert.ok([m.p50,m.p95,m.p99].every(t=>Number.isFinite(t)&&t>=0)&&m.p50<=m.p95&&m.p95<=m.p99);
    }
    assert.equal(stages.visibleOutcome.n,0,'Follow-up renders are not causal outcome checks.');
    return {a,sha256:hash(raw),stages};
  });
}
function totals(rows) {
  const count=x=>rows.filter(({a})=>x(a)).length;
  const sum=k=>rows.reduce((n,{a})=>n+a[k],0);
  return {games:rows.length,outcomes:Object.fromEntries(['win','partial','no input','no progress','failure']
    .map(name=>[name,count(a=>a.outcome===name)])),commands:sum('commands'),invalid:sum('invalid'),
    winsWithoutInvalidInput:count(a=>a.outcome==='win'&&!a.invalid),inputAttempts:count(a=>a.commands>0)};
}
function table(rows) {
  const fields=['id','name','three','revision','seed','attempt','mode','profile','controller','input','osInput','modelSHA256',
    'policySHA256','device','node','renderer','limitSeconds','outcome','win','progress','reason','error','steps',
    'suggestions','held','holdTicks','commands','invalid','misses','firstInputSimulationMs','simulatedMs','wallMs','realElapsedMs'];
  const stats=['n','p50','p95','p99'];
  const helpers=['motion','rapid','navigation','puzzle','flight','exploration','aim','tactics','path','lunar','racing','claw','forklift'];
  const lines=[[...fields,...helpers.map(name=>name+'PolicySHA256'),...metricKeys.flatMap(k=>stats.map(m=>k+'_'+m)),'live_swoopdive','live_skydive','record_sha256']];
  for(const {a,stages,sha256} of rows){
    lines.push([...fields.map(k=>a[k]),...helpers.map(name=>a.sourceHashes?.['game-'+name+'-policy.js']),...metricKeys.flatMap(k=>stats.map(m=>stages[k][m])),
      'not attempted','not attempted',sha256]);
  }
  return lines.map(row=>row.map(field).join(',')).join('\r\n')+'\r\n';
}
function report(dir,out) {
  const rows=read(dir);
  const csv=table(rows);
  const summary={repository:pin.repository,revision:pin.revision,seed:rows[0].a.seed,
    method:'Pinned offline game renderer and virtual inputs. One attempt per title in this sweep. Simulation time controls physics. Process timings are wall clock milliseconds.',
    limitations:'Follow-up renders cannot establish a causal visible effect. No live desktop comparison or language model calls. Earlier exporters may lack a separate heuristic identity field.',
    results:totals(rows),threeD:totals(rows.filter(({a})=>a.three)),
    pairedLiveAttempts:0,sha256:hash(csv)};
  fs.mkdirSync(out,{mode:0o700});
  fs.writeFileSync(path.join(out,'games.csv'),csv,{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600});
  return summary;
}
module.exports={read,report,table,totals};
if(require.main===module)console.log(JSON.stringify(report(...process.argv.slice(2))));
