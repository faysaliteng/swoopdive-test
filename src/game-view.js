'use strict';
// The play interpreter sees only bounded observations in its own coordinates.
// A viewport belongs to one running program and one capture epoch. It has no
// connection to the optional shared-window preview or its sharing permissions.
const { createGameVision } = require('./game-vision');
const { createSceneGuard } = require('./tile-eye');
const { createGameFlow } = require('./game-flow');
const { createBoard } = require('./game-board');
const { createAdviser } = require('./game-learner');
const { decodeGameRGBA } = require('./game-pixels');
const MAX_AGE=120;
// Map the two axes independently. A 0–1000 grid includes the outer edge,
// whereas a pixel coordinate ends one position short of that edge.
function gameCoordinates(meta,coords,toPoint){
  const {originX=0,originY=0,width,height,scale=1,pad={},rotation=0}=meta;
  const {left=0,top=0,right=0,bottom=0}=pad;
  const w=width-left-right,h=height-top-bottom;
  const pw=meta.pointsWidth||w/scale,ph=meta.pointsHeight||h/scale;
  return {
    point(x,y){
      if(rotation)throw Error('Choose an unrotated game capture');
      let p=toPoint(x,y);
      // Round-tripping a padded grid can land a few ulps outside the edge.
      if(!p&&coords==='k1000'){
        const inset=(n,size,start,end)=>Math.min(1000*(size-end)/size-1e-10,Math.max(n,1000*start/size+1e-10));
        const u=inset(x,width,left,right),v=inset(y,height,top,bottom);
        if(Math.abs(u-x)<1e-8&&Math.abs(v-y)<1e-8)p=toPoint(u,v);
      }
      if(!p)throw Error('Game area outside the picture');
      return {x:Math.min(originX+pw-1,p.x),y:Math.min(originY+ph-1,p.y)};
    },
    toSeen(p){
      const x=left+(p.x-originX)*w/pw,y=top+(p.y-originY)*h/ph;
      return coords==='k1000'?{x:1000*x/width,y:1000*y/height}:{x,y};
    }
  };
}
function createGameView({ point, toSeen, capture, now, active, observe=()=>{}, random=Math.random, timing, endsAt=Infinity,
  measurePracticeRGBA, measurePracticeSurvey, releaseForFreshFrame, practiceObserver=false }){
  let invalid='', inFlight=false, trace=null;
  const model=createGameVision({onInvalidate:why=>{invalid=why;}}),flow=createGameFlow();
  let view,sequence=-1,stamp=-Infinity,epoch=0,deadline=-Infinity,selected=false;
  let count=0,aims=0,suppressed=0,peak=0,latest='';
  function clear(){
    view?.reflex?.reset();
    view?.survey?.reset();
    view?.guard?.reset();
    view?.rgba.fill(0);
    epoch++;view=null;model.reset();flow.reset();deadline=-Infinity;trace=null;latest='';
  }
  function configure(args){
    const [left,top,right,bottom,seeds=[],delay=40,regions=[],profile,grid]=args;
    const num=n=>Number.isFinite(n)&&Math.abs(n)<=1e6;
    if(args.length<4||args.length>9||![left,top,right,bottom].every(num)||right<=left||bottom<=top||
       !Array.isArray(seeds)||seeds.length>6||!Number.isFinite(delay)||delay<0||delay>180)
      throw Error('gameView needs an inclusive rectangle, up to six coordinate pairs and a delay of 0–180 ms');
    const a=point(left,top),b=point(right,bottom);
    const w=b.x-a.x+1,h=b.y-a.y+1;
    if(![w,h,a.x,a.y].every(Number.isSafeInteger)||Math.min(w,h)<10||Math.max(w,h)>16384)
      throw Error('Choose a visible game area at least 10 screen points wide and tall');
    const shrink=Math.max(1,w/320,h/180);
    const sampleW=Math.round(w/shrink),sampleH=Math.round(h/shrink);
    if(Math.min(sampleW,sampleH)<10)throw Error('Game area too narrow for a reliable observation');
    const dots=seeds.map(s=>{
      if(!Array.isArray(s)||s.length!==2||!s.every(num)||s[0]<left||s[0]>right||s[1]<top||s[1]>bottom)
        throw Error('Each selected game target must be inside the game area');
      const p=point(s[0],s[1]);
      return {x:(p.x-a.x+.5)*sampleW/w,y:(p.y-a.y+.5)*sampleH/h};
    });
    // Same capture for cross-object decisions. Compile rectangles only once.
    if(!Array.isArray(regions)||regions.length>16)throw Error('Up to 16 color regions');
    const ranges=regions.map(r=>{
      if(!Array.isArray(r)||r.length!==10||!r.every(num)||r[0]<left||r[1]<top||r[2]>right||r[3]>bottom||
         r[2]<r[0]||r[3]<r[1]||r.slice(4).some(c=>c<0||c>255)||
         r[4]>r[7]||r[5]>r[8]||r[6]>r[9])throw Error('Invalid game color region');
      const u=point(r[0],r[1]),v=point(r[2],r[3]);
      const col=x=>Math.min(sampleW-1,Math.floor((x-a.x+.5)*sampleW/w));
      const row=y=>Math.min(sampleH-1,Math.floor((y-a.y+.5)*sampleH/h));
      return [col(u.x),row(u.y),col(v.x),row(v.y),...r.slice(4)];
    });
    const reflex=require('./game-reflex').createReflex(profile,ranges,sampleW,sampleH);
    if(reflex && (dots.length || grid))throw Error('Use one label per motion goal');
    const auto=!reflex&&!dots.length&&!grid&&!ranges.length;
    const part={x:a.x,y:a.y,w,h,sampleW,sampleH};
    if(profile==='@observe'&&(!auto||delay!==0||args.length!==8))
      throw Error('A read-only survey cannot have targets, advice, delay or a grid');
    const survey=profile==='@observe'?require('./field-track').createSurvey(part,toSeen):null;
    const runner=auto&&typeof profile==='string'&&profile.trim().toLowerCase()==='rail runner';
    const driver=auto&&typeof profile==='string'&&profile.trim().toLowerCase()==='coast race';
    const actorKey=auto&&(runner||driver||require('./game-rapid-policy').actorKey(profile));
    return {part,dots,delay,manual:dots.length>0,ranges,reflex,actorKey,runner,driver,profile,survey,
      guard:reflex||survey?createSceneGuard():null,
      rgba:new Uint8ClampedArray(4*sampleW*sampleH),
      adviser:reflex||survey ? null : createAdviser(profile,random),board:createBoard(grid,sampleW,sampleH)};
  }
  function read(e,part){
    const t=e.saw?.[0];
    if(!t||Object.keys(part).some(k=>t[k]!==part[k]))throw Error('Missing, masked or unsupported game area. Choose a smaller unobstructed area on the current foreground game.');
    // At most one frame can be in flight. Fill the same erased storage
    // for the lifetime of this viewport, with no cross-frame dependencies.
    return decodeGameRGBA(t,part.sampleW,part.sampleH,view.rgba);
  }
  function project(raw,p,data,field,suggestion,interval){
    const base=toSeen(p),corner=toSeen({x:p.x+p.w,y:p.y+p.h});
    const sx=(corner.x-base.x)/p.sampleW,sy=(corner.y-base.y)/p.sampleH;
    const last=toSeen({x:p.x+p.w-1,y:p.y+p.h-1});
    const xx=x=>Math.max(base.x,Math.min(last.x,base.x+x*sx));
    const yy=y=>Math.max(base.y,Math.min(last.y,base.y+y*sy));
    const scaled=t=>{
      if(t.state==='hold')return {...t};
      const item={...t,x:xx(t.x),y:yy(t.y),w:t.w*sx,h:t.h*sy,vx:t.vx*sx,vy:t.vy*sy};
      const ix=Math.min(p.sampleW-1,Math.max(0,Math.floor(t.x)));
      const iy=Math.min(p.sampleH-1,Math.max(0,Math.floor(t.y)));
      const pos=4*(ix+iy*p.sampleW);
      item.rgb=[data[pos],data[pos+1],data[pos+2]];
      if(Number.isFinite(t.px)&&Number.isFinite(t.py)){item.px=xx(t.px);item.py=yy(t.py);}
      return item;
    };
    const advice=suggestion&&{...suggestion};
    if(advice?.x!=null){advice.x=xx(advice.x);advice.y=yy(advice.y);}
    if(advice?.x2!=null){advice.x2=xx(advice.x2);advice.y2=yy(advice.y2);}
    if(view.reflex) {
      const current=view.reflex.forecast();
      const item=current && advice?.state==='ready' && advice.kind!=='idle'
        ? scaled(current) : {state:'hold',slot:0};
      return {advice,regions:[],targets:[item],motion:[],cue:null,onset:null,flow:null,board:null};
    }
    const regions=view.ranges.map(([x0,y0,x1,y1,r0,g0,b0,r1,g1,b1])=>{
      let count=0,sumX=0,sumY=0,minX=x1,maxX=x0,minY=y1,maxY=y0;
      for(let y=y0;y<=y1;y++){
        for(let x=x0,i=4*(y*p.sampleW+x0);x<=x1;x++,i+=4){
          if(data[i]<r0||data[i]>r1||data[i+1]<g0||data[i+1]>g1||data[i+2]<b0||data[i+2]>b1)continue;
          count++;sumX+=x;sumY+=y;
          if(x<minX)minX=x;if(x>maxX)maxX=x;
          if(y<minY)minY=y;if(y>maxY)maxY=y;
        }
      }
      return count?{count,x:xx(sumX/count),y:yy(sumY/count),minX:xx(minX),maxX:xx(maxX),minY:yy(minY),maxY:yy(maxY)}:{count:0};
    });
    const cells=field.cells.map(c=>{
      const cell={x:xx(c.x),y:yy(c.y),dx:c.dx*sx,dy:c.dy*sy,confidence:c.confidence};
      if(field.confidence>=.3){
        // Use the previous position in the expansion model.
        cell.rx=(c.dx-field.dx-field.expansion*(c.x-c.dx-p.sampleW/2))*sx;
        cell.ry=(c.dy-field.dy-field.expansion*(c.y-c.dy-p.sampleH/2))*sy;
      }
      return cell;
    });
    const flow={dx:field.dx*sx,dy:field.dy*sy,confidence:field.confidence,expansion:field.expansion,
      intervalMs:interval>0&&interval<=160?interval:0,cells};
    const board=view.board?view.board({data,at:stamp,width:p.sampleW,height:p.sampleH},xx,yy):null;
    return {flow,board,advice,regions,targets:raw.targets.map(scaled),motion:raw.motion.map(scaled),
      onset:raw.onset?{x:xx(raw.onset.x),y:yy(raw.onset.y)}:null,
      cue:raw.cue?{x:xx(raw.cue.x),y:yy(raw.cue.y)}:null};
  }
  // Each interpreter can own one pending capture and no backlog.
  const gameView=(...args)=>acquire(args,false);
  async function acquire(args,passive){
    if(inFlight){
      if(args.length||passive)clear();
      throw Error('One game capture is already in flight');
    }
    inFlight=true;
    try { return await captureOne(args,passive); }
    catch(err){ clear(); throw err; }
    finally { inFlight=false; }
  }
  // A finite program budget can end while the final frame is in flight.
  // Hardware/lease errors and takeover take precedence over a clean timeout.
  function checkBudget(t) {
    if(t>=endsAt)throw Object.assign(Error('Game program time elapsed'),{code:'game_time'});
  }
  async function captureOne(args,passive){
    selected=true;deadline=-Infinity;
    if(passive) {
      // Only a private benchmark can request this path. Observe between
      // decisions without invoking a stateful adviser or extending a lease.
      trace=null;latest='';
      if(!view||view.manual||view.actorKey||view.reflex||view.board||view.ranges.length||!view.adviser)
        throw Error('A practice observation requires an established automatic game adviser');
      view.locked=false;
    }
    if(args.length){clear();view=configure(args);}
    if(!view)throw Error('First call gameView(left,top,right,bottom,targets,delayMs)');
    const current=epoch,{part,delay,dots}=view;
    if(!active())throw Error('Game paused or stopped');
    const mark=timing?.begin();
    let e,time,age,after=sequence,prior=stamp,floor=-Infinity;
    for(;;){
      e=await capture({game:true,after,wait:60,ask:[{part:{...part}}]});
      if(!active()||current!==epoch)throw Error('Game view canceled');
      time=now();age=time-e.at;
      const ordered=Number.isFinite(time)&&time>=floor&&Number.isSafeInteger(e.frame)&&e.frame>after&&
        Number.isFinite(e.at)&&e.at>prior&&age>=0;
      if(ordered&&age<=MAX_AGE&&age+delay<=220)break;
      // A late sample has no input authority. If a keyboard loop stalls,
      // release first and permit a single new read inside the current scene.
      // Never use a discarded image for prediction or to bridge a long gap.
      if(!ordered||floor!==-Infinity||!view.reflex?.steering||!releaseForFreshFrame||age<=MAX_AGE||
          time>=endsAt||time-stamp>180||view.observedAt!==stamp)
        throw Error('Stale game frame. Stop and acquire a fresh view.');
      view.locked=false;view.allowed=null;latest='';trace=null;
      view.reflex.reset();
      await releaseForFreshFrame(age);
      if(!active()||current!==epoch)throw Error('Game view canceled');
      const bytes=read(e,part);
      try{
        const reason=view.guard.inspect({width:part.sampleW,height:part.sampleH,data:bytes,at:e.at});
        if(reason)throw Error('Game '+reason+'. Request a new model decision.');
      }finally{bytes.fill(0);}
      const released=now();
      if(!Number.isFinite(released)||released<time||released-stamp>190)throw Error('Stale game frame after release.');
      checkBudget(released);
      floor=released;prior=e.at;after=e.frame;
    }
    checkBudget(time);
    const interval=view.observedAt==null?0:e.at-view.observedAt;
    view.observedAt=e.at;
    stamp=e.at;sequence=e.frame;
    const data=read(e,part);
    let mapped, locked;
    try{
      mark?.("pixels");
      invalid="";
      const sample={width:part.sampleW,height:part.sampleH,data,at:e.at};
      if(view.survey) {
        const reason=view.guard.observe(sample);
        if(reason)throw Error('Game '+reason+'. Request a new model decision.');
        const raw=model.update(sample,{delayMs:0,ageMs:age});
        if(invalid)throw Error('Game '+invalid+'. Request a new model decision.');
        locked=false;
        const measurement=view.survey.observe(sample,raw,flow.update(sample));
        mark?.('inferred');
        mapped={measurement,targets:[],motion:[],regions:[],advice:null,flow:null,board:null,cue:null,onset:null};
      } else if(view.reflex) {
        // A named color goal already has an identity check. An unrelated
        // motion proposal must neither grant nor revoke a steering command.
        // Keep the 100-tile scene guard, skip unrequested flow and proposals.
        const reason=view.guard.observe(sample);
        if(reason)throw Error('Game '+reason+'. Request a new model decision.');
        const suggestion=view.reflex.observe(sample,true,delay+age);
        locked=suggestion.state==='ready' && suggestion.kind!=='idle';
        mark?.('inferred');
        mapped=project(null,part,data,null,suggestion,interval);
        const {kind,key,x,y}=mapped.advice;
        view.allowed=locked ? (kind==='jump'||kind==='direction' ?
          {do:'keydown',key:kind==='jump'?'space':key} : {do:kind,...point(x,y)}) : null;
      } else {
        const raw=model.update(sample,
          {delayMs:delay,ageMs:age,...(dots?{seeds:dots}:{})});
        if(invalid==='scene cut')throw Error('Game scene cut. Request a new model decision.');
        if(passive){
          if(invalid)throw Error('Game '+invalid+'. Request a new model decision.');
          flow.update(sample);
          mark?.('inferred');
          const done=now();
          if(!active()||current!==epoch||!Number.isFinite(done)||done<time||
             done-stamp>MAX_AGE||done-stamp+delay>220)throw Error('Practice observation missed its deadline');
          checkBudget(done);
          return {frame:e.frame,ageMs:done-stamp};
        }
        if(invalid){
          flow.reset();
          if(view.actorKey)view.adviser=createAdviser(view.profile,random);
        }
        const field=flow.update(sample);
        locked=!invalid && (raw.targets.some(t=>t.state==='aim') || (!view.manual && !raw.targets.length));
        const suggestion=invalid ? (view.adviser ? {state:'hold',reason:invalid} : null)
                                 : view.adviser?.(sample,locked,view.runner||view.driver) ?? null;
        // When the user chose an activity with its own tracked player,
        // unrelated automatic motion slots describe scenery. A new action
        // requires a current, independently verified actor and matching key.
        if(view.actorKey){
          const keys=suggestion?.keys;
          locked=!invalid&&suggestion?.state==='suggest'&&suggestion.kind==='keys'&&
            Array.isArray(keys)&&keys.length>0&&
            (view.driver?(
              keys.length===1&&['up','down','left','right'].includes(keys[0])||
              keys.length===2&&['up','down'].includes(keys[0])&&['left','right'].includes(keys[1])
            ):view.runner?(
              keys.length===1&&['up','down','left','right'].includes(keys[0])||
              keys.length===2&&['left','right'].includes(keys[0])&&['up','down'].includes(keys[1])
            ):keys.length<=view.actorKey.length&&keys.every((k,i)=>k===view.actorKey[i]))&&
            Number.isInteger(suggestion.ms)&&suggestion.ms>=12&&suggestion.ms<=80;
          view.pulse=locked?suggestion.ms:0;
          view.pulseKeys=locked?keys.slice():[];
        }
        mark?.('inferred');
        mapped=project(raw,part,data,field,suggestion,interval);
      }
      // Only the generated practice fixture measures feedback here. Finish
      // deriving policy outputs before handing it the ephemeral bitmap.
      if(measurePracticeRGBA)measurePracticeRGBA(data);
    } finally {data.fill(0);}
    view.dots=null;
    deadline=stamp+Math.min(MAX_AGE,220-delay);
    const done=now();
    if(!active()||!Number.isFinite(done)||done<time||done>deadline)throw Error('Game decision missed its deadline');
    checkBudget(done);
    const out={frame:e.frame,ageMs:done-stamp,...mapped};
    trace=mark;
    count++;
    const usable=out.targets.filter(t=>t.state==='aim');
    // A static grid can be actionable without a motion lock. A lost lock,
    // a capture discontinuity or a scene cut never grants that authority.
    view.locked=locked;
    aims+=usable.length;suppressed+=out.targets.length-usable.length;
    peak=Math.max(peak,out.ageMs);
    latest=usable.slice(0,3).filter(t=>[t.slot,t.x,t.y,t.vx,t.vy,t.px,t.py].every(Number.isFinite))
      .map(({slot,x,y,vx,vy,px,py,incoming,arrivalMs})=>({slot,x,y,vx,vy,px,py,incoming,arrivalMs}));
    if(view.survey&&measurePracticeSurvey)measurePracticeSurvey(view.survey.detections());
    observe(out);
    return out;
  }
  function matches(q,pulseMs){
    if(view.actorKey){
      if(q.do)return q.do==='keydown' && view.pulseKeys.length===1 && q.key===view.pulseKeys[0] &&
        q.x==null && q.y==null && !q.ms &&
        Number.isFinite(pulseMs)&&pulseMs>=12&&pulseMs<=view.pulse;
      if(q.kind)return q.kind==='keys' && Array.isArray(q.keys) && q.keys.length===view.pulseKeys.length &&
        view.pulseKeys.every((k,i)=>k===q.keys[i]) &&
        q.ms===view.pulse&&q.ms>0&&q.x==null&&q.y==null;
      return !Object.keys(q).length;
    }
    if(view.reflex && q.do) {
      const expected=view.allowed;
      if(!expected || q.do!==expected.do || q.key!==expected.key ||
         q.x!==expected.x || q.y!==expected.y || q.ms) return false;
    }
    const {x,y,w,h}=view.part;
    if(q.x==null && q.y==null)return true;
    return Number.isFinite(q.x)&&Number.isFinite(q.y)&&q.x>=x&&q.y>=y&&q.x<x+w&&q.y<y+h;
  }
  function valid(q={},pulseMs){
    if(!selected)return true;
    if(!view || view.survey || !view.locked || inFlight)return false;
    const time=now();
    if(!active() || !Number.isFinite(time) || time<stamp || time>deadline || time>=endsAt){
      view.locked=false;
      return false;
    }
    return matches(q,pulseMs);
  }
  // A scheduler stall can age a pointer proposal between observe and
  // dispatch. Discard only that exact, as-yet-unsent move. Never extend the
  // lease, re-stamp pixels, or relax the next frame's scene and gap checks.
  function discardLateMove(q){
    if(q.do!=='move'||!view?.reflex||!view.locked||inFlight||!matches(q)||!active())return false;
    const time=now();
    if(!Number.isFinite(time)||time<=deadline||time>=endsAt||time-stamp>180)return false;
    if(!supersede())return false;
    view.reflex.reset();
    return true;
  }
  function supersede() {
    if(!view?.reflex||!view.locked||inFlight)return false;
    view.locked=false;
    view.allowed=null;
    latest='';
    deadline=-Infinity;
    return true;
  }
  function consumePulse(){
    if(!view?.actorKey)return;
    view.locked=false;
    view.pulse=0;
    deadline=-Infinity;
  }
  // A progress request reads the latest measurements without scheduling
  // a capture or renewing a lease. Retain at most three numeric records.
  // Expiry, focus changes and holds cannot expose old positions as current.
  function progress(){
    if(!view||!active()||!Number.isFinite(stamp))return '';
    const clock=now(),age=clock-stamp;
    if(!Number.isFinite(age)||age<0||clock>=endsAt||age>MAX_AGE||age+view.delay>220)
      return ' Waiting for a fresh observation. No current forecast.';
    const status=' Observation '+sequence+' was '+Math.ceil(age)+' ms old when reported.';
    if(!latest||!latest.length)return status+' No current forecast.';
    const pair=(x,y)=>Math.round(x)+','+Math.round(y);
    const list=latest.map(t=>{
      let text='slot '+t.slot+' at '+pair(t.x,t.y)+' moving '+pair(t.vx,t.vy)+' picture units/s, projected '+pair(t.px,t.py);
      if(Number.isSafeInteger(t.incoming)&&Number.isSafeInteger(t.arrivalMs)){
        text+=', '+t.incoming+' approaching, estimated contact in '+t.arrivalMs+' ms from capture';
      }
      return text;
    });
    return status+' Latest forecast in game coordinates for '+list.join(' / ')+'. Recheck before acting.';
  }
  return {gameView,clear,valid,...(practiceObserver===true?{observeOnly:()=>acquire([],true)}:{}),supersede,discardLateMove,consumePulse,trace:()=>trace,
    motionActive:()=>!!(view?.reflex||view?.survey),
    releaseOnHold:()=>!!(view?.reflex||view?.actorKey) && !view.locked && !inFlight,
    summary:()=>count?' Game vision read '+count+' frames, '+aims+' aims, '+suppressed+' holds, peak sample age '+Math.ceil(peak)+' ms.'+
      progress()+' ' : ''};
}
const GAME_GUIDE='For permitted games on macOS and Windows, gameView(left,top,right,bottom,[[x,y],...],delayMs) starts 100-tile tracking in an inclusive game rectangle, with up to six visible solid targets. Use [] for automatic motion and target selection. Extra action delay 0 to 180 ms, default 40. Each subsequent gameView() waits for a new frame. No next() needed. It returns {frame,ageMs,targets,motion,cue,onset,flow,advice,board}. A target has slot, state "aim" or "hold". Only aim has x,y,vx,vy,w,h and forecast px,py in your frame coordinates. Keep all pointer actions inside the rectangle. If all selected slots hold, release keys and wait for a new view. The rgb triple samples the center of each measured box. Auto motion gives visible observations, with px,py only if usable. onset is a sudden pixel change (may be a disappearance), cue is an onset on a visible motion box. Both can be null. Optional seventh argument is up to 16 color regions [[left,top,right,bottom,minR,minG,minB,maxR,maxG,maxB],...]. The same frame returns regions in input order, each with count of matching RGB samples and, if nonzero, center x,y and bounds minX,minY,maxX,maxY. Use these for small balls, lane crossings and several simultaneous threats. For 3D scenes, flow.dx,dy estimate global displacement in picture coordinates over flow.intervalMs, flow.expansion is fractional radial growth per sample. For confidence >=0.3, flow.cells include rx,ry motion remaining after camera motion is removed. Only estimate, no true depth. Optionally give an eighth argument, the exact supported game title, after an array of regions (empty [] works). Example gameView(20,20,319,179,[],40,[],"Free Kick"). Advice may hold, be null or suggest kind keys, move, click, drag with keys[], x,y and x2,y2 when relevant, ms for the action and rest in ms. For a static board select an exact rectangular grid and give a ninth argument [cols,rows], max 20 each. An empty string profile skips local advice. board.cells is row-major with col,row,x,y,rgb,contrast and change. board.changes has zero-based changed indices since the previous sample. If unchanged after an expected move, release and reconsider instead of repeating input. Tentative suggestions include practice-only visual heuristics and nearby training examples. They require independent visual confirmation. Always verify suggestions against visible rules. Reobserve while holding, including before releasing a long pointer press. Read a fresh view before actions. Stop when the game ends, after loss of focus or on uncertainty. Use tell() to request strategy changes. Report progress from visible evidence only.';
module.exports={createGameView,gameCoordinates,GAME_GUIDE};
