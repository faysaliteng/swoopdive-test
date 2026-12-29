'use strict';
// Independently recompute scored positions from the clock, proposals and recorded drawing sequence.
// This verifier is offline, opens no windows, and executes no code from the report.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const sha = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const [file,exe] = process.argv.slice(2);
assert.ok(file && fs.statSync(file).size <= 8*1024*1024);
const report = JSON.parse(fs.readFileSync(file,'utf8'));
const expected = {
  panel:sha(path.join(__dirname,'WindowMotion.swift')),
  driver:sha(path.join(__dirname,'run.cjs')),
  eye:sha(require.resolve('../../../../src/tile-eye')),
  decision:sha(require.resolve('../../../../src/visual-decision'))
};
if (exe) expected.binary=sha(exe);
for (const [k,v] of Object.entries(expected)) assert.equal(report.sources[k],v,k+' source has changed');
assert.equal(report.protocol.leadMs,50);
assert.equal(report.protocol.hitThresholdPx,7);
assert.equal(report.protocol.centerThresholdPx,4);
assert.ok(report.trials.length>0 && report.trials.length<=5);
assert.equal(report.trials.length,report.raw.length);
const visible = t => t<248 && !(t>=74 && t<=80) && !(t>=181 && t<=185);
const close = (x,y) => assert.ok(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<0.0004);
const totals = new Map();
for (const [index,trial] of report.trials.entries()) {
  const {events,drawn}=report.raw[index];
  assert.ok(['appkit-view-cache','sck-own-window'].includes(trial.mode));
  if (trial.mode==='sck-own-window') assert.equal(trial.preflight,true);
  assert.equal(trial.becameActive,false);
  assert.equal(trial.becameKey,false);
  assert.equal(events.length,trial.readbacks);
  assert.equal(drawn.length,trial.shown);
  assert.equal(drawn.length,events.length+trial.stale+trial.rejectedMarkers);
  assert.equal(trial.shown+trial.plannedGaps+trial.scheduleMisses,270);
  const counters = {visible:0,tracked:0,centerHits:0,centerMisses:0,untracked:0,
                    occluded:0,occlusionAims:0,occlusionTracks:0,duplicates:0,duplicateAims:0,
                    duplicateTracks:0,eligible:0,aimed:0,aimHits:0,baselineHits:0};
  const known = new Map();
  for (const [i,row] of drawn.entries()) {
    assert.ok(Number.isInteger(row[0]) && row[0]>=0 && row[0]<270 && (row[0]<145 || row[0]>147));
    assert.ok(i===0 || (drawn[i-1][0]<row[0] && drawn[i-1][1]<=row[1]));
    known.set(row[0],row);
  }
  for (const [j,e] of events.entries()) {
    assert.ok(j===0 || events[j-1].tick<e.tick);
    const row=known.get(e.tick);
    assert.ok(row);
    assert.deepEqual(row.slice(1,4),[e.drawMs,...e.goal]);
    const tracked=Array.isArray(e.observed), aim=Array.isArray(e.proposal);
    assert.ok(!aim || tracked);
    const [render,read,pipe,detect,decide,total]=e.ms;
    assert.ok(e.ms.every(Number.isFinite));
    assert.ok(total+.001>=render+read+pipe+detect+decide);
    if (!visible(e.tick)) {
      const pair=e.tick>=248;
      counters[pair?'duplicates':'occluded']++;
      if (tracked) counters[pair?'duplicateTracks':'occlusionTracks']++;
      if (aim) counters[pair?'duplicateAims':'occlusionAims']++;
      continue;
    }
    counters.visible++;
    if (tracked) {
      counters.tracked++;
      const d=Math.hypot(e.observed[0]-row[2],e.observed[1]-row[3]);
      close(d,e.errorPx);
      counters[d<=4?'centerHits':'centerMisses']++;
    } else counters.untracked++;
    // Relative to submit time, an actual decision ends at drawMs-render+total.
    const due = e.drawMs-render+total+50;
    if (due>=trial.durationMs) continue;
    const target=drawn.filter(r=>r[1]<=due).at(-1);
    if (!target || !visible(target[0])) continue;
    counters.eligible++;
    if (!aim) continue;
    counters.aimed++;
    const error=Math.hypot(e.proposal[0]-target[2],e.proposal[1]-target[3]);
    const fixed=Math.hypot(e.observed[0]-target[2],e.observed[1]-target[3]);
    close(error,e.delayErrorPx);
    close(fixed,e.holdPositionErrorPx);
    if (error<=7) counters.aimHits++;
    if (fixed<=7) counters.baselineHits++;
  }
  assert.deepEqual(counters,trial.labels);
  const group=totals.get(trial.mode) || {labels:{},latency:[]};
  for (const [k,v] of Object.entries(counters)) group.labels[k]=(group.labels[k]||0)+v;
  group.latency.push(...events.map(e=>e.ms[5]));
  totals.set(trial.mode,group);
}
assert.equal(totals.size,report.groups.length);
for (const summary of report.groups) {
  const {labels,latency}=totals.get(summary.mode);
  assert.deepEqual(labels,summary.labels);
  assert.equal(summary.readbacks,latency.length);
  latency.sort((a,b)=>a-b);
  for (const p of [50,95,99]) close(summary.latencyMs.submitToDecision['p'+p],latency[Math.ceil(p*latency.length/100)-1]);
  console.log(summary.mode,latency.length,'frame timings and detection and prediction scores verified');
}
