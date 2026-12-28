'use strict';
// Replays synthetic, non-linguistic PCM. No microphone or inference is used.
// The real AudioWorklet, voice turn detector and command dispatcher run here.
// The VAD and recognition model are replaced with deterministic test doubles.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { createVoice } = require('../app/lib/voice');
const { createEars } = require('../app/lib/ears');
const { micProfile } = require('../app/lib/mic-profile');

const tick = () => new Promise(resolve=>setImmediate(resolve));
function processor(rate, deliver) {
  const src = fs.readFileSync(path.join(__dirname,'../app/ui/mic-worklet.js'),'utf8');
  let Samples;
  vm.runInNewContext(src,{
    AudioWorkletProcessor:class { constructor(){ this.port={postMessage:deliver}; } },
    registerProcessor:(_,ctor)=>{Samples=ctor;},sampleRate:rate,Float32Array,
  });
  return new Samples();
}
function rig(platform, preferences={}, simulate=false) {
  const x = { at:0, mic:[], decodes:0, events:[], effects:[], workers:[], transcript:()=>'', holds:0 };
  const settings = {voice:true,voiceModel:'quick',voiceAuto:true,voiceWake:false,voiceStay:false,
    micProfile:'balanced',callName:'SwoopDive',nameSpelled:[],talks:'off',...preferences};
  x.settings=settings;
  const settingsFn=()=>settings;
  const models={has:k=>k==='quick', config:()=>({}), hasWho:()=>false, stop(){}, list:()=>[]};
  x.service={
    busy:()=>true, say:async t=>{x.effects.push(t); return {ok:true,did:'steer'};},
    stop:async()=>{x.effects.push('STOP');}, voiceHold(){x.holds++; return ()=>x.holds--;},
  };
  const spawn=()=>{
    const handlers={};
    const worker={
      on:(kind,f)=>{handlers[kind]=f;},kill(){}, send:m=>handlers.message(m),
      postMessage(m) {
        if (!simulate) return;
        if (m.op==='load') {
          const profile=micProfile(m.micProfile);
          worker.ears=createEars({ platform, profile, clock:()=>x.at,emit:worker.send,
            // Count samples over the floor so a one-sample impulse does not qualify.
            vad:{reset(){},accept:block=>{
              let active=0;
              for(const v of block) if (Math.abs(v)>profile.threshold*0.02) active++;
              return active>block.length/4;
            }},
            write:async samples=>{x.decodes++;return x.transcript(samples);},
          });
          worker.send({kind:'ready'});
        } else if (m instanceof Float32Array) worker.ears.hear(m);
        else if (typeof worker.ears?.[m.op]==='function') worker.ears[m.op](...(m.args||[]));
      },
    };
    x.workers.push(worker); return worker;
  };
  x.voice=createVoice({platform,store:{settings:settingsFn,set:patch=>Object.assign(settings,patch)},
    service:x.service,models,spawn,emit:e=>x.events.push({...e,at:x.at}),mic:on=>x.mic.push(on),now:()=>x.at});
  return x;
}

// Render 128-sample host blocks against a virtual audio clock. Amplitudes
// deliberately straddle the synthetic detector's threshold. They are not
// measures of a model's speech sensitivity or room sound levels.
function capture(x, rate) {
  let pos=0;
  let seed=7;
  const worklet=processor(rate, samples=>{x.at+=samples.length/16;x.voice.hear(samples);});
  return async function play(ms,amp=0,noise=false) {
    const last=pos+Math.round(ms*rate/1000);
    while (pos<last) {
      const pcm=new Float32Array(Math.min(128,last-pos));
      for(let i=0;i<pcm.length;i++,pos++) {
        const t=pos/rate;
        seed=Math.imul(seed,1664525)+1013904223|0;
        pcm[i]=noise ? (pos%1771===0?0.2:amp*seed/2147483648)
          : amp*Math.sin(2*Math.PI*227*t)*(0.94+0.06*Math.sin(12*Math.PI*t));
      }
      const before=x.at;
      worklet.process([[pcm]]);
      if(x.at!==before) await tick();
    }
    await tick();
  };
}

const assert=require('node:assert/strict');
const cases=[['darwin',44100],['win32',48000],['linux',16000]];
async function replay(platform,rate) {
  const out={platformParameter:platform,inputHz:rate};
  async function trial(settings,fn) {
    const x=rig(platform,settings,true);
    try { await fn(x,capture(x,rate)); }
    finally { x.voice.close(); }
    assert.equal(x.holds,0);
    assert.equal(x.mic.at(-1),false);
  }
  await trial({micProfile:'soft'},async(x,play)=>{
    x.transcript=()=>x.at<550?'blue':'blue no green';
    x.voice.begin({mode:'hold',from:'win'});
    await play(1200,0.0108);
    await play(1400);
    assert.equal(x.holds,1);
    assert.equal(x.effects.length,0);
    assert.ok(x.events.some(e=>e.phase==='revised'));
    out.firstPartialMs=x.events.find(e=>e.phase==='partial').at;
    const released=x.at;
    x.voice.done();
    await play(500);
    assert.deepEqual(x.effects,['blue no green']);
    out.releaseToFinalMs=x.events.find(e=>e.final).at-released;
    assert.ok(out.releaseToFinalMs<=256);
    out.correctedFinals=x.effects.length;
  });
  await trial({micProfile:'noisy'},async(x,play)=>{
    x.transcript=()=> 'stop';
    x.voice.begin({mode:'hold',from:'win'});
    await play(1500,0.006,true);
    x.voice.done();
    await play(500);
    assert.equal(x.decodes,0);
    assert.equal(x.effects.length,0);
    out.noiseDecodes=x.decodes;
  });
  await trial({voiceWake:true},async(x,play)=>{
    x.voice.apply();
    x.voice.spoken('reading this page');
    x.transcript=()=> 'reading this page';
    await play(1200,0.024);
    await play(900);
    assert.ok(x.decodes>0);
    assert.deepEqual(x.effects,[]);
    out.echoCommands=x.effects.length;
    const began=x.at;
    x.transcript=()=> 'stop';
    await play(1000,0.06);
    await play(500);
    assert.deepEqual(x.effects,['STOP']);
    out.interruptMs=x.events.find(e=>e.kind==='hush').at-began;
    assert.ok(out.interruptMs<=384);
    out.interrupts=x.effects.length;
  });
  await trial({},async(x,play)=>{
    x.transcript=()=> 'wait';
    x.voice.begin({mode:'hold',from:'win'});
    await play(680,0.08);
    x.voice.done();
    await play(500);
    assert.deepEqual(x.effects,['wait']);
    out.waitRouted=x.effects.length;
  });
  await trial({},async(x,play)=>{
    let finish;
    x.transcript=()=>new Promise(y=>{finish=y;});
    x.voice.begin({mode:'hold',from:'win'});
    await play(700,0.05);
    assert.equal(x.holds,1);
    x.voice.micFailed('unplugged');
    finish('obsolete');
    await tick();
    assert.equal(x.holds,0);
    assert.deepEqual(x.effects,[]);
    out.commandsAfterLoss=x.effects.length;
  });
  return out;
}
async function benchmark() {
  const result={
    method:'Synthetic PCM, simulated audio clock, scripted VAD and transcripts, stub service. Timings exclude hardware and inference. Platform parameters are not native OS tests.',
    host:process.platform,
    results:[],
  };
  for(const task of cases) result.results.push(await replay(...task));
  return result;
}
module.exports={processor,rig,tick,capture,replay,cases,benchmark};
if(require.main===module) benchmark().then(
  x=>console.log(JSON.stringify(x,null,2)),
  err=>{console.error(err);process.exitCode=1;},
);
