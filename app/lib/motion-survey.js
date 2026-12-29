'use strict';
// A running AppKit fixture only. Give a text model a short history of
// measured motion, without telling it the axis or expected answer. Keep
// the game clock running and the controls off during model inference.
const {createGameView}=require('../../src/game-view');
const rules=['catch-x','catch-y','dodge-x','dodge-y'];
const system=[
  'Choose controls for a practice game. Reply with exactly one uppercase letter.',
  'The cyan bar is your paddle. Its long side determines the available movement. Ignore purple distractions.',
  'A = catch with a horizontal bar by moving left or right.',
  'B = catch with a vertical bar by moving up or down.',
  'C = avoid with a horizontal bar by moving left or right.',
  'D = avoid with a vertical bar by moving up or down.',
  'E = ambiguous or no paddle.'
].join('\n');
const point=(x,y)=>({x,y});
async function apple({text,system,signal}){
  const client=require('../../providers/apple').createApple();
  try{
    const reply=await client.ask({system,text,signal,timeoutMs:8000});
    return reply.text;
  }finally{await client.close();}
}
// Independently check the board using visible components. Do not recover
// from a mismatched model choice by silently substituting the right one.
function geometry(detections){
  const players=detections.filter(o=>o.color==='cyan'&&o.shape.endsWith('bar'));
  if(players.length!==1)return null;
  const p=players[0],horizontal=p.shape==='horizontal bar';
  if(horizontal ? p.y<140||p.width<18 : p.x<260||p.height<18)return null;
  const targets=detections.filter(o=>(o.color==='gold'||o.color==='neutral')&&o.shape==='compact'&&
    o.width>=6&&o.height>=6&&o.pixels>=.45*o.width*o.height);
  if(!targets.length||targets.length>3||targets.some(t=>t.color!==targets[0].color))return null;
  const closing=targets.some(t=>horizontal ? (p.y-t.y)*t.vy>0 && t.vy>18 : (p.x-t.x)*t.vx>0 && t.vx>18);
  if(!closing)return null;
  return {axis:horizontal?'x':'y',target:targets[0].color==='gold'?'gold':'motion',
    incoming:targets.length>1,rail:horizontal?p.y:p.x};
}
function same(a,b){
  return !!a && !!b && a.axis===b.axis && a.target===b.target &&
    a.incoming===b.incoming && Math.abs(a.rail-b.rail)<3;
}

async function survey({capture,objective,ms,signal,progress=()=>{},now,choose=apple}){
  if(!['catch','dodge'].includes(objective)||!Number.isInteger(ms)||ms<500||ms>30000)
    throw Error('Invalid live survey');
  const start=now(),until=start+Math.min(ms-220,8500);
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  let scene=null,frames=0,measured=null,answer=null,requestAt=null,finishedAt=null,framesAtReply=0;
  let lastProgress=-Infinity,previous=null,consistent=0;
  const active=()=>!signal?.aborted&&!controller.signal.aborted;
  const view=createGameView({point,toSeen:p=>p,capture,now,active,
    measurePracticeSurvey(detections){scene=geometry(detections);}});
  const receipt=(code,choice=null,observed=null)=>({
    code,choice,frames,framesAtReply,verified:code==='accepted',observed,
    measurement:measured,modelMs:finishedAt===null?null:Math.round(finishedAt-requestAt),
    totalMs:Math.round(now()-start)
  });
  signal?.addEventListener('abort',cancel,{once:true});
  try {
    let ready=false;
    while(active()&&frames<1024&&now()<until){
      // A frame already in flight when an answer arrived cannot validate it.
      const afterReply=ready;
      const frame=await view.gameView(...(frames?[]:[0,0,319,179,[],0,[],'@observe']));
      frames++;
      const time=now();
      if(!active()||!Number.isFinite(time)||time<start||time>=until)break;
      consistent=same(scene,previous)?consistent+1:scene?1:0;
      previous=scene;
      if(time-lastProgress>=250){
        lastProgress=time;
        progress({stage:'survey',seen:frames,thinking:requestAt!==null});
      }
      if(!active())break;
      if(requestAt===null) {
        if(frames<7||consistent<2)continue;
        // A provider receives no board seed, expected answer, scores or bitmap.
        measured=frame.measurement;
        const text=(objective==='catch'?'Catch the incoming objects.':'Avoid the incoming objects.')+
          '\n'+measured+'\nWhich controls apply?';
        const first=scene;
        requestAt=now();
        void Promise.resolve().then(()=>active()?choose({system,text,signal:controller.signal}):null).then(value=>{
          if(!active())return;
          answer={value,first};
        },()=>{}).finally(()=>{
          if(!active())return;
          finishedAt=now();ready=true;framesAtReply=frames;
        });
      }else if(afterReply){
        if(!answer||!Number.isFinite(finishedAt)||finishedAt<requestAt||finishedAt>time)
          return receipt('unavailable');
        const letter=typeof answer.value==='string'?answer.value.trim():'';
        if(!/^[A-D]$/.test(letter))return receipt('uncertain');
        const choice=rules[letter.charCodeAt(0)-65];
        if(choice!==objective+'-'+answer.first.axis)return receipt('different',choice);
        if(consistent<2)continue;
        if(!same(answer.first,scene))return receipt('changed',choice);
        return receipt('accepted',choice,scene);
      }
    }
    if(!active())throw Error('Stopped');
    return receipt(requestAt===null?'no_measurement':'timeout');
  }finally{
    signal?.removeEventListener('abort',cancel);
    cancel();view.clear();
  }
}
module.exports={survey,geometry,system};
