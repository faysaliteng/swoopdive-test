'use strict';
// A single view supplies every target. No game state, model, input API or
// screen handle. A prediction can associate a fresh object, never replace it.
(function(root){
const {assign}=typeof module==='object'?require('./assignment'):root.SwoopAssignment;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const held=reason=>({state:'hold',reason});
const idle=()=>({state:'ready',kind:'idle'});
const limit=12;

// Scratch storage belongs to the calling recognizer. Refuse clipped blobs,
// long stripes, dense overlays and component overflow. A few isolated
// single-pixel antialiasing fragments are not separate targets.
function components(mask,queue,w,h,total){
  if(total<6||total>w*h*.17)return null;
  let specks=0;
  const boxes=[];
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    let n=1,x0=w,x1=0,y0=h,y1=0,sx=0,sy=0;
    mask[i]=0;queue[0]=i;
    for(let k=0;k<n;k++){
      const c=queue[k],x=c%w,y=(c/w)|0;
      x0=Math.min(x,x0);x1=Math.max(x,x1);sx+=x;
      y0=Math.min(y,y0);y1=Math.max(y,y1);sy+=y;
      for(let v=Math.max(0,y-1);v<=Math.min(h-1,y+1);v++)
        for(let u=Math.max(0,x-1);u<=Math.min(w-1,x+1);u++){
          const j=v*w+u;
          if(mask[j]){queue[n++]=j;mask[j]=0;}
        }
    }
    if(n<=2&&++specks<=4)continue;
    const a=x1-x0+1,b=y1-y0+1;
    if(n<6||a<2||b<2||n>w*h*.045||n<.45*a*b||Math.max(a/b,b/a)>4||
       x0===0||y0===0||x1===w-1||y1===h-1||boxes.length>=limit)return null;
    boxes.push({x:sx/n,y:sy/n,w:a,h:b,n});
  }
  return boxes.length?boxes:null;
}

function associations(boxes,previous,dt){
  if(!previous.length)return boxes.map(()=>null);
  const penalty=10000;
  const costs=boxes.map((b,i)=>{
    const row=previous.map(a=>{
      const ratio=Math.max(b.n/a.n,a.n/b.n);
      if(ratio>1.47||Math.abs(b.w-a.w)>2+a.w*.18||Math.abs(b.h-a.h)>2+a.h*.18)return penalty;
      const x=a.x+a.vx*dt,y=a.y+a.vy*dt;
      const change=Math.hypot(b.x-x,b.y-y);
      const gate=3+Math.min(55,dt*(a.count>=2 ? .9 : 1.55));
      if(change>gate||Math.hypot(b.x-a.x,b.y-a.y)>5+1.65*dt)return penalty;
      return change/gate+.55*(ratio-1);
    });
    return row.concat(boxes.map((_,j)=>i===j?1.12:penalty));
  });
  const selected=assign(costs);
  return selected.map((index,i)=>{
    if(index>=previous.length)return null;
    const score=costs[i][index];
    // Do not exchange identities at a crossing. Resume only after fresh
    // unambiguous evidence in both the incoming row and assigned column.
    if(costs.some((r,j)=>i!==j&&r[index]<score+.095)||
       costs[i].some((v,j)=>j<previous.length&&j!==index&&v<score+.095))return null;
    return previous[index];
  });
}
// Fit each axis separately over the longest straight section ending
// at the current pixel. A lateral bounce should not destroy the fit
// for the closing speed. Prefer the short estimate after a bend.
function slope(axis,b,history,short){
  let n=1,t=0,x=0,t2=0,tx=0,x2=0,age=0,best=short;
  for(const sample of history){
    age+=sample.dt;
    if(age>172)break;
    const dist=b[axis]-sample[axis];
    n++;t+=age;x+=dist;t2+=age*age;tx+=age*dist;x2+=dist*dist;
    const d=n*t2-t*t;
    if(n<4||age<50||d<=0)continue;
    const speed=(n*tx-t*x)/d,offset=(x-t*speed)/n;
    if(Math.abs(offset)>1.05||x2-speed*tx-offset*x>.48*n)break;
    if(Math.abs(short-speed)*Math.min(50,age) > 2.45)break;
    best=speed;
  }
  return best;
}
function observeObject(b,prev,dt){
  const next={...b,vx:0,vy:0,count:1,history:[]};
  if(!prev)return next;
  const dx=(b.x-prev.x)/dt,dy=(b.y-prev.y)/dt;
  const reversed=prev.count>=2&&dx*prev.vx+dy*prev.vy<-.18*Math.hypot(dx,dy)*Math.hypot(prev.vx,prev.vy);
  if(reversed)return next;
  next.count=prev.count+1;
  next.history=[{x:prev.x,y:prev.y,dt},...prev.history.slice(0,11)];
  let elapsed=0,first;
  for(const item of next.history){
    first=item;elapsed+=item.dt;
    if(elapsed>=55)break;
  }
  const estimate=(dist,instant,was)=>{
    const fit=dist/elapsed;
    return instant*was<0&&Math.abs(instant-was)>.075 ? instant : .84*fit+.16*instant;
  };
  next.vx=slope('x',b,next.history,estimate(b.x-first.x,dx,prev.vx));
  next.vy=slope('y',b,next.history,estimate(b.y-first.y,dy,prev.vy));
  next.turn=prev.count>1&&Math.hypot(next.vx-prev.vx,next.vy-prev.vy)>.14;
  return next;
}
function createIncoming(mode,width,height){
  const horizontal=mode.endsWith('-x'),dodge=mode.startsWith('dodge');
  const u=horizontal?'x':'y',v=horizontal?'y':'x',across=horizontal?'w':'h',depth=horizontal?'h':'w';
  const span=horizontal?width:height,far=horizontal?height:width;
  let previous=[],player=null,then=-Infinity,forecast=null,speed=0;
  // A direction change can still be in transit at the next observation.
  // Estimate the distance those changes cover, correcting from each new
  // measured player position. These samples authorize no future input.
  let pending=[];
  function reset(){
    pending=[];previous=[];player=null;then=-Infinity;forecast=null;speed=0;
  }
  function observe(boxes,p,at,locked,lead){
    forecast=null;
    const stop=reason=>{pending=[];return held(reason);};
    const dt=at-then;
    if(!locked||!p||!boxes?.length||!Number.isFinite(at)||dt<=0||!Number.isFinite(lead)||lead<0||lead>220){
      reset();return held('No clear player or incoming objects');
    }
    if(dt>120)reset();
    const before=player;
    if(before&&(Math.max(before.n/p.n,p.n/before.n)>1.65||
       Math.hypot(p.x-before.x,p.y-before.y)>5+dt*1.35)){
      reset();return held('Player changed');
    }
    const match=associations(boxes,previous,dt);
    const tracks=boxes.map((box,i)=>observeObject(box,match[i],dt));
    previous=tracks;player=p;then=at;
    if(!before||dt<2)return stop('Measuring incoming motion');
    const vp=(p[u]-before[u])/dt,drift=(p[v]-before[v])/dt;
    if(Math.abs(vp)>.045&&Math.abs(vp)<1.2)speed=speed ? .72*speed+.28*Math.abs(vp) : Math.abs(vp);
    const rate=speed||clamp(span/820,.18,.42);
    const pad=p[across]/2;
    const project=(tgt,t)=>{
      const advance=clamp(t,0,500),radius=tgt[across]/2;
      return clamp(tgt[u]+tgt['v'+u]*advance,radius,span-radius);
    };
    const arrival=[];
    for(const obj of tracks){
      const offset=p[v]-obj[v],closing=obj['v'+v]-drift;
      if(obj.count<3){
        if(Math.abs(offset)<Math.max(.22*far,22))return stop('New object close to player');
        continue;
      }
      if(Math.abs(closing)<.015||offset*closing<=0)continue;
      const contact=offset/closing;
      if(contact>4000)continue;
      const edge=Math.max(0,contact-(p[depth]+obj[depth])*.5/Math.abs(closing));
      // Limit the horizon after deflections. Prediction errors grow quickly
      // while a target is far away. Every new sample revises this forecast.
      const middle=.5*(contact+edge);
      const ahead=Math.min(dodge?contact:middle,obj.turn?Math.min(lead,42):dodge?330:185);
      arrival.push({obj,contact,edge,goal:project(obj,ahead),first:project(obj,Math.min(edge,ahead))});
    }
    if(!arrival.length)return stop('No approaching motion confirmed');
    arrival.sort((a,b)=>a.contact-b.contact);
    const chosen=arrival[0],o=chosen.obj;
    const issue=direction=>{
      if(!dodge&&lead>dt*.5){
        pending.push({at:at+lead,dir:direction});
        if(pending.length>24)pending.shift();
      }
      if(!direction)return idle();
      forecast={state:'aim',slot:0,x:o.x,y:o.y,w:o.w,h:o.h,vx:o.vx*1000,vy:o.vy*1000,
        px:horizontal?chosen.goal:p.x,py:horizontal?p.y:chosen.goal,
        incoming:arrival.length,arrivalMs:Math.round(chosen.contact)};
      return {state:'ready',kind:'direction',key:horizontal?(direction>0?'right':'left'):(direction>0?'down':'up')};
    };
    const delay=Math.min(lead,chosen.contact);
    let start=clamp(p[u]+vp*delay,pad,span-pad);
    if(!dodge){
      pending=pending.filter(a=>a.at>at&&a.at<=at+lead);
      let cursor=at,change=vp,projected=p[u];
      for(const s of pending){
        projected+=change*(s.at-cursor);
        cursor=s.at;change=s.dir*rate;
      }
      if(pending.length){
        projected+=change*(at+lead-cursor);
        start=clamp(projected,pad,span-pad);
      }
    }
    if(!dodge){
      if(arrival.some(a=>a!==chosen&&a.contact-chosen.contact<18&&Math.abs(a.goal-chosen.goal)>p[across]))
        return stop('Conflicting arrival times');
      // Intercept on the side of the paddle facing the following object
      // when the next traverse would otherwise be tight. Never steer out
      // of the current contact area to anticipate a future one.
      const following=arrival[1];
      if(following&&!o.turn){
        const distance=following.goal-chosen.goal;
        const slack=rate*Math.max(0,following.edge-chosen.contact-delay);
        const reserve=clamp(Math.abs(distance)-.82*slack,0,pad*.53);
        const bias=reserve*Math.sign(distance);
        chosen.goal=clamp(chosen.goal+bias,pad,span-pad);
      }
      const delta=chosen.goal-start;
      if(Math.abs(delta)<Math.max(.18*p[across],1.7))return issue(0);
      return issue(Math.sign(delta));
    }
    const danger=arrival.filter(a=>a.edge<=lead+460);
    if(!danger.length)return idle();
    function cost(dest){
      let risk=0;
      for(const a of danger){
        const clearance=pad+a.obj[across]*.5+3;
        const x1=start+clamp(dest-start,-rate*Math.max(0,a.edge-lead),rate*Math.max(0,a.edge-lead));
        const x2=start+clamp(dest-start,-rate*Math.max(0,a.contact-lead),rate*Math.max(0,a.contact-lead));
        const l=x1-a.first,r=x2-a.goal;
        const gap=l*r<=0?0:Math.min(Math.abs(l),Math.abs(r));
        risk+=Math.max(0,clearance+2-gap)**2/(1+a.edge*.004);
      }
      return risk+Math.abs(dest-start)*.04;
    }
    let best=start,loss=cost(start);
    if(loss===0)return idle();
    const reach=rate*(460+lead),end=Math.min(span-pad-1,start+reach);
    for(let d=Math.max(pad+1,start-reach);d<=end;d+=2){
      const value=cost(d);
      if(value<loss){loss=value;best=d;}
    }
    return issue(Math.abs(best-start)<1?0:Math.sign(best-start));
  }
  return {observe,reset,forecast:()=>forecast&&{...forecast}};
}
if(typeof module==='object')module.exports={components,createIncoming};
else root.SwoopIncoming=Object.freeze({components,createIncoming});
})(globalThis);
