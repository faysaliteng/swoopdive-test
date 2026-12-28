'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {createSpeaker}=require('../app/lib/call-voice');
const {createCallLine}=require('../app/lib/call-line');
const tick=()=>new Promise(r=>setImmediate(r));
const audio={samples:Float32Array.from([0,.3,.2]),rate:16000};
function waitForRelease(){
  let release;
  const promise=new Promise(resolve=>{release=resolve;});
  return {promise,release};
}
for(const stage of ['synthesis','fallback','playback','transport']){
  test('call cancellation releases '+stage+' before the operation completes',async()=>{
    const {promise,release}=waitForRelease();
    const events=[];
    const line=stage==='transport'?{on:()=>true,hush(){},say:()=>promise}:null;
    const sp=createSpeaker({
      emit:e=>events.push(e.kind),line,
      make:async()=>stage==='synthesis'?promise:stage==='fallback'?null:audio,
      sleep:async()=>stage==='playback'?promise:undefined
    });
    const done=sp.say({text:'Please wait for me.',lang:'en',more:stage==='fallback'?promise:null});
    await tick();
    sp.hush();
    const finished=await Promise.race([done,tick().then(()=> 'pending')]);
    release(stage==='synthesis'?audio:stage==='fallback'?'Do not speak after the interruption.':{ok:false});
    await tick();
    assert.equal(finished,false);
    assert.deepEqual(events,stage==='playback'?['sound','hush']:['hush']);
  });
}
test('no failed audio retry or fallback after a user interruption',async()=>{
  const gate=waitForRelease(),requests=[],events=[];
  const line=createCallLine({native:()=>({line:async m=>{
    requests.push(m.do);return m.do==='say'?gate.promise:{ok:true};
  }})});
  await line.open();
  const sp=createSpeaker({line,make:async()=>audio,emit:m=>events.push(m.kind)});
  const done=sp.say({text:'Please wait a moment.',lang:'en'});
  await tick();line.hush();gate.release({ok:false});
  assert.equal(await done,false);
  assert.deepEqual(requests,['open','say','hush']);
  assert.deepEqual(events,[]);
});
test('a late line open cannot restore a closed call or send stale audio',async()=>{
  const gate=waitForRelease(),requests=[];
  const line=createCallLine({native:()=>({line:async m=>{
    requests.push(m.do);return m.do==='open'?gate.promise:{ok:true};
  }})});
  const opening=line.open();
  await line.close();gate.release({ok:true});
  assert.equal((await opening).canceled,true);
  assert.equal(line.on(),false);
  assert.equal((await line.say(audio)).canceled,true);
  assert.deepEqual(requests,['open','close']);
});
test('hush while the helper recovers cannot retransmit the previous utterance',async()=>{
  const gate=waitForRelease(),requests=[];
  const line=createCallLine({native:()=>({line:async m=>{
    requests.push(m.do);if(m.do==='say')return {ok:false};
    return requests.length===3?gate.promise:{ok:true};
  }})});
  await line.open();
  const sending=line.say(audio);
  await tick();line.hush();gate.release({ok:true});
  assert.equal((await sending).canceled,true);
  assert.deepEqual(requests,['open','say','open','hush']);
});
