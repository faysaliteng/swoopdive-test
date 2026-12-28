'use strict';
// Offline evidence checks only. This script never signs, uploads or publishes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { manifest, summarize } = require('./study');

const gates = [
  'nativeBuilds','deviceVoice','physicalTakeover','lateInputAbsent','externalEffectsAuthorized',
  'localOnlyEgressChecked','accessibility','upgradeRollback','licenseReview','signatures',
];
function decision(proof = {}) {
  const missing = gates.filter(k => proof[k] !== true);
  return { release:!missing.length, missing };
}
function check() {
  const outcomes = require('./evidence/outcomes.json');
  const replay = require('./evidence/replay.json');
  const preflight = fs.readFileSync(path.join(__dirname,'evidence/preflight.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
  assert.deepEqual(preflight.map(r=>r.id), manifest(20261228).map(t=>t.id));
  assert.equal(new Set(preflight.map(r=>r.id)).size,213);
  assert.ok(preflight.every(row=>row.status==='blocked' && row.reason && row.attempt===1));
  assert.ok(Object.values(summarize(preflight)).every(g=>g.passAt1===null));
  assert.equal(outcomes.length,6);
  assert.ok(outcomes.every(f=>f.status==='pass' && preflight.some(r=>r.id===f.related)));
  assert.equal(replay.seeds.length,replay.runs.length);
  assert.equal(new Set([...replay.seeds,...replay.extraSeeds]).size,replay.seeds.length+replay.extraSeeds.length);
  assert.deepEqual(replay.loads.map(x=>x.n),[1,10,100]);
  for (const r of replay.loads) {
    assert.equal(r.late,0); assert.equal(r.canceled,r.n);
    assert.equal(r.delivered,r.n*3); assert.equal(r.cost,0);
  }
  assert.ok(replay.mapping.new.errorPoints.p95 < 1);
  // A simulated pass is never proof of a real desktop or device gate.
  return { fixtures:'consistent', blocked:preflight.length, ...decision() };
}
if (require.main===module) {
  const result = check();
  console.log(JSON.stringify(result,null,2));
  if (!result.release && process.argv.includes('--strict')) process.exitCode=2;
}
module.exports = { decision, check };
