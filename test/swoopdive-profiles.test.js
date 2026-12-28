'use strict';
require('./helpers/seal');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('supervised draft, purchase and delete use one immutable preview per action, with expiry and cancellation', async () => {
  const { supervised } = require('../src/session-policy');
  let now = 0, pending, preview; const mock = [];
  const profile = supervised({ clock: () => now, ttl: 30,
    confirm: p => { preview = p; return new Promise(y => { pending = y; }); },
    apply: p => mock.push(p.action) });
  const plan = { actor:'shortcut', app:'Demo', recipient:'Local', content:'Example', amount:'0', action:'draft' };
  const draft = profile.run(plan); assert.ok(Object.isFrozen(preview)); pending(true); await draft;
  const purchase = { ...plan, actor:'model', action:'purchase', amount:'1 USD' };
  const changed = profile.run(purchase); purchase.recipient = 'Other'; pending(true);
  await assert.rejects(changed,/changed/);
  const old = profile.run(purchase); now += 30; pending(true); await assert.rejects(old,/expired/);
  const erase = profile.run({...plan,actor:'policy',action:'delete'}); profile.cancel(); pending(true);
  await assert.rejects(erase,/canceled/);
  await assert.rejects(profile.run({...plan,actor:'screen'}),/untrusted/);
  await assert.rejects(profile.run({...plan,secret:true}),/user/);
  const refused = profile.run(plan); pending('yes'); await assert.rejects(refused,/refused/);
  assert.deepEqual(mock,['draft']);
});

test('local driver blocks cloud providers, redirects and fallback before a request, advertises text-only input', async () => {
  const { createChatDriver, listModels } = require('../src/chat-driver');
  const { createRealtime } = require('../providers/realtime');
  const { chooseRoute } = require('../src/session-policy');
  let calls = 0;
  const config = { localOnly:true, model:'fixture', sees:false, fetchFn: async (_,o) => {
    calls++; assert.equal(o.redirect,'error'); return {ok:false}; } };
  const remote = 'https://service.invalid/v1';
  for (const baseUrl of [remote,'http://127.0.0.1.example.org','https://127.0.0.1@service.invalid']) {
    assert.throws(() => createChatDriver({...config,baseUrl}),/offline/);
  }
  await assert.rejects(listModels({...config,baseUrl:remote}),/offline/);
  const ws = createRealtime({localOnly:true,backend:'openai',apiKey:'fake'});
  assert.equal(ws.available(),false); await assert.rejects(ws.open(),/offline/);
  const local = createChatDriver({...config,baseUrl:'http://127.0.0.1:1234/v1'});
  assert.equal(calls,0); assert.equal(local.capabilities.image,false); assert.equal(local.capabilities.audio,false);
  const routes = [ws.capabilities,local.capabilities];
  assert.equal(chooseRoute(routes,{localOnly:true,visual:true,hasControls:true}).mode,'controls');
  assert.equal(chooseRoute(routes,{localOnly:true,visual:true,hasControls:false}),null);
  local.warm(); assert.equal(calls,1);
});

test('capability probe handles split tool JSON, malformed replies, refusal, provider loss and stalled streams', async () => {
  const { probe } = require('../src/session-policy');
  const ok = await probe(async function* (question) {
    assert.equal(question.text,'Select the blue control');
    yield '{"control":'; yield '"B"}';
  });
  assert.equal(ok.correct,true); assert.equal(ok.chunks,2);
  for (const [s,reason] of [['no','malformed'],['{"refusal":true}','refused'],['{"control":"A"}','incorrect']]) {
    const result = await probe(async function* () { yield s; }); assert.equal(result.reason,reason);
  }
  assert.equal((await probe(async function* () { throw Error('provider'); })).reason,'lost');
  let stopped = false;
  const stalled = await probe(async function* (_,signal) {
    await new Promise(resolve => signal.addEventListener('abort', () => { stopped = true; resolve(); }));
  }, 15);
  assert.equal(stalled.reason,'timeout'); assert.ok(stopped);
});

test('in-process gateway coalesces frames, prioritizes corrections and cancels in isolation', async () => {
  const { createGateway } = require('../src/stream-gateway');
  let now = 0; const log = [];
  const gateway = createGateway({ clock: () => now, maxSessions:2, unitCost:1 });
  const adapter = (user) => ({sendText:t=>log.push(user+t),sendFrame:f=>log.push(user+f),interrupt:()=>log.push(user+'!'),close(){}});
  const a = gateway.open({ adapter:adapter('a'), ttl:80, budget:3 });
  const b = gateway.open({ adapter:adapter('b'), ttl:80, budget:3 });
  assert.throws(()=>gateway.open({adapter:adapter('c')}),/capacity/);
  a.sendFrame('stale'); a.sendFrame('new'); a.sendText('event'); a.correct('green'); b.sendText('private');
  b.interrupt(); now = 20; await a.flush(); await b.flush();
  assert.deepEqual(log,['b!', 'agreen','aevent','anew']); assert.equal(a.stats().dropped,1);
  assert.equal(a.stats().cost,3); assert.equal(a.stats().delay.p95,20);
  a.sendText('over budget'); await a.flush(); assert.equal(log.length,4);
  now = 81; assert.equal(b.sendText('late'),false); a.close(); b.close(); assert.equal(gateway.size(),0);
});

test('corrections have reserved queue capacity and cancellation drops a backlog behind an in-flight call',async()=>{
  const {createGateway}=require('../src/stream-gateway');
  const log=[]; let finish;
  const a=createGateway().open({adapter:{
    sendText(t){log.push(t);return new Promise(y=>{finish=y;});},
    interrupt(){log.push('interrupt');},close(){},
  }});
  try {
    for (let i=0;i<50;i++) a.sendText('ordinary');
    assert.equal(a.correct('revision'),true);
    const work=a.flush(); a.interrupt(); finish(); await work;
    assert.deepEqual(log,['revision','interrupt']);
    assert.equal(a.stats().pending,0);
  } finally { a.close(); }
});
