'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {survey,geometry}=require('../app/lib/motion-survey');
const {createRange}=require('../app/lib/motion-range');

function board(frame,part,{horizontal=true,pattern=false,group=false,missing=false,shift=0}={}){
  const raw=Buffer.alloc(320*180*3);
  function paint(x,y,w,h,color){
    for(let i=y;i<y+h;i++)for(let j=x;j<x+w;j++)raw.set(color,(j+i*320)*3);
  }
  if(!missing){
    if(horizontal)paint(104,164+shift,35,8,[28,190,242]);
    else paint(304+shift,65,8,35,[28,190,242]);
  }
  for(const u of (group?[52,89,138]:[52])){
    const d=12+3*(frame%40);
    paint(horizontal?u:d,horizontal?d:u,11,11,pattern?[201,201,201]:[244,184,30]);
  }
  return {ok:true,at:frame*16,frame,saw:[{...part,rgb:raw.toString('base64')}]};
}
async function trial({answer='A',change={},wait=12,abort=-1,frames={},ms=1350,objective='catch',invalid=false}={}){
  const ctrl=new AbortController();
  let time=0,count=0,prompt,called=0,complete;
  const progress=[];
  const result=await survey({signal:ctrl.signal,ms,now:()=>time,objective,
    capture:async q=>{
      time+=16;count++;
      if(count===abort)ctrl.abort();
      if(count===wait&&complete)complete();
      const f=board(count,q.ask[0].part,{...frames,...(count>=wait?change:{})});
      if(invalid&&count===wait+1)f.at=0;
      return f;
    },choose:q=>{prompt=q;called++;return new Promise(resolve=>{complete=()=>resolve(answer);});},
    progress:o=>progress.push(o)});
  assert.equal(count,result.frames);
  assert.ok(called<=1);
  if(called)assert.ok(prompt.signal.aborted);
  return {result,progress,prompt};
}
test('only measured motion goes to the model, while fresh views continue, for both axes',async()=>{
  for(const [horizontal,objective,answer,pattern,group] of [
    [true,'catch','A',false,false],[false,'catch','B',true,true],
    [true,'dodge','C',true,false],[false,'dodge','D',false,true]
  ]){
    const {result:r,prompt,progress}=await trial({frames:{horizontal,pattern,group},objective,answer,wait:26});
    assert.ok(r.verified,JSON.stringify(r));
    assert.deepEqual(Object.keys(prompt).sort(),['signal','system','text']);
    assert.match(prompt.text,/Observed 7 frames/);
    assert.doesNotMatch(prompt.text,/dodge-[xy]|catch-[xy]|answer:|seed|score/i);
    assert.equal(r.choice,objective+(horizontal?'-x':'-y'));
    assert.equal(r.observed.target,pattern?'motion':'gold');
    assert.equal(r.observed.incoming,group);
    assert.ok(r.frames>r.framesAtReply&&r.framesAtReply>=25);
    assert.ok(progress.some(p=>p.thinking));
    assert.ok(r.modelMs>=250);
  }
});
test('wrong choice, drift, timeout, hidden player, late or canceled answer cannot start motion',async()=>{
  for(const [options,reason] of [
    [{answer:'B'},'different'],[{answer:'C'},'different'],[{answer:'A\nclick 30 55'},'uncertain'],
    [{answer:'E'},'uncertain'],[{change:{shift:5}},'changed'],[{change:{pattern:true}},'changed'],
    [{change:{group:true}},'changed'],[{change:{horizontal:false}},'changed'],
    [{frames:{missing:true},ms:600},'no_measurement'],[{wait:80,ms:600},'timeout']
  ]){
    const {result}=await trial(options);
    assert.equal(result.verified,false);
    assert.equal(result.code,reason,JSON.stringify(result));
    assert.equal(result.observed,null);
  }
  await assert.rejects(trial({abort:10}),/canceled|Stopped/);
  await assert.rejects(trial({invalid:true}),/Stale game frame/);
});
test('a practice survey requires a visible paddle, a moving object and one consistent goal',async()=>{
  const target={color:'gold',shape:'compact',width:10,height:10,pixels:80,x:42,y:95,vy:85};
  const bar={color:'cyan',shape:'horizontal bar',width:45,height:8,x:65,y:159};
  for(const view of [[],[target],[bar,bar,target],[bar,{...target,vy:0}],[bar,{...target,vy:-42}],
      [bar,{...target,shape:'ring'}],[bar,{...target,color:'red'}],[bar,{...target,color:'neutral'},target]])
    assert.equal(geometry(view),null);
  const runs=[];
  const r=createRange({platform:'darwin',exe:'/test/SwoopDive',exists:()=>true,seed:()=>59812,
    run:async args=>{runs.push(args);return {ok:true};}});
  for(const mode of ['follow','tap','jump','scan','left'])assert.equal(r.start(mode,2,'observe').ok,false);
  assert.equal(r.start('catch-x',2,'observe',true,true).ok,true);
  assert.equal(r.start('dodge-x',2,'observe',true,true).ok,false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(runs.length,1);assert.equal(runs[0].rule,'observe');
  assert.equal(runs[0].chooseSurvey,undefined);
});
