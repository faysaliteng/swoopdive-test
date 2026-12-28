'use strict';
require('./helpers/seal');
const { test } = require('node:test');
const assert = require('node:assert/strict');
test('practice policies require a fresh observation, stay bound to the practice window, and release once', () => {
  const { createPolicy } = require('../practice/policies');
  let now = 0; const released = [];
  const policy = createPolicy({ window:'demo',clock:()=>now, release:() => released.push(true), decide:s=>s.action });
  assert.equal(policy.propose(),null);
  policy.observe({ window:'demo', at:now, action:'left', confidence:0.3 }); assert.equal(policy.propose().mode,'coach');
  now = 25; policy.observe({window:'demo',at:25,action:'right',confidence:1}); assert.equal(policy.propose().action,'right');
  assert.equal(policy.propose(),null);
  now = 110; policy.observe({window:'demo',at:110,action:'up',confidence:1}); now = 900; assert.equal(policy.propose(),null);
  policy.observe({window:'other',at:now,action:'up',confidence:1}); policy.stop(); policy.stop();
  policy.observe({window:'demo',at:now,action:'up',confidence:1}); assert.equal(policy.propose(),null);
  assert.deepEqual(released,[true]);
});
test('grid can wait for a moving obstacle and avoids inaccessible goals', () => {
  const { gridStep } = require('../practice/policies');
  const board = {w:4,h:1,x:0,y:0,goal:[3,0],blocked:(x,y,t)=>x===1 && t===1};
  assert.equal(gridStep(board),'wait'); assert.equal(gridStep({...board,blocked:()=>false}),'right');
  assert.equal(gridStep({...board,blocked:(x)=>x===1}),null);
});
test('offline scenes use first attempts, hide the oracle and exercise the real tracker and stop grammar', () => {
  const { evaluate, drive } = require('../practice/scenes');
  const score = evaluate(77);
  assert.deepEqual(score,evaluate(77)); assert.equal(score.flash.pass,true); assert.ok(score.coverage.fraction > 0.75);
  assert.equal(score.voice.falseStops,0); assert.equal(score.voice.missed,0);
  assert.ok(score.crossing.observed > 0); assert.equal(score.crossing.observed,score.baseline.observed);
  const blind = evaluate(77, { flash: frame => { assert.deepEqual(Object.keys(frame).sort(),['color','time']); return null; } });
  assert.equal(blind.flash.pass,false);
  for (const mode of ['waypoint','planner']) assert.ok(Number.isFinite(drive(77,mode).rmse));
});
test('placement minimizes total cost on small rectangular scenes', () => {
  const { assign } = require('../src/assignment');
  assert.deepEqual(assign([[5,1,7],[9,0,9]]),[0,1]);
  assert.throws(()=>assign([[NaN]]));
  for (let seed=1;seed<100;seed++) {
    const row = i => Array.from({length:4},(_,j)=>Math.sin(i + j * 11 + seed)*100);
    const m = [row(0),row(2),row(4)]; const got = assign(m);
    let best = Infinity;
    for (let i=0;i<4;i++) for (let j=0;j<4;j++) for (let k=0;k<4;k++) if (new Set([i,j,k]).size===3)
      best=Math.min(best,m[0][i]+m[1][j]+m[2][k]);
    assert.ok(Math.abs(got.reduce((s,j,i)=>s+m[i][j],0)-best)<1e-8);
  }
});

test('motion after an occlusion uses cross-track evidence, with rotated coordinates', () => {
  const { paths, crossing } = require('../practice/scenes');
  for (const kind of ['bounce','cross','turn']) {
    const frames = paths(9981,kind).map(frame=>({...frame,items:frame.items.map(({x,y,...rest})=>({
      ...rest, x:(x-y)/Math.SQRT2, y:(x+y)/Math.SQRT2,
    }))}));
    assert.equal(crossing(frames,'global').switches,0,kind);
  }
});
