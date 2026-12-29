'use strict';

// A model describes the visible goal once. The existing gameView interpreter
// owns permission, focus, stop, coordinate conversion and the one-frame lease.
// Nothing here can send an event, retain pixels or contact a model.
(function(root) {
const {createDecision} = typeof module==='object'? require('./visual-decision') : root.GlintDecision;
const modes = ['follow','tap','catch-x','catch-y','dodge-x','dodge-y','jump'];
const prefix='@motion/';
const guide='For a permitted foreground game with a distinct moving object, react with when="program" and an intent instead of writing code. Give mode, area [left,top,right,bottom] in picture coordinates and target using a visible color name or an RGB triplet. follow moves the pointer. tap clicks once. For arrow controls give player in the same format. For example, a gold ball and cyan paddle can use target="gold", player="cyan". catch-x tracks horizontally, catch-y vertically, dodge-x or dodge-y avoids a collision, jump presses Space at an approaching obstacle. Use only a tight game area and unique solid colors. End on game over or user takeover. Check the visible result before repeating.';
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
const colorSchema={anyOf:[rgbSchema,{type:'string',enum:names}]};
const schema={
  type:'object',additionalProperties:false,required:['mode','area','target'],description:guide,
  properties:{
    mode:{type:'string',enum:modes}, target:colorSchema,player:colorSchema,
    area:{type:'array',items:{type:'integer',minimum:0,maximum:1000000},minItems:4,maxItems:4},
    tolerance:{type:'integer',minimum:0,maximum:48,description:'RGB triplets only. Maximum difference in each channel, default 24.'},
    leadMs:{type:'integer',minimum:0,maximum:120,description:'Expected input delay in milliseconds, default 30. Capture age is added locally.'}
  }
};
const integer=(v,lo,hi)=>Number.isSafeInteger(v) && v>=lo && v<=hi;
const tuple=(v,n,hi)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(x=>integer(x,0,hi));
const pointerMode=mode=>mode==='tap'||mode==='follow';
function overlap(a,b) { return [0,1,2].every(i=>a[4+i]<=b[7+i] && a[7+i]>=b[4+i]); }

// Produce only literal numeric arrays, a whitelisted mode and a fixed loop.
// Never interpolate model prose, a URL, key names or executable source.
function compileIntent(intent,ms=8000) {
  if(!intent || typeof intent!=='object' || Array.isArray(intent) ||
     Object.keys(intent).some(k=>!Object.prototype.hasOwnProperty.call(schema.properties,k))) throw Error('Invalid motion goal fields');
  const {mode,area,target,player,tolerance=24,leadMs=30}=intent;
  const colors=pointerMode(mode)?[target]:[target,player];
  const byName=colors.every(named);
  if(!modes.includes(mode)||!tuple(area,4,1e6)||area[2]-area[0]<9||area[3]-area[1]<9||
     (!byName && !tuple(target,3,255))||!integer(tolerance,0,48)||!integer(leadMs,0,120)||
     !integer(ms,200,30000)) throw Error('Choose a motion goal, visible game rectangle, named or RGB target and 200–30000 ms duration');
  if(pointerMode(mode)?player!==undefined:(!byName&&!tuple(player,3,255))) throw Error('Give distinct player and target colors in the same format for arrows or jump');
  if(byName && intent.tolerance!==undefined)throw Error('Use tolerance only with RGB colors');
  if(byName && player!==undefined && !distinct(target,player))throw Error('Player and target color bands overlap');
  const ranges=byName?[]:colors.map(c=>
    [...area,...c.map(k=>Math.max(0,k-tolerance)),...c.map(k=>Math.min(255,k+tolerance))]);
  if(ranges.length===2 && overlap(...ranges)) throw Error('Player and target colors overlap');
  const profile=prefix+mode+(byName?'/'+colors.join('/'):'');
  const opening='gameView('+area.join(',')+',[],'+leadMs+','+JSON.stringify(ranges)+',"'+profile+'")';
  const loop=[
    'let v='+opening+', sent=0, lost=0, last="";',
    'for (let i=0;i<3600;i++) {',
    '  let a=v.advice;',
    '  if (!a || a.state==="hold") {',
    '    release(); last=""; lost++;',
    '    if (lost>=36) return "Stopped after 36 uncertain views. Commands: "+sent;',
    '  } else {',
    '    lost=0;',
    '    if (a.kind==="move") { move(a.x,a.y); sent++; }',
    '    if (a.kind==="click") { click(a.x,a.y); return "Sent one click. Verify the next picture."; }',
    '    if (a.kind==="idle") { release(); last=""; }',
    '    if (a.kind==="jump") { release(); last=""; press("space",22); sent++; }',
    '    if (a.kind==="direction" && last!==a.key) { release(); hold(a.key); last=a.key; sent++; }',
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

// Bound the matching footprint. A second same-colour component, long stripe,
// sparse cloud, edge artefact or implausible change is never treated as a hit.
// Scratch space is reused and erased, even when the observation is rejected.
function component(data,w,h,range,mask,queue,player,band) {
  const [x0,y0,x1,y1,r,g,b,R,G,B]=range;
  let left=w,top=h,right=-1,bottom=-1,n=0,sx=0,sy=0,seed=0;
  for(let y=y0;y<=y1;y++) for(let x=x0,i=y*w+x0;x<=x1;x++,i++){
    const p=i*4;
    if(band){
      const index=(data[p]>>3)*1024+(data[p+1]>>3)*32+(data[p+2]>>3);
      if(data[p+3]<250 || !(labels[index]&band))continue;
    }else if(data[p]<r||data[p]>R||data[p+1]<g||data[p+1]>G||data[p+2]<b||data[p+2]>B)continue;
    if(!n)seed=i;
    mask[i]=1; n++;sx+=x;sy+=y;
    if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
  }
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
  if(count!==n)return null;
  return {x:sx/n,y:sy/n,w:width,h:height,n};
}

const pause=reason=>({state:'hold',reason});
const idle=()=>({state:'ready',kind:'idle'});
const direction=(x,positive)=>({state:'ready',kind:'direction',key:x?(positive?'right':'left'):(positive?'down':'up')});
function createReflex(profile,ranges,width,height) {
  if(typeof profile!=='string'||!profile.startsWith(prefix))return null;
  const [mode,...tones]=profile.slice(prefix.length).split('/'),pointer=pointerMode(mode);
  const byName=tones.length>0;
  if(byName&&(!Array.isArray(ranges)||ranges.length||tones.length!==(pointer?1:2)||
     !tones.every(named)||(!pointer&&!distinct(...tones))))throw Error('Invalid named motion profile');
  if(byName)ranges=tones.map(()=>[0,0,width-1,height-1,0,0,0,0,0,0]);
  const codes=tones.map(lookup);
  if(!modes.includes(mode)||!integer(width,10,320)||!integer(height,10,180)||
     !Array.isArray(ranges)||ranges.length!==(pointer?1:2)||ranges.some(a=>
       !tuple(a,10,320)||a[0]!==0||a[1]!==0||a[2]!==width-1||a[3]!==height-1||
       a.slice(4).some(c=>c>255)||[4,5,6].some(i=>a[i+3]-a[i]>96||a[i]>a[i+3]))||
     (!pointer&&!byName&&overlap(...ranges)))throw Error('Invalid local motion profile');
  const prediction=createDecision(),mask=new Uint8Array(width*height),queue=new Int32Array(width*height);
  let old=null,priorPlayer=null,moving=0,lastAt=-Infinity,previousDirection=null,lastJump=-Infinity;
  function reset(){
    prediction.reset();old=priorPlayer=previousDirection=null;moving=0;
  }
  function detect(data,range,isPlayer) {
    try{return component(data,width,height,range,mask,queue,isPlayer,codes[isPlayer?1:0]);}
    finally{mask.fill(0);queue.fill(0);}
  }
  function observe(frame,locked,lead) {
    const {at,data}=frame,gap=at-lastAt;
    if(!Number.isFinite(at)||gap<=0||!Number.isFinite(lead)||lead<0||lead>220||
       frame.width!==width||frame.height!==height||data?.length!==4*width*height){
      reset();return pause('Invalid frame or deadline');
    }
    lastAt=at;
    if(gap>120)reset();
    const t=detect(data,ranges[0],false),p=pointer?null:detect(data,ranges[1],true);
    if(!t||(!pointer&&!p)){
      reset();return pause('Object hidden, duplicated or unclear');
    }
    const jumped=(a,b)=>a&&(a.n>b.n*1.6||b.n>a.n*1.6||
      Math.hypot(a.x-b.x,a.y-b.y)>Math.min(Math.max(width,height)*.26,4+gap*1.8));
    if(jumped(old,t)||jumped(priorPlayer,p)){reset();return pause('Discontinuous object');}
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
      return {state:'ready',kind:mode==='tap'?'click':'move',x:control.px,y:control.py};
    }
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
  return {observe,reset};
}
if(typeof module==='object')module.exports={compileIntent,createReflex,expandIntent,guide,schema};
else root.SwoopReflex=Object.freeze({createReflex});
})(globalThis);
