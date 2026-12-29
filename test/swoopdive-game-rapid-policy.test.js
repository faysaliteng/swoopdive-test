'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGameView}=require('../src/game-view');
const {createVisualPolicy,specialist}=require('../src/game-visual-policy');
const {actorKey}=require('../src/game-rapid-policy');
const {createPlay}=require('../src/plays');
const names=['Table Tennis','Canyon Glider','Road Crossing','Sky Hopper','Space Squadron',
  'Dusk Runner','Platform Dash','Knife Wheel','Fruit Slicer','Tower Defense','Traffic Control','Train Switch','Control Tower'];
const point=(x,y)=>({x,y});
const toSeen=p=>p;
function rect(data,x,y,w,h,tone){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([...tone,255],4*(300*j+i));
}
function picture(at=0,mode='glider'){
  const data=new Uint8ClampedArray(4*300*160);
  rect(data,0,0,300,160,[10,26,44]);
  const green=[40,148,72],white=[229,240,250];
  if(mode==='glider'||mode==='incomplete'){
    rect(data,58,93,12,4,white);
    rect(data,150,52,18,4,green);
    if(mode==='glider')rect(data,150,100,18,4,green);
    rect(data,110,11,64,4,white);
  }
  if(mode==='runner'||mode==='cliff'||mode==='twins'){
    for(const x of (mode==='twins'?[70,156]:[70])){
      rect(data,x-3,93,6,4,[20,55,180]);
      rect(data,x-3,99,6,5,[215,127,33]);
    }
    const length=mode==='cliff'?78:300;
    rect(data,0,106,length,3,green);
    rect(data,0,109,length,10,[151,83,42]);
  }
  return {at,width:300,height:160,data};
}
function sample(part,image,frame){
  const rgb=Buffer.alloc(300*160*3);
  for(let i=0,j=0;i<image.data.length;i+=4){
    rgb[j++]=image.data[i];rgb[j++]=image.data[i+1];rgb[j++]=image.data[i+2];
  }
  return {ok:true,at:image.at,frame,saw:[{...part,rgb:rgb.toString('base64')}]};
}
test('rapid profiles abstain on blank, transparent, out-of-order and unsupported views',()=>{
  for(const name of names){
    assert.equal(specialist(name).source,'game-rapid-policy.js');
    const decide=createVisualPolicy(name);
    for(const t of [0,1,2])assert.equal(decide(picture(t*90,'empty')).state,'hold',name);
    for(const t of [200,300,400]){
      const f=picture(t);
      f.data[3]=0;assert.equal(decide(f).state,'hold',name);
    }
    assert.equal(decide(picture(50)).state,'hold',name);
    assert.equal(decide({at:2000,width:0,height:0,data:new Uint8Array(0)}).state,'hold');
  }
  assert.equal(specialist('unknown'),null);
  for(const name of ['jump','Snake','Canyon','Canyon Glider 2',{},null])assert.equal(actorKey(name),null);
});
test('actor proposals require two complete frames and a single visible runner',()=>{
  for(const [name,mode,expected] of [
    ['Canyon Glider','glider',['space']],['Platform Dash','runner',['right']],
    ['Platform Dash','cliff',['right','space']],['Platform Dash','twins',null],
    ['Canyon Glider','incomplete',null],['Canyon Glider','runner',null],['Platform Dash','glider',null]
  ]){
    const decide=createVisualPolicy(name);
    assert.equal(decide(picture(0,mode),false).state,'hold');
    const a=decide(picture(100,mode),false);
    if(expected)assert.deepEqual(a.keys,expected,JSON.stringify(a));
    else assert.equal(a.state,'hold',name);
    assert.equal(decide(picture(400,mode)).state,'hold');
  }
});
function rig(mode='glider',profile='Canyon Glider',points=[]){
  let seq=0;
  const s={time:1100,live:true,mode};
  s.view=createGameView({point,toSeen,now:()=>s.time,active:()=>s.live,capture:async q=>
    sample(q.ask[0].part,picture(s.time,s.mode),++seq)});
  s.read=()=>s.view.gameView(0,0,299,159,points,30,[],profile);
  s.next=()=>{s.time+=100;return s.view.gameView();};
  return s;
}
test('a visual lift is a single short press scoped to the current frame',async()=>{
  for(const reset of ['spent','lost','expired','hidden','clear']){
    const s=rig(),v=s.view,key={do:'keydown',key:'space'};
    await s.read();assert.equal(v.valid(key,33),false);
    const seen=await s.next();
    assert.equal(seen.advice.ms,33);
    assert.equal(v.valid(key,33),true);
    assert.equal(v.valid({kind:'keys',keys:['space'],ms:33}),true);
    assert.equal(v.valid({kind:'keys',keys:['space','right'],ms:33}),false);
    for(const ms of [undefined,0,11,-100,34,200,Infinity,NaN])assert.equal(v.valid(key,ms),false);
    for(const other of [{do:'keydown',key:'left'},{do:'move',x:64,y:91},{do:'click',x:64,y:91},
      {kind:'click',x:64,y:91},{x:64,y:91},{...key,x:0},{...key,ms:33}])assert.equal(v.valid(other,33),false);
    if(reset==='spent')v.consumePulse();
    if(reset==='lost')s.live=false;
    if(reset==='expired')s.time+=121;
    if(reset==='hidden'){s.mode='incomplete';await s.next();}
    if(reset==='clear')v.clear();
    assert.equal(v.valid(key,33),false,reset);
  }
});
test('a selected manual target must establish its own lock',async()=>{
  const s=rig('glider','Canyon Glider',[[22,27]]);
  await s.read();await s.next();
  assert.equal(s.view.valid({do:'keydown',key:'space'},33),false);
});
test('a two-key jump proposal cannot authorize either independent key or a hold',async()=>{
  const s=rig('cliff','Platform Dash');
  await s.read();const next=await s.next();
  assert.deepEqual(next.advice.keys,['right','space']);
  assert.equal(s.view.valid(next.advice),true);
  for(const key of next.advice.keys)assert.equal(s.view.valid({do:'keydown',key},75),false);
});
test('the interpreter releases a permitted lift and rejects replay and unbounded holds',async()=>{
  for(const [command,count] of [['press("space",33);press("space",33)',1],['hold("space")',0],
    ['press("left",33)',0],['press("space",50)',0],['click(67,98)',0]]){
    const sent=[];
    let now=600,seq=0;
    const run=createPlay({source:'gameView(0,0,299,159,[],30,[],"Canyon Glider");gameView();'+command,
      ms:900,now:()=>now,sleep:async dt=>{now+=dt;},toPoint:point,toSeen,
      eyes:async q=>sample(q.ask[0].part,picture(now+=100),++seq),
      hand:async(q,valid,mark)=>{
        if(q.do!=='off'){assert.equal(valid(),true);mark?.();}
        sent.push(q);return {ok:true};
      }});
    const result=await run.run;
    assert.equal(seq,2,JSON.stringify(result));
    assert.deepEqual(sent.map(q=>q.do),count?['keydown','keyup','off']:['off'],JSON.stringify(result));
  }
});
test('tower building needs stable visible pads, a labeled wave button, lock and feedback for each upgrade',()=>{
  const make=require('../src/game-rapid-policy').factoryFor('Tower Defense');
  const board=(at,option={})=>{
    const f=picture(at,'blank');
    for(const y of [54,105])for(const x of [36,91,146,201,256]){
      if(option.missing&&x===91&&y===54)continue;
      rect(f.data,x-9,y-9,19,19,[85,91,108]);
      const built=option.built&&x===201&&y===105;
      if(built)rect(f.data,x-4,y-4,9,9,[43,71,201]);
      else rect(f.data,x-1,y-1,3,3,[230,232,245]);
    }
    if(!option.absent)rect(f.data,120,143,60,14,[188,54,31]);
    if(!option.unlabeled)rect(f.data,135,148,30,3,[242,238,235]);
    return f;
  };
  for(const flag of ['missing','absent','unlabeled','unlocked']){
    const see=make();
    for(let i=0;i<4;i++)assert.equal(see(board(i*30,{[flag]:true}),flag!=='unlocked').state,'hold',flag);
  }
  const see=make();
  assert.equal(see(board(0),true).state,'hold');
  const a=see(board(30),true);
  assert.deepEqual([a.kind,a.x,a.y],['click',201,105]);
  for(let i=2;i<7;i++)assert.equal(see(board(i*30),true).state,'hold');
  assert.equal(see(board(220,{built:true}),true).state,'hold');
  const b=see(board(250,{built:true}),true);
  assert.deepEqual([b.kind,b.x,b.y],['click',146,54]);
});
test('train direction needs four roofs, observed motion, live lock and switch feedback',()=>{
  function rails(t,x,dir=0){
    const pic=picture(t,'empty');
    const colors=[[181,57,57],[38,88,180],[206,156,42],[36,128,84]];
    [12,53,88,127].forEach((y,i)=>rect(pic.data,274,y-1,21,4,colors[i]));
    for(let i=0;i<8;i++)rect(pic.data,71+i,78+Math.floor((dir?i:7-i)/3),1,3,colors[2]);
    rect(pic.data,x,77,14,7,colors[3]);
    return pic;
  }
  const ask=createVisualPolicy('Train Switch');
  assert.equal(ask(rails(0,20)).state,'hold');
  assert.equal(ask(rails(100,20)).state,'hold');
  assert.equal(ask(rails(200,24),false).state,'hold');
  const a=ask(rails(300,27));
  assert.deepEqual([a.kind,a.x,a.y],['click',75,80]);
  assert.equal(ask(rails(400,29)).state,'hold');
  assert.equal(ask(rails(500,32,1)).state,'hold');
  const other=createVisualPolicy('Train Switch');
  other(rails(0,20));
  const missing=rails(100,25);
  rect(missing.data,274,11,21,4,[0,0,0]);
  assert.equal(other(missing).state,'hold');
  assert.equal(other(rails(200,29)).state,'hold');
});
test('a moving plane needs two marked runways and gets one route while making progress',()=>{
  function plane(t,x){
    const pic=picture(t,'empty');
    for(const [u,v,c] of [[90,110,[199,33,45]],[210,52,[44,68,207]]]){
      rect(pic.data,u-7,v-7,15,15,c);
      rect(pic.data,u-4,v-4,9,9,[237,237,237]);
    }
    rect(pic.data,x,106,9,9,[199,33,45]);
    return pic;
  }
  const ask=createVisualPolicy('Control Tower');
  assert.equal(ask(plane(0,12)).state,'hold');
  assert.equal(ask(plane(100,15),false).state,'hold');
  assert.equal(ask(plane(200,18)).state,'hold');
  const a=ask(plane(300,21));
  assert.deepEqual([a.kind,a.x2,a.y2],['drag',90,110]);
  for(let i=1;i<=9;i++)assert.equal(ask(plane(300+100*i,21+i*3)).state,'hold');
  const missing=plane(1300,52);
  rect(missing.data,200,40,22,22,[0,0,0]);
  assert.equal(ask(missing).state,'hold');
});
test('traffic waits for a clear junction, verifies feedback and never opens a conflicting direction',()=>{
  function road(t,lit=[],blocked=false){
    const pic=picture(t,'empty');
    rect(pic.data,0,0,300,160,[69,75,86]);
    rect(pic.data,139,17,7,20,[240,230,200]);
    if(blocked)rect(pic.data,145,78,10,5,[240,230,200]);
    [[128,57],[171,103],[126,101],[173,59]].forEach(([x,y],i)=>
      rect(pic.data,x-4,y-4,8,8,lit.includes(i)?[48,202,67]:[209,65,41]));
    return pic;
  }
  const ask=createVisualPolicy('Traffic Control');
  for(let i=0;i<=7;i++)assert.equal(ask(road(i*100,[],i<=3)).state,'hold');
  const a=ask(road(800));
  assert.deepEqual([a.kind,a.x,a.y],['click',128,57]);
  assert.equal(ask(road(900)).state,'hold');
  assert.equal(ask(road(1000,[0,2])).state,'hold');
  const b=ask(road(1100,[0]));
  assert.deepEqual([b.kind,b.x,b.y],['click',171,103]);
});
