'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createRange,center,changed,runRange,intent,modes}=require('../app/lib/motion-range');
const {compileIntent}=require('../src/game-reflex');
const {gameStepError}=require('../src/game-program');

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
  const b=r.start('catch-x',2);
  assert.ok(b.ok&&b.token!==a.token);
  await new Promise(setImmediate);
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
