'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rig,capture}=require('../practice/voice-bench');

test('active voice commands keep clipped stops out of action routing, without changing dictation',async()=>{
  const x=rig('linux');
  try{
    assert.equal((await x.voice.act('Tart.','win')).did,'stop');
    await x.voice.act('tart cherries','win');
    x.service.onward=()=> 'write';
    await x.voice.act('Tart.','win');
    x.settings.voiceAuto=false;
    assert.equal((await x.voice.act('Tart.','win')).did,'text');
    assert.deepEqual(x.effects,['STOP','tart cherries','Tart.']);
  }finally{x.voice.close();}
});

test('bounded silence ends a veto, while revised instructions and held audio stay intact',async()=>{
  for(const revise of [false,true,'hold']){
    const x=rig('linux',{},true);
    const play=capture(x,16000);
    try{
      x.transcript=()=> 'Start';
      x.voice.begin({mode:revise==='hold'?'hold':'tap',from:'win'});
      await play(600,.05);
      await play(280);
      assert.deepEqual(x.effects,[]);
      if(revise===true){
        x.transcript=()=> 'start the timer';
        await play(500,.05);
        await play(1350);
        assert.deepEqual(x.effects,['start the timer']);
      }else{
        await play(270);
        if(revise==='hold'){
          assert.deepEqual(x.effects,[]);
          x.voice.done();await play(200);
        }
        assert.deepEqual(x.effects,['STOP']);
      }
    }finally{x.voice.close();}
  }
});

test('an unstable playback fragment cannot start a new turn, but stop is immediate',async()=>{
  for(const stop of [false,true]){
    const x=rig('linux',{voiceWake:true},true);
    try{
      x.voice.apply();
      const play=capture(x,16000);
      await x.voice.act('open notes','win');
      x.effects.length=0;
      x.voice.spoken('reading this page');
      x.transcript=()=>stop?'stop':x.at<600?'open my calendar':'reading this page';
      await play(420,.08);
      if(stop){
        assert.deepEqual(x.effects,['STOP']);
        assert.ok(x.events.some(e=>e.kind==='hush'));
      }else{
        await play(780,.08);
        await play(1200);
        assert.deepEqual(x.effects,[]);
        assert.ok(!x.events.some(e=>e.kind==='hush'));
      }
    }finally{x.voice.close();}
  }
});

test('a completed playback segment resets VAD history before a new interruption',async()=>{
  const {createEars}=require('../app/lib/ears');
  const {tick}=require('../practice/voice-bench');
  let resets=0;
  const events=[];
  const ears=createEars({vad:{accept:f=>f[0]>.01,reset(){resets++;}},
    write:async()=> 'reading this page',emit:e=>events.push(e)});
  ears.wake(true);
  ears.speaking('reading this page',true);
  const initial=resets;
  ears.hear(new Float32Array(512*6).fill(.04));
  ears.hear(new Float32Array(512*10));
  await tick();
  assert.equal(resets,initial+1);
  assert.ok(!events.some(e=>e.kind==='wake'||e.kind==='stop'));
});

test('the playback echo tail cannot duck the next utterance after a stop', async () => {
  const x = rig('darwin', {voiceWake: true}, true);
  const play = capture(x, 16000);
  try {
    x.voice.apply();
    x.transcript = () => 'open it';
    x.voice.begin({mode: 'hold', from: 'win'});
    await play(640, .07);
    x.voice.done();
    await play(320);
    x.voice.spoken('reading this page');
    x.transcript = () => 'stop';
    await play(720, .08);
    assert.deepEqual(x.effects, ['open it', 'STOP']);
    assert.deepEqual(x.events.filter(e => e.kind === 'hush' || e.kind === 'duck').map(e => e.kind), ['duck', 'hush']);
  } finally { x.voice.close(); }
});
