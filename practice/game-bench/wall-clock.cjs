'use strict';
// A single-threaded, offline clock for the pinned renderer. Physics uses the
// existing fixed-size steps. Rendering and policy work consume the play budget.
// Pulses service physics during waits, without inventing extra observations.
const {setTimeout:delay}=require('node:timers/promises');
const {distribution}=require('../../src/latency');
const {input}=require('./learn-r6.cjs');
const HZ=120,PULSE=60;
const ms=ticks=>ticks*1000/HZ;
const round=n=>+n.toFixed(3);

function createWallClock(game,seconds,{now=()=>performance.now(),sleep=delay}={}){
  if(!Number.isInteger(seconds)||seconds<1||seconds>600)throw Error('Invalid wall budget');
  const duration=seconds*1000,start=now(),cap=seconds*HZ;
  const elapsed=()=>now()-start;
  const gaps=[],lateness=[],pulseDelay=[],releaseDelay=[];
  let ticks=0,nextPulse=1,missed=0,nextCapture=0,previous=null,primingMs=null;
  const active=()=>ticks<cap&&!game.done;
  function sync(){
    const t=elapsed();
    const target=Math.min(cap,Math.floor(t*HZ/1000));
    if(target>ticks&&!game.done){game.tick(target-ticks);ticks=target;}
    const pulse=Math.min(seconds*PULSE,Math.floor(t*PULSE/1000));
    if(pulse>=nextPulse){
      pulseDelay.push(t-nextPulse*1000/PULSE);
      missed+=pulse-nextPulse;
      nextPulse=pulse+1;
    }
    return t;
  }
  async function wait(until){
    // Use absolute times. A late timer or a slow render must not shift all
    // future physics deadlines. A win is observed even during a long key hold.
    for(;;){
      const t=sync();
      if(!active()||t>=until)return;
      const left=Math.min(until,nextPulse*1000/PULSE)-elapsed();
      if(left>0)await sleep(Math.ceil(left));
    }
  }
  function prime(){
    const t=elapsed();
    game.pixels(0);
    primingMs=elapsed()-t;
    sync();
  }
  function capture(){
    sync();
    const t=elapsed();
    if(!active())return null;
    lateness.push(Math.max(0,t-nextCapture));
    if(previous!==null)gaps.push(t-previous);
    previous=t;
    return t;
  }
  // Optional practice-only samples during an idle period. Never delay a
  // release to observe. Skip missed slots instead of building a backlog.
  async function settle(start,check){
    const end=nextCapture;
    if(check){
      const gap=ms(check.interval),last=end-ms(2);
      let due=start+gap;
      while(active()&&due<=last){
        await wait(due);
        const t=elapsed();
        if(!active()||t>last)break;
        nextCapture=due;
        try{await check.observe();}
        finally{nextCapture=end;}
        due=Math.max(t+gap,start+(1+Math.floor((elapsed()-start)/gap))*gap);
      }
    }
    await wait(end);
  }
  async function hold(holdTicks=12,check){
    if(!Number.isInteger(holdTicks)||holdTicks<1||holdTicks>12)throw Error('Invalid observation interval');
    // Keep the historical 100 ms rest for ordinary profiles. A fast
    // profile specifies a capture-start interval, including computation.
    // If a frame overran, observe once now. Never queue catch-up reads.
    const start=holdTicks<12&&previous!==null?previous:elapsed();
    nextCapture=Math.min(duration,start+ms(holdTicks));
    await settle(start,check);
  }
  async function play(plan,apply,check){
    sync();
    if(!active())return 0;
    const at=elapsed();
    nextCapture=at+ms(plan.ticks);
    if(nextCapture>duration){await wait(duration);return 0;}
    let count=0,held=false;
    for(const {tick,action} of plan.events){
      if(tick>0){
        const due=at+ms(tick);
        await wait(due);
        if(!active())break;
        releaseDelay.push(Math.max(0,elapsed()-due));
      }
      if(!active())break;
      count+=apply(action);
      held=!!action.down||!!action.keys?.length;
    }
    await settle(at,held?null:check);
    return count;
  }
  function report(){
    const t=elapsed();
    return {playWallMs:round(t),wallBudgetMs:duration,wallOverrunMs:round(Math.max(0,t-duration)),
      rendererPrimingMs:primingMs===null?null:round(primingMs),
      physicsHz:HZ,serviceHz:PULSE,missedServicePulses:missed,serviceLatenessMs:distribution(pulseDelay),
      // A frame is due when the selected action and rest (or hold) end.
      // Long intentional intervals are not dropped or late video frames.
      frameLatenessMs:distribution(lateness),frameIntervalMs:distribution(gaps),
      framesLateOverOneTick:lateness.filter(v=>v>ms(1)).length,
      releaseLatenessMs:distribution(releaseDelay)};
  }
  return {sync,prime,capture,hold,play,report,elapsed,active,get ticks(){return ticks;}};
}

// Translate with the same vocabulary and duration rounding as fixed-time
// evaluation. This records the current decision only. No action reaches the OS.
function virtualPlan(advice){
  const events=[];
  let ticks=0;
  input(advice,{
    apply(action){events.push({tick:ticks,action});return 0;},
    tick(n){ticks+=n;}
  });
  return {events,ticks};
}
module.exports={createWallClock,virtualPlan};
