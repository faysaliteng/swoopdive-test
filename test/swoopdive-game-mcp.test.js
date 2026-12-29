'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgent } = require('..');
const { createSwoopDiveTools, singleStepFor, TOOLS, withSay } = require('../src/mcp');

test('Windows and macOS advertise gameView only for a complete MCP step, including the chat schema', () => {
  const win = singleStepFor('win32');
  assert.ok(win.properties.when.enum.includes('program'));
  assert.match(win.properties.program.description, /gameView/);
  assert.equal(win.properties.off.type, 'boolean');
  assert.equal(win.properties.goes.type, 'boolean');
  assert.deepEqual(singleStepFor('darwin'),win);
  for (const p of ['linux','android','ios']) {
    assert.ok(!singleStepFor(p).properties.when.enum.includes('program'));
    assert.equal(singleStepFor(p).properties.program, undefined);
  }
  const list = withSay(TOOLS);
  const step = list.find(t => t.name === 'swoopdive_step').inputSchema;
  assert.equal(!!step.properties.program, ['win32','darwin'].includes(process.platform));
  for (const name of ['swoopdive_start', 'swoopdive_steps']) {
    assert.equal(list.find(t => t.name === name).inputSchema.properties.steps.items.properties.program, undefined);
  }
});

const game = {action:'react', when:'program', ms:1000,
  program:'let v = gameView(0,0,199,99,[],40,[[20,20,100,80,0,0,0,255,255,255]]); move(60,50); return v.frame'};

function screen(t, approve, platform) {
  // A single fake frame and its fake hand share a deterministic clock.
  // test/swoopdive-game-reflex-gates.test.js exercises late delivery.
  let now = Date.now();
  t.mock.method(Date, 'now', () => ++now);
  const front = {name:'Practice', pid:47, bundleId:'Practice.exe'};
  const observations = [], actions = [], decisions = [];
  const ok = async () => ({ok:true});
  const noop = () => {};
  const native = {
    front: async () => ({front}), activate:ok, move:ok, stop:noop,
    eyes: async q => {
      observations.push(q);
      const part = q.ask[0].part;
      return {ok:true, gameWindow:'practice', frame:1, at:Date.now(),
        saw:[{...part, rgb:Buffer.alloc(part.sampleW * part.sampleH * 3).toString('base64')}]};
    },
    hand: async q => { if (q.do !== 'off') actions.push(q); return {ok:true}; }
  };
  const watcher = {
    start:async () => ({ok:true, scope:'display'}), stop:ok, settle:ok, lastError:() => '',
    status:async () => ({ok:true, frameId:1, stillMs:500}),
    frame:async () => ({ok:true, jpeg:'QUJD', width:200, height:100, scale:1, pointsWidth:200, pointsHeight:100, frameId:1})
  };
  const engine = {see:async () => ({text:'Practice arena', snapshot:{
    snap:'s', app:front, windowFrame:{x:0,y:0,w:200,h:100}, elements:[]
  }}), last:() => null};
  const tools = createSwoopDiveTools({
    createAgent, approvals:'ask', confirm:async () => { decisions.push(approve); return approve; },
    badge:{pid:() => 0, pointer:noop, move:noop, pulse:noop, show:noop, hide:noop, dim:noop, click:noop},
    stepMs:3000, agentOptions:{platform, native, watcher, engine, openApp:ok,
      monitor:{start:noop, stop:noop, on:() => noop}}
  });
  t.after(async () => { await tools.call('swoopdive_stop'); await tools.close(); });
  return {observations, actions, decisions, step:a => tools.call('swoopdive_step',a),
    begin:() => tools.call('swoopdive_start',{task:'Play the permitted practice game. Move once.',app:'Practice'})};
}

for (const platform of ['darwin','win32']) {
test(platform + ' MCP game program uses the current approved job, the DSL and a window-bound fake hand', async t => {
  const s = screen(t,true,platform);
  assert.equal((await s.step(game)).isError,true);
  const initial = await s.begin();
  assert.ok(!initial.isError,initial.content[0].text);
  for (const extra of [{ms:-1},{off:true},{program:'require("fs")'},{frame_id:99},{gameWindow:'other'},{pid:1},
    {program:'gameView(0,0,199,99,[],40,[[0,0,99,99,0,0,0,255,255,move(10,20)]])'},
    {program:'move(10,20)'},{program:'gameView(move(10,20),0,199,99)'},{program:'gameView(1,2,3,4); function gameView(){move(1,1)}'}]) {
    const denied = await s.step({...game,...extra});
    assert.equal(denied.isError,true, denied.content[0].text);
  }
  assert.equal(s.observations.length,0);
  assert.equal(s.actions.length,0);
  const result = await s.step(game);
  assert.ok(!result.isError,result.content[0].text);
  assert.equal(s.observations.length,1);
  assert.equal(s.observations[0].game,true);
  assert.equal(s.observations[0].pid,47);
  assert.equal(s.observations[0].gameWindow,undefined);
  assert.deepEqual(s.actions.map(q => [q.do,q.x,q.y,q.game,q.pid,q.gameWindow]), [['move',60,50,true,47,'practice']]);
});

test(platform + ' denied permission prevents MCP game capture and movement', async t => {
  const s = screen(t,false,platform);
  await s.begin();
  await s.step(game);
  assert.ok(s.decisions.length > 0);
  assert.equal(s.observations.length,0);
  assert.equal(s.actions.length,0);
});
}
