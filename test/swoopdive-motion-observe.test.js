'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGameView}=require('../src/game-view');
const {createPlay}=require('../src/plays');
const {createSurvey}=require('../src/field-track');
const {gameStepError}=require('../src/game-program');
const {compileIntent,schema,requestSchema}=require('../src/game-reflex');
const {readMotion}=require('../src/motion-line');
const W=200,H=100,area=[0,0,W-1,H-1],goal={mode:'observe',area};
const zone={x:0,y:0,w:W,h:H,sampleW:W,sampleH:H};
const point=(x,y)=>({x,y});
const args=[...area,[],0,[],'@observe'];
function pixels(boxes,channels=3,white=false){
  const rgb=Buffer.alloc(W*H*channels,white?255:0);
  for(const [x,y,w=9,h=9,c=[255,180,25]] of boxes)
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)rgb.set(c,channels*(j*W+i));
  return rgb;
}
const scene=i=>[[10+i*3,20+i],[92,80,25,5,[25,214,238]]];
function sight(part,n,time,boxes=scene(n),white=false){
  return {ok:true,at:time,frame:n,saw:[{...part,rgb:pixels(boxes,3,white).toString('base64')}]};
}
test('a survey consists of seven bounded fresh reads and no actuation',async()=>{
  const text='motion observe 0 0 199 99';
  assert.deepEqual(readMotion(text),{action:'react',when:'program',ms:1000,intent:goal});
  assert.equal(schema.properties.mode.enum.includes('observe'),false);
  assert.ok(requestSchema.properties.mode.enum.includes('observe'));
  assert.deepEqual(requestSchema.required,['mode','area']);
  for(const line of [text+' green',text+' group',text+' 400ms',text+'\nclick Save','motion observe 0 0 22 24'])
    assert.equal(readMotion(line),null);
  for(const fields of [{area:[0,0,9,20]},{area:[0,0,90.5,91]},{player:'cyan'},{target:'gold'},{tolerance:0},
    {incoming:false},{leadMs:0},{injected:'press("up")'}])assert.throws(()=>compileIntent({...goal,...fields}));
  for(const duration of [-1,0,100,30001,'200'])assert.throws(()=>compileIntent(goal,duration));
  const compiled=compileIntent(goal);
  assert.equal(gameStepError({action:'react',when:'program',...compiled}),'');
  let t=1000,n=0;
  const commands=[];
  const play=createPlay({source:compiled.program,ms:compiled.ms,now:()=>t,sleep:async dt=>{t+=dt;},
    toPoint:point,toSeen:a=>a,eyes:async q=>{
      assert.equal(q.game,true);assert.equal(q.ask.length,1);assert.deepEqual(q.ask[0].part,zone);
      assert.equal(q.after,n||-1);
      t+=20;
      return sight(zone,++n,t);
    },hand:async q=>{commands.push(q.do);return {ok:true};}
  });
  const result=await play.run;
  assert.ok(result.ok,JSON.stringify(result));
  assert.equal(n,7);
  assert.match(result.why,/Observed 7 frames over 120 ms/);
  assert.match(result.why,/gold compact 35,31 9x9 150,50\/s/);
  assert.match(result.why,/cyan horizontal bar 104,82 25x5 0,0\/s/);
  assert.match(play.report(),/Observed 7 frames/);
  assert.ok(commands.every(c=>c==='off'));
});
test('a survey never grants a lease, even for custom code, and erases the view on cancel',async()=>{
  let t=1000,n=0,active=true;
  const monitor=createGameView({point,toSeen:a=>a,active:()=>active,now:()=>t,
    capture:async q=>sight(q.ask[0].part,++n,t+=16)});
  for(let i=0;i<7;i++){
    const v=await monitor.gameView(...i?[]:args);
    assert.deepEqual(v.targets,[]);assert.equal(v.advice,null);
    for(const q of [{},{do:'keydown',key:'left'},{do:'move',x:10,y:15},{do:'click',x:55,y:25}])
      assert.equal(monitor.valid(q),false);
  }
  active=false;
  await assert.rejects(monitor.gameView(),/paused or stopped/);
  assert.doesNotMatch(monitor.summary(),/compact|gold|cyan|150,50/);
  assert.equal(monitor.motionActive(),false);
  active=true;
  for(const bad of [[...args,[5,3]],[...area,[[30,45]],0,[],'@observe'],[...area,[],80,[],'@observe']])
    await assert.rejects(monitor.gameView(...bad),/read-only/);
});
test('late, duplicate, masked, interrupted and unrelated observations stop before the report',async()=>{
  for(const fault of ['late','duplicate','masked','gap','cut','cancel']){
    let t=1000,n=0,active=true;
    const monitor=createGameView({point,toSeen:a=>a,active:()=>active,now:()=>t,
      capture:async q=>{
        const stale=n===6;
        t+=stale&&fault==='gap'?210:16;
        const frame=sight(q.ask[0].part,++n,t,scene(n),stale&&fault==='cut');
        if(stale){
          if(fault==='late')t+=121;
          if(fault==='duplicate')frame.frame--;
          if(fault==='masked')frame.saw=[];
          if(fault==='cancel')active=false;
        }
        return frame;
      }});
    for(let i=0;i<6;i++)await monitor.gameView(...i?[]:args);
    await assert.rejects(monitor.gameView(),/Stale|masked|discontinuity|scene cut|canceled/,fault);
    assert.equal(monitor.valid(),false);
    assert.doesNotMatch(monitor.summary(),/compact|Observed|cyan/);
  }
});
function measure(rows,opts={}){
  const survey=createSurvey(opts.zone||zone,opts.map||(p=>p));
  return rows.map((boxes,i)=>survey.observe({at:200+(opts.times?.[i]??i*20),width:W,height:H,
    data:new Uint8ClampedArray(pixels(boxes,4))},{targets:opts.targets||[]},opts.field||{confidence:0}));
}
test('a sharp reversal withdraws the estimate until two new intervals agree',()=>{
  const reports=measure([14,18,22,26,22,18,14].map(x=>[[x,15]]));
  assert.match(reports[3],/200,0\/s/);
  assert.match(reports[4],/9x9 \?$/);
  assert.match(reports[5],/-200,0\/s/);
  assert.match(reports[6],/-200,0\/s/);
});
test('two similar objects get independent velocities, drop their histories on contact and cannot survive disappearance',()=>{
  const pairs=[0,1,2,3,4,5,6].map(i=>[[20+4*i,15],[68-4*i,15]]);
  const rows=[...pairs,...pairs.slice(2,6).reverse(),[],[[12,21]]];
  const reports=measure(rows);
  assert.match(reports[3],/#1 gold .*200,0\/s.*#2 gold .*-200,0\/s/);
  assert.doesNotMatch(reports[5],/200,0\/s/);
  assert.match(reports[8],/9x9 \?/);
  assert.doesNotMatch(reports[8],/#1 |#2 /);
  assert.match(reports.at(-2),/No distinct/);
  assert.match(reports.at(-1),/9x9 \?$/);
});
test('jitter, crop scaling, foreground shift, background shift and trajectory gaps use capture times',()=>{
  const times=[0,10,30,45,75,90,120],rows=times.map(t=>[[10+t/5,20]]);
  const reports=measure(rows,{times,zone:{...zone,x:45,y:10,w:400,h:300},map:p=>({x:p.x*2,y:p.y}),
    field:{confidence:.8,dx:1.5,dy:2}});
  assert.match(reports.at(-1),/Background shift 200,200\/s/);
  assert.match(reports.at(-1),/gold compact 243,83 36x27 800,0\/s/);
  assert.match(measure(rows,{times:[...times.slice(0,-1),195]}).at(-1),/9x9 \?$/);
});
test('no clutter report leaks an earlier object and a bounded report never truncates an object',()=>{
  const boxes=Array.from({length:19},(_,i)=>[10+19*(i%9),12+30*(i/9|0)]);
  const reports=measure([scene(0),boxes.slice(0,-1),boxes,scene(0)]);
  assert.match(reports[1],/Plus \d+ other objects\.$/);
  assert.ok(reports.every(s=>s.length<400));
  assert.match(reports[2],/Too many/);
  assert.doesNotMatch(reports[2],/gold|cyan/);
  assert.doesNotMatch(reports[3],/,0\/s/);
});
test('unlabeled patches require current contrast and cannot duplicate named objects or a moving background',()=>{
  const targets=[{state:'aim',confidence:.85,x:24,y:24,w:9,h:9}];
  const dim=[[20,20,9,9,[82,82,82]]];
  for(const [boxes,expected] of [[dim,/unlabeled patch/],[[],/No distinct/],[[[20,20]],/gold compact/]]){
    const text=measure([boxes],{targets})[0];
    assert.match(text,expected);
    if(boxes!==dim)assert.doesNotMatch(text,/patch/);
  }
  assert.doesNotMatch(measure([dim],{targets,field:{confidence:.8,dx:2,dy:1}})[0],/patch/);
});
test('Rail Runner never substitutes a passive sample for player confirmation',async()=>{
  const {evaluate}=require('../practice/game-bench/measured.cjs');
  await assert.rejects(evaluate(null,53,9149,{observeTicks:4}),/fresh player decision/);
});
