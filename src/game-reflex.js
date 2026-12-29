'use strict';

// A model describes the visible goal once. The existing gameView interpreter
// owns permission, focus, stop, coordinate conversion and the one-frame lease.
// Only the motion-only tracker keeps a short history of quantized views.
// This module cannot send an event or contact a model.
(function(root) {
const {createDecision} = typeof module==='object'? require('./visual-decision') : root.GlintDecision;
const {components,createIncoming}=typeof module==='object'?require('./game-incoming'):root.SwoopIncoming;
const {createMotionTarget}=typeof module==='object'?require('./motion-target'):root.SwoopMotionTarget;
const modes = ['follow','tap','catch-x','catch-y','dodge-x','dodge-y','jump'];
const prefix='@motion/';
const guide='For a permitted foreground game with a distinct moving object, react with when="program" and an intent instead of writing code. Use mode="observe" with only area [left,top,right,bottom] to measure movement for seven pictures without input. Positions and speeds describe that interval only. For action give mode, area in picture coordinates and target using a visible color name or an RGB triplet. follow moves the pointer. Use target="motion" when compact objects have no reliable color label. Keep unrelated movement outside the area. This works with follow alone, or with a named solid player color for catch, dodge or jump. Never use motion for clicks. tap clicks once on a specified color. Otherwise supply both colors in the same format for arrows or jump. For example, a gold ball and cyan paddle can use target="gold", player="cyan". catch-x tracks horizontally, catch-y vertically, dodge-x or dodge-y avoids a collision, jump presses Space at an approaching obstacle. Use a tight game area and a unique, solid player color. Use incoming=true only for catch or dodge with several similar approaching objects. Use a named color for solid targets or target="motion" for repeated moving patches with similar size and texture. The local loop chooses the next arrival or a clear route. Otherwise use a single distinct target. End on game over or user takeover. Check the visible result before repeating.';
const rgbSchema={type:'array',items:{type:'integer',minimum:0,maximum:255},minItems:3,maxItems:3};
// A provider may be good at recognizing a color name but unreliable at
// estimating each byte. Quantize hue once per process. Motion, connected
// footprint and ambiguity checks still run independently on each frame.
const bands=Object.freeze({
  red:[0,14],orange:[26,13],gold:[44,11],yellow:[57,14],green:[123,39],
  cyan:[186,21],blue:[224,20],purple:[270,24],pink:[323,19]
});
const names=Object.freeze(Object.keys(bands));
const named=v=>typeof v==='string' && names.includes(v);
const hueGap=(a,b)=>Math.min(Math.abs(a-b),360-Math.abs(a-b));
const distinct=(a,b)=>hueGap(bands[a][0],bands[b][0])>bands[a][1]+bands[b][1];
let labels;
function lookup(name){
  if(!labels){
    labels=new Uint16Array(32768);
    for(let i=0;i<labels.length;i++){
      const r=4+8*(i>>10),g=4+8*((i>>5)&31),b=4+8*(i&31);
      const hi=Math.max(r,g,b),chroma=hi-Math.min(r,g,b);
      if(hi<100||chroma<Math.max(52,hi*.36))continue;
      const hue=60*(hi===r?((g-b)/chroma+6)%6:hi===g?(b-r)/chroma+2:(r-g)/chroma+4);
      for(let j=0;j<names.length;j++){
        const tone=bands[names[j]];
        if(hueGap(hue,tone[0])<=tone[1])labels[i]|=1<<j;
      }
    }
  }
  return 1<<names.indexOf(name);
}
// Expose one canonical name for a plain-language measurement. Overlapping
// hue bands choose the closest center. Steering uses the full named bands.
let chosen;
function toneIndex(){
  if(!chosen){
    lookup('red');
    const pick=new Uint8Array(labels.length);
    for(let k=0;k<labels.length;k++){
      if(!labels[k])continue;
      const r=4+8*(k>>10),g=4+8*((k>>5)&31),b=4+8*(k&31);
      const hi=Math.max(r,g,b),delta=hi-Math.min(r,g,b);
      const hue=60*(hi===r?((g-b)/delta+6)%6:hi===g?(b-r)/delta+2:(r-g)/delta+4);
      let best=Infinity;
      for(let j=0;j<names.length;j++)if(labels[k]&(1<<j)){
        const d=hueGap(hue,bands[names[j]][0]);
        if(d<best){best=d;pick[k]=j+1;}
      }
    }
    chosen=Object.freeze({names,classify:(r,g,b)=>pick[(r>>3)*1024+(g>>3)*32+(b>>3)]});
  }
  return chosen;
}
const colorSchema={anyOf:[rgbSchema,{type:'string',enum:names}]};
const schema={
  type:'object',additionalProperties:false,required:['mode','area','target'],description:guide,
  properties:{
    mode:{type:'string',enum:modes}, target:{anyOf:[...colorSchema.anyOf,{type:'string',enum:['motion']}]},player:colorSchema,
    incoming:{type:'boolean',description:'Only for catch or dodge. Track up to twelve similar incoming objects. Default false.'},
    area:{type:'array',items:{type:'integer',minimum:0,maximum:1000000},minItems:4,maxItems:4},
    tolerance:{type:'integer',minimum:0,maximum:48,description:'RGB triplets only. Maximum difference in each channel, default 24.'},
    leadMs:{type:'integer',minimum:0,maximum:120,description:'Expected input delay in milliseconds, default 30. Capture age is added locally.'}
  }
};
// The practice picker only lists controls. A provider can also request a
// read-only measurement, for which a target would bias the observation.
const requestSchema={...schema,required:['mode','area'],properties:{...schema.properties,
  mode:{type:'string',enum:[...modes,'observe']}}};
const integer=(v,lo,hi)=>Number.isSafeInteger(v) && v>=lo && v<=hi;
const tuple=(v,n,hi)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(x=>integer(x,0,hi));
const pointerMode=mode=>mode==='tap'||mode==='follow';
function overlap(a,b) { return [0,1,2].every(i=>a[4+i]<=b[7+i] && a[7+i]>=b[4+i]); }

// Produce only literal numeric arrays, a whitelisted mode and a fixed loop.
// Never interpolate model prose, a URL, key names or executable source.
function compileIntent(intent,ms=8000) {
  if(!intent || typeof intent!=='object' || Array.isArray(intent) ||
     Object.keys(intent).some(k=>!Object.prototype.hasOwnProperty.call(schema.properties,k))) throw Error('Invalid motion goal fields');
  const {mode,area,target,player,tolerance=24,leadMs=30,incoming=false}=intent;
  if(mode==='observe') {
    if(Object.keys(intent).some(k=>k!=='mode'&&k!=='area') || !integer(ms,200,30000) ||
       !tuple(area,4,1e6)||area[2]-area[0]<23||area[3]-area[1]<23)
      throw Error('Observation needs only a visible game rectangle at least 24 by 24');
    const opening='gameView('+area.join(',')+',[],0,[],"@observe")';
    return {program:'let v='+opening+'; for(let i=0;i<6;i++) v=gameView(); return v.measurement;',ms:Math.min(1000,ms)};
  }
  if(typeof incoming!=='boolean'||(incoming&&(pointerMode(mode)||mode==='jump')))throw Error('Multiple targets require catch or dodge');
  const colors=pointerMode(mode)?[target]:[target,player];
  const automatic=target==='motion';
  if(automatic&&(mode==='tap'||!pointerMode(mode)&&!named(player)||
      !tuple(area,4,1e6)||area[2]-area[0]<23||area[3]-area[1]<23))
    throw Error('Use a moving target in a region at least 24 by 24. Choose follow or give a named player color for catch, dodge or jump.');
  const byName=automatic||colors.every(named);
  if(!modes.includes(mode)||!tuple(area,4,1e6)||area[2]-area[0]<9||area[3]-area[1]<9||
     (!byName && !tuple(target,3,255))||!integer(tolerance,0,48)||!integer(leadMs,0,120)||
     !integer(ms,200,30000)) throw Error('Choose a motion goal, visible game rectangle, named or RGB target and 200–30000 ms duration');
  if(pointerMode(mode)?player!==undefined:(!byName&&!tuple(player,3,255))) throw Error('Give distinct player and target colors in the same format for arrows or jump');
  if(byName && intent.tolerance!==undefined)throw Error('Use tolerance only with RGB colors');
  if(byName && !automatic && player!==undefined && !distinct(target,player))throw Error('Player and target color bands overlap');
  const ranges=byName?[]:colors.map(c=>
    [...area,...c.map(k=>Math.max(0,k-tolerance)),...c.map(k=>Math.min(255,k+tolerance))]);
  if(ranges.length===2 && overlap(...ranges)) throw Error('Player and target colors overlap');
  const profile=prefix+(incoming?'incoming/':'')+mode+(byName?'/'+colors.join('/'):'');
  const opening='gameView('+area.join(',')+',[],'+leadMs+','+JSON.stringify(ranges)+',"'+profile+'")';
  const loop=[
    'let v='+opening+', sent=0, lost=0, last="", reported=0;',
    'for (let i=0;i<3600;i++) {',
    '  let a=v.advice;',
    '  if (!a || a.state==="hold") {',
    '    release(); last=""; lost++;',
    '    if (lost>=36) return "Stopped after 36 uncertain views. Commands: "+sent;',
    '  } else {',
    '    lost=0;',
    '    if (a.kind==="move") { if (move(a.x,a.y)>=0) sent++; }',
    '    if (a.kind==="click") { if (click(a.x,a.y)>=0) return "Sent one click. Verify the next picture."; }',
    '    if (a.kind==="idle") { release(); last=""; }',
    '    if (a.kind==="jump") { release(); last=""; if (press("space",22)>=0) sent++; }',
    '    if (a.kind==="direction" && last!==a.key) { release(); last=""; if (hold(a.key)>=0) { last=a.key; sent++; } }',
    '  }',
    // Let the model review the first accepted move without blocking the
    // local loop. If nothing is actionable, report the hold once instead.
    // Never echo model text or visual content into the update.
    '  if (reported===0 && (sent>0 || i>=15)) {',
    '    reported=1;',
    '    tell("Local tracking continues. Commands sent so far",sent,"Check the next view before changing the goal.");',
    '  }',
    '  v=gameView();',
    '}',
    'return "Motion window ended. Commands: "+sent;'
  ];
  return {program:loop.join('\n'),ms};
}
function expandIntent(args,allowed) {
  if(!Object.prototype.hasOwnProperty.call(args,'intent')) return args;
  if(args.when!=='program'||Object.keys(args).some(k=>!allowed.includes(k)))
    throw Error('Use one complete motion intent without other actions');
  const {intent,...rest}=args;
  return {...rest,...compileIntent(intent,args.ms)};
}

// A visible circular pointer can split a small moving disk. Confirm the
// pointer itself using contrast inside and outside the ring. Its centre
// must agree with the previous move. No other input can use this exception.
const spokes=Array.from({length:16},(_,i)=>[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]);
function ringUnderPointer(data,w,h,mask,last) {
  const cx=Math.round(last.x)-.5,cy=Math.round(last.y)-.5;
  const diff=(a,b)=>Math.max(Math.abs(data[a]-data[b]),Math.abs(data[a+1]-data[b+1]),Math.abs(data[a+2]-data[b+2]));
  const limit=Math.min(25,cx-3,cy-3,w-4-cx,h-4-cy);
  for(let r=4;r<=limit;r++) {
    let ref=-1,agree=0;
    for(let i=0;i<spokes.length;i++){
      const [u,v]=spokes[i];
      const at=q=>4*(Math.round(cy+v*q)*w+Math.round(cx+u*q));
      const p=at(r);
      if(mask[p/4]||data[p+3]<250||Math.max(data[p],data[p+1],data[p+2])<140||
         diff(p,at(r-3))<67||diff(p,at(r+3))<67)continue;
      if(ref===-1)ref=p;
      if(diff(p,ref)<66)agree++;
    }
    if(agree>=11)return {cx,cy,r,ref};
  }
  return null;
}
function splitDisk(data,w,h,mask,prior,box){
  if(!prior)return null;
  const {disk,last,px,py}=prior;
  const {x,y,n}=box;
  if(Math.abs(box.w-disk.w)>1||Math.abs(box.h-disk.h)>1||
      n<disk.n*.5||n>disk.n*.97||Math.hypot(x-px,y-py)>.57*disk.w)return null;
  const ring=ringUnderPointer(data,w,h,mask,last);
  if(!ring)return null;
  // An anti-aliased edge mixes the two observed inks. Require all three
  // channels to agree on the mixture. A high-contrast rim may leave the
  // measured RGB band at just 10% coverage. In that case demand a much
  // tighter fit and an observed shift of at least 24 in one channel.
  const ref=ring.ref;
  const u=data[ref]-disk.rgb[0],v=data[ref+1]-disk.rgb[1],z=data[ref+2]-disk.rgb[2];
  const contrast=u*u+v*v+z*z;
  if(contrast<7056)return null;
  function inkAt(p) {
    const a=data[p]-disk.rgb[0],b=data[p+1]-disk.rgb[1],c=data[p+2]-disk.rgb[2];
    const k=(a*u+b*v+c*z)/contrast;
    const edge=k<.18;
    if(edge && (k<.10 || Math.max(Math.abs(a),Math.abs(b),Math.abs(c))<24))return false;
    return k<=1.28 && Math.max(Math.abs(a-k*u),Math.abs(b-k*v),Math.abs(c-k*z))<(edge?10:32);
  }
  const r=Math.sqrt(disk.n/Math.PI);
  let ink=0;
  for(let j=y-(box.h-1)/2;j<=y+(box.h-1)/2;j++) {
    for(let i=x-(box.w-1)/2;i<=x+(box.w-1)/2;i++) {
      const k=j*w+i,d=Math.hypot(i-x,j-y);
      if(mask[k]){
        if(d>r+1)return null;
      }else if(d<=r-1.10){
        if(Math.abs(Math.hypot(i-ring.cx,j-ring.cy)-ring.r)>1.9||
            data[k*4+3]<250||!inkAt(k*4))return null;
        ink++;
      }
    }
  }
  if(ink<3)return null;
  return {...box,n:disk.n,partial:true};
}

// Bound the matching footprint. A second same-colour component, long stripe,
// sparse cloud, edge artefact or implausible change is never treated as a hit.
// Scratch space is reused and erased, even when the observation is rejected.
function component(data,w,h,range,mask,queue,player,band,prior,group=false) {
  const [x0,y0,x1,y1,r,g,b,R,G,B]=range;
  let left=w,top=h,right=-1,bottom=-1,n=0,sx=0,sy=0,seed=0;
  for(let y=y0;y<=y1;y++) for(let x=x0,i=y*w+x0;x<=x1;x++,i++){
    const p=i*4;
    if(band){
      const index=(data[p]>>3)*1024+(data[p+1]>>3)*32+(data[p+2]>>3);
      if(data[p+3]<250 || !(labels[index]&band))continue;
    }else if(data[p+3]<250||data[p]<r||data[p]>R||data[p+1]<g||data[p+1]>G||data[p+2]<b||data[p+2]>B)continue;
    if(!n)seed=i;
    mask[i]=1; n++;sx+=x;sy+=y;
    if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
  }
  if(group)return components(mask,queue,w,h,n);
  const width=right-left+1,height=bottom-top+1;
  if(n<6||n>w*h*.12||width<2||height<2||n<.43*width*height||
     Math.max(width/height,height/width)>(player?24:5))return null;
  let count=1;
  queue[0]=seed;mask[seed]=0;
  for(let i=0;i<count;i++){
    const pos=queue[i],x=pos%w,y=Math.floor(pos/w);
    for(let b=Math.max(top,y-1);b<=Math.min(bottom,y+1);b++)
      for(let a=Math.max(left,x-1);a<=Math.min(right,x+1);a++){
        const j=a+b*w;
        if(mask[j]){mask[j]=0;queue[count++]=j;}
      }
  }
  if(count!==n){
    if(!prior)return null;
    for(let i=0;i<count;i++)mask[queue[i]]=1;
    return splitDisk(data,w,h,mask,prior,{x:(left+right)/2,y:(top+bottom)/2,w:width,h:height,n});
  }
  return {x:sx/n,y:sy/n,w:width,h:height,n};
}

const pause=reason=>({state:'hold',reason});
const idle=()=>({state:'ready',kind:'idle'});
const direction=(x,positive)=>({state:'ready',kind:'direction',key:x?(positive?'right':'left'):(positive?'down':'up')});
// For models that accept text, provide a small index of visible footprints
// measured by the same recognizer used for steering. No pixels are retained.
function describeObjects(rgb,width,height,colors) {
  if(!(rgb instanceof Uint8Array)||!integer(width,10,320)||!integer(height,10,180)||
     rgb.length!==width*height*3||!Array.isArray(colors)||!colors.length||colors.length>names.length||
     !colors.every(named)||colors.some((a,i)=>colors.slice(0,i).some(b=>!distinct(a,b))))
    throw Error('Invalid visual inventory');
  const mask=new Uint8Array(width*height),queue=new Int32Array(mask.length);
  const range=[0,0,width-1,height-1,0,0,0,0,0,0];
  const data=new Uint8ClampedArray(width*height*4);
  try{
    for(let i=0,k=0;i<rgb.length;){data[k++]=rgb[i++];data[k++]=rgb[i++];data[k++]=rgb[i++];data[k++]=255;}
    const items=[];
    for(const color of colors){
      const box=component(data,width,height,range,mask,queue,true,lookup(color));
      mask.fill(0);queue.fill(0);
      if(box)items.push({color,x:Math.round(box.x),y:Math.round(box.y),width:box.w,height:box.h,pixels:box.n});
    }
    return items.sort((a,b)=>a.x-b.x||a.y-b.y);
  }finally{data.fill(0);mask.fill(0);queue.fill(0);}
}
function createReflex(profile,ranges,width,height) {
  if(typeof profile!=='string'||!profile.startsWith(prefix))return null;
  const group=profile.startsWith(prefix+'incoming/');
  const [mode,...tones]=profile.slice(prefix.length+(group?9:0)).split('/'),pointer=pointerMode(mode);
  if(group&&(pointer||mode==='jump'))throw Error('Invalid incoming motion profile');
  const automatic=tones[0]==='motion';
  const byName=tones.length>0;
  if(byName&&(!Array.isArray(ranges)||ranges.length||tones.length!==(pointer?1:2)||
     (automatic ? mode==='tap'||(!pointer&&!named(tones[1])) :
       !tones.every(named)||(!pointer&&!distinct(...tones)))))throw Error('Invalid named motion profile');
  if(byName)ranges=tones.map(()=>[0,0,width-1,height-1,0,0,0,0,0,0]);
  const codes=tones.map(t=>t==='motion'?0:lookup(t));
  if(!modes.includes(mode)||!integer(width,10,320)||!integer(height,10,180)||
     !Array.isArray(ranges)||ranges.length!==(pointer?1:2)||ranges.some(a=>
       !tuple(a,10,320)||a[0]!==0||a[1]!==0||a[2]!==width-1||a[3]!==height-1||
       a.slice(4).some(c=>c>255)||[4,5,6].some(i=>a[i+3]-a[i]>96||a[i]>a[i+3]))||
     (!pointer&&!byName&&overlap(...ranges)))throw Error('Invalid local motion profile');
  const prediction=createDecision(),mask=new Uint8Array(width*height),queue=new Int32Array(width*height);
  const tracker=automatic?createMotionTarget(width,height,group?(mode.endsWith('-x')?'y':'x'):null):null;
  const pointerHistory=[];
  const incoming=group?createIncoming(mode,width,height):null;
  let old=null,priorPlayer=null,moving=0,lastAt=-Infinity,previousDirection=null,lastJump=-Infinity;
  let disk=null,lastMove=null,forecast=null,lastMarker=null;
  function reset(){
    tracker?.reset();incoming?.reset();pointerHistory.length=0;lastMarker=null;clearEstimate();
  }
  function clearEstimate(){
    prediction.reset();old=priorPlayer=previousDirection=disk=lastMove=forecast=null;moving=0;
  }
  function detect(data,range,isPlayer,prior) {
    try{return component(data,width,height,range,mask,queue,isPlayer,codes[isPlayer?1:0],prior,group&&!isPlayer);}
    finally{mask.fill(0);queue.fill(0);}
  }
  function observe(frame,locked,lead) {
    forecast=null;
    const {at,data}=frame,gap=at-lastAt;
    if(!Number.isFinite(at)||gap<=0||!Number.isFinite(lead)||lead<0||lead>220||
       frame.width!==width||frame.height!==height||data?.length!==4*width*height){
      reset();return pause('Invalid frame or deadline');
    }
    lastAt=at;
    if(gap>120)reset();
    const d=previousDirection;
    const evidence=mode==='follow'&&locked&&disk&&lastMove&&old&&d&&moving>=2&&gap<=45&&
      d.gap>0&&gap/d.gap<1.6&&at-disk.at<=240 ?
      {disk,last:lastMove,px:old.x+d.x*gap/d.gap,py:old.y+d.y*gap/d.gap}:null;
    // The local cursor can be several frames behind a proposal. A past
    // position is only a place to look for visible pointer ink.
    let ring=null;
    if(tracker){
      for(const q of pointerHistory){
        if(at-q.at>175)break;
        ring=ringUnderPointer(data,width,height,mask,q);
        if(ring)break;
      }
    }
    lastMove=null;
    if(tracker&&!locked){reset();return pause('Tracking stopped');}
    const p=pointer?null:detect(data,ranges[1],true);
    // Do not seed an appearance model from a moving paddle. A missing
    // or ambiguous actor invalidates the learned pixels as well as aim.
    if(tracker&&!pointer&&!p){reset();return pause('Player hidden, duplicated or unclear');}
    const marker=lastMarker;
    lastMarker=tracker?p:null;
    const t=tracker?tracker.observe(frame,ring,p):detect(data,ranges[0],false,evidence);
    if(incoming){
      const response=incoming.observe(t,p,at,locked,lead);
      forecast=incoming.forecast();
      return response;
    }
    if(!t||(!pointer&&!p)){
      clearEstimate();return pause('Object hidden, duplicated or unclear');
    }
    const jumped=(a,b)=>a&&(a.n>b.n*1.6||b.n>a.n*1.6||
      Math.hypot(a.x-b.x,a.y-b.y)>Math.min(Math.max(width,height)*.26,4+gap*1.8));
    const reacquire=!old&&mode.startsWith('catch')&&t.pair&&marker&&!jumped(t.pair,t)&&!jumped(marker,p);
    if(reacquire){
      old=t.pair;priorPlayer=marker;
      prediction.update({...old,state:'tracking',confidence:.9},{at:at-gap,width,height},lead);
    }
    if(jumped(old,t)||jumped(priorPlayer,p)){clearEstimate();return pause('Discontinuous object');}
    if(mode==='follow'&&!t.partial&&t.w>=6&&t.w<=36&&Math.abs(t.h-t.w)<=1&&
        t.n>=.68*t.w*t.h&&t.n<.91*t.w*t.h&&(!disk||at-disk.at>110||t.n>=.88*disk.n)){
      const k=4*(Math.round(t.x)+Math.round(t.y)*width);
      disk={...t,at,rgb:[data[k],data[k+1],data[k+2]]};
    }
    const dx=old?t.x-old.x:0, dy=old?t.y-old.y:0;
    const px=priorPlayer?p.x-priorPlayer.x:0, py=priorPlayer?p.y-priorPlayer.y:0;
    const control=prediction.update({...t,state:'tracking',confidence:.9},frame,lead);
    const step=Math.hypot(dx,dy);
    moving=step>=.45?moving+1:0;
    old=t;priorPlayer=p;
    const prior=previousDirection;
    const turned=prior && dx*prior.x+dy*prior.y < -.35*step*prior.length;
    previousDirection={x:dx,y:dy,length:step,gap};
    if(turned){moving=0;return pause('Turning');}
    // The full predictor needs a third sample. On two fresh matches of
    // an already known surface, allow just the unambiguous catch direction.
    // Avoid extrapolation. Both visible positions must lie well on the same
    // side and the approach has to close the gap in the other axis.
    if(reacquire&&locked&&gap>=6&&gap<=32&&lead<=40&&moving===1&&control.why==='learning velocity'){
      const along=mode==='catch-x'?'x':'y',across=along==='x'?'y':'x';
      const margin=(along==='x'?p.w+t.w:p.h+t.h)*.36;
      const d=t[along]-p[along],prev=t.pair[along]-marker[along];
      const sep=t[across]-p[across],before=t.pair[across]-marker[across];
      if(Math.abs(d)>margin&&Math.abs(prev)>margin&&prev*d>0&&
          sep*before>0&&Math.abs(before)-Math.abs(sep)>=1){
        forecast={state:'aim',slot:0,x:t.x,y:t.y,w:t.w,h:t.h,
          vx:1000*dx/gap,vy:1000*dy/gap,px:t.x,py:t.y};
        return direction(along==='x',d>0);
      }
    }
    if(!locked||moving<2||control.action!=='aim')return pause('Awaiting clear movement');
    // The general decision favors tolerance to a sudden stop. When both
    // measured velocities agree, aim closer to the centre along that line.
    // Keep the correction within the original radius and inside this view.
    if(prior && lead<=90 && Math.hypot(dx/gap-prior.x/prior.gap,dy/gap-prior.y/prior.gap)<.012) {
      const ratio=lead/(gap+prior.gap);
      const x=t.x+(dx+prior.x)*ratio,y=t.y+(dy+prior.y)*ratio;
      if(Math.hypot(x-control.px,y-control.py)<=.8*control.radius &&
         x>=0 && x<width && y>=0 && y<height){
        control.px=x;control.py=y;
      }
    }
    function record() {
      // One snapshot of the current suggestion for the gameView report.
      // No previous positions persist on a hold. Input still requires
      // the matching action type and a live native frame lease.
      forecast={state:'aim',slot:0,x:t.x,y:t.y,w:t.w,h:t.h,
        vx:1000*dx/gap,vy:1000*dy/gap,px:control.px,py:control.py};
    }
    if(pointer) {
      // A discrete display can still be showing the last sample at input
      // time. Cover both that sample and the continuous prediction when the
      // gap is shorter than one stable refresh interval. For longer delays
      // the learned, deadline-specific forecast retains full authority.
      if(prior && gap<=45 && Math.abs(gap-prior.gap)<.2*gap) {
        const period=(gap+prior.gap)/2;
        const travel=Math.hypot(control.px-t.x,control.py-t.y);
        if(lead<.86*period && travel>.57*control.radius && travel<=1.85*control.radius) {
          const weight=Math.max(.50,Math.min(1,.57*control.radius/travel));
          control.px=t.x+(control.px-t.x)*weight;
          control.py=t.y+(control.py-t.y)*weight;
        }
      }
      if(mode==='tap' && (moving<4||control.agreement<.8||lead>80))return pause('Waiting for a stable tap');
      if(control.px<1||control.px>width-2||control.py<1||control.py>height-2)return pause('Near game edge');
      record();
      if(mode==='follow'){
        lastMove={x:control.px,y:control.py};
        if(tracker){
          pointerHistory.unshift({...lastMove,at});
          if(pointerHistory.length>8)pointerHistory.pop();
        }
      }
      return {state:'ready',kind:mode==='tap'?'click':'move',x:control.px,y:control.py};
    }
    record();
    const xAxis=mode.endsWith('-x'), pad=xAxis?p.w:p.h, radius=xAxis?t.w:t.h;
    const delta=(xAxis?control.px-p.x:control.py-p.y);
    // Relative closing time in the axis perpendicular to the control.
    // The local loop measures which way the player actually moved each tick.
    const ortho=xAxis?p.y-t.y:p.x-t.x,velocity=(xAxis?dy-py:dx-px)/gap;
    const closing=Math.abs(velocity)>.005 && velocity*ortho>0?ortho/velocity:Infinity;
    if(mode==='jump'){
      const distance=Math.abs(p.x-t.x)-(p.w+t.w)/2;
      if(Math.abs(t.y-p.y)>(t.h+p.h)*.7 || distance>Math.abs(velocity)*(lead+160) ||
         closing>lead+340 || at-lastJump<450)return idle();
      lastJump=at;
      return {state:'ready',kind:'jump'};
    }
    if(mode.startsWith('dodge')){
      if(closing>lead+420 || Math.abs(delta)>(pad+radius)*.68+3)return idle();
      const p0=xAxis?p.x:p.y,space=xAxis?width:height;
      const positive=p0<pad/2+radius+2||p0<space-pad/2-radius-2&&delta<=0;
      return direction(xAxis,positive);
    }
    // Aim a little beyond the observed target while it approaches the
    // paddle. Account for travel already in flight, then stop steering when
    // the two footprints will overlap. Ignore unreliable velocity changes.
    // If the player can respond faster than a video frame, do not
    // overshoot by chasing several ticks into an uncertain reversal.
    if(tracker&&lead<=gap&&gap<=32&&prior&&prior.gap<=32&&Number.isFinite(closing)){
      const observed=xAxis?t.x-p.x:t.y-p.y;
      // The visible player's current displacement supplies hysteresis.
      // Let a resting player stay near center and avoid frequent key taps.
      const drift=xAxis?px:py;
      const tolerance=Math.max(1.25,pad*(drift*observed>0 ? .05 : .215));
      if(Math.abs(observed)<=tolerance)return idle();
      return direction(xAxis,observed>0);
    }
    let intercept=delta;
    if(prior && Number.isFinite(closing) && gap<=50 && prior.gap<=50) {
      const advance=xAxis?dx:dy,previous=xAxis?prior.x:prior.y;
      const along=(advance+previous)/(gap+prior.gap);
      const movingPlayer=(xAxis?px:py)/gap;
      const rest=Math.max(0,closing-lead);
      if(Math.abs(advance/gap-previous/prior.gap)<.095 && advance*previous>=0) {
        const reach=along*Math.min(rest,gap*1.6,38);
        const forecast=(xAxis?control.px:control.py)+reach,space=xAxis?width:height;
        if(forecast>radius/2 && forecast<space-radius/2)intercept+=reach;
      }
      if(movingPlayer*intercept>0) {
        const drift=movingPlayer*Math.min(lead*.65,closing,52);
        intercept-=Math.sign(drift)*Math.min(Math.abs(intercept),Math.abs(drift));
      }
    }
    if(Math.abs(intercept)<=Math.max(1.25,pad*.23))return idle();
    return direction(xAxis,intercept>0);
  }
  return {observe,reset,steering:!pointer,forecast:()=>forecast&&{...forecast}};
}
if(typeof module==='object')module.exports={compileIntent,createReflex,expandIntent,guide,schema,requestSchema,describeObjects,toneIndex};
else root.SwoopReflex=Object.freeze({createReflex});
})(globalThis);
