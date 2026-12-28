'use strict';
// Offline integration test. Exercise the real app worklet, VAD, model, turn logic
// and command dispatcher. Only the microphone, utilityProcess port and job effects
// are replaced. No microphone permissions, account, network or desktop required.
const {Worker,parentPort,isMainThread}=require('node:worker_threads');
const {execFileSync}=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {MODELS,VAD}=require('../app/lib/models');
const {createVoice}=require('../app/lib/voice');
const {processor}=require('./voice-bench');
const commands=[
  ['stop','slt'],['stop','rms'],['wait','awb'],['do not send','awb'],
  ['start the timer','slt'],['stop the music','rms'],
  ['open the calculator','slt'],['move the window to the left and wait for my next command','rms'],
  ['blue no green','slt',.001],['stop','rms',.001],
  ['reading this page','rms',0,'echo'],['stop','slt',0,'interrupt'],['stop','rms',.001,'interrupt']
];
function audio(text,speaker,noise=0) {
  const b=execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i',
    'flite=voice='+speaker+':text='+text,'-ar','48000','-ac','1','-f','f32le','pipe:1']);
  const pcm=new Float32Array(1536*10+b.length/4+1536*80);
  pcm.set(new Float32Array(b.buffer,b.byteOffset,b.length/4),1536*10);
  let state=303;
  for(let k=0;k<pcm.length;k++){
    state=Math.imul(1664525,state)+1013904223|0;
    pcm[k]+=state/2147483648*noise;
  }
  return pcm;
}
const clean=text=>text.toLowerCase().replace(/[^a-z ]/g,'').trim();
async function replay(dir,key,{clips=null,practice=false,onReady=()=>{},onPractice=()=>{}}={}){
  const model=MODELS[key];
  assert.ok(model);
  const base=path.resolve(dir,key);
  const vadFile=path.resolve(dir,VAD.file);
  for(const [name,bytes] of Object.entries(model.files)) assert.equal(fs.statSync(path.join(base,name)).size,bytes);
  assert.equal(fs.statSync(vadFile).size,VAD.bytes);
  const config=model.config(path.join(base,path.dirname(Object.keys(model.files)[0])));
  const settings={voice:true,voiceModel:key,voiceAuto:true,voiceWake:false,voiceStay:false,
    voiceLanguage:'en',micProfile:'balanced',callName:'SwoopDive',nameSpelled:[],talks:'off'};
  const now=()=>performance.now();
  const actions=[],events=[],messages=[];
  let error=null,holds=0;
  const workers=[];
  function spawn(){
    const worker=new Worker(__filename);
    workers.push(worker);
    worker.kill=()=>worker.terminate();
    worker.on('error',e=>{error=e;});
    worker.on('message',m=>{
      if(m.kind==='error'||m.kind==='broken')error=Error(m.text);
      messages.push({...m,at:now()});
    });
    return worker;
  }
  const voice=createVoice({platform:process.platform,store:{settings:()=>settings,set:p=>Object.assign(settings,p)},
    service:{busy:()=>!practice,say:async text=>{actions.push({type:'route',text,at:now()});return {ok:true,did:'steer'};},
      stop:async()=>{actions.push({type:'stop',at:now()});},voiceHold:()=>{holds++;return ()=>{holds--;};}},
    models:{list:()=>[],has:k=>k===key,vadFile,config:()=>config,stop(){},hasWho:()=>false},spawn,
    emit:m=>{
      events.push({...m,at:now()});
      if(practice && m.kind==='practice_command'){
        actions.push({type:m.command,at:now()});
        onPractice(m.command);
      }
    },mic:()=>{},now});
  async function until(check,timeout=12000){
    const end=now()+timeout;
    while(!check()&&!error&&now()<end)await wait(5);
    if(error)throw error;
    assert.ok(check(),'Timeout waiting for the native voice pipeline');
  }
  const inputs=practice==='phrases'?[['speed up','rms'],['tell me the score','slt'],['slow down','rms'],['open the calculator','slt'],['stop the game','rms']]:
    practice?[['faster','rms'],['score','slt'],['slower','rms'],['open the calculator','slt'],['stop','rms']]:commands;
  const trials=clips||inputs.map(([text,speaker,noise=0,mode='tap'])=>({text,speaker,noise,mode,pcm:audio(text,speaker,noise)}));
  try{
    const start=now();
    voice.near(); await until(()=>voice.ready(),90000);
    onReady();
    const report={model:model.name,description:model.credit,platform:process.platform,node:process.version,
      method:(clips?'Generated Supertonic 3 speech converted to 48 kHz mono':'Generated 48 kHz mono FFmpeg Flite speech')+', real mic worklet and Sherpa ONNX inference on CPU, 32 ms paced audio. Noise is seeded uniform full-scale amplitude. Playback state is signaled. No actual speaker, microphone, echo cancellation or remote service. Job effects recorded only.',
      bootMs:Math.round(now()-start),cases:[]};
    for(const {text,speaker,mode,noise,pcm} of trials) {
      const stream=processor(48000,a=>voice.hear(a));
      actions.length=events.length=messages.length=0;
      if(mode==='tap') assert.ok(voice.begin({mode:'tap',from:practice?'practice':'win',practiceToken:1}).ok);
      else {
        settings.voiceWake=true;voice.apply();voice.spoken(mode==='echo'?text:'reading this page');
      }
      const t0=now();
      let lag=0;
      for(let i=0;i<pcm.length;i+=1536){
        const due=t0+i/48;
        await wait(Math.max(0,due-now())); lag=Math.max(lag,now()-due);
        if(error)throw error;
        if(mode==='tap'&&messages.some(m=>m.kind==='final'))break;
        for(let j=i;j<Math.min(pcm.length,i+1536);j+=128)stream.process([[pcm.subarray(j,j+128)]]);
      }
      if(mode==='tap'){
        if(voice.status().listening)voice.done();
        await until(()=>messages.some(m=>m.kind==='final'));
      } else {voice.spoken('');await wait(550);}
      await until(()=>!holds);
      const get=kind=>messages.find(m=>m.kind===kind);
      const end=get('final')||get('stop');
      const origin=get('speech')?.at;
      const diff=(a,b)=>a==null||b==null?null:Math.round(a-b);
      const row={text,speaker,noise,mode,heard:end?.text??null,exact:end?clean(end.text)===text:null,
        effects:actions.map(a=>a.type),firstPartialMs:diff(get('partial')?.at,origin),finalMs:diff(get('final')?.at,origin),
        actionFromFeedMs:diff(actions[0]?.at,t0+320),hushFromFeedMs:diff(events.find(e=>e.kind==='hush')?.at,t0+320),
        maxPacingOverrunMs:Math.round(lag)};
      report.cases.push(row);
      if(process.env.VERBOSE)console.error(JSON.stringify(row));
    }
    report.workers=workers.length;
    return report;
  } finally {voice.close();await Promise.all(workers.map(w=>w.terminate()));}
}
if(!isMainThread){
  process.parentPort={on:(_,fn)=>parentPort.on('message',data=>fn({data})),postMessage:m=>parentPort.postMessage(m)};
  require('../app/lib/voice-worker');
}else if(require.main===module)replay(process.argv[2],process.argv[3]||'quick')
  .then(r=>console.log(JSON.stringify(r,null,2)),e=>{console.error(e);process.exitCode=1;});
module.exports={replay};
