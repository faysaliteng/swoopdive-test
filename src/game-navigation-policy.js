'use strict';
// Practice-only motion advisers. The caller validates freshness, viewport,
// scene continuity, motion lock and endpoints. All outputs are tentative.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function key(names,ms,rest=0){
  return {state:'suggest',kind:'keys',keys:Array.isArray(names)?names:[names],ms,rest,tentative:true};
}
function move(x,y,ms=75){
  return {state:'suggest',kind:'move',keys:[],x:clamp(x,1,W-1),y:clamp(y,1,H-1),ms,rest:0,tentative:true};
}
function clamp(x,lo,hi){return Math.max(lo,Math.min(x,hi));}
// Normalize viewport scale before measuring geometry. Discard partial masks.
function pixels({width:w,height:h,data}){
  for(let i=3;i<data.length;i+=4)if(data[i]<200)return null;
  if(w===W&&h===H)return data;
  const out=new Uint8ClampedArray(4*W*H);
  for(let y=0,d=0;y<H;y++){
    const row=w*Math.floor((y+.5)*h/H);
    for(let x=0;x<W;x++,d+=4){
      const i=4*(row+Math.floor((x+.5)*w/W));
      out[d]=data[i];out[d+1]=data[i+1];out[d+2]=data[i+2];out[d+3]=255;
    }
  }
  return out;
}

// Eight-connected color components. Restrict retained evidence to geometric
// descriptors and suppress noisy scenes instead of tracking arbitrary specks.
function segmenter(classify){
  const tags=new Uint8Array(W*H),q=new Uint16Array(W*H);
  return p=>{
    for(let y=0,k=0;y<H;y++)for(let x=0;x<W;x++,k++){
      const i=4*k;
      tags[k]=classify(p[i],p[i+1],p[i+2],x,y);
    }
    const blobs=[];
    for(let k=0;k<tags.length;k++){
      const kind=tags[k];
      if(!kind)continue;
      let n=1,x0=W,y0=H,x1=0,y1=0,sx=0,sy=0;
      q[0]=k;tags[k]=0;
      for(let j=0;j<n;j++){
        const cell=q[j],x=cell%W,y=(cell/W)|0;
        sx+=x;sy+=y;
        if(x<x0)x0=x;if(x>x1)x1=x;
        if(y<y0)y0=y;if(y>y1)y1=y;
        for(let v=Math.max(0,y-1);v<=Math.min(y+1,H-1);v++){
          const end=v*W+Math.min(x+1,W-1);
          for(let a=v*W+Math.max(0,x-1);a<=end;a++)if(tags[a]===kind){
            q[n++]=a;tags[a]=0;
          }
        }
      }
      if(n<3)continue;
      if(blobs.length>=96){tags.fill(0);q.fill(0);return [];}
      blobs.push({kind,x:sx/n+.5,y:sy/n+.5,n,x0,y0,x1,y1,w:x1-x0+1,h:y1-y0+1});
    }
    q.fill(0);
    return blobs;
  };
}


// Use an observed center and the acceleration from the last suggestion
// to filter subpixel jitter. Large residuals start a fresh measurement.
function estimateVelocity(prev,obj,at,accX=0,accY=0){
  const next={x:obj.x,y:obj.y,at,vx:0,vy:0,age:1};
  if(!prev||at<=prev.at||at-prev.at>200)return next;
  const dt=(at-prev.at)/1000;
  const dx=obj.x-prev.x,dy=obj.y-prev.y;
  if(Math.abs(dx-prev.vx*dt)>12||Math.abs(dy-prev.vy*dt)>12)return next;
  const k=prev.age===1 ? .7 : .33;
  next.vx=(1-k)*(prev.vx+accX*dt)+k*(dx/dt+.5*accX*dt);
  next.vy=(1-k)*(prev.vy+accY*dt)+k*(dy/dt+.5*accY*dt);
  next.age=prev.age+1;
  return next;
}
// Speed command that leaves a stopping margin as the target approaches.
function approach(error,brake,ceiling){
  return Math.sign(error)*Math.min(ceiling,Math.sqrt(2*brake*Math.abs(error)),Math.abs(error)*1.6);
}

function moon(){
  const scan=segmenter((r,g,b)=>{
    if(r>155&&g>100&&r-b>80&&g-b>50)return 1;
    if(g>r+44&&g>b+14&&g>88)return 2;
    return r>160&&g>161&&b>165?3:0;
  });
  let prior;
  return (p,at,locked)=>{
    const parts=scan(p);
    const ships=parts.filter(s=>s.kind===3&&s.w>=5&&s.w<=9&&s.h>=4&&s.h<=8&&
      parts.some(b=>b.kind===1&&b.n>=12&&b.w>=6&&Math.abs(b.x-s.x)<3&&b.y>s.y+2&&b.y<s.y+9));
    const pads=parts.filter(s=>s.kind===2&&s.w>=19&&s.w<=38&&s.h<=12&&s.y>90);
    if(ships.length!==1||pads.length!==1){prior=null;return hold('waiting for the spacecraft and landing pad');}
    const pad=pads[0];
    const current=estimateVelocity(prior,ships[0],at,prior?.ax,prior?.ay);
    prior=current;
    current.ax=0;current.ay=16;
    if(!locked||current.age<2)return hold('waiting for motion evidence');
    const dx=pad.x-current.x,drop=pad.y-current.y-10;
    if(drop< -4)return hold('past the landing surface');
    const vxGoal=approach(dx,14,30);
    // Keep height above the surrounding ridges until aligned.
    const linedUp=Math.abs(dx)<9&&Math.abs(current.vx)<8;
    const dy=drop-(linedUp?0:56);
    const vyGoal=clamp(approach(dy,19,21),-14,linedUp&&drop<14?4:21);
    const keys=[];
    if(current.vy>vyGoal+.4){
      keys.push('up');current.ay-=54;
    }
    const error=vxGoal-current.vx;
    if(Math.abs(error)>1.3){
      keys.push(error<0?'left':'right');current.ax=Math.sign(error)*19;
    }
    return keys.length?key(keys,100):hold('following the descent path');
  };
}


// Reconstruct gates from similar marks on opposite sides of a corridor.
// Rank only gates whose trailing edge has not passed the player.
function gates(marks,axis,gap,tolerance){
  const lane=axis==='x'?'y':'x',result=[];
  for(const a of marks)for(const b of marks){
    if(Math.abs(a[axis]-b[axis])<2.8&&Math.abs(b[lane]-a[lane]-gap)<tolerance){
      result.push({[axis]:(a[axis]+b[axis])/2,[lane]:(a[lane]+b[lane])/2});
    }
  }
  return result;
}

function ski(){
  const scan=segmenter((r,g,b)=>{
    if(r>174&&r-g>87&&r-b>99)return 1;
    return b-r>64&&b-g>26&&b>123?2:0;
  });
  let prior;
  return (p,at,locked)=>{
    const parts=scan(p);
    const players=parts.filter(b=>b.kind===2&&b.y>=28&&b.y<45&&b.n>=13&&b.n<=40&&b.w>=5&&b.w<=10&&b.h>=3&&b.h<=6);
    const flags=parts.filter(b=>(b.kind===1||b.kind===2)&&b.n>=45&&b.w>=7&&b.w<=13&&b.h>=5&&b.h<=10);
    const openings=gates(flags,'y',46,5).sort((a,b)=>a.y-b.y);
    if(players.length!==1||!openings.length){prior=null;return hold('waiting for the skier and flags');}
    const player=players[0],gate=openings.find(g=>g.y>=player.y);
    const prev=prior;
    prior={x:player.x,at};
    if(!locked||!prev||!gate)return hold('measuring motion through the gate');
    const vx=(player.x-prev.x)*1000/(at-prev.at);
    const delta=gate.x-player.x-clamp(vx*.09,-9,9);
    const error=Math.abs(delta);
    if(error<3)return hold('centered between flags');
    return key(delta<0?'left':'right',error>14?167:error>7?108:67);
  };
}


// Short-horizon optical tracks for independently moving hazards. A missed
// detection breaks a track rather than continuing on a prediction alone.
function track(previous,points,at){
  const pool=previous.slice();
  return points.map(b=>{
    let pick=-1,error=10;
    for(let i=0;i<pool.length;i++){
      const c=pool[i],dt=(at-c.at)/1000;
      const d=Math.hypot(b.x-c.x-c.vx*dt,b.y-c.y-c.vy*dt);
      if(d<error){pick=i;error=d;}
    }
    const a=pick<0?null:pool.splice(pick,1)[0];
    const out=estimateVelocity(a,b,at);
    out.vx=clamp(out.vx,-85,85);out.vy=clamp(out.vy,-85,85);
    return out;
  });
}

function route(ship,goal,hazards){
  const dx=goal.x-ship.x,dy=goal.y-ship.y,d=Math.hypot(dx,dy);
  const target=Math.atan2(dy,dx);
  let cost=Infinity,best;
  for(let i=-9;i<=9;i++){
    const angle=target+i*Math.PI/9,s=Math.min(i===0?d:Infinity,55);
    const x=clamp(ship.x+s*Math.cos(angle),7,W-7);
    const y=clamp(ship.y+s*Math.sin(angle),7,H-7);
    const length=Math.hypot(x-ship.x,y-ship.y);
    if(length<4)continue;
    let score=Math.hypot(x-goal.x,y-goal.y)+Math.abs(i)*.45;
    for(let j=1;j<=9;j++){
      const t=j*.065,k=Math.min(1,105*t/length);
      const px=ship.x+(x-ship.x)*k,py=ship.y+(y-ship.y)*k;
      for(const b of hazards){
        const clearance=Math.hypot(px-b.x-b.vx*t,py-b.y-b.vy*t);
        if(clearance<20)score+=Math.pow(20-clearance,2)*.75*(1-t);
      }
    }
    if(score<cost){best={x,y};cost=score;}
  }
  return best;
}

function stars(){
  const scan=segmenter((r,g,b)=>{
    if(r>161&&g>121&&b<145&&r-g<92&&g-b>32)return 1;
    if(r>100&&r-g>47&&r-b>29)return 2;
    if(g>129&&g-r>36&&b-r>63)return 3;
    return 0;
  });
  let previous=[],last;
  return (p,at,locked)=>{
    const parts=scan(p);
    const ships=parts.filter(b=>b.kind===3&&b.n>=16&&b.n<=65&&b.w>=4&&b.w<=10&&b.h>=4&&b.h<=10);
    const goals=parts.filter(b=>b.kind===1&&b.n>=29&&b.w>=8&&b.w<=14&&b.h>=8&&b.h<=14);
    const rocks=parts.filter(b=>b.kind===2&&b.n>=16&&b.w>=5&&b.w<=18&&b.h>=4&&b.h<=17);
    previous=track(previous,rocks,at);
    if(ships.length!==1||goals.length!==1||rocks.length>28){
      if(last&&at-last.at>180)last=null;
      return hold('waiting for the ship, star and moving hazards');
    }
    const ship=ships[0],goal=goals[0],prev=last;
    last={...ship,at};
    if(!locked||!prev||at-prev.at>210||Math.hypot(prev.x-ship.x,prev.y-ship.y)>24)return hold('measuring drift past hazards');
    const target=route(ship,goal,previous);
    return target?move(target.x,target.y):hold('waiting for clearance');
  };
}


// Read top faces from the projected four-by-four grid. The two yellow
// horizontal rims and the vertical blue well must corroborate the crop.
function pieceAt(p,active=false){
  let upper=0,lower=0,well=0,settled=0,stamp=0;
  for(let y=10;y<=122;y++)for(let x=112;x<188;x++){
    const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
    if(r>176&&g>142&&g-b>56){if(y<=13)upper++;if(y>=58&&y<=63)lower++;}
    if(y>=65&&x>=126&&x<174&&b-r>45&&b>89)well++;
    if(y>=72&&x>=128&&x<172)stamp=Math.imul(stamp,31)^(r<<16|g<<8|b);
  }
  if(upper<28||lower<28||upper+lower<120||well<410)return null;
  const colors=[];
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){
    const k=4*((18+11*y)*W+127+15*x),r=p[k],g=p[k+1],b=p[k+2];
    const brightness=r+g+b;
    if(brightness<549||Math.min(r,g,b)<105)continue;
    let group=colors.find(c=>Math.abs(c.r-r)+Math.abs(c.g-g)+Math.abs(c.b-b)<18);
    if(!group)colors.push(group={r,g,b,brightness,cells:[]});
    group.cells.push([x,y]);
  }
  // The orthogonal inset disambiguates a raised corner from an
  // overlapping top face. It also exposes a reset at the lower floor.
  let cap=-1;
  for(let y=92;y<151;y++)for(let x=24;x<48;x++){
    const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
    stamp=Math.imul(stamp,31)^(r<<16|g<<8|b);
    if(y===93&&x%6===2&&r+g+b>391&&b>104)cap=(x-26)/6;
    if(y>=145&&r<22&&g>=62&&g<116&&b>164)settled++;
  }
  if(active)return {stamp,settled};
  const top=colors.filter(c=>c.cells.length>=(cap<0?2:1)&&c.cells.length<=4)
    .sort((a,b)=>b.brightness-a.brightness)[0];
  if(!top)return null;
  let cells=top.cells;
  if(cap>=0){
    const arm=cells.find(c=>Math.abs(c[0]-cap)===1);
    if(!arm)return null;
    const y=arm[1];
    const other=cells.some(c=>c[0]===cap&&c[1]===y+1)?y+1:y-1;
    if(other<0||other>3)return null;
    cells=[[cap,y,2],arm,[cap,other]];
  }
  return {cells,settled,stamp,color:[top.r,top.g,top.b]};
}
function shifted(shape,x,y){return shape.map(([u,v,h])=>[u+x,v+y,h]);}
function shapeInfo(cells){
  const xs=cells.map(c=>c[0]),ys=cells.map(c=>c[1]),x=Math.min(...xs),y=Math.min(...ys);
  const local=shifted(cells,-x,-y);
  return {width:Math.max(...xs)+1-x,height:Math.max(...ys)+1-y,
    code:local.reduce((m,[u,v])=>m|(1<<(v*4+u)),0)};
}

// Preserve openings that can still be tiled by small connected pieces.
function tilings(){
  const masks=Array.from({length:16},()=>new Set());
  // Masks encode the domino, straight and bent triomino, square, T and L.
  for(const form of [3,7,19,51,39,71]){
    let cells=[];
    for(let i=0;i<16;i++)if(form&(1<<i))cells.push([i%4,Math.floor(i/4)]);
    for(let t=0;t<4;t++){
      const s=shapeInfo(cells);
      for(let y=0;y<=4-s.height;y++)for(let x=0;x<=4-s.width;x++){
        const mask=s.code<<(x+4*y);
        for(let i=0;i<16;i++)if(mask&(1<<i))masks[i].add(mask);
      }
      cells=cells.map(([x,y])=>[y,-x]);
    }
  }
  const cache=new Int16Array(65536).fill(-1);
  cache[0]=1;
  return function ways(empty){
    if(cache[empty]>=0)return cache[empty];
    const i=31-Math.clz32(empty&-empty);
    let count=0;
    for(const mask of masks[i])if((mask&empty)===mask){
      count+=ways(empty^mask);if(count>=16)break;
    }
    cache[empty]=Math.min(16,count);
    return cache[empty];
  };
}

function rateLayers(layers,ways){
  let cost=0,holes=0,rough=0;
  const heights=new Uint8Array(16);
  for(let i=0;i<16;i++){
    let filled=0;
    for(let j=0;j<layers.length;j++)if(layers[j]&(1<<i)){heights[i]=j+1;filled++;}
    holes+=heights[i]-filled;
    if(i%4)rough+=Math.abs(heights[i]-heights[i-1]);
    if(i>=4)rough+=Math.abs(heights[i]-heights[i-4]);
    cost+=heights[i]**2;
  }
  for(const layer of layers){
    for(let i=0;i<16;i++)if(!(layer&(1<<i))){
      const next=((i%4?1<<(i-1):0)|(i%4<3?1<<(i+1):0)|
        (i>=4?1<<(i-4):0)|(i<12?1<<(i+4):0));
      if((layer&next)===next)cost+=6;
    }
  }
  const ground=layers[0]||0,options=ways(ground^65535);
  let open=0,buried=0;
  for(let i=0;i<16;i++)if(!(ground&(1<<i))){open++;if(heights[i])buried++;}
  return cost+3000*buried+90*holes+.82*rough+4*layers.length+open*9+(options?-.7*options:50);
}

// Shortest rotation paths about the observed piece center. Restrict
// rotations to a clear central volume, then translate toward the open cells.
function spin(v,key){
  return v.map(([x,y,z])=>key==='s'?[y,-x,z]:key==='a'?[x,-z,y]:[z,y,-x]);
}
function poses(cells){
  const start=[];
  for(const [x,y,h=1] of cells)for(let z=0;z<h;z++)start.push([x-1,y-1,z]);
  const agenda=[{v:start,turns:[]}],known=new Set(),result=[];
  for(let i=0;i<agenda.length;i++){
    const pose=agenda[i],{v,turns}=pose;
    const min=v[0].map((_,k)=>Math.min(...v.map(q=>q[k])));
    const max=v[0].map((_,k)=>Math.max(...v.map(q=>q[k])));
    const voxels=v.map(q=>q.map((a,k)=>a-min[k]));
    const id=voxels.map(([x,y,z])=>16*z+4*y+x).sort((a,b)=>a-b).join('.');
    if(known.has(id))continue;
    known.add(id);
    result.push({...pose,min,max,voxels});
    if(turns.length>=4||min.some(a=>a< -1)||max.some(a=>a>1))continue;
    for(const key of ['s','a','d'])agenda.push({v:spin(v,key),turns:turns.concat(key)});
  }
  return result;
}
function planDrop(layers,cells,ways){
  const height=new Uint8Array(16);
  for(let k=0;k<layers.length;k++)for(let i=0;i<16;i++)if(layers[k]&(1<<i))height[i]=k+1;
  let best;
  const orientations=poses(cells);
  for(const pose of orientations){
    const {min,max,voxels,turns}=pose;
    for(let y=0;y<4-max[1]+min[1];y++)for(let x=0;x<4-max[0]+min[0];x++){
      const origin=x+4*y;
      let h=0;
      for(const [u,v,z] of voxels)h=Math.max(h,height[origin+u+4*v]-z);
      const stack=layers.slice();
      for(const [u,v,z] of voxels)stack[h+z]=(stack[h+z]||0)|(1<<(origin+u+4*v));
      const after=stack.filter(v=>v!==65535);
      const dx=x-min[0]-1,dy=y-min[1]-1;
      const steps=turns.length+Math.abs(dx)+Math.abs(dy);
      const cost=rateLayers(after,ways)-100000*(stack.length-after.length)+.7*steps;
      if(!best||cost<best.cost)best={after,cost,dx,dy,turns};
    }
  }
  const route=best.turns.slice();
  for(let i=0;i<Math.abs(best.dx);i++)route.push(best.dx<0?'left':'right');
  for(let i=0;i<Math.abs(best.dy);i++)route.push(best.dy<0?'up':'down');
  route.push('space');
  return {route,v:orientations[0].v,x:1,y:1,after:best.after};
}
function matchingPose(p,plan){
  const [r,g,b]=plan.color;
  const near=(x,y,side)=>{
    let best=Infinity;
    for(let dy=-1;dy<=1;dy++){
      const i=4*((y+dy)*W+x);
      const d=Math.abs(p[i]-r+(side?31:0))+Math.abs(p[i+1]-g+(side?28:0))+Math.abs(p[i+2]-b+(side?25:0));
      best=Math.min(best,d);
    }
    return best<43;
  };
  for(let fall=0;fall<=2;fall++){
    let top=0,side=0,front=0;
    for(const [u,v,z] of plan.v){
      const x=plan.x+u;
      const y=18+(plan.y+v-z+fall)*11;
      if(near(127+x*15,y,false))top++;
      else if(near(127+x*15,y,true))front++;
      if(near(26+x*6,100+(fall-z)*6,true))side++;
    }
    if(top>=1&&side>=1&&top+side+front>=plan.v.length+1)return true;
  }
  return false;
}
function well(){
  const ways=tilings();
  let prior,layers=[],plan,drop=false,uncertain=0;
  return (p,at,locked)=>{
    const seen=pieceAt(p,!!plan&&!drop);
    if(!seen)return hold('waiting for the well and visible top faces');
    if(!prior){prior=seen;return hold('confirming the shape');}
    if(drop){
      const changed=prior.color?.some((c,i)=>Math.abs(c-seen.color[i])>19);
      if(!changed&&prior.stamp===seen.stamp)return hold('waiting for the settled block');
      layers=plan.after;plan=null;drop=false;
    }
    if(layers.length>=6&&seen.settled<2){layers=[];plan=null;prior=null;return hold('confirming the lower floor');}
    prior=seen;
    if(!locked)return hold('waiting for a clear view of the well');
    if(!plan){
      plan=planDrop(layers,seen.cells,ways);
      plan.color=seen.color;
    }
    if(!matchingPose(p,plan)){
      if(++uncertain>5){plan=null;prior=null;uncertain=0;}
      return hold('checking the new orientation');
    }
    uncertain=0;
    const direction=plan.route.shift();
    if(direction==='space'){drop=true;prior.color=plan.color;}
    else if(direction==='left')plan.x--;
    else if(direction==='right')plan.x++;
    else if(direction==='up')plan.y--;
    else if(direction==='down')plan.y++;
    else plan.v=spin(plan.v,direction);
    return key(direction,50,50);
  };
}


function factoryFor(name){
  let create;
  if(name==="Moon Landing")create=moon;
  if(name==="Slalom")create=ski;
  if(name==="Star Dodge")create=stars;
  if(name==="Block Well")create=well;
  if(!create)return null;
  return ()=>{
    let advise=create(),sent;
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();sent=undefined;return hold('masked practice view');}
      const a=advise(p,frame.at,locked);
      if(a.state!=='suggest'&&sent===undefined)return a;
      // Use a transient change detector, never retain a captured image.
      let stamp=0;
      for(let i=0;i<p.length;i+=4)stamp=Math.imul(stamp,31)^(p[i]<<16|p[i+1]<<8|p[i+2]);
      if(stamp===sent){
        if(a.state==='suggest')advise=create();
        return hold('waiting for visual feedback');
      }
      sent=a.state==='suggest'?stamp:undefined;
      return a;
    };
  };
}
module.exports={factoryFor};
