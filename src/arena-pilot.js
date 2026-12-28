'use strict';
// Relay. A local physics board and a separate controller that consumes only
// the rendered pixels, numeric motion packet and the state of its own ring.
(function(root){
  const W=320,H=180,R=6,SPEED=290,ACCEL=2450;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const bounce=(x,d,r)=>{
    const span=d-2*r;
    return r+span-Math.abs(((x-r)%(2*span)+2*span)%(2*span)-span);
  };
  function move(p,ux,uy,dt){
    const dx=ux-p.vx,dy=uy-p.vy;
    const u=Math.min(1,dt*ACCEL/Math.max(.001,Math.hypot(dx,dy)));
    p.vx+=dx*u; p.vy+=dy*u;
    p.x+=dt*p.vx;p.y+=dt*p.vy;
    if(p.x<R||p.x>W-R){p.x=clamp(p.x,R,W-R);p.vx=0;}
    if(p.y<R||p.y>H-R){p.y=clamp(p.y,R,H-R);p.vy=0;}
  }
  // Classify only uniform colors in the visible core of each box. The color
  // is the game's public cue. A mixed or occluded core supplies no role.
  function read(packet,data){
    if(!packet||packet.reset||packet.width!==W||packet.height!==H||
       !Array.isArray(packet.tracks)||!data||data.length!==4*W*H)return [];
    const tracks=[];
    for(const t of packet.tracks.slice(0,16)){
      if(!t || !Number.isSafeInteger(t.id) || ![t.x,t.y,t.vx,t.vy,t.w,t.h,t.confidence].every(Number.isFinite) ||
         t.confidence<.55 || t.ambiguous || t.identityUncertain || t.w<8 || t.h<8 || t.w>25 || t.h>25 ||
         t.x<3 || t.x>=W-3 || t.y<3 || t.y>=H-3)continue;
      const at=4*(Math.floor(t.y)*W+Math.floor(t.x));
      const r=data[at],g=data[at+1],b=data[at+2];
      if([0,8,-8,W*8,-W*8].some(j=>data[at+j+3]!==255 ||
        data[at+j]!==r||data[at+j+1]!==g||data[at+j+2]!==b))continue;
      const target=r<100&&g>180&&b>100;
      if(target && (t.usable!==true || ![t.px,t.py,t.radius].every(Number.isFinite) ||
         t.radius<0 || t.radius>Math.min(t.w,t.h) || t.confidence<.60))continue;
      if(!target && !(r>200&&g<165))continue;
      // Only an eligible forecast can direct pursuit. Even an unforecastable
      // visible obstacle can rule out an unsafe route.
      tracks.push({id:t.id,target,x:t.x,y:t.y,vx:t.vx,vy:t.vy,
        px:t.px,py:t.py,r:Math.max(t.w,t.h)/2,horizon:packet.horizonMs});
    }
    return tracks;
  }
  function project(t,ahead) {
    const use=t.target && Number.isFinite(t.horizon) && Math.abs(ahead-t.horizon)<45;
    return {x:use?t.px:bounce(t.x+t.vx*ahead*.001,W,t.r),
            y:use?t.py:bounce(t.y+t.vy*ahead*.001,H,t.r)};
  }
  const rays=Array.from({length:16},(_,i)=>[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]);
  // Score a finite set of velocity commands over six short simulated steps.
  // Every candidate obeys the same acceleration and boundary limits as the ring.
  function steer(cursor,goal,hazards,age){
    const samples=[];
    for(let j=1;j<=6;j++){
      const ahead=age+j*30;
      samples.push({goal:project(goal,ahead),hazards:hazards.map(h=>project(h,ahead))});
    }
    let best=Infinity,command=[0,0];
    for(const [dx,dy] of [[0,0],...rays]){
      const p={...cursor};
      let loss=0,tagged=false;
      for(const point of samples){
        move(p,dx*SPEED,dy*SPEED,.03);
        const distance=Math.hypot(p.x-point.goal.x,p.y-point.goal.y);
        if(!tagged) loss+=distance;
        if(distance<=13)tagged=true;
        for(const h of point.hazards){
          const margin=Math.hypot(p.x-h.x,p.y-h.y);
          if(margin<35)loss+=(35-margin)**2*1.3;
        }
      }
      if(loss<best){best=loss;command=[dx*SPEED,dy*SPEED];}
    }
    return command;
  }
  function createPilot(){
    let queue,now,cursor,lock,cooldown,delay;
    function reset(){
      queue=[];now=null;cursor={x:W/2,y:H/2,vx:0,vy:0};
      lock=null;cooldown=new Map();delay=null;
    }
    reset();
    function step({at,packet,data,delayMs=70}){
      if(!Number.isFinite(at)||!Number.isFinite(delayMs))throw TypeError('Invalid clock');
      delayMs=clamp(delayMs,0,220);
      const stale=now!==null && (at<=now||at-now>120);
      const dt=now===null||stale?0:Math.min(.05,(at-now)*.001);
      now=at;
      if(stale||delayMs!==delay||!packet||packet.reset){
        queue=[];lock=null;cooldown.clear();delay=delayMs;
      }
      const observable=stale?[]:read(packet,data);
      queue.push({at,tracks:observable});
      while(queue.length>40)queue.shift();
      let due=null;
      while(queue.length && queue[0].at+delayMs<=at+.00001)due=queue.shift();
      let goal=null,ux=0,uy=0;
      for(const [id,end] of cooldown)if(end<=at)cooldown.delete(id);
      if(due && at-due.at-delayMs<=80){
        const age=at-due.at, hazards=due.tracks.filter(t=>!t.target);
        let best=Infinity;
        for(const t of due.tracks){
          // Current evidence may veto a stale ID, never supply a new aim point.
          if(!t.target||cooldown.has(t.id)||!observable.some(u=>u.id===t.id&&u.target))continue;
          const p=project(t,age);
          const cost=Math.hypot(cursor.x-p.x,cursor.y-p.y);
          if(cost<13){cooldown.set(t.id,650+at);continue;}
          const weight=cost-(lock===t.id?30:0);
          if(weight<best){best=weight;goal=t;}
        }
        if(goal)[ux,uy]=steer(cursor,goal,hazards,age);
      }
      lock=goal?goal.id:null;
      move(cursor,ux,uy,dt);
      return {cursor:{...cursor},waiting:goal===null,goal:lock};
    }
    return {step,reset};
  }
  function createArena({seed=123}={}){
    const pilot=createPilot(),pixels=new Uint8ClampedArray(4*W*H);
    const bg=new Uint8ClampedArray(4*W*H);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const idx=4*(y*W+x),k=(x%20===0||y%20===0)?6:0;
      bg[idx]=7+k;bg[idx+1]=26+k;bg[idx+2]=41+k;bg[idx+3]=255;
    }
    let items,stamp,scored,frames,catches,crashes;
    function reset(){
      pilot.reset();stamp=null;scored=null;frames=0;catches=0;crashes=0;
      let state=seed>>>0;
      const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
      items=[
        [40,45,8,46,206,255],[275,136,8,69,253,121],
        [108,135,10,248,68,72],[230,43,10,249,146,58],[161,24,10,224,56,184]
      ].map(([x,y,r,red,green,blue],i)=>{
        const theta=random()*2*Math.PI,speed=145+random()*105;
        return {x,y,r,red,green,blue,target:i<2,vx:speed*Math.cos(theta),vy:speed*Math.sin(theta),
          ready:-Infinity,inside:false};
      });
    }
    reset();
    function render(at){
      if(!Number.isFinite(at))throw TypeError('Invalid clock');
      const dt=stamp===null?0:clamp((at-stamp)*.001,0,.05);
      stamp=at;
      pixels.set(bg);
      for(const a of items){
        const {r}=a;
        a.x+=a.vx*dt;a.y+=a.vy*dt;
        if(a.x<r||a.x>W-r){a.vx=-a.vx;a.x=bounce(a.x,W,r);}
        if(a.y<r||a.y>H-r){a.vy=-a.vy;a.y=bounce(a.y,H,r);}
        const x0=Math.round(a.x)-r,y0=Math.round(a.y)-r;
        for(let j=0;j<2*r;j++)for(let i=0;i<2*r;i++){
          if(a.target && (i+.5-r)**2+(j+.5-r)**2>r*r)continue;
          const n=4*((y0+j)*W+x0+i);
          pixels[n]=a.red;pixels[n+1]=a.green;pixels[n+2]=a.blue;pixels[n+3]=255;
        }
      }
      return pixels;
    }
    function step(input){
      if(stamp===null||input.at!==stamp||scored===stamp)throw Error('Render once before each step');
      scored=stamp;
      const result=pilot.step(input);
      const {x,y}=result.cursor;
      for(const a of items){
        const dx=Math.abs(a.x-x),dy=Math.abs(a.y-y);
        const inside=a.target?Math.hypot(dx,dy)<=R+a.r:
          Math.hypot(Math.max(0,dx-a.r),Math.max(0,dy-a.r))<=R;
        if(inside&&!a.inside&&stamp>=a.ready){
          if(a.target)catches++;else crashes++;
          a.ready=stamp+650;
        }
        a.inside=inside;
      }
      return {...result,catches,crashes,score:catches*10-crashes*5,frames:++frames};
    }
    return {render,step,reset};
  }
  const api={createArena,createPilot};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.GlintArena=Object.freeze(api);
})(globalThis);
