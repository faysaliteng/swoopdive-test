'use strict';
// Wall-clock integration check for local recognition, object tracking and a
// 60 Hz target scheduler. The board is simulated; its processing clock is real.
const path=require('node:path');
const {spawn}=require('node:child_process');
const {replay}=require('./voice-native');
const {distribution}=require('../src/latency');
const {createArena}=require('../src/arena-pilot');
const {createMotionEye}=require('../src/motion-eye');
const {createMotionCoach}=require('../src/motion-coach');
const assert=require('node:assert/strict');
function runVideo(clip){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[path.join(__dirname,'video-model.js'),clip],{stdio:['ignore','pipe','inherit']});
    let out='';
    child.stdout.on('data',x=>{out+=x;});
    child.on('error',reject);
    child.on('close',code=>{
      if(code!==0)return reject(Error('Video test failed '+code));
      try{resolve(JSON.parse(out));}catch(e){reject(e);}
    });
  });
}
async function main(voiceDir,clip,key){
  const arena=createArena({seed:127}),eye=createMotionEye(),coach=createMotionCoach({reflect:true});
  const times=[],actions=[];
  let first,finished,timer,last,missed=0,next,delay=70,video,running=true;
  const finish=()=>{if(!running)return;finished=performance.now();running=false;clearTimeout(timer);};
  function tick(){
    if(!running)return;
    const at=performance.now();
    const data=arena.render(at);
    const scene=eye.update({data,width:320,height:180,at});
    const packet=coach.update(scene,{delayMs:delay,frameLocked:true});
    last=arena.step({packet,data,at,delayMs:delay});
    times.push(performance.now()-at);
    next+=1000/60;
    while(next<performance.now()){next+=1000/60;missed++;}
    timer=setTimeout(tick,Math.max(0,next-performance.now()));
  }
  const speech=await replay(voiceDir,key,{practice:process.argv.includes('--phrases')?'phrases':true,
    onReady(){first=next=performance.now();video=runVideo(clip); tick();},
    onPractice(command){
      if(command==='stop')finish();
      if(command==='faster')delay=Math.max(0,delay-25);
      if(command==='slower')delay=Math.min(180,delay+25);
      actions.push({command,delay,score:last.score,frame:times.length,atMs:Math.round(performance.now()-first)});
    }
  }).finally(finish);
  const vision=await video;
  const seconds=(finished-first)/1000;
  assert.ok(speech.cases.every(row=>row.effects.every(k=>!['route'].includes(k))));
  console.log(JSON.stringify({scope:'Linux CPU concurrency test. One real-time scheduled software arena with generated speech commands. Parallel paced recorded video in an independent model process. No native display, microphone, online session or hardware control.',
    actions,arena:{ticks:times.length,missed,seconds,hz:times.length/seconds,catches:last.catches,crashes:last.crashes,
    score:last.score,costMs:distribution(times)},speech,vision},null,2));
}
main(process.argv[2],process.argv[3],process.argv[4]||'precise').catch(e=>{console.error(e);process.exitCode=1;});
