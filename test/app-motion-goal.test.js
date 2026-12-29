'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMotionGoal,options}=require('../app/lib/motion-goal');
const {createPractice}=require('../src/reflex-practice');
const {createChallenge,phases}=require('../src/motion-challenge');
const {deck,digest}=require('../practice/reflex-study.cjs');

test('local goal chooser accepts only one exact option and returns no text, code or executable',async()=>{
  let calls=0,t=0;
  const chooser=createMotionGoal({platform:'darwin',now:()=>t,make:()=>({
    async ask({text,system,timeoutMs}){calls++;assert.ok(!system.includes('PRIVATE'));assert.equal(timeoutMs,8000);t+=220;return {text:text.slice(7)};},
    close:async()=>true
  })});
  for(let i=0;i<options.length;i++)
    assert.deepEqual(await chooser.choose('PRIVATE'+'ABCDEFG'[i]),{ok:true,provider:'apple-on-device',mode:options[i],ms:220});
  for(const s of ['H','a','A, B','<invalid>','B. extra','A\0','C\nD'])
    assert.equal((await chooser.choose('PRIVATE'+s)).ok,false);
  const old=calls;
  for(const s of ['  ','',{},'x'.repeat(241),'abc\0d'])assert.equal((await chooser.choose(s)).ok,false);
  await chooser.close();
  assert.equal((await chooser.choose('PRIVATEA')).ok,false);
  assert.equal(calls,old);
  assert.equal(createMotionGoal({platform:'linux'}).supported(),false);
  assert.ok(digest.length===64&&deck.length===16);
});
test('Stop discards old on-device replies including a late return after a replacement',async()=>{
  const answers=[];
  let canceled=0;
  const chooser=createMotionGoal({platform:'darwin',make:()=>({
    ask:async()=>new Promise(resolve=>answers.push(resolve)),cancel:async()=>{canceled++;},close:async()=>{}
  })});
  const first=chooser.choose('catch');
  assert.equal((await chooser.choose('tap')).reason,'busy');
  await chooser.stop();
  const next=chooser.choose('follow');
  answers[0]({text:'C'});
  assert.deepEqual(await first,{ok:false,reason:'canceled'});
  assert.equal((await chooser.choose('tap')).reason,'busy');
  answers[1]({text:'A'});
  assert.equal((await next).mode,'follow');
  assert.equal(canceled,1);
});
test('all seven local modes score from generated pixels with delayed controls, independently of any provider',()=>{
  for(const mode of options) {
    const practice=createPractice({mode,delayMs:70,now:()=>0});
    let result;
    for(let i=0;i<=720;i++) {
      result=practice.step(i*1000/60);
      if(result.done)break;
    }
    const r=result.report;
    assert.ok(r.opportunities>0 && r.score>0 && r.holds>0,mode);
    assert.ok(r.score<=r.opportunities);
    assert.ok(r.inputDelayMs.p50>=70 && r.inputDelayMs.p99<=79);
    if(mode==='tap')assert.equal(r.commands,1);
    assert.equal(practice.step(23000),null);
  }
});
test('replacing all board pixels with blank readback suppresses controls, frame gaps flush queued input',()=>{
  const practice=createPractice({mode:'follow',delayMs:65,now:()=>0});
  const blank=new Uint8ClampedArray(320*180*4);
  for(let i=0;i<=10;i++)practice.step(i*16,()=>blank);
  assert.equal(practice.summary().commands,0);
  for(let i=11;i<15;i++)practice.step(i*16);
  practice.step(560,()=>blank);
  const s=practice.summary();
  assert.equal(s.gaps,1);assert.equal(s.commands,0);
  assert.equal(practice.step(560),null);
  practice.stop();
  assert.equal(practice.step(585),null);
});
test('six moving target phases score hits, misses and holds separately and avoid acting on hidden samples',()=>{
  for(const [seed,dt] of [[73963,1000/60],[418479,1000/45]]) {
    let ticks=0;
    const c=createChallenge({seed,delayMs:70,now:()=>ticks++*.1});
    for(let f=0;f<=Math.ceil(18000/dt);f++)c.step(f*dt);
    const r=c.summary();
    assert.equal(r.complete,true);
    assert.deepEqual(r.perPhase.map(s=>s.name),phases);
    assert.ok(r.hits>0&&r.held>0&&r.misses>0);
    for(const s of r.perPhase) {
      assert.equal(s.hits+s.held+s.misses,s.frames);
      assert.equal(s.aimsOnHidden,0);
      assert.equal(s.wrongObject,0);
    }
    assert.ok(r.perPhase.some(s=>s.hidden>0) && r.perPhase.some(s=>s.gaps>0));
    assert.equal(c.step(20000),null);
  }
});
