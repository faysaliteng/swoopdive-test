'use strict';
// A brief survey of a selected game. This module has no actuator, no model,
// no access to the desktop and no way to promote measurements to a lock.
// Histories contain at most seven observed centers, never predicted pixels.
const {assign}=require('./assignment');
const {inspectRGBA}=require('./playfield');
const INF=1e6;
const pair=(x,y)=>Math.round(x)+','+Math.round(y);

// Estimate the slope in actual capture time. Fit the longest recent
// straight segment supported by the pixels. One sharp change in heading
// invalidates the old estimate until at least two fresh intervals agree.
function fit(history) {
  const end=history.at(-1),prior=history.at(-2);
  for(let i=0;i+2<history.length;i++){
    const span=end.at-history[i].at;
    if(span<20)break;
    if(span>135)continue;
    const n=history.length-i;
    let st=0,sx=0,sy=0,stt=0,stx=0,sty=0;
    for(let j=i;j<history.length;j++){
      const {x,y,at}=history[j],t=at-end.at;
      st+=t;sx+=x;sy+=y;stt+=t*t;stx+=t*x;sty+=t*y;
    }
    const d=n*stt-st*st;
    if(d<=0)continue;
    const u=(n*stx-st*sx)/d,v=(n*sty-st*sy)/d;
    const x0=(sx-u*st)/n,y0=(sy-v*st)/n;
    let peak=0;
    for(let j=i;j<history.length;j++){
      const {x,y,at}=history[j],t=at-end.at;
      peak=Math.max(peak,Math.hypot(x-x0-u*t,y-y0-v*t));
    }
    const dt=end.at-prior.at;
    if(peak>1.3||Math.hypot(end.x-prior.x-u*dt,end.y-prior.y-v*dt)>1.65)continue;
    if(Math.hypot(u,v)>1.8)return null;
    return {vx:u*1000,vy:v*1000,span};
  }
  return null;
}
function distance(obj,old,dt) {
  const last=old.obj;
  if(obj.color!==last.color||obj.shape!==last.shape||
      Math.max(obj.width/last.width,last.width/obj.width,obj.height/last.height,last.height/obj.height)>1.4||
      Math.min(obj.pixels,last.pixels)<.62*Math.max(obj.pixels,last.pixels))return INF;
  const dx=obj.x-last.x,dy=obj.y-last.y;
  if(Math.hypot(dx,dy)>Math.min(48,2+1.8*dt))return INF;
  const u=(old.fit?.vx||0)*dt/1000,v=(old.fit?.vy||0)*dt/1000;
  return Math.hypot(dx-u,dy-v)+.3*(Math.abs(obj.width-last.width)+Math.abs(obj.height-last.height));
}
function link(objects,prev,at,dt,makeId) {
  const first=obj=>({obj,id:makeId(),history:[{at,x:obj.x,y:obj.y}],fit:null});
  if(!(dt>0&&dt<=90)||!prev.length||!objects.length)return objects.map(first);
  const miss=Math.min(49,4+1.8*dt);
  const costs=objects.map((obj,i)=>{
    const row=prev.map(t=>distance(obj,t,dt));
    for(let j=0;j<objects.length;j++)row.push(i===j?miss:INF);
    return row;
  });
  const labels=assign(costs);
  // A merge, disappearance or split can silently swap two lookalikes.
  // Drop the corresponding histories even if the remaining one is close.
  const count=(obj,list)=>list.filter(a=>a.color===obj.color&&a.shape===obj.shape).length;
  const previous=prev.map(t=>t.obj);
  return objects.map((obj,i)=>{
    const j=labels[i],best=costs[i][j];
    if(j>=prev.length||count(obj,objects)!==count(obj,previous)||
       costs[i].some((c,k)=>k!==j&&c<best+1.5)||
       costs.some((row,k)=>k!==i&&row[j]<best+1.5))return first(obj);
    const old=prev[j];
    const history=old.history.slice(-6);
    history.push({at,x:obj.x,y:obj.y});
    return {obj,id:old.id,history,fit:fit(history)};
  });
}

// A dark or desaturated object can lack a named component. Include only a
// currently measured, independently tracked contrast patch, never a ghost
// from frame differencing, a background pan or a prediction alone.
function patch(sample,t,objects){
  const {width:w,height:h,data}=sample;
  if(t.state!=='aim'||!Number.isFinite(t.confidence)||t.confidence<.62||
     ![t.x,t.y,t.w,t.h].every(Number.isFinite)||t.w<4||t.h<4||t.w*t.h>w*h*.1||
     objects.some(o=>Math.abs(o.x-t.x)<=(o.width+t.w)/2+2&&Math.abs(o.y-t.y)<=(o.height+t.h)/2+2))return null;
  const x=Math.floor(t.x),y=Math.floor(t.y),rx=Math.ceil(t.w*.7),ry=Math.ceil(t.h*.7);
  if(x-rx<0||y-ry<0||x+rx>=w||y+ry>=h)return null;
  const center=(x+y*w)*4;
  let different=0;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
    const k=4*(x+i*rx+(y+j*ry)*w);
    if(Math.max(...[0,1,2].map(c=>Math.abs(data[center+c]-data[k+c])))>=38)different++;
  }
  if(different<6)return null;
  return {x,y,width:t.w,height:t.h,color:'unlabeled',shape:'patch',pixels:t.w*t.h};
}

function createSurvey(part,toSeen) {
  const {x,y,w,h,sampleW,sampleH}=part;
  const base=toSeen({x,y}),corner=toSeen({x:x+w,y:y+h});
  const sx=(corner.x-base.x)/sampleW,sy=(corner.y-base.y)/sampleH;
  const firstX=base.x+sx*(.5-sampleW/(2*w)),firstY=base.y+sy*(.5-sampleH/(2*h));
  let prev=[],last=-Infinity,began=0,id=0,n=0;
  function reset(){prev=[];last=-Infinity;began=id=n=0;}
  function observe(sample,raw,field) {
    const {at,width,height,data}=sample;
    const dt=at-last;
    if(width!==sampleW||height!==sampleH||!Number.isFinite(at)||dt<=0||n&&dt>200){
      reset();throw Error('Survey capture discontinuity');
    }
    if(!n)began=at;
    n++;last=at;
    const {objects,crowded}=inspectRGBA(data,width,height);
    const intro='Observed '+n+' frames over '+Math.round(at-began)+' ms. ';
    if(crowded){prev=[];return intro+'Too many components. Select a smaller visible area.';}
    const pan=field.confidence>=.35&&dt>0&&Math.hypot(field.dx,field.dy)>=.8;
    if(!pan)for(const t of raw.targets){
      const o=patch(sample,t,objects);
      if(o&&objects.length<18)objects.push(o);
    }
    prev=link(objects,prev,at,dt,()=>++id);
    if(!prev.length)return intro+'No distinct objects in the last frame.';
    let text=intro+'Picture x,y size velocity/s (? uncertain).';
    if(pan)text+=' Background shift '+pair(field.dx*sx*1000/dt,field.dy*sy*1000/dt)+'/s.';
    const rank=t=>t.fit&&Math.hypot(t.fit.vx,t.fit.vy)>6?3:t.obj.shape.endsWith('bar')?2:t.fit?1:0;
    const order=prev.slice().sort((a,b)=>rank(b)-rank(a)||a.id-b.id);
    for(const [i,t] of order.entries()){
      const o=t.obj;
      const item=' #'+t.id+' '+o.color+' '+o.shape+' '+pair(firstX+o.x*sx,firstY+o.y*sy)+
        ' '+Math.round(o.width*sx)+'x'+Math.round(o.height*sy)+' '+
        (t.fit?pair(t.fit.vx*sx,t.fit.vy*sy)+'/s':'?');
      if(text.length+item.length>370)return text+' Plus '+(order.length-i)+' other objects.';
      text+=item;
    }
    return text;
  }
  // A local verifier can compare independent, fresh geometry after a
  // model answers. Expose a copy of the last measurements only.
  const detections=()=>prev.map(t=>({...t.obj,...(t.fit||{})}));
  return {reset,observe,detections};
}
module.exports={createSurvey};
