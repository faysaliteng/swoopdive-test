'use strict';
// Runs the actual utility-process speech module and native ONNX inference.
// Input is a generated voice played at microphone cadence. No hardware or network.
const { Worker, parentPort, isMainThread } = require('node:worker_threads');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const path = require('node:path');
if (!isMainThread) {
  process.parentPort = { on: (name,fn) => parentPort.on(name,data=>fn({data})), postMessage: m=>parentPort.postMessage(m) };
  require('../app/lib/voice-worker');
} else {
  const { MODELS, VAD } = require('../app/lib/models');
  const { isStop,isPause } = require('../app/lib/words');
  const fs = require('node:fs');
  async function main() {
    if (!process.argv[2]) throw Error('Provide a voice directory with quick/ and silero_vad.int8.onnx');
    const dir=path.resolve(process.argv[2]), model=MODELS.quick.config(path.join(dir,'quick',path.dirname(Object.keys(MODELS.quick.files)[0]))), vad=path.join(dir,VAD.file);
    for (const [name,size] of Object.entries(MODELS.quick.files)) {
      if (fs.statSync(path.join(dir,'quick',name)).size !== size) throw Error('Incomplete model');
    }
    if (fs.statSync(vad).size!==VAD.bytes) throw Error('Incomplete VAD');
    const worker=new Worker(__filename); const events=[];
    let failure=null;
    worker.on('error',e=>{failure=e;});
    worker.on('message',m=>{ if (['broken','error'].includes(m.kind)) failure=Error(m.text); events.push({...m,t:performance.now()}); });
    const send = data => worker.postMessage(data);
    const until=async (f,ms=30000)=>{
      const end=performance.now()+ms;
      while(!events.some(f) && !failure && performance.now()<end) await wait(10);
      if (failure) throw failure;
      if(!events.some(f)) throw Error('Worker did not answer');
    };
    try {
      const start=performance.now();
      send({op:'load',model,vad,platform:process.platform,lang:'en',micProfile:'balanced'});
      await until(e=>e.kind==='ready',90000);
      const report={model:'Quick',profile:'balanced',input:'FFmpeg flite at 16 kHz, paced in 32 ms blocks',bootMs:Math.round(performance.now()-start),cases:[]};
      let id=0;
      for(const [text,voice] of [['stop','slt'],['wait','rms'],['open the calculator','slt'],['do not send','awb'],['blue no green','slt'],['stop the music','rms']]){
        id++;
        const raw=execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','flite=voice='+voice+':text='+text,'-ar','16000','-ac','1','-f','f32le','pipe:1']);
        const data=new Float32Array(512*10+raw.length/4+512*65);
        data.set(new Float32Array(raw.buffer,raw.byteOffset,raw.length/4),512*10);
        send({op:'begin',args:['tap',id]});
        const t=performance.now();
        for(let i=0;i<data.length;i+=512){
          if(events.some(e=>e.id===id && e.kind==='final')) break;
          send(data.slice(i,i+512)); await wait(Math.max(0,t+(i+512)/16-performance.now()));
        }
        send({op:'finish',args:[id]});await until(e=>e.id===id && e.kind==='final');
        const get=kind=>events.find(e=>e.id===id && e.kind===kind);
        const final=get('final'), partial=get('partial'), speech=get('speech');
        const clean=s=>s.toLowerCase().replace(/[^a-z ]/g,'').trim();
        report.cases.push({text,voice,heard:final.text,exact:clean(text)===clean(final.text),
          interpreted:isStop(final.text)?'stop':isPause(final.text)?'wait':'other',
          onsetToPartialMs:partial&&speech?Math.round(partial.t-speech.t):null,
          onsetToFinalMs:speech?Math.round(final.t-speech.t):null});
      }
      console.log(JSON.stringify(report,null,2));
    } finally { await worker.terminate(); }
  }
  main().catch(e=>{console.error(e);process.exitCode=1;});
}
