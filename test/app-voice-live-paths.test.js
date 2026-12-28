'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {processor,rig,tick}=require('../practice/voice-bench');

test('voice capture: downsample native rates without aliasing a high tone into speech',()=>{
  for (const hz of [16000,44100,48000]) {
    const measure = f => {
      const samples=[];
      const worklet=processor(hz,chunk=>{ assert.equal(chunk.length,512);samples.push(...chunk); });
      for (let i=0;i<hz;) {
        const pcm=Float32Array.from({length:Math.min(128,hz-i)},(_,j)=>0.1*Math.sin(2*Math.PI*(i+j)*f/hz));
        worklet.process([[pcm]]); i+=pcm.length;
      }
      assert.equal(samples.length,31*512);
      return Math.sqrt(samples.slice(512).reduce((s,v)=>s+v*v,0)/(samples.length-512));
    };
    assert.ok(Math.abs(measure(1000)-0.07071)<0.001);
    if(hz>16000) assert.ok(measure(12000)<0.001);
  }
});
test('voice capture: native-rate profile switching reacquires the microphone on standby',()=>{
  const x=rig('win32',{voiceWake:true});
  try {
    x.voice.apply(); x.voice.apply(); assert.deepEqual(x.mic,[true]);
    x.settings.micProfile='headset'; x.voice.apply();
    assert.deepEqual(x.mic,[true,false,true]);
    x.voice.apply(); assert.deepEqual(x.mic,[true,false,true]);
  } finally { x.voice.close(); }
});
test('voice capture: a late wake cannot create a new action after microphone loss',async()=>{
  const x=rig('darwin',{voiceWake:true});
  try {
    x.voice.apply(); const old=x.workers[0];
    x.voice.micFailed('unplugged'); x.voice.reopen();
    old.send({kind:'wake',id:'old'}); old.send({kind:'final',id:'old',text:'obsolete'});
    await tick(); assert.deepEqual(x.effects,[]); assert.equal(x.voice.status().listening,false);
  } finally { x.voice.close(); }
});
test('voice capture: active correction stays held until the service has accepted it',async()=>{
  const x=rig('linux'); let accept;
  try {
    x.service.say=()=>new Promise(y=>{accept=y;});
    x.voice.begin({mode:'hold',from:'win'}); const worker=x.workers[0];
    worker.send({kind:'speech',id:1}); worker.send({kind:'near',id:1});
    assert.equal(x.holds,1);
    worker.send({kind:'final',id:1,text:'green'}); await tick(); assert.equal(x.holds,1);
    accept({ok:true,did:'steer'}); await tick(); assert.equal(x.holds,0);
  } finally { x.voice.close(); }
});
test('voice capture: stale standby output cannot interrupt the new spoken turn',async()=>{
  const x=rig('linux',{voiceWake:true});
  try {
    x.voice.apply(); x.voice.begin({mode:'hold',from:'win'}); const worker=x.workers[0];
    worker.send({kind:'wake',id:'w3'}); worker.send({kind:'final',id:'w3',text:'old'});
    worker.send({kind:'final',id:1,text:'green'}); await tick(); assert.deepEqual(x.effects,['green']);
  } finally { x.voice.close(); }
});

const {cases,replay}=require('../practice/voice-bench');
for(const [platform,rate] of cases) {
  test('PCM through real turn logic, synthetic detector and scripted decoder ('+platform+', '+rate+' Hz)',async()=>{
    await replay(platform,rate);
  });
}

test('renderer: native-rate fallback, stale permission and disconnected track cannot leak audio',async()=>{
  const fs=require('node:fs');
  const vm=require('node:vm');
  const path=require('node:path');
  const src=fs.readFileSync(path.join(__dirname,'../app/ui/app.js'),'utf8');
  const requests=[],nodes=[],messages=[],sent=[];
  let contexts=0;
  const track=()=>({stopped:false,stop(){this.stopped=true;},addEventListener(_,f){this.lost=f;}});
  const stream=t=>({getTracks:()=>[t],getAudioTracks:()=>[t]});
  const env={S:null,
    myMic:audio=>new Promise(resolve=>requests.push({audio,resolve})),
    api:{call:name=>messages.push(name),sound:b=>sent.push(b)},
    AudioContext:class {
      constructor(options){
        contexts++;
        if(options) throw Object.assign(new Error('unsupported rate'),{name:'NotSupportedError'});
        this.audioWorklet={addModule:async()=>{}};
      }
      resume(){}
      suspend(){}
      createMediaStreamSource(){return {connect(){},disconnect(){}};}
    },
    AudioWorkletNode:class {
      constructor(){this.port={};nodes.push(this);}
      disconnect(){}
    },
  };
  vm.runInNewContext(src.slice(src.indexOf('let sound = null; let stream'),src.indexOf('function speak({ text, lang })')),env);
  const a=env.mic(true,false,'balanced');
  const b=env.mic(true,false,'headset');
  assert.equal(requests[0].audio.echoCancellation,true);
  assert.equal(requests[1].audio.echoCancellation,false);
  const old=track(),live=track();
  requests[1].resolve(stream(live)); await b;
  requests[0].resolve(stream(old)); await a;
  assert.equal(contexts,2);
  assert.equal(old.stopped,true);
  assert.equal(live.stopped,false);
  const deliver=nodes[0].port.onmessage;
  deliver({data:1});
  live.lost(); deliver({data:2});
  assert.equal(live.stopped,true);
  assert.deepEqual(sent,[1]);
  assert.deepEqual(messages,['micClosed','micFailed']);
});
test('voice capture: closing releases a pending correction exactly once',async()=>{
  const x=rig('linux'); let complete;
  x.service.say=()=>new Promise(y=>{complete=y;});
  x.voice.begin({mode:'hold',from:'win'}); const worker=x.workers[0];
  worker.send({kind:'speech',id:1});
  worker.send({kind:'final',id:1,text:'green'}); await tick(); assert.equal(x.holds,1);
  x.voice.close(); assert.equal(x.holds,0);
  const count=x.events.length;
  complete({ok:false}); await tick(); assert.equal(x.holds,0);
  assert.equal(x.events.length,count);
});

test('voice capture: switching off hands-free rejects old standby work',async()=>{
  const x=rig('linux',{voiceWake:true});
  try {
    x.voice.apply(); const worker=x.workers[0];
    x.settings.voiceWake=false; x.voice.apply();
    worker.send({kind:'wake',id:'w4'});
    worker.send({kind:'final',id:'w4',text:'obsolete'}); await tick();
    assert.deepEqual(x.effects,[]); assert.equal(x.voice.status().mic,false);
  } finally { x.voice.close(); }
});

test('active command dispatch: standalone Start fails closed, explicit requests and literal text survive',async()=>{
  const x=rig('linux');
  try {
    const result=await x.voice.act('Start.','win');
    assert.equal(result.did,'stop');
    assert.match(result.why,/full action/);
    await x.voice.act('start the timer','win');
    await x.voice.act('restart','win');
    await x.voice.act('do not start','win');
    x.service.onward=()=> 'write';
    await x.voice.act('Start','win');
    x.service.onward=()=> '';
    x.settings.voiceAuto=false;
    assert.equal((await x.voice.act('Start','win')).did,'text');
    assert.deepEqual(x.effects,['STOP','start the timer','restart','do not start','Start']);
  } finally { x.voice.close(); }
});

test('a stopped job silences playback once and drops an old service result', async () => {
  for (const spoken of [false, true]) {
    const x = rig('darwin', {voiceStay: true, talks: 'always'});
    let complete;
    try {
      x.service.say = () => new Promise(resolve => { complete = resolve; });
      const pending = x.voice.act('an earlier request', 'win');
      x.voice.aloud({kind: 'say', text: 'Reading the report.'});
      if (spoken) {
        await x.voice.act('Stop.', 'win');
        assert.deepEqual(x.effects, ['STOP']);
        assert.equal(x.events.filter(e => e.kind === 'hush').length, 1);
      }
      x.service.busy = () => false;
      x.voice.aloud({kind: 'ended', status: 'stopped'});
      x.voice.aloud({kind: 'idle'});
      complete({ok: false, error: 'obsolete'});
      await pending;
      assert.equal(x.events.filter(e => e.kind === 'hush').length, 1);
      assert.ok(!x.events.some(e => e.text === 'obsolete' || e.error === 'obsolete'));
      assert.equal(x.voice.status().mic, false);
    } finally { x.voice.close(); }
  }
});

test('a late error cannot speak over the next push-to-talk turn', async () => {
  const x = rig('linux', {talks: 'always'});
  let complete;
  try {
    x.service.say = () => new Promise(resolve => { complete = resolve; });
    const pending = x.voice.act('old', 'win');
    x.voice.begin({mode: 'hold', from: 'win'});
    complete({ok: false, error: 'old failure'});
    await pending;
    assert.ok(!x.events.some(e => e.kind === 'speak' || e.error === 'old failure'));
    assert.equal(x.voice.status().listening, true);
  } finally { x.voice.close(); }
});
