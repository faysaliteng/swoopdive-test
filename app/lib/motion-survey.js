'use strict';
// A running AppKit fixture only. Give a text model a short history of
// measured motion, without telling it the axis or expected answer. Keep
// the game clock running and the controls off during model inference.
const {createGameView}=require('../../src/game-view');
const rules=['catch-x','catch-y','dodge-x','dodge-y'];
const system='Select controls for a practice game. Pay attention to the goal and paddle orientation. Reply with exactly one uppercase letter.';
const choices=['A. Catch with a horizontal paddle.','B. Catch with a vertical paddle.',
  'C. Avoid with a horizontal paddle.','D. Avoid with a vertical paddle.','E. Unclear.'].join('\n');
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
// Keep the player and approaching objects together even if moving scenery
// would fill a general survey. Only measured components are described.
function reading(bar,balls,frames){
  const detail=o=>{
    const v=Number.isFinite(o.vx)&&Number.isFinite(o.vy)?Math.round(o.vx)+','+Math.round(o.vy)+' px/s':'?';
    return o.color+' at '+o.x+','+o.y+' velocity '+v;
  };
  return 'Observed '+frames+' frames. Cyan paddle is '+bar.shape.split(' ')[0]+
    ' ('+bar.width+'x'+bar.height+' at '+bar.x+','+bar.y+').\nObjects: '+balls.map(detail).join(' | ');
}
function geometry(detections,frames=0){
  const players=detections.filter(o=>o.color==='cyan'&&o.shape.endsWith('bar'));
  if(players.length!==1)return null;
  const p=players[0],horizontal=p.shape==='horizontal bar';
  // The fast practice paddle can be 14 by 8. Require a clear long
  // dimension, a solid body and a location on the corresponding rail.
  const length=horizontal?p.width:p.height,depth=horizontal?p.height:p.width;
  if((horizontal?p.y<140:p.x<260)||depth<5||length<13||length<1.65*depth||
    !Number.isFinite(p.pixels)||p.pixels<.63*length*depth)return null;
  const targets=detections.filter(o=>(o.color==='gold'||o.color==='neutral')&&o.shape==='compact'&&
    o.width>=6&&o.height>=6&&o.pixels>=.45*o.width*o.height);
  if(!targets.length||targets.length>3||targets.some(t=>t.color!==targets[0].color))return null;
  const closing=targets.some(t=>horizontal ? (p.y-t.y)*t.vy>0 && t.vy>18 : (p.x-t.x)*t.vx>0 && t.vx>18);
  if(!closing)return null;
  return {axis:horizontal?'x':'y',target:targets[0].color==='gold'?'gold':'motion',
    incoming:targets.length>1,rail:horizontal?p.y:p.x,reading:reading(p,targets,frames)};
}
function same(a,b){
  return !!a && !!b && a.axis===b.axis && a.target===b.target &&
    a.incoming===b.incoming && Math.abs(a.rail-b.rail)<3;
}

function question(objective,measured) {
  return (objective==='catch'?'Catch the incoming objects.':'Avoid the incoming objects.')+
    '\n'+measured+'\nWhich controls apply?\n'+choices;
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
    measurePracticeSurvey(detections){scene=geometry(detections,frames+1);}});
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
      await view.gameView(...(frames?[]:[0,0,319,179,[],0,[],'@observe']));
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
        measured=scene.reading;
        const text=question(objective,measured);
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
module.exports={survey,geometry,system,question,rules,same};
