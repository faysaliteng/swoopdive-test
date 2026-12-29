'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createRange,center,changed,runRange,intent,modes,readView}=require('../app/lib/motion-range');
const {compileIntent}=require('../src/game-reflex');
const {gameStepError}=require('../src/game-program');

test('partial results retain scores only after confirmed release and cannot expose unrelated data',()=>{
  const {checkedScore}=require('../app/lib/motion-range');
  const valid={drawn:60,attempts:12,hits:7,turns:5,hiddenActions:0,releases:19,jumps:0,elapsedMs:1011.4,released:true};
  assert.deepEqual(checkedScore({...valid,frame:'private',error:'private',answer:'private',ok:false}),valid);
  for(const field of [{released:false},{hits:13},{drawn:-1},{releases:1.75},{elapsedMs:NaN},{jumps:'0'},
    {elapsedMs:60000},{attempts:Infinity},{turns:100001},{hiddenActions:undefined}])
    assert.throws(()=>checkedScore({...valid,...field}),/Invalid/);
});

test('a late unpressed pointer sample can only be replaced by a distinct new read',async()=>{
  const results=[{id:5,at:15,read:18,end:23},{id:6,at:157,read:158,end:159}];
  const calls=[];
  const opts={after:4,offset:10,best:1,mode:'follow',now:()=>170,
    send:async line=>{calls.push(line);return results[calls.length-1];}};
  const r=await readView(opts);
  assert.deepEqual(calls,['next 4','next 5']);
  assert.equal(r.discardedMs,145);
  assert.equal(r.at,167);
  assert.equal(r.view,results[1]);
  for(const mode of ['tap','catch-x','jump','dodge-y']){
    calls.length=0;
    const skipped=await readView({...opts,mode});
    assert.equal(skipped.at,25); // original stale timestamp still reaches the rejecting guard
    assert.deepEqual(calls,['next 4']);
  }
  for(const change of [{id:5},{at:14},{at:150,read:149},{end:175}]){
    calls.length=0;
    const prior=results[1];
    results[1]={...prior,...change};
    await assert.rejects(readView(opts),/Invalid/);
    results[1]=prior;
  }
  calls.length=0;
  const aborted=new AbortController();
  await assert.rejects(readView({...opts,signal:aborted.signal,send:async line=>{
    aborted.abort();return opts.send(line);
  }}),/Stopped/);
  assert.deepEqual(calls,['next 4']);
  calls.length=0;
  results[1]={id:6,at:19,read:22,end:24};
  assert.equal((await readView(opts)).at,29);
  assert.equal(calls.length,2);
});
test('local practice always compiles a bounded game request with no external input',async()=>{
  for(const mode of modes) {
    const a=compileIntent(intent(mode,4),10000);
    assert.equal(gameStepError({action:'react',when:'program',...a}),'');
  }
  let launches=0;
  for(const changed of [{mode:'unknown'},{file:'../runner'},{seed:-1},{level:4},{ms:1e6},{leadMs:1000}]){
    await assert.rejects(runRange({mode:'jump',seed:25,file:path.resolve('run'),start:()=>{launches++;},...changed}));
  }
  assert.equal(launches,0);
});
test('a late launch or result cannot revive an interrupted practice window',async()=>{
  let called=0,busy=true;
  const jobs=[];
  const opts={exe:path.resolve('app','SwoopDive'),platform:'darwin',busy:()=>busy,exists:()=>true,
    seed:()=>14,run:x=>new Promise(resolve=>{called++;jobs.push({...x,resolve});})};
  const r=createRange(opts);
  assert.equal(r.start('tap',2).ok,false);
  busy=false;
  for(const over of [{platform:'win32'},{exe:'bare'},{exists:()=>false}]){
    const unsupported=createRange({...opts,...over});
    assert.equal(unsupported.state().supported,false);
    assert.equal(unsupported.start('follow',1).ok,false);
  }
  assert.equal(r.start('click',0).ok,false);
  assert.equal(r.start('tap','1').ok,false);
  for(const name of ['follow','tap','jump'])assert.equal(r.start(name,1,undefined,true).ok,false);
  for(const flag of [null,1,'true',{},[]])assert.equal(r.start('catch-x',0,undefined,flag).ok,false);
  assert.equal(r.start('catch-x',2,'largest',true).ok,false);
  assert.equal(r.start('tap',1,undefined,false,true).ok,false);
  for(const name of ['jump','catch-x','catch-y','dodge-x','dodge-y']){
    const testRange=createRange({...opts,run:async q=>({ok:q.pattern&&!q.incoming&&q.mode===name})});
    const attempt=testRange.start(name,1,undefined,false,true);
    assert.ok(attempt.ok);
    await new Promise(setImmediate);
    assert.equal(testRange.state().result.ok,true);
  }
  for(const flag of [null,1,'true',{},[]])assert.equal(r.start('follow',1,undefined,false,flag).ok,false);
  assert.equal(r.start('follow',1,'largest',false,true).ok,false);
  assert.equal(r.start('follow',1,undefined,true,true).ok,false);
  assert.equal(r.start('jump',1,undefined,true,true).ok,false);
  assert.equal(r.start('catch-x',1,'largest',true,true).ok,false);
  for(const name of ['catch-x','catch-y','dodge-x','dodge-y']){
    const testRange=createRange({...opts,run:async q=>({ok:q.pattern&&q.incoming&&q.mode===name})});
    assert.ok(testRange.start(name,1,undefined,true,true).ok);
    await new Promise(setImmediate);
    assert.equal(testRange.state().result.ok,true);
  }
  const a=r.start('tap',0);
  assert.ok(a.ok&&r.active());
  assert.equal(r.start('tap',0).ok,false);
  await new Promise(setImmediate);
  const j=jobs[0];
  assert.equal(j.file,path.resolve('app','swoopdive-range'));
  assert.equal(j.seed,14);
  j.progress({seen:6,held:4,actions:1,visible:0,frame:'private'});
  assert.equal(r.state().progress.frame,undefined);
  r.stop(a.token);
  assert.equal(j.signal.aborted,true);
  assert.equal(r.start('follow',1).ok,false);
  j.resolve({ok:true});
  await new Promise(setImmediate);
  assert.equal(r.state().stopped,true);
  assert.equal(r.state().result,undefined);
  const b=r.start('catch-x',2,undefined,true);
  assert.ok(b.ok&&b.token!==a.token);
  await new Promise(setImmediate);
  assert.equal(jobs[1].incoming,true);
  r.stop(a.token);
  assert.equal(jobs[1].signal.aborted,false);
  busy=true;
  jobs[1].progress({seen:10});
  assert.equal(jobs[1].signal.aborted,true);
  jobs[1].resolve({ok:true,hits:50});
  await new Promise(setImmediate);
  assert.equal(r.state().result,undefined);
  assert.equal(called,2);
});
test('visual feedback must match the direction or new pointer position, not just an acknowledgment',()=>{
  const data=Buffer.alloc(320*180*3);
  assert.equal(center(data),null);
  for(let y=10;y<14;y++)for(let x=14;x<18;x++)data.set([28,190,242],3*(320*y+x));
  const a=center(data);
  assert.deepEqual(a,{x:16,y:12});
  for(const [key,x,y] of [['up',0,-2],['down',0,2],['space',0,-4],['left',-3,0],['right',2,0]]) {
    assert.equal(changed(a,{x:a.x+x,y:a.y+y},{key}),true);
    assert.equal(changed(a,{x:a.x-x,y:a.y-y},{key}),false);
    assert.equal(changed(a,a,{key}),false);
    assert.equal(changed(a,null,{key}),false);
  }
  assert.ok(changed(a,{x:26,y:35},{x:25,y:34}));
  assert.ok(!changed(a,{x:26,y:35},{x:34,y:34}));
});
test('practice failure shows a bounded reason and retains counts without leaking helper text or pixel data',async()=>{
  for(const code of ['expired','slow','capture','obscured','__proto__','unrecognized']){
    const r=createRange({platform:'darwin',exe:path.resolve('bin','app'),exists:()=>true,seed:()=>1,
      run:async ({progress})=>{
        progress({seen:14,held:4,actions:3,visible:2,rgb:'untrusted bitmap'});
        throw Object.assign(Error('Revealing diagnostic / path'),{practiceCode:code});
      }});
    assert.ok(r.start('follow',1).ok);await new Promise(setImmediate);
    const s=r.state();
    assert.ok(!s.active&&s.error&&!s.result);
    assert.deepEqual(s.progress,{seen:14,held:4,actions:3,visible:2});
    assert.equal(s.code,['expired','slow','capture','obscured'].includes(code)?code:undefined);
    assert.doesNotMatch(JSON.stringify(s),/Revealing|untrusted|__proto__/);
  }
});
