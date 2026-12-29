'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compileIntent,createReflex,expandIntent,schema}=require('../src/game-reflex');
const {gameStepError}=require('../src/game-program');
const {createPlay}=require('../src/plays');
const {computer}=require('./helpers/computer');

const target=[244,184,30],player=[28,190,242],area=[0,0,199,99];
const goal=(mode='follow')=>({mode,area,target,leadMs:32,...(['follow','tap'].includes(mode)?{}:{player})});
function fill(data,x,y,w,h,rgb) {
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)data.set([...rgb,255],4*(j*200+i));
}
const frame=(n,change=()=>{})=>{
  const data=new Uint8ClampedArray(200*100*4);
  fill(data,20+3*n,46,10,10,target);
  fill(data,100,80,22,6,player);
  change(data);
  return {at:1000+16*n,width:200,height:100,data};
};
function ask(mode='follow') {
  return createReflex('@motion/'+mode,(['follow','tap'].includes(mode)?[target]:[target,player]).map(c=>[...area,...c,...c]),200,100);
}
test('preset source contains bounded literals and retains the game entry check',()=>{
  for(const mode of schema.properties.mode.enum) {
    const {program,ms}=compileIntent(goal(mode));
    assert.equal(gameStepError({action:'react',when:'program',program,ms}),'');
    assert.equal(ms,8000);
    assert.doesNotMatch(program,/eval|require|process/);
  }
  for(const extras of [{mode:'tap"); click(0,0)'},{target:[1,2,"3"]},{area:[0,0,1e9,1e9]},
    {player},{leadMs:150},{tolerance:49},{target:[0,,0]},{ms:100},{key:'escape'},{mode:'jump'}]) {
    assert.throws(()=>compileIntent({...goal(),...extras}));
  }
  assert.throws(()=>compileIntent(goal(),30001));
  assert.throws(()=>compileIntent({...goal('catch-x'),player:target}),/overlap/);
  assert.throws(()=>expandIntent({when:'program',intent:goal(),off:true},['intent','when']));
  assert.throws(()=>ask('unknown'));
});
test('motion advance uses measured capture time, waits to lock and rejects missed or ambiguous objects',()=>{
  const brain=ask(),next=n=>brain.observe(frame(n),true,32);
  assert.equal(next(0).state,'hold');assert.equal(next(1).state,'hold');
  for(let i=2;i<12;i++){
    const d=next(i);
    assert.equal(d.kind,'move',JSON.stringify(d));
    assert.ok(Math.abs(d.x-(24.5+3*(i+2)))<1.6,d.x);
    assert.equal(d.y,50.5);
  }
  assert.equal(brain.observe(frame(12),false,32).state,'hold');
  assert.equal(brain.observe(frame(13,b=>fill(b,121,55,7,5,target)),true,32).state,'hold');
  assert.equal(next(14).state,'hold');
  assert.equal(brain.observe(frame(15,b=>b.fill(0)),true,32).state,'hold');
  assert.equal(next(16).state,'hold');
  assert.equal(next(16).state,'hold');
  assert.equal(next(30).state,'hold');
});
test('two colors allow closed-loop arrow steering, evasion and jumping only on approach',()=>{
  for(const [mode,expected] of [['catch-x','left'],['catch-y','up']]){
    const f=ask(mode);
    let r;
    for(let i=0;i<5;i++)r=f.observe(frame(i),true,32);
    assert.equal(r.key,expected);
  }
  for(const mode of ['dodge-x','dodge-y','jump']){
    const f=ask(mode);
    const moves=[];
    for(let i=0;i<14;i++){
      const v=frame(i,b=>{
        b.fill(0);
        fill(b,101,70,12,10,player);
        if(mode==='dodge-x')fill(b,97,5+i*4,9,10,target);
        else fill(b,29+i*4,68,9,10,target);
      });
      const d=f.observe(v,true,32);
      if(d.kind && d.kind!=='idle')moves.push(d);
    }
    assert.ok(moves.length,mode);
    if(mode==='jump'){assert.equal(moves.length,1);assert.equal(moves[0].kind,'jump');}
    else assert.ok(moves.every(x=>x.key===(mode==='dodge-x'?'right':'down')),JSON.stringify(moves));
  }
});
function rig(mode,{blank=false,staleAt=Infinity,cutAt=Infinity,lostAt=Infinity}={}) {
  let n=0,now=1000;
  const actions=[],samples=[];
  const compiled=compileIntent(goal(mode),1600);
  const play=createPlay({
    source:compiled.program,ms:compiled.ms,now:()=>now,sleep:async dt=>{now+=dt;},
    toPoint:(x,y)=>({x:Math.round(x),y:Math.round(y)}),toSeen:p=>p,
    onGameFrame:f=>samples.push(f),
    eyes:async q=>{
      const part=q.ask[0].part;
      const rgb=Buffer.alloc(60000);
      const img=frame(n%38).data;
      if(!blank&&n<lostAt)for(let i=0,k=0;i<img.length;i+=4){rgb[k++]=img[i];rgb[k++]=img[i+1];rgb[k++]=img[i+2];}
      if(n===cutAt)rgb.fill(255);
      now+=16;
      return {ok:true,at:now-(n===staleAt?125:0),frame:++n,saw:[{...part,rgb:rgb.toString('base64')}]};
    },
    hand:async(q,valid,mark)=>{
      if(q.do!=='off'){assert.equal(valid(),true);mark?.();}
      actions.push({...q,frame:n});
      return {ok:true};
    }
  });
  return {play,actions,samples};
}
test('full interpreter runs bounded follow, single click and release without subsequent model calls',async()=>{
  for(const mode of ['follow','tap','catch-x']){
    const {play,actions}=rig(mode,{lostAt:14});
    const result=await play.run;
    const sent=actions.filter(a=>a.do!=='off'&&a.do!=='keyup');
    assert.ok(sent.length,mode+' '+JSON.stringify(result));
    assert.ok(sent.every(a=>a.game && a.frame>=3 && a.frame<=14));
    assert.equal(actions.at(-1).do,'off');
    if(mode==='tap')assert.deepEqual(sent.map(q=>q.do),['click']);
    if(mode==='follow')assert.ok(sent.length>=4);
    if(mode==='catch-x')assert.equal(sent[0].key,'left');
  }
});
test('no events after loss, scene cut, missing color or expired frame',async()=>{
  for(const [options,limit] of [[{blank:true},0],[{cutAt:6},6],[{staleAt:8},8],[{lostAt:6},6]]){
    const {play,actions,samples}=rig('follow',options);
    const end=await play.run;
    if(options.cutAt||options.staleAt)assert.match(end.why,/scene cut|stale/i);
    assert.ok(actions.every(a=>a.do==='off'||a.frame<=limit));
    assert.equal(actions.at(-1).do,'off');
    if(!limit)assert.equal(samples.length,36);
  }
});
for(const platform of ['darwin','win32'])test(platform+' realtime can request a target in a single model call',async()=>{
  let t=1000,n=0;
  const actions=[];
  const native={eyes:async q=>{
    const part=q.ask[0].part;
    const rgb=Buffer.alloc(part.sampleW*part.sampleH*3);
    if(n<15)for(let y=44;y<56;y++)for(let x=28+2*n;x<40+2*n;x++)rgb.set(target,(y*part.sampleW+x)*3);
    t+=16;
    return {ok:true,at:t,frame:++n,gameWindow:'A',saw:[{...part,rgb:rgb.toString('base64')}]};
  },hand:async q=>{actions.push(q);return {ok:true};}};
  const pc=computer({native,deps:{platform,now:()=>t}});
  try{
    await pc.begin('Follow only the orange practice ball');
    const invalid=await pc.do('react',{when:'program',intent:goal(),program:'click(1,1)'});
    assert.equal(invalid.ok,false);
    assert.equal(n,0);
    const r=await pc.do('react',{when:'program',intent:goal(),ms:1500});
    assert.ok(r.ok,JSON.stringify(r));
    const moves=actions.filter(q=>q.do==='move');
    assert.ok(moves.length>=6,JSON.stringify(actions));
    assert.ok(moves.every(q=>q.game&&q.pid===7&&q.gameWindow==='A'&&q.gameFrame<=15));
    assert.equal(actions.at(-1).do,'off');
  } finally {await pc.end();}
});
