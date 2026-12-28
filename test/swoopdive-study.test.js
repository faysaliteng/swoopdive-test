'use strict';
require('./helpers/seal');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('comparison registers 200 prompts and 13 distinct Arena names without crediting blocked runs', async () => {
  const { manifest, run, summarize } = require('../practice/study');
  const tasks = manifest(111); assert.equal(new Set(tasks.map(x=>x.id)).size,213);
  assert.deepEqual(tasks,manifest(111)); assert.notDeepEqual(tasks,manifest(112));
  assert.equal(tasks.filter(t=>t.family==='Arena').length,13);
  assert.ok(tasks.filter(t=>t.family!=='Arena').every(t=>t.prompt && t.check));
  const rows = await run(tasks,{}); assert.ok(rows.every(r=>r.status==='blocked' && r.reason));
  assert.ok(Object.values(summarize(rows)).every(r=>r.passAt1===null));
});
test('comparison preserves aborts, requires reset, and excludes practiced results from first-attempt estimates',async () => {
  const { run,summarize,paired } = require('../practice/study');
  let resets=0;
  const adapter = {version:'v1',model:'test-v1',reset:async()=>resets++,
    try: async t=> { if (t.id==='a') throw Error('private details'); return {ok:true,latencyMs:20,cost:0,interventions:0}; } };
  const rows=await run(['a','b'].map(id=>({id,family:'demo'})), {demo:adapter});
  assert.equal(resets,2); assert.equal(rows[0].status,'abort'); assert.doesNotMatch(JSON.stringify(rows),/private/);
  const score=summarize([...rows,{...rows[1],id:'a',attempt:2}]).demo;
  assert.equal(score.passAt1,0.5); assert.equal(score.practiced,1);
  assert.deepEqual(paired(rows,rows),{n:2,delta:0,ci95:[0,0]});
});
test('load simulation keeps cancellation independent at 1, 10 and 100 sessions',async()=>{
  const { load } = require('../practice/bench');
  for (const n of [1,10,100]) {
    const row=await load(n); assert.equal(row.canceled,n); assert.equal(row.delivered,3*n);
    assert.equal(row.drops,5*n); assert.equal(row.cost,0); assert.equal(row.late,0);
  }
});
