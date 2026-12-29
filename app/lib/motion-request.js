'use strict';
// A separate AppKit practice window can request a complete movement line.
// The caller owns the permitted goal. A reply is checked against that goal,
// never interpreted as program text or expanded into desktop commands.
const {decodeGameRGB}=require('../../src/game-pixels');
const {describeField}=require('../../src/playfield');
const {readMotion}=require('../../src/motion-line');
const {compileIntent}=require('../../src/game-reflex');
const clock=()=>Number(process.hrtime.bigint())/1e6;
const failure=()=>Object.assign(Error('Missing or changed motion preview'),{code:'motion_preview'});

function confirmed(goal,expected,ms) {
  const x=goal?.intent;
  if(!x || goal.ms!==ms || x.mode!==expected.mode || x.target!==expected.target ||
     x.player!==expected.player || !!x.incoming!==expected.incoming ||
     x.area.length!==4 || !x.area.every((n,i)=>n===expected.area[i]))return false;
  return true;
}
async function requestMotion({send,signal,choose,expected,ms,progress=()=>{},now=clock}) {
  function check(){if(signal?.aborted)throw failure();}
  const frame=async id=>{
    check();
    const p=await send('preview');
    check();
    if(p?.ok!==true||p.preview!==id||p.answer!==undefined||p.masked===true)throw failure();
    return decodeGameRGB(p,320,180);
  };
  const initial=await frame(1);
  try{
    const t=now(),summary=describeField(initial,320,180);
    const prepared=now();
    if(!Number.isFinite(prepared-t)||prepared<t)throw failure();
    progress({stage:'choosing'});
    check();
    const copy=Buffer.from(initial);
    const cancel=new AbortController();
    const stop=()=>cancel.abort();
    signal?.addEventListener('abort',stop,{once:true});
    let line,timer,refuse;
    try{
      const deadline=new Promise((_,reject)=>{
        refuse=()=>reject(failure());
        cancel.signal.addEventListener('abort',refuse,{once:true});
        timer=setTimeout(stop,14000);
      });
      line=await Promise.race([choose({rgb:copy,summary,signal:cancel.signal}),deadline]);
    }finally{
      clearTimeout(timer);
      cancel.signal.removeEventListener('abort',refuse);
      signal?.removeEventListener('abort',stop);
      copy.fill(0);
    }
    const replied=now();
    check();
    if(cancel.signal.aborted||!Number.isFinite(replied-prepared)||replied<prepared||replied-prepared>14000)throw failure();
    const goal=readMotion(line);
    const agreed=confirmed(goal,expected,ms);
    const confirm=await frame(2);
    try{
      check();
      if(!confirm.equals(initial))throw failure();
    }finally{confirm.fill(0);}
    const checked=now();
    if(!Number.isFinite(checked-replied)||checked<replied||checked-prepared>14000)throw failure();
    const timings={describeMs:+(prepared-t).toFixed(3),replyMs:+(replied-prepared).toFixed(3),
      recheckMs:+(checked-replied).toFixed(3)};
    if(!agreed)return {verified:false,parsed:!!goal,timings};
    // The local loop owns prediction horizon and response time.
    const compiled=compileIntent({...goal.intent,leadMs:expected.leadMs},goal.ms);
    return {verified:true,parsed:true,timings,compiled};
  }finally{initial.fill(0);}
}

module.exports={requestMotion};
