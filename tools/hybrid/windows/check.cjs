'use strict';
// Recompute controller results from the generated-only receipt. This checks
// internal consistency. Authenticate a downloaded file against its CI log hash.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {verify,hash}=require('./extract.cjs');
const {distribution}=require('../../../src/latency');

function check(p,flag) {
  assert.ok(['--portable','--winforms'].includes(flag));
  assert.equal(p.passed,true);
  assert.equal(p.mode,flag);
  assert.equal(p.host==='win32',flag==='--winforms');
  if(flag==='--winforms')assert.equal(p.arch,'x64');
  assert.equal(p.helper.backend,flag==='--winforms'?'windows-x64-hidden-winforms':'portable-managed-array');
  assert.equal(p.helper.bits,64);
  assert.deepEqual(p.audit,verify().audit);
  assert.equal(p.firstBitmapSHA256,'d842d51e699e019cae523ecf7a198b768bf9324ff602641ce614c6e8941dcb27');
  assert.equal(new Set(p.refused.map(r=>r.name)).size,46);
  assert.equal(p.masks.length,3);
  assert.deepEqual(p.watchdog.map(e=>e.name),['blur','invisible','resize']);
  assert.ok(p.watchdog.every(e=>e.lossToReleaseMs>=0));
  assert.deepEqual(p.repaid.map(e=>e.button),[false,true]);
  assert.ok(p.repaid.every(e=>e.denied>0 && e.unblockToReleaseMs>=0));
  assert.ok(p.stop.confirmedWhileCaptureBlocked && p.stop.cancelToReleaseAckMs>=0);
  assert.ok(p.stop.delayedCaptureRejected && p.stop.frameAtCancel>0);
  const lease=p.lease;
  assert.equal(lease.ms,150);
  assert.equal(p.heldPastLease,false);
  assert.deepEqual(lease.ends.map(e=>e.name),['idle','blocked','renewed','scheduled']);
  for(const e of lease.ends) {
    assert.equal(e.age,e.events.at(-1).received-e.lastSample);
    assert.ok(e.age>=lease.ms);
    if(e.name==='blocked')assert.ok(e.events.at(-1).captureBlocked);
  }
  assert.ok(lease.stamps.at(-1)-lease.stamps[0]>lease.ms);
  assert.ok(lease.expiryDebt.denied>0);
  assert.deepEqual(lease.ordinary.map(e=>e.kind),['keydown','move','down','keyup','up']);
  assert.ok(lease.ordinaryWaitMs>210);
  assert.ok(lease.ordinary[4].received-lease.ordinary[2].received>lease.ms);
  assert.deepEqual(p.stop.events.map(e=>e.kind),['keydown','keyup']);
  assert.deepEqual(p.trials.map(t=>t.trial),['observe','masked','follow','catch-x','stop']);
  for(const t of p.trials) {
    const b=t.board;
    assert.equal(t.result.ok,!['masked','stop'].includes(t.trial));
    assert.deepEqual([b.held,b.duplicates],[false,0]);
    assert.equal(b.chances,b.crossings.length);
    assert.equal(b.hits,b.crossings.filter(c=>Math.abs(c.target-c.paddle)<=23).length);
    const moves=b.events.filter(e=>e.kind==='move');
    assert.equal(b.moves,moves.length);
    assert.equal(b.movesWhenHidden,moves.filter(e=>e.goalX===undefined).length);
    assert.equal(b.correct,moves.filter(e=>Math.hypot(e.x-e.goalX,e.y-e.goalY)<=7).length);
    const first=b.events.filter(e=>['keydown','down','move'].includes(e.kind));
    assert.equal(first.length,t.metrics.events);
    assert.deepEqual(distribution(first.map(e=>e.received-e.sample)),t.metrics.sampleToEventMs);
    assert.equal(first.filter(e=>e.received-e.sample>120).length,t.metrics.over120AtEvent);
    assert.equal(t.visible,t.pipeline.stages.visibleOutcome.n);
    if(t.trial==='stop')assert.deepEqual(b.events,p.stop.events);
    if(t.trial==='observe'||t.trial==='masked')assert.equal(b.events.length,0);
  }
}
if(require.main===module) {
  const raw=fs.readFileSync(process.argv[3]);
  const p=JSON.parse(raw);
  check(p,process.argv[2]);
  assert.throws(()=>check(p,p.mode==='--winforms'?'--portable':'--winforms'));
  const damaged=structuredClone(p);
  damaged.trials[2].board.correct++;
  assert.throws(()=>check(damaged,p.mode));
  console.log('Verified',p.helper.backend,hash(raw));
}
module.exports={check};
