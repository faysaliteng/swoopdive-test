'use strict';
// Renderer assertions. Local synthetic canvas and simulated live-provider transport only.
const {parseHTML}=require('linkedom');
const {createCanvas}=require('@napi-rs/canvas');
const {readFileSync}=require('node:fs');
const path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {focusObservation}=require('../src/live-loop');
async function run(dir){
  const read=x=>readFileSync(path.join(dir,x),'utf8');
  const {document,window}=parseHTML(read('index.html')),el=id=>document.getElementById('eye-'+id);
  const view=createCanvas(640,360),video=createCanvas(320,180),g=video.getContext('2d');
  el('canvas').getContext=()=>view.getContext('2d');
  el('canvas').getBoundingClientRect=()=>({left:0,top:0,width:640,height:360});
  const build=document.createElement.bind(document);
  document.createElement=name=>name==='canvas'?createCanvas(320,180):name==='video'?video:build(name);
  document.getElementById('motion').hidden=false;
  video.readyState=4;video.play=async()=>{};
  let now=0,next,stopped=0,pending=false,busy=false,calls=[],px;
  const track={stop(){stopped++;}};
  const navigator={mediaDevices:{getDisplayMedia:async()=>({getVideoTracks:()=>[track],getTracks:()=>[track]})}};
  window.swoopdive={on(){},call:async(name,args)=>{
    if(name==='detectLocal'){
      return {ok:true,boxes:[{label:'sample',x:px-10,y:70,vx:0,vy:0,w:20,h:20,score:.89,id:23}]};
    }
    if(name==='stopLocalDetector')return {ok:true};
    calls.push({name,args,now});
    if(name==='motionTick'){
      assert.ok(focusObservation(args.sample));
      assert.ok(!busy);busy=true;
      if(pending)await pending;
      busy=false;
    }
    return {ok:true,id:'c'.repeat(36)};
  }};
  const api={};
  vm.compileFunction(read('vision-api.js'),['globalThis','module'])(api,undefined);
  const ctx={...api,document,window,navigator,MutationObserver:window.MutationObserver,performance:{now:()=>now},
    requestAnimationFrame:fn=>{next=fn;return 1;},cancelAnimationFrame:()=>{next=null;},setTimeout,clearTimeout};
  vm.compileFunction(read('motion.js'),Object.keys(ctx))(...Object.values(ctx));
  async function tick(i){
    now+=1000/60;video.currentTime=now/1000;
    px=80+Math.round(i*1.3)%170;
    g.fillStyle='#121625';g.fillRect(0,0,320,180);g.fillStyle='#5aeaf3';g.fillRect(px-10,70,20,20);
    assert.ok(next,el('status').textContent);next();await Promise.resolve();
  }
  el('grid').checked=true;el('delay').value='70';
  await el('fast').onclick();
  for(let i=1;i<=300;i++)await tick(i);
  const coverage=parseInt(el('score').textContent,10);
  assert.ok(coverage>60,el('status').textContent);
  assert.equal(calls.length,0);
  let resolve;
  pending=new Promise(r=>{resolve=r;});
  await el('stream').onclick();
  for(let i=301;i<=360;i++)await tick(i);
  assert.equal(calls.filter(x=>x.name==='motionTick').length,1);
  resolve();pending=false;
  for(let i=361;i<=980;i++)await tick(i);
  const streamed=calls.filter(x=>x.name==='motionTick');
  assert.ok(streamed.length>2&&streamed.length<=30);
  streamed.forEach((v,i)=>{
    assert.ok(focusObservation(v.args.sample));
    if(i)assert.ok(v.now-streamed[i-1].now>=200);
  });
  el('stop').onclick();assert.equal(next,null);
  assert.equal(calls.at(-1).name,'motionClose');
  const counts=[];
  for(const semantic of [false,true]){
    calls=[];el('detect').checked=semantic;
    await el('capture').onclick();
    for(let i=1;i<=12;i++)await tick(i);
    el('box').checked=semantic;el('box').onchange();
    el('canvas').onclick({clientX:px*2,clientY:160});
    assert.equal(el('clear').hidden,false);
    await el('stream').onclick();
    for(let i=13;i<=100;i++)await tick(i);
    assert.equal(el('send').disabled,true);
    const events=calls.filter(x=>x.name==='motionTick');
    assert.ok(events.length>0,el('status').textContent);
    counts.push(events.length);
    el('clear').onclick();assert.equal(calls.at(-1).name,'motionClose');
    assert.equal(el('json').textContent,'No sample');
    el('stop').onclick();assert.equal(next,null);
  }
  assert.equal(stopped,2);
  console.log(JSON.stringify({scope:'Packaged JS in a software renderer. Synthetic motion, timestamps, media, detections and IPC.',coverage,firstBlockedSecond:1,
    demoEvents:streamed.length,colorEvents:counts[0],modelEvents:counts[1],stopped},null,2));
}
run(path.resolve(process.argv[2]||path.join(__dirname,'../app/ui'))).catch(e=>{console.error(e);process.exitCode=1;});
