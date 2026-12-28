'use strict';
require('./helpers/seal');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWatcher } = require('../src/watch');
const { createLatency } = require('../src/latency');

test('stale status, frame and OCR completions cannot cross a watcher restart', async () => {
  const handles = []; const pending = () => new Promise(resolve => handles.push(resolve));
  const w = createWatcher({ native: { watchStart: async () => ({ ok: true }), watchStop: async () => ({}),
    frame: pending, watchStatus: pending, ocr: pending } });
  await w.start(); const old = Promise.all([w.frame(), w.status(), w.words()]);
  await w.stop(); await w.start();
  for (const complete of handles) complete({ ok: true, frameId: 1, lines: ['before'], jpeg: 'old', dark: 'locked' });
  assert.deepEqual(await old, [null,null,null]); assert.equal(w.away(), '');
});

test('trace clock distinguishes decision time from time waiting for the application, absent stages and private fields', () => {
  let t = 0; const ledger = createLatency({ clock: () => t });
  const a = ledger.begin('openai'), b = ledger.begin('local');
  for (const m of [a,b]) {
    m('observe'); t += m === a ? 775 : 20; m('plan'); m('unknown user data'); m('validate');
    t += 3; m('dispatch'); t += 4; m('ack'); t += m === b ? 810 : 50; m('effect');
  }
  ledger.begin('local')('observe'); ledger.begin('PRIVATE')('cancel');
  const r = ledger.report(); assert.equal(r.groups.openai.observe_plan.p95, 775);
  assert.deepEqual(r.groups.local.ack_effect, { n: 1, missing: 1, p50: 810, p95: 810, p99: 810 });
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE|unknown user/); ledger.clear(); assert.deepEqual(ledger.report().groups, {});
});
test('screen map handles display offsets, padding, rotations, anisotropic scales and invalid geometry', () => {
  const { toScreen } = require('../src/scene');
  const m = { originX: -1800, originY: -10, width: 1300, height: 900, pointsWidth: 1000, pointsHeight: 640,
    pad: { left: 25, right: 25, top: 50, bottom: 50 } };
  assert.deepEqual(toScreen(650,450,m), {x:-1300,y:310});
  assert.equal(toScreen(4,40,m), null);
  assert.deepEqual(toScreen(25,50,{...m, rotation:90}), {x:-1800,y:630});
  assert.deepEqual(toScreen(25,50,{...m, rotation:270}), {x:-800,y:-10});
  assert.deepEqual(toScreen(25,50,{...m, rotation:180}), {x:-800,y:630});
  assert.equal(toScreen(1,1,{width:0,height:1}),null);
  assert.deepEqual(toScreen(500,500,{width:200,height:100,scale:0.5},'k1000'), {x:200,y:100});
  assert.deepEqual(toScreen(100,50,{width:200,height:100,scale:2}), {x:50,y:25});
});
const element = (label,x) => ({ label, role:'button', frame:{x,y:5,w:25,h:20} });
const snap = (...elements) => ({app:{pid:2,name:'Sketch'},focusedWindow:'Canvas',windowFrame:{x:-10,y:0,w:300,h:200},elements});
test('speech time selects the earlier hovered element after scrolling, and refuses ambiguity, expiry and changed windows', () => {
  const { createTimeline } = require('../src/scene');
  const timeline = createTimeline(); const a = element('Blue',15), b = element('Green',65);
  timeline.observe(1,100,snap(a,b)); timeline.point(150,70,10);
  timeline.observe(2,450,snap(b,a)); timeline.point(475,20,10);
  const resolve = (s, name = 'that one', t = 510) => timeline.resolve(name,260,s,t,30);
  assert.deepEqual(resolve(snap(a,element('Green',90))).pt, {x:103,y:15});
  assert.equal(resolve(snap(b,a), 'the second one').of.label,'Green');
  for (const s of [snap(a),snap(a,b,element('Green',125)), {...snap(a,b),focusedWindow:'Other'},
    {...snap(a,b),windowFrame:{x:50,y:0,w:300,h:200}},snap(a,b,element('Other',62))]) assert.ok(resolve(s).why);
  assert.ok(resolve(snap(a,b),'that one',11000).why);
  timeline.clear(); assert.ok(resolve(snap(a,b)).why);
  timeline.observe(3,100,snap(a,b)); timeline.point(240,70,10); timeline.point(265,20,10);
  assert.ok(resolve(snap(a,b),'the one I just hovered').why);
});
test('screen index combines exact-frame OCR with controls and refuses overlapping candidates and protected content', () => {
  const { buildScene } = require('../src/scene');
  const frame = {x:10,y:5,w:25,h:20}; const s = snap({...element('',10)}, {...element('hidden',50),secure:true});
  const index = buildScene(8,100,s,[{frameId:8,...frame,text:'Next'},{frameId:7,...frame,text:'Old'}]);
  assert.deepEqual(index.controls.map(c=>c.label), ['Next']); assert.doesNotMatch(JSON.stringify(index), /Old|hidden/);
  const ambiguous = buildScene(8,100,snap(element('A',1),element('B',5)));
  assert.equal(ambiguous.at(11,10), null);
});

test('packaged speech host loads the embedded microphone profile, opens VAD and decodes in a clean JS context', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const path = require('node:path');
  const source = f => fs.readFileSync(path.join(__dirname,'..',f),'utf8');
  const rust = source('tiny/crates/speech/src/worker.rs');
  const files = Object.fromEntries([...rust.matchAll(/\("(\/[^"]+\.js)", include_str!\("([^"]+)"\)\)/g)]
    .map(([,id,f])=>[id,source(path.join('tiny/crates/speech/src',f))]));
  const context = vm.createContext({});
  const load = vm.runInContext(source('tiny/crates/speech/js/host.js'),context);
  const events = []; let config; let next=0;
  const native = {
    platform:'linux',cpus:2,pid:1,library(){},elapsedMs:()=>performance.now(),
    post:m=>events.push(JSON.parse(m)),vad:s=>{config=JSON.parse(s);},
    vadAccept(){},vadEmpty:()=>true,vadDetected:()=>true,vadReset(){},
    job(kind) {
      const id=++next;
      queueMicrotask(()=>host.done(id,null,JSON.stringify(kind==='decode'?{text:'new tab'}:{})));
      return id;
    },
  };
  const host = load(native,files,id=>vm.compileFunction(files[id],
    ['exports','require','module','__filename','__dirname','process'],{parsingContext:context}));
  host.load('/app/lib/voice-worker.js');
  const send = value => host.message(JSON.stringify(value));
  send({op:'load',model:{},vad:'synthetic',micProfile:'soft'});
  await new Promise(y=>setImmediate(y));
  assert.ok(events.some(e=>e.kind==='ready'),JSON.stringify(events));
  assert.equal(config.sileroVad.threshold,0.38);
  send({op:'begin',args:['hold',3]});
  host.message('{"$bin":true}',vm.runInContext('new Float32Array(8192).fill(0.1)',context));
  await new Promise(y=>setImmediate(y)); send({op:'finish',args:[3]});
  await new Promise(y=>setImmediate(y));
  assert.ok(events.some(e=>e.kind==='final' && e.text==='new tab'),JSON.stringify(events));
});

test('a superseded start cannot close a newer capture and a double stop still closes a late native start', async () => {
  let stops=0; const pending=[];
  const watcher=createWatcher({native:{watchStart:()=>new Promise(y=>pending.push(y)),watchStop:async()=>{stops++;return {ok:true};}}});
  const stale=watcher.start(); const fresh=watcher.start();
  pending[0]({ok:true}); assert.equal((await stale).ok,false); assert.equal(stops,0);
  pending[1]({ok:true}); assert.ok((await fresh).ok); await watcher.stop();
  const canceled=watcher.start(); await watcher.stop(); await watcher.stop();
  pending[2]({ok:true}); assert.equal((await canceled).ok,false);
  assert.equal(stops,2); assert.equal(watcher.isOn(),false);
});
