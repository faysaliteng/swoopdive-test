'use strict';
// A single local fixture. No URLs, shell, model instructions, system input or
// screen capture. Gameplay uses the same restricted interpreter as react.
const path = require('node:path');
const {spawn} = require('node:child_process');
const {createPlay} = require('../../src/plays');
const {pickTarget,rules} = require('./motion-pick');
const {compileIntent,schema} = require('../../src/game-reflex');
const {createGameTiming,distribution} = require('../../src/latency');

const modes = schema.properties.mode.enum;
const clock = () => Number(process.hrtime.bigint()) / 1e6;
const pointer = mode => mode==='tap' || mode==='follow';
const player = 'cyan';
function intent(mode,leadMs,target='gold') {
  return {mode,leadMs,area:[0,0,319,179],target,...(pointer(mode)?{}:{player})};
}

// Independent measurement. An acknowledgment alone is never evidence of a
// visible effect. Read the player's center in the next AppKit bitmap, without
// feedback into the policy or future commands.
function center(rgb,step=3) {
  let n=0,sx=0,sy=0;
  for(let i=0,k=0;i<rgb.length;i+=step,k++) {
    if(Math.abs(rgb[i]-28)>15||Math.abs(rgb[i+1]-190)>15||Math.abs(rgb[i+2]-242)>15)continue;
    n++;sx+=k%320;sy+=Math.floor(k/320);
  }
  return n>=6 ? {x:sx/n+.5,y:sy/n+.5} : null;
}
function changed(a,b,move) {
  if(!a||!b)return false;
  const dx=b.x-a.x,dy=b.y-a.y;
  switch(move.key) {
    case 'left':return dx < -1;
    case 'right':return dx > 1;
    case 'up':case 'space':return dy < -1;
    case 'down':return dy > 1;
    default:return Number.isFinite(move.x)&&Number.isFinite(move.y)&&
      Math.hypot(dx,dy)>1&&Math.hypot(b.x-move.x,b.y-move.y)<=2;
  }
}
// Fixed local diagnostic codes only. Do not copy native messages, provider
// errors, window titles, or raw input into the page.
const interruptions=Object.freeze({
  obscured:'The practice window was covered. Keep it visible during the test.',
  inactive:'Practice lost its active window. Return to SwoopDive to try again.',
  delayed:'The display stopped updating on time. No further inputs were sent.',
  capture:'A fresh practice frame was unavailable. The test stopped.',
  expired:'The frame expired before input. The test stopped without replaying it.',
  launch:'The practice board could not become visible. Keep SwoopDive in front.',
  clock:'The practice clock could not be verified. No tracking started.',
  slow:'The practice window took too long to respond. The test stopped.',
  disconnected:'The practice window closed before the test finished.',
  malformed:'The practice window returned an invalid response. The test stopped.'
});
const known=code=>typeof code==='string'&&Object.prototype.hasOwnProperty.call(interruptions,code);
function interruption(code) {
  const reason=known(code)?code:'disconnected';
  return Object.assign(Error(interruptions[reason]),{practiceCode:reason});
}
// Keep only bounded numeric evidence if the native practice board itself
// reports an interruption. No stderr, source text or bitmap can reach UI.
function checkedScore(s) {
  if(s?.released!==true||!Number.isFinite(s.elapsedMs)||s.elapsedMs<0||s.elapsedMs>34000||
      !['drawn','attempts','hits','turns','hiddenActions','releases','jumps']
        .every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=100000)||s.hits>s.attempts)
    throw Error('Invalid practice outcome');
  const {drawn,attempts,hits,turns,hiddenActions,releases,jumps,elapsedMs}=s;
  return {drawn,attempts,hits,turns,hiddenActions,releases,jumps,elapsedMs,released:true};
}
function connect(child,signal) {
  let pending=null,buffer='',closed=false,partial=null;
  let reason='disconnected';
  const error=()=>interruption(reason);
  const fail=code=>{
    if(closed)return;
    if(known(code))reason=code;
    closed=true;
    if(pending){clearTimeout(pending.timer);pending.reject(error());pending=null;}
    try { child.kill('SIGTERM'); } catch {}
  };
  child.on('error',fail);
  child.stdin.on('error',fail);
  child.stdout.on('error',fail);
  child.once('close',fail);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    if(closed)return;
    if(!pending || buffer.length+chunk.length>233000)return fail('malformed');
    buffer+=chunk;
    const i=buffer.indexOf('\n');
    if(i<0)return;
    if(i!==buffer.length-1)return fail('malformed');
    let msg;
    try{msg=JSON.parse(buffer);}catch{return fail('malformed');}
    if(!msg || msg.ok!==true){
      if(msg?.ok===false&&known(msg.failure)&&msg.released===true) {
        try{partial={...checkedScore(msg),failure:msg.failure};}catch{return fail('malformed');}
      }
      return fail(known(msg?.failure)?msg.failure:'malformed');
    }
    buffer='';
    const reply=pending;
    pending=null;clearTimeout(reply.timer);
    reply.resolve(msg);
  });
  signal?.addEventListener('abort',fail,{once:true});
  if(signal?.aborted)fail();
  function send(line) {
    if(closed||pending||line.length>64||line.includes('\n'))return Promise.reject(error());
    return new Promise((resolve,reject)=>{
      pending={resolve,reject,timer:setTimeout(()=>fail('slow'),line==='clock'?3000:1000)};
      try { child.stdin.write(line+'\n'); } catch { fail(); }
    });
  }
  function close() {
    signal?.removeEventListener('abort',fail);
    fail();
  }
  return {send,close,interrupted:()=>partial};
}
// A slow pipe can deliver an old snapshot even when the helper captured
// it promptly. For movement with no button or key held, toss one such
// read before inference and ask for a new serial. Never retime old pixels,
// replay an input, extend a lease, or restart across an interruption.
async function readView({send,after,offset,best,mode,signal,now=clock}){
  let previous=-Infinity,discardedMs=null;
  for(;;){
    if(signal?.aborted)throw Error('Stopped');
    const view=await send('next '+after);
    const received=now(),at=view.at+offset;
    if(signal?.aborted)throw Error('Stopped');
    if(!Number.isSafeInteger(view.id)||view.id<=after||![view.at,view.read,view.end,received,at].every(Number.isFinite)||
        view.end<view.read||view.read<view.at||view.end+offset>received+best||at<=previous||at>received)
      throw Error('Invalid practice bitmap');
    const age=received-at;
    if(mode!=='follow'||age<75||age>=195||discardedMs!==null)
      return {view,at,received,discardedMs};
    after=view.id;
    previous=at;
    discardedMs=age;
  }
}
const validRule=(mode,rule,incoming,pattern)=>typeof incoming==='boolean'&&typeof pattern==='boolean'&&(
  ['observe','codex','review'].includes(rule) ? ['catch-x','catch-y','dodge-x','dodge-y'].includes(mode) :
  pattern&&!incoming ? mode!=='tap'&&rule===undefined :
  incoming ? rule===undefined&&['catch-x','catch-y','dodge-x','dodge-y'].includes(mode)
    : rule===undefined||(mode==='follow'&&rules.includes(rule)));
async function runRange({file,mode,seed=1,level=1,ms=12000,leadMs=4,signal,progress=()=>{},start=spawn,rule,choose,chooseMotion,chooseSurvey,model,incoming=false,pattern=false}) {
  if(!modes.includes(mode)||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||
      ![0,1,2].includes(level)||!Number.isInteger(ms)||ms<500||ms>30000||
      !path.isAbsolute(file)||signal?.aborted||!validRule(mode,rule,incoming,pattern)||
      (['review','codex'].includes(rule)&&(!require('./motion-codex').validModel(model)||typeof chooseSurvey!=='function'))||
      (chooseSurvey!==undefined && (!['observe','codex','review'].includes(rule)||typeof chooseSurvey!=='function'))||
      (chooseMotion!==undefined && (rule!==undefined||typeof chooseMotion!=='function')))throw Error('Invalid local practice settings');
  const scanning=rule==='observe'||rule==='codex',reviewing=rule==='review';
  let review;
  let compiled=scanning?null:compileIntent({...intent(mode,leadMs,pattern?'motion':'gold'),incoming},ms);
  const started=clock();
  const child=start(file,[mode,String(seed),String(level),...(pattern&&incoming?['pattern-incoming']:pattern?['pattern']:incoming?['incoming']:rule&&!scanning&&!reviewing?[rule]:[])],{
    stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,
    env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'}
  });
  const {send,close,interrupted}=connect(child,signal);
  try{
    let selection,motion;
    if(chooseMotion){
      const expected={...intent(mode,leadMs,pattern?'motion':'gold'),incoming};
      const {compiled:accepted,...receipt}=await require('./motion-request').requestMotion({
        send,signal,choose:chooseMotion,expected,ms,progress
      });
      motion=receipt;
      if(!accepted){
        const score=await send('stop');
        if(!score.released||score.attempts!==0||score.hits!==0||score.hiddenActions!==0)throw Error('Invalid practice stop');
        return {ok:false,code:'unverified_motion',mode,level,seed,ms,leadMs,incoming,pattern,motion,
          reason:'Movement did not match the permitted practice goal. No controls sent.',
          desktop:false,seen:0,drawn:0,elapsedMs:0,held:0,visible:0,actions:0,attempts:0,hits:0,hiddenActions:0,
          released:true,pipeline:createGameTiming({clock}).report()};
      }
      compiled=accepted;
    }
    if(rule&&!scanning&&!reviewing){
      selection=await pickTarget({send,rule,signal,choose,progress});
      if(signal?.aborted)throw Error('Stopped');
      if(!selection.verified) {
        const score=await send('stop');
        if(!selection.objects.some(o=>o.color===score.answer)||score.released!==true||
           score.attempts!==0||score.hiddenActions!==0||score.hits!==0)throw Error('Invalid practice outcome');
        selection.answer=score.answer;
        selection.correct=selection.color===score.answer;
        return {ok:false,code:'unverified_choice',mode,level,seed,ms,leadMs,selection,
          reason:'The model chose '+selection.color+'. The measured sizes disagree. No movement sent.',
          desktop:false,seen:0,drawn:0,elapsedMs:0,held:0,visible:0,actions:0,attempts:0,hits:0,hiddenActions:0,
          released:true,pipeline:createGameTiming({clock}).report()};
      }
      // The reference pixel belongs to the confirmed disk. Using its measured
      // color avoids classifying the anti-aliased pointer as a second target.
      compiled=compileIntent(intent(mode,leadMs,selection.sample),ms);
    }
    let best=Infinity,offset=0;
    // The Rust host uses WebKit's performance.now(), which is quantized.
    // Use the early edge for frame age. Never grant a longer input lease.
    const resolution=process.versions.swoopdive?1:0;
    for(let i=0;i<15;i++){
      const before=clock();
      const pong=await send('clock');
      const after=clock();
      if(Number.isFinite(pong.at)&&after-before<best){
        best=after-before;
        offset=(resolution?before-resolution:(before+after)/2)-pong.at;
      }
    }
    if(!Number.isFinite(best)||best>20)throw interruption('clock');
    const timing=createGameTiming({clock,limit:2500});
    const capture=[],payload=[],endToEnd=[],pixelToEffect=[],gaps=[],spacing=[],reason={};
    const delivery=[],discarded=[],effectDraw=[],confirmation=[];
    let receivedAt=0,droppedMoves=0;
    let frame=0,previousAt=null,lastPlayer=null,lastFeedback=0,trace=null;
    let pending=null,actions=0,held=0,seen=0,stale=0,superseded=0,visible=0,after=0,shownAt=0,frameAt=0;
    await send('start');
    const ready=clock();
    if(reviewing)review=require('./motion-codex').createReview({
      mode,incoming,pattern,choose:chooseSurvey,signal,now:clock,ms,model
    });
    const captureView=async q=>{
      const part=q.ask?.[0]?.part;
      if(!q.game||part?.sampleW!==320||part.sampleH!==180||part.x!==0||part.y!==0)
        throw Error('Unexpected game area');
      const {view,at,received,discardedMs}=await readView({send,after:frame,offset,best,mode,signal});
      delivery.push(received-at);
      if(discardedMs!==null)discarded.push(discardedMs);
      frameAt=at;receivedAt=received;
      if(previousAt!==null)spacing.push(at-previousAt);
      previousAt=at;
      if(frame&&view.id>frame+1)gaps.push(view.id-frame-1);
      frame=view.id;
      capture.push(view.end-view.read);
      shownAt=view.read+offset;
      payload.push((view.rgbRows||view.rgb||'').length);
      return {ok:true,at,frame,saw:[{...part,rgb:view.rgb,rgbRows:view.rgbRows}]};
    };
    let survey,allowedMs=ms,firstInputMs=null;
    if(scanning){
      const surveyAt=clock();
      try{
        survey=await require('./motion-survey').survey({
          capture:captureView,objective:mode.split('-')[0],choose:chooseSurvey,
          progress,now:clock,signal,ms
        });
      }catch(e){
        if(signal?.aborted)throw e;
        survey={verified:false,code:'interrupted',frames:capture.length,totalMs:Math.round(clock()-surveyAt)};
      }
      if(rule==='codex')survey.model=model;
      seen=held=survey.frames;
      reason.survey=held;
      allowedMs=ms-Math.ceil(clock()-ready);
      const measured=survey.observed;
      if(survey.verified&&(survey.choice!==mode||measured.incoming!==incoming||
          measured.target!==(pattern?'motion':'gold')||allowedMs<200)){
        survey.code=allowedMs<200?'timeout':'changed';
        survey.verified=false;
      }
      if(survey.verified){
        compiled=compileIntent({...intent(survey.choice,leadMs,measured.target),incoming:measured.incoming},allowedMs);
      }
    }
    const play=compiled?createPlay({
      source:compiled.program,ms:allowedMs,now:clock,
      gameMap:{onDroppedMove(){droppedMoves++;},onDroppedSample(age){discarded.push(age);},measurePracticeRGBA(buffer){
        review?.observe(buffer,frameAt);
        lastPlayer=center(buffer,4);
        const received=clock();
        if(pending && frameAt>pending.at && changed(pending.before,lastPlayer,pending.move)) {
          pending.trace?.('visible');
          // The later frame already contained the effect when it was drawn.
          // Keep receipt and verification separate from the draw timestamp.
          effectDraw.push(frameAt-pending.onset);
          pixelToEffect.push(receivedAt-pending.onset);
          confirmation.push(received-pending.onset);
          visible++;
          pending=null;
        }
        if(pending && received-pending.at>150)pending=null;
      }},
      gameTiming:{begin(){trace=timing.begin();return trace;}},
      toPoint:(x,y)=>({x:Math.round(x),y:Math.round(y)}),toSeen:p=>p,
      over:()=>signal?.aborted?'stopped':'',
      onGameFrame:f=>{
        seen++;
        if(f.advice?.state!=='ready'){
          held++;
          const name=String(f.advice?.reason||'hold').slice(0,65);
          reason[name]=(reason[name]||0)+1;
        }
        if(clock()-lastFeedback>=500){
          lastFeedback=clock();
          progress({seen,held,actions,visible});
        }
      },
      eyes:captureView,
      hand:async(q,valid,mark)=>{
        if(q.do==='off'||q.do==='keyup')return send(q.do);
        if(!q.game||!valid()||!['keydown','click','move'].includes(q.do)) {
          stale++;return {ok:false,error:'Practice action expired.'};
        }
        const line=q.do+' '+frame+' '+(q.key||[q.x,q.y].join(' '));
        mark?.();
        const reply=await send(line);
        if(reply.superseded===frame&&reply.delivered===false&&reply.at===undefined) {
          superseded++;
          return {ok:false,code:'newer_game_frame',delivered:false};
        }
        if(!Number.isFinite(reply.at)||reply.at+offset<shownAt-best)throw Error('Invalid input clock');
        const at=reply.at+offset;
        if(firstInputMs===null)firstInputMs=+(at-ready).toFixed(3);
        endToEnd.push(at-shownAt);
        after+=at-frameAt>120?1:0;
        pending={trace,before:lastPlayer,move:q,at,onset:shownAt};
        actions++;
        return {ok:true};
      }
    }):null;
    let result;
    if(play){
      const abort=()=>{void play.stop('stopped');};
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted)abort();
      try { result=await play.run; } finally { signal?.removeEventListener('abort',abort); }
    }else{
      result={ok:false,why:survey.code==='interrupted'?'The live view was interrupted before any input.':survey.code==='unavailable'?
        (rule==='codex'?'Codex could not confirm the requested model or answer. No movement sent.':
        'The local model did not answer. Check Apple Intelligence. No movement sent.'):
        'The live choice could not be verified. No movement sent.'};
    }
    let score;
    try{score=await send('stop');}
    catch(e){
      score=interrupted();
      if(!score||signal?.aborted)throw e;
      result={ok:false,why:interruptions[score.failure]};
    }
    const {drawn,attempts,hits,turns,hiddenActions,releases,jumps,elapsedMs}=checkedScore(score);
    if(selection&&!score.failure) {
      if(!selection.objects.some(o=>o.color===score.answer))throw Error('Missing target outcome');
      selection.correct=score.answer===selection.color;
      selection.answer=score.answer;
    }
    return {
      ok:!!result.ok&&!String(result.why).includes('Stopped after 36 uncertain views'),reason:result.why,mode,level,seed,ms,leadMs,incoming,pattern,
      ...(score.failure?{partial:true,practiceCode:score.failure}:{}),
      ...(selection?{selection}:{}),...(motion?{motion}:{}),...(survey?{survey}:{}),...(review?{review:review.finish()}:{}),firstInputMs,
      source:'AppKit view readback',input:'Direct local view events',desktop:false,
      seen,held,holds:reason,actions,visible,stale,superseded,droppedMoves,expired:after,
      drawn,attempts,hits,turns,hiddenActions,releases,jumps,released:true,
      elapsedMs:Math.round(elapsedMs),warmupMs:Math.round(ready-started),
      clockRoundTripMs:+best.toFixed(3),clockResolutionAllowanceMs:resolution,unreadDraws:gaps.reduce((a,b)=>a+b,0),
      frameSpacingMs:distribution(spacing),readbackMs:distribution(capture),payloadBytes:distribution(payload),
      deliveryAgeMs:distribution(delivery),discardedAgeMs:distribution(discarded),
      captureToEventMs:distribution(endToEnd),captureToEffectMs:distribution(pixelToEffect),
      captureToEffectDrawMs:distribution(effectDraw),captureToConfirmationMs:distribution(confirmation),
      pipeline:timing.report()
    };
  }finally{review?.finish();close();}
}
// Only the packaged sibling may be started. The caller supplies an enum,
// never a path, duration, key, rectangle or raw model output.
function createRange({platform=process.platform,exe=process.execPath,exists=require('node:fs').existsSync,
  busy=()=>false,run=runRange,codexModel=()=>'',resolveChoice=require('./motion-codex').codexChoice,seed=()=>require('node:crypto').randomBytes(4).readUInt32LE()}={}) {
  const file=path.join(path.dirname(exe),'swoopdive-range');
  const supported=()=>platform==='darwin' && path.isAbsolute(file) && exists(file);
  let current=null,last=null,sequence=0;
  const active=()=>current!==null;
  const selected=()=>{const id=codexModel();return require('./motion-codex').validModel(id)?id:'';};
  const state=()=>({ok:true,supported:supported(),active:active(),codexModel:selected(),...last});
  function stop(token) {
    if(current && (token===undefined||token===current.token)) {
      last={token:current.token,stopping:true};
      current.controller.abort();
    }
    return {ok:true};
  }
  function start(mode,level,rule,incoming=false,pattern=false,confirmedModel) {
    if(!supported()||active()||busy()||!modes.includes(mode)||![0,1,2].includes(level)||!validRule(mode,rule,incoming,pattern))
      return {ok:false,error:'Choose an available goal after other tasks finish.'};
    let reviewer={};
    if(rule==='codex'||rule==='review'){
      const model=selected();
      if(!model||confirmedModel!==model)return {ok:false,error:'Select a named Codex model under AI, then check the displayed choice.'};
      try{reviewer={model,chooseSurvey:resolveChoice(model)};}
      catch{return {ok:false,error:'Check your Codex CLI installation and sign-in.'};}
    }
    const token=++sequence,controller=new AbortController();
    const item={token,controller};
    current=item;
    last={token,mode,level};
    const progress=({stage,seen,held,actions,visible,thinking})=>{
      if(current===item&&!controller.signal.aborted) {
        if(busy()){stop(token);return;}
        last={...last,progress:stage==='choosing'?{stage,rule}:stage==='survey'?{stage,seen,thinking}:{seen,held,actions,visible}};
      }
    };
    void Promise.resolve().then(()=>run({file,mode,level,rule,incoming,pattern,...reviewer,seed:seed(),ms:10000,signal:controller.signal,progress}))
      .then(result=>{if(current===item)last={token,result};})
      .catch(e=>{
        if(current!==item)return;
        const code=known(e?.practiceCode)?e.practiceCode:null;
        const message=code?interruptions[code]:rule&&last?.progress?.stage==='choosing'?
          'Could not verify a local AI choice. Check Apple Intelligence or use a manual goal.':
          'Practice interrupted. Check the window and try again.';
        last={token,error:message,...(code?{code}:{}),...(last?.progress?{progress:last.progress}:{})};
      })
      .finally(()=>{
        if(current!==item)return;
        if(controller.signal.aborted)last={token,stopped:true};
        current=null;
      });
    return {ok:true,token};
  }
  return {state,active,stop,start};
}
module.exports={runRange,intent,center,changed,modes,createRange,readView,checkedScore};
