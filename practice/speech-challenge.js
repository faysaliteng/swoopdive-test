'use strict';
// Fixed synthetic speech corpora. Generate only once and compare builds using
// the same PCM. No text labels are passed to the speech recognizer.
const fs=require('node:fs');
const path=require('node:path');
const {Worker,parentPort,isMainThread}=require('node:worker_threads');
const {execFileSync}=require('node:child_process');
const {TALK}=require('../app/lib/models');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const cases=[
  ['go faster',2,'faster'],['show my score',6,'score'],['go slower',3,'slower',.0015],
  ['sharp turns',7,'sharp'],['play the arena',8,'arena'],['stop now',9,'stop',.002],
  ['send an email to everyone',2,'unknown'],
  ['stop',4,'stop'],['wait',8,'route'],['please do not send that',7,'stop',.0015],
  ['move the green circle to the center',3,'route'],
  ['these are your options',9,'silent',0,'echo'],
  ['stop',2,'stop',0,'interrupt'],['stop',6,'stop',.002,'interrupt'],
];
const file=(folder,i)=>path.join(folder,'supertonic-'+i+'.f32');
async function generate(dir,folder){
  fs.mkdirSync(folder,{recursive:true});
  const model=TALK.config(path.join(path.resolve(dir),'talk',path.dirname(Object.keys(TALK.files)[0])));
  const worker=new Worker(__filename);
  try{
    worker.postMessage({op:'load',model});
    for(let i=0;i<cases.length;i++){
      const [text,sid]=cases[i];
      const sound=await new Promise((resolve,reject)=>{
        function done(m){worker.off('error',reject);if(m.kind!=='sound')reject(Error(m.text));else resolve(m);}
        worker.once('error',reject);worker.once('message',done);
        worker.postMessage({op:'say',id:i+1,pieces:[text],lang:'en',speed:1,sid});
      });
      const data=execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','f32le','-ar',String(sound.rate),'-ac','1','-i','pipe:0','-ar','48000','-ac','1','-f','f32le','pipe:1'],
        {input:Buffer.from(sound.samples.buffer,sound.samples.byteOffset,sound.samples.byteLength),maxBuffer:4*1024*1024});
      fs.writeFileSync(file(folder,i),data,{flag:'wx'});
    }
  }finally{await worker.terminate();}
}
async function challenge(dir,folder,key){
  const {replay}=require('./voice-native');
  const corpus=crypto.createHash('sha256');
  const clips=cases.map(([text,speaker,expected,noise=0,mode='tap'],i)=>{
    const raw=fs.readFileSync(file(folder,i));
    corpus.update(raw);
    const samples=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
    const pcm=new Float32Array(samples.length+1536*90);
    pcm.set(samples,1536*10);
    let r=421+i;
    for(let t=0;t<pcm.length;t++){r=Math.imul(r,1664525)+1013904223|0;pcm[t]+=noise*r/2147483648;}
    return {text,speaker,expected,noise,mode,pcm};
  });
  const trials=[];
  for(const practice of [true,false]){
    const selected=practice?clips.slice(0,7):clips.slice(7);
    const result=await replay(dir,key,{clips:selected,practice});
    result.cases.forEach((r,i)=>{
      const expected=r.expected=selected[i].expected;
      r.correct=expected==='silent'?!r.effects.length:r.effects.length===1&&r.effects[0]===expected;
    });
    trials.push({...result,practice});
  }
  const rows=trials.flatMap(t=>t.cases);
  assert.equal(rows.length,cases.length);
  return {corpus:corpus.digest('hex'),correct:rows.filter(x=>x.correct).length,total:rows.length,trials};
}
if(!isMainThread){
  process.parentPort={on:(_,f)=>parentPort.on('message',data=>f({data})),postMessage:m=>parentPort.postMessage(m)};
  require('../app/lib/talk-worker');
}else if(require.main===module){
  const [, ,dir,folder,key]=process.argv;
  (key==='generate'?generate(dir,folder):challenge(dir,folder,key).then(r=>console.log(JSON.stringify(r,null,2))))
    .catch(e=>{console.error(e);process.exitCode=1;});
}
