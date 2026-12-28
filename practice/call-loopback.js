'use strict';
// This runs the native speech engines and call pipeline entirely offline.
// No external call, account, audio device, recording file or remote AI.
const {Worker,parentPort,isMainThread,workerData}=require('node:worker_threads');
const {setTimeout:wait}=require('node:timers/promises');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {TALK,MODELS,VAD}=require('../app/lib/models');
const {createSpeaker}=require('../app/lib/call-voice');
const {createCallLine}=require('../app/lib/call-line');
const {createHear}=require('../app/lib/hear');
const {processor}=require('./voice-bench');
const now=()=>performance.now();
const compact=s=>s.toLowerCase().replace(/[^a-z ]/g,'').trim();
async function run(folder,key='quick') {
  const packageConfig=(name,m)=>{
    const base=path.resolve(folder,name);
    for(const [rel,size] of Object.entries(m.files)) assert.equal(fs.statSync(path.join(base,rel)).size,size);
    return m.config(path.join(base,path.dirname(Object.keys(m.files)[0])));
  };
  const asr=packageConfig(key,MODELS[key]);
  const tts=packageConfig('talk',TALK);
  const workers=[],events=[],heard=[],speech=[],pending=new Map();
  let error=null,next=0;
  function launch(kind){
    const w=new Worker(__filename,{workerData:kind});
    workers.push(w);w.kill=()=>w.terminate();
    w.on('error',e=>{error=e;});
    return w;
  }
  const talk=launch('talk');
  talk.on('message',m=>{
    if(m.kind==='broken') {
      error=Error(m.text);
      for(const request of pending.values()) request.reject(error);
      pending.clear();
    }
    if(m.kind==='sound'&&pending.has(m.id)) {pending.get(m.id).resolve(m);pending.delete(m.id);}
  });
  function make(text,sid) {
    if(error)throw error;
    return new Promise((resolve,reject)=>{
      const id=++next;
      pending.set(id,{resolve,reject});
      talk.postMessage({op:'say',id,pieces:[text],lang:'en',speed:1,sid});
    });
  }
  const hear=createHear({spawn:()=>launch('asr'),models:{config:()=>asr,has:id=>id===key,vadFile:path.resolve(folder,VAD.file)},
    settings:()=>({voiceModel:key}),sound:async()=>({ok:true}),now});
  const ear=hear.line('call');
  const pcm=[];
  const line=createCallLine({native:()=>({line:async m=>{
    if(m.do==='say'){
      const b=Buffer.from(m.pcm,'base64');
      pcm.push({samples:Float32Array.from({length:b.length/2},(_,i)=>b.readInt16LE(2*i)/32768),rate:m.rate});
    }
    return {ok:true};
  }})});
  const speaker=createSpeaker({line,make:async()=>null,emit:e=>events.push(e.kind),sleep:async()=>{}});
  const report={method:'Offline in-memory PCM loopback. Native Supertonic 3 CPU TTS through call speaker and line conversion, resampling, Silero and native ASR on the call listener. Audio replay at media cadence. Simulated native line and speaker clock. No device or call provider.',
    tts:TALK.credit,asr:MODELS[key].name,cases:[]};
  const watchdog=setTimeout(()=>{console.error('Native audio replay exceeded two minutes');process.exit(1);},120000);
  try{
    const startup=await ear.start({language:'en',onPiece:p=>heard.push({...p,received:now()}),onSpeech:on=>speech.push(on),onError:e=>{error=Error(String(e));}});
    assert.equal(startup.ok,true,startup.error);
    await line.open();
    talk.postMessage({op:'load',model:tts});
    async function feed(sound){
      const clock=now(),samples=sound.samples;
      const worklet=processor(sound.rate,chunk=>hear.hear(chunk));
      const quantum=Math.round(sound.rate*.032);
      const frames=new Float32Array(samples.length+Math.round(1.8*sound.rate));
      frames.set(samples,Math.round(.24*sound.rate));
      for(let i=0;i<frames.length;i+=quantum){
        await wait(Math.max(0,clock+1000*i/sound.rate-now()));
        for(let j=i;j<Math.min(frames.length,i+quantum);j+=128)
          worklet.process([[frames.subarray(j,Math.min(j+128,i+quantum))]]);
        if(error)throw error;
      }
    }
    for(const [text,sid] of [['Hello, this is the digital assistant.',0],['Please wait a moment.',5],['I will call back tomorrow morning.',1]]) {
      const since=now(),sound=await make(text,sid);
      const generatedMs=Math.round(now()-since);
      assert.ok(sound.samples.length>0&&sound.samples.every(Number.isFinite));
      assert.ok(await speaker.say({text,lang:'en',sound}));
      const loop=pcm.shift();
      assert.equal(loop.samples.length,sound.samples.length);
      const before=heard.length;
      let echoPieces=0;
      if(!report.cases.length){
        ear.own(true);
        try{await feed(loop);}finally{ear.own(false);}
        await wait(500);echoPieces=heard.length-before;
      }
      const n=heard.length;
      await feed(loop);
      for(let i=0;i<60&&heard.length===n;i++)await wait(50);
      const decoded=heard.slice(n).map(p=>p.text).join(' ');
      const row={text,sid,rate:sound.rate,audioMs:Math.round(1000*sound.samples.length/sound.rate),
        generatedMs,decoded,exact:compact(decoded)===compact(text),echoPieces};
      report.cases.push(row);
      if(process.env.VERBOSE) console.error(row);
    }
    const sample=await make('Please cancel this sentence.',0);
    let cancel;
    const block=()=>new Promise(resolve=>{cancel=resolve;});
    const sp=createSpeaker({line,make:async()=>sample,sleep:block,emit:e=>events.push(e.kind)});
    const speaking=sp.say({text:'Please cancel this sentence. The next part must never reach the line.',lang:'en'});
    await wait(25);
    const started=now();
    sp.hush();
    let released=false;
    speaking.then(()=>{released=true;});
    await wait(20);
    report.canceledWithoutPlaybackCompletion=released;
    cancel();
    assert.equal(await speaking,false);
    report.cancelCheckMs=Math.round(now()-started);
    report.canceledTurnChunks=pcm.length;
    report.roomFallbacks=events.filter(kind=>kind==='sound'||kind==='speak').length;
    await ear.stop();
    if(error)throw error;
    return report;
  } finally {
    clearTimeout(watchdog);speaker.hush();hear.close();await line.close();
    await Promise.all(workers.map(w=>w.terminate()));
  }
}
if(!isMainThread){
  process.parentPort={on:(_,fn)=>parentPort.on('message',data=>fn({data})),postMessage:m=>parentPort.postMessage(m)};
  if(workerData==='talk')require('../app/lib/talk-worker');
  else require('../app/lib/voice-worker');
}else if(require.main===module)run(process.argv[2],process.argv[3]).then(r=>{
  console.log(JSON.stringify(r,null,2));
  if(!r.canceledWithoutPlaybackCompletion||r.canceledTurnChunks!==1||r.roomFallbacks||r.cases.some(c=>c.echoPieces||!c.decoded))process.exitCode=1;
},e=>{console.error(e);process.exitCode=1;});
module.exports={run};
