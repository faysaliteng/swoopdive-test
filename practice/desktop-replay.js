'use strict';
// Renderer integration with the exact staged HTML, browser bundle and motion
// script. A software canvas supplies video frames in place of a screen device.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {fork}=require('node:child_process');
const {createCanvas,ImageData}=require('@napi-rs/canvas');
const {parseHTML}=require('linkedom');
const {execFileSync}=require('node:child_process');
const root=path.resolve(process.argv[3]||path.join(__dirname,'..'));
const read=file=>fs.readFileSync(path.join(root,'app/ui',file),'utf8');
const {document,window}=parseHTML(read('index.html'));
const el=id=>document.getElementById('eye-'+id);
const video=createCanvas(320,180),view=createCanvas(640,360);
const old=document.createElement.bind(document);
document.createElement=tag=>tag==='video'?video:tag==='canvas'?createCanvas(320,180):old(tag);
el('canvas').getContext=()=>view.getContext('2d');
document.getElementById('motion').hidden=false;
const host=require(path.join(root,'app/lib/vision-host')).createVisionHost(
  ()=>{
    const child=fork(path.join(__dirname,'video-process.js'),[root],{serialization:'advanced'});
    child.postMessage=data=>child.send(data);
    return child;
  });
let event,now=0,next,commandId,stopped=0,calls=0,latest,labels=0;
window.swoopdive={on:f=>{event=f;},call:async(op,p)=>{
  if(op==='practiceVoice'){commandId=p.token;return {ok:true};}
  if(op==='stopLocalDetector'){host.stop();return {ok:true};}
  if(op==='detectLocal'){
    calls++; latest=host.detect(p.frame); const m=await latest;
    if(m.ok)labels+=m.boxes.length;
    return m;
  }
  throw Error('Unrequested IPC '+op);
}};
const track={stop(){stopped++;}};
const navigator={mediaDevices:{getDisplayMedia:async args=>{
  assert.ok(args.video && args.audio===false);
  return {getVideoTracks:()=>[track],getTracks:()=>[track]};
}}};
video.readyState=4;video.play=async()=>{};
const api={};
vm.compileFunction(read('vision-api.js'),['globalThis','module'])(api,undefined);
const ctx={...api,document,window,navigator,setTimeout,clearTimeout,MutationObserver:window.MutationObserver,
  performance:{now:()=>now},requestAnimationFrame:f=>{next=f;return 1;},cancelAnimationFrame:()=>{next=null;}};
vm.compileFunction(read('motion.js'),Object.keys(ctx))(...Object.values(ctx));
async function main(){
  const raw=execFileSync('ffmpeg',['-nostdin','-v','error','-ss','5','-i',process.argv[2],'-an','-frames:v','8','-vf','scale=320:180','-pix_fmt','rgba','-f','rawvideo','pipe:1'],{maxBuffer:3e6});
  el('delay').value='70';
  await el('arena').onclick();
  for(let i=1;i<=300;i++){now=i*1000/60;next();}
  const score=el('score').textContent;
  assert.ok(Number.isFinite(parseInt(score)));
  assert.equal(calls,0);
  await el('voice').onclick();
  event({kind:'practice_command',token:commandId+1,command:'stop'});assert.ok(next);
  event({kind:'practice_command',token:commandId,command:'faster'});
  assert.equal(Number(el('delay').value),45);
  await el('voice').onclick();event({kind:'practice_command',token:commandId,command:'stop'});
  assert.equal(next,null);
  el('focus').checked=true;el('focus').onchange();
  el('detect').checked=true;
  video.currentTime=0;
  await el('capture').onclick();await latest;
  for(let i=0;i<8;i++){
    video.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(raw.buffer,raw.byteOffset+230400*i,230400),320,180),0,0);
    now+=125;video.currentTime+=.125;next();
    await latest;await new Promise(r=>setImmediate(r));
  }
  assert.ok(calls>=8&&labels>5);
  assert.match(el('detection').textContent,/NanoDet/);
  el('focus').checked=false;el('focus').onchange();
  now+=150;video.currentTime+=.15;next();
  el('stop').onclick();await latest;
  assert.equal(stopped,1);assert.equal(next,null);assert.equal(el('json').textContent,'No sample');
  console.log(JSON.stringify({scope:'Staged renderer through software canvas, simulated media and IPC, real ONNX detector. A final pending frame is canceled.',arenaScore:score,commandReducedDelay:true,staleIgnored:true,calls,labels,tracksStopped:stopped},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>host.stop());
