'use strict';
// Bounded visual observations for a single game capture. No screen access,
// model calls, input dispatch, or external state are available to this module.
const {createTileEye,createSceneGuard}=require('./tile-eye');
const {createDecision}=require('./visual-decision');
const {createMotionEye}=require('./motion-eye');
const {createMotionCoach}=require('./motion-coach');
const {createMotionFocus}=require('./motion-focus');
const MAX_SEEDS=6, AUTO_SLOTS=2, MAX_TRACKS=16;
function tracker(slot,id){
  return {slot,id,eye:createTileEye(),decision:createDecision({reflectEdges:false})};
}
function release(t){
  t.eye.reset();
  t.decision.reset();
}
function hold(slot,reason,horizonMs,activeTiles=0){
  return {slot,state:'hold',reason,confidence:0,activeTiles,horizonMs};
}
function target(t,frame,observation,horizonMs){
  const p=t.decision.update(observation,frame,horizonMs);
  const {w,h,activeTiles}=observation;
  if(p.action!=='aim')return hold(t.slot,p.why,horizonMs,activeTiles);
  const {x,y,px,py,vx,vy,confidence}=p;
  return {slot:t.slot,state:'aim',x,y,w,h,px,py,vx,vy,confidence,activeTiles,horizonMs};
}
function validate(frame,seeds){
  const {at,width:w,height:h,data}=frame;
  if(!Number.isFinite(at)||!Number.isInteger(w)||!Number.isInteger(h)||
    w<10||h<10||w>320||h>180||!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||
    data.length!==w*h*4)throw TypeError('Expected a 10×10 to 320×180 RGBA frame and finite capture time');
  if(seeds!==undefined){
    if(!Array.isArray(seeds)||seeds.length>MAX_SEEDS)throw RangeError('Expected at most six seeds');
    for(const s of seeds)if(!s||!Number.isFinite(s.x)||!Number.isFinite(s.y)||
      s.x<0||s.y<0||s.x>=w||s.y>=h)throw RangeError('Seed outside the preview');
  }
}
function createGameVision({onInvalidate=()=>{}}={}){
  const guard=createSceneGuard();
  const eye=createMotionEye({maxTracks:MAX_TRACKS,horizonMs:80});
  const coach=createMotionCoach({reflect:false}),focus=createMotionFocus();
  let at=-Infinity,width=0,height=0,manual=[],auto=[],poses=new Map(),nextLock=0;
  function reset(){
    for(const t of [...manual,...auto])release(t);
    at=-Infinity;width=height=0;manual=[];auto=[];poses.clear();nextLock=-Infinity;
    guard.reset();eye.reset();coach.reset();focus.reset();
  }
  function pause(reason,horizonMs){
    return {targets:[...manual,...auto].map(t=>hold(t.slot,reason,horizonMs)),motion:[],cue:null,onset:null};
  }
  function invalidate(reason,horizonMs){
    const result=pause(reason,horizonMs),n=manual.length;
    reset();
    // A stale click must never be reused as a new authorization to select a
    // different object. Leave explicit slots inactive until fresh seeds arrive.
    manual=Array.from({length:n},(_,slot)=>tracker(slot));
    onInvalidate(reason);
    return result;
  }
  function automatic(frame,horizonMs){
    const scene=eye.update(frame);
    if(scene.cut)return invalidate('scene cut',horizonMs);
    const flash=focus.update(frame);
    // Generic proposals are aligned to their next capture tick. The separate
    // tile decision below is evaluated at the requested millisecond deadline.
    const p=coach.update(scene,{delayMs:horizonMs,frameLocked:true});
    const motion=[],moving=[],fresh=new Map();
    for(const t of scene.tracks){
      if(t.state!=='visible'||t.lastSeenAt!==at||t.ambiguous||t.identityUncertain)continue;
      const {id,x,y,w,h,vx,vy,confidence}=t;
      const prev=poses.get(id);
      const delta=prev?Math.hypot(x-prev.x,y-prev.y):0;
      // Old velocity on a motionless box does not count as current evidence.
      const changes=delta>=.5?prev.changes+1:0;
      fresh.set(id,{x,y,changes});
      const proposal=p.tracks.find(a=>a.id===id);
      const eligible=changes>=2 && confidence>=.6 && Math.hypot(vx,vy)>8;
      const usable=!!(eligible && proposal?.usable &&
        proposal.px>=0 && proposal.py>=0 && proposal.px<width && proposal.py<height);
      const m={id,x,y,w,h,vx,vy,confidence,usable,horizonMs:p.horizonMs};
      if(usable){m.px=proposal.px;m.py=proposal.py;}
      motion.push(m);
      if(eligible && w>=4 && h>=4 && w*h<=width*height*.1 &&
        Math.max(w/h,h/w)<4 && Math.hypot(vx,vy)<2000)moving.push(m);
    }
    poses=fresh;
    // The cue must overlap actual current evidence. A disappearing silhouette
    // can generate a large frame difference without leaving an object behind.
    const cue=flash?.fresh && flash.at===at && motion.some(m=>
      Math.abs(m.x-flash.x)<=m.w*.5 && Math.abs(m.y-flash.y)<=m.h*.5)
      ? {x:flash.x,y:flash.y}:null;
    const targets=[],retained=[];
    for(const t of auto){
      const m=moving.find(v=>v.id===t.id);
      const o=m && t.eye.update(frame);
      if(!m||o.state!=='tracking'||Math.hypot(o.x-m.x,o.y-m.y)>Math.max(2,.35*Math.min(m.w,m.h))){
        targets.push(hold(t.slot,'motion lock unavailable',horizonMs,o?.activeTiles));
        release(t);
      }else{
        targets.push(target(t,frame,o,horizonMs));retained.push(t);
      }
    }
    auto=retained;
    // At most one new training operation per 80 ms. Never reuse a slot in
    // the same frame that invalidated it, or follow a different motion ID.
    if(at>=nextLock && targets.length<AUTO_SLOTS){
      const m=moving.filter(b=>!auto.some(t=>t.id===b.id)).sort((a,b)=>b.confidence-a.confidence)[0];
      if(m){
        nextLock=at+80;
        const slot=targets.some(t=>t.slot===0)?1:0;
        const t=tracker(slot,m.id),o=t.eye.lock(frame,m.x,m.y);
        if(o.state==='tracking'&&Math.hypot(o.x-m.x,o.y-m.y)<=Math.max(2,.35*Math.min(m.w,m.h))){
          auto.push(t);targets.push(target(t,frame,o,horizonMs));
        }else release(t);
      }
    }
    return {targets:targets.sort((a,b)=>a.slot-b.slot),motion,cue,onset:flash?.fresh&&flash.at===at?{x:flash.x,y:flash.y}:null};
  }
  function update(frame,{seeds,delayMs=50,ageMs=0}={}){
    validate(frame,seeds);
    if(!Number.isFinite(ageMs)||!Number.isFinite(delayMs)||ageMs<0||delayMs<0)
      throw RangeError('Expected nonnegative frame age and reaction delay');
    const horizonMs=Math.max(1,Math.min(220,Math.round(ageMs+delayMs)));
    if(seeds!==undefined){
      reset();
      manual=seeds.map((_,slot)=>tracker(slot));
    }
    if(frame.at<=at)return pause('stale frame',horizonMs);
    if(ageMs>120)return invalidate('capture too old',horizonMs);
    if(Number.isFinite(at)&&(frame.width!==width||frame.height!==height||frame.at-at>200))
      return invalidate('capture discontinuity',horizonMs);
    ({width,height,at}=frame);
    if(!manual.length)return automatic(frame,horizonMs);
    const reason=guard.observe(frame);
    if(reason)return invalidate(reason,horizonMs);
    const targets=manual.map(t=>{
      const seed=seeds?.[t.slot];
      const o=seed?t.eye.lock(frame,seed.x,seed.y):t.eye.update(frame);
      return target(t,frame,o,horizonMs);
    });
    return {targets,motion:[],cue:null,onset:null};
  }
  return {update,reset};
}
module.exports={createGameVision};
