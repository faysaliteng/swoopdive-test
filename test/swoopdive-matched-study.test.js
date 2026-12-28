'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {compare,design}=require('../practice/matched-study.cjs');
test('the paired schedule is deterministic, counterbalanced and credits no missing evidence',()=>{
  const a=design(),empty=compare();
  assert.deepEqual(a,design());assert.notEqual(design(1).digest,a.digest);
  assert.ok(a.tasks.slice(0,15).every(t=>t.family==='Game Bench 3D'));
  assert.equal(empty.rows.length,265);
  for(const [family,v] of Object.entries(empty.families)){
    const tasks=a.tasks.filter(x=>x.family===family);
    assert.ok(Math.abs(tasks.filter(x=>x.order[0]==='glint').length-tasks.length/2)<=.5);
    assert.equal(v.matched,0);assert.equal(v.glint.passAt1,null);
    assert.equal(v.skydive.latency.reaction.p95,null);assert.equal(v.glintMinusSkydive.delta,null);
  }
});
test('synthetic scoring fixture rejects mismatches, reused evidence, unapproved mode and overwritten attempts',()=>{
  const a=design(),t=a.tasks[0],r=t.order.map((agent,i)=>({agent,id:t.id,task:t.digest,design:a.digest,seed:t.seed,
    input:'keyboard-mouse',environment:'a'.repeat(64),build:'b'.repeat(64),model:'fixture',evidence:(i?'c':'d').repeat(64),
    status:'pass',checkVerified:true,cost:null,reset:true,attempt:1,interventions:i,elapsed:10,mode:'supervised-live',
    ms:{capture:null,inference:null,decision:null,dispatch:null,visibleOutcome:null,reaction:i?null:1}}));
  assert.equal(compare([r[0]]).games.matched,0);
  const both=compare(r).games;
  assert.equal(both.matched,1);assert.equal(both[t.order[0]].passAt1,1);
  assert.equal(both[t.order[1]].passAt1,0);assert.equal(both[t.order[1]].latency.reaction.missing,1);
  for(const patch of [{mode:'replay'},{checkVerified:false},{reset:false},{attempt:2},{task:'wrong'},
      {evidence:r[0].evidence},{input:'voice'},{seed:t.seed+1},{environment:'f'.repeat(64)}])
    assert.throws(()=>compare([r[0],{...r[1],...patch}]));
  assert.throws(()=>compare([...r,r[1]]));assert.throws(()=>compare([r[1]]));
});
