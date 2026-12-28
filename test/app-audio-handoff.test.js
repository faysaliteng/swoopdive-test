'use strict';
require('./helpers/seal');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(setImmediate);
function load(file, globals) {
  const mod={exports:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve(file),'utf8'),{module:mod,...globals});
  return mod.exports;
}
function pending() {
  let finish;
  const promise=new Promise(r=>{finish=r;});
  return {promise,finish};
}
test('a timed out ear cannot finish a later handoff',async()=>{
  let timeout;
  const {createOneEar}=load('../app/lib/one-ear',{setTimeout:f=>{timeout=f;},clearTimeout(){}});
  const one=createOneEar(),old=pending(),next=pending();
  one.take('voice','name',()=>{},()=>old.promise);
  one.take('job','job',()=>{},()=>next.promise);
  timeout();assert.equal(one.who(),'job');
  one.take('call','call',()=>{},()=>{});
  old.finish();await tick();assert.equal(one.who(),'');
  next.finish();await tick();assert.equal(one.who(),'call');
});
function nativeAudio(kind,go=async()=>({v:{ok:true}})) {
  const events=[],heard=[],failed=[],page=[];
  let emit;
  const bridge={go:(op,a)=>{events.push([op,a.n]);return go(op,a);},on:(topic,f)=>{assert.equal(topic,kind);emit=f;},oops:e=>{throw e;}};
  const loadTiny=name=>load('../tiny/js/'+name,{require:n=>{assert.equal(n,'./bridge');return bridge;}});
  const hear=x=>heard.push(x[0]), lost=e=>failed.push(e);
  const open=kind==='sound'
    ? loadTiny('hear-window').createHearWindow({onSound:hear,onOver:lost}).open
    : loadTiny('linux')({}).microphone({hear,failed:lost,page:on=>page.push(on)});
  const frame=(n,kind='sound',x=1)=>emit({n,kind,why:'old'},new Uint8Array(new Float32Array([x]).buffer));
  return {open,events,heard,failed,page,frame};
}
for(const kind of ['sound','mic']) test(kind+' rejects stale PCM and disconnect after a restart',async()=>{
  const s=nativeAudio(kind);await s.open(true);await s.open(false);await s.open(true);
  s.frame(1);s.frame(undefined);s.frame(1,'over');s.frame(3,'sound',2);
  assert.deepEqual(s.heard,[2]);assert.deepEqual(s.failed,[]);
  s.frame(3,'over');s.frame(3);assert.equal(s.failed.length,1);assert.deepEqual(s.heard,[2]);
});
test('system audio awaits shutdown and declines a superseded start',async()=>{
  const start=pending(),stop=pending();
  const s=nativeAudio('sound',op=>op==='sound.start'?start.promise:stop.promise);
  const first=s.open(true);let closed=false;
  const end=s.open(false).then(()=>{closed=true;});
  await tick();const premature=closed;
  stop.finish({v:{ok:true}});start.finish({v:{ok:true}});
  await end;assert.equal(premature,false);assert.equal((await first).ok,false);
});
test('a repeated microphone start leaves a single fallback open',async()=>{
  const s=nativeAudio('mic',async()=>({v:{ok:false,error:'unavailable'}}));
  s.open(true);await tick();s.open(true);await tick();await s.open(false);
  assert.deepEqual(s.page,[true,false]);
});

test('a model that finishes after Stop cannot mark the cancelled request successful',async()=>{
  let post;
  const bridge={
    now:()=>({v:{bytes:10,has:true}}),
    on:(kind,f)=>{assert.equal(kind,'speech-get');post=f;},
    go:async()=>({}),
  };
  const wrap=load('../tiny/js/speech',{require:n=>{assert.equal(n,'./bridge');return bridge;}});
  const source={WHO:{bytes:2,file:'who'},HOST:'fixture/',createModels:()=>({hasWho:()=>false,whoFile:'fixture'})};
  const m=wrap(source).createModels({dir:'fixture'});
  const pending=m.getWho();
  await tick();
  m.stop('who');
  post({id:1,over:true,ok:true});
  await assert.rejects(pending,e=>e.stopped===true);
  assert.equal(m.busy(),null);
});
