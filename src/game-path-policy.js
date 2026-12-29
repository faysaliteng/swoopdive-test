'use strict';
// Practice-only motion advisers. The caller validates freshness, viewport,
// scene continuity, motion lock and gesture bounds. All outputs are tentative.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function key(names,ms,rest=0){
  return {state:'suggest',kind:'keys',keys:Array.isArray(names)?names:[names],ms,rest,tentative:true};
}
function move(x,y,ms=75,rest=0){
  return {state:'suggest',kind:'move',keys:[],x,y,ms,rest,tentative:true};
}
function clamp(x,lo,hi){return Math.max(lo,Math.min(x,hi));}

// Normalize viewport scale before measuring geometry. Discard partial masks.
function pixels({width:w,height:h,data}){
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)return null;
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


// Infer the vertical barriers and their real openings. Bright grain runs
// across the board, so inspect the darkest long column of each band.
function gatesFromWood(p){
  const density=new Uint16Array(W);
  const wood=(x,y)=>{
    const i=4*(W*y+x);
    return p[i]<98&&p[i]>33&&p[i+1]<72&&p[i+2]<60&&p[i]-p[i+1]>11;
  };
  for(let x=14;x<286;x++){
    let count=0;
    for(let y=10;y<150;y++)if(wood(x,y))count++;
    density[x]=count;
  }
  const gates=[];
  for(let x=14;x<286;x++){
    if(density[x]<52)continue;
    const start=x;
    let peak=x;
    while(x+1<286&&density[x+1]>=52){x++;if(density[x]>density[peak])peak=x;}
    if(x-start>7||density[peak]<79)continue;
    let gap=0,top=10,bottom=150,last=9;
    for(let y=10;y<=150;y++){
      if(y<150&&!wood(peak,y))continue;
      if(y-last-1>gap){gap=y-last-1;top=last+1;bottom=y;}
      last=y;
    }
    if(gap>=26&&gap<=43)gates.push({x:(x+start+1)/2,top,bottom});
  }
  return gates;
}
function readMarble(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(y<10)return x>133&&x<167&&g>90&&g-r>30&&g-b>8?4:0;
    if(x<10||x>289||y>149)return 0;
    if(b>118&&b>=r+6&&g>122)return 1;
    if(r<42&&g<33&&b<26)return 2;
    if(g>92&&g-r>50&&g-b>20)return 3;
    return 0;
  });
  return p=>{
    const parts=scan(p);
    const targets=parts.filter(b=>b.kind===3&&b.n>=95&&b.n<=195&&b.w>=12&&b.w<=17&&b.h>=12&&b.h<=17);
    const tilt=parts.find(b=>b.kind===4&&b.n>=6&&b.n<=27);
    if(targets.length!==1||!tilt)return null;
    const goal=targets[0];
    const balls=parts.filter(b=>b.kind===1&&b.n>=19&&b.n<=45&&b.w>=5&&b.w<=9&&b.h>=4&&b.h<=9&&
      Math.hypot(b.x-goal.x,b.y-goal.y)>5);
    const holes=parts.filter(b=>b.kind===2&&b.n>=42&&b.n<=101&&b.w>=8&&b.w<=13&&b.h>=8&&b.h<=13);
    const gates=gatesFromWood(p);
    if(balls.length!==1||holes.length<5||holes.length>20||gates.length!==4)return null;
    return {goal,ball:balls[0],holes,gates,tx:clamp((tilt.x-150)/7,-1,1),ty:clamp((tilt.y-5.15)/2,-1,1)};
  };
}
function clearance(x,y,board){
  let d=Math.min(x-10,290-x,y-10,150-y)-3.5;
  for(const g of board.gates){
    const u=Math.max(0,Math.abs(x-g.x)-2.4);
    if(u>d+4)continue;
    const v=Math.max(0,Math.min(y-g.top,g.bottom-y));
    d=Math.min(d,Math.sqrt(u*u+v*v)-3.8);
  }
  for(const h of board.holes){
    const u=x-h.x,v=y-h.y;
    if(Math.abs(u)<d+8)d=Math.min(d,Math.sqrt(u*u+v*v)-8);
  }
  return d;
}
// A static cost field over the visible board gives the ball a safe route
// around dead ends. Extend from the goal and prefer room to brake.
function marbleRoute(board){
  const cols=91,rows=45,size=cols*rows;
  const point=k=>({x:15+3*(k%cols),y:14+3*Math.floor(k/cols)});
  const index=(x,y)=>clamp(Math.round((x-15)/3),0,cols-1)+cols*clamp(Math.round((y-14)/3),0,rows-1);
  const cost=new Float64Array(size).fill(Infinity),weight=new Float32Array(size);
  const via=new Int16Array(size).fill(-1),heap=[];
  for(let k=0;k<size;k++){
    const q=point(k),c=clearance(q.x,q.y,board);
    if(c>=1.2)weight[k]=1+4/(c+.5);
  }
  const target=index(board.goal.x,board.goal.y);
  if(!weight[target])return null;
  function relax(k,d,parent){
    if(d>=cost[k])return;
    cost[k]=d;via[k]=parent;
    let i=heap.length;
    while(i&&heap[(i-1)>>1].d>d){
      heap[i]=heap[(i-1)>>1];i=(i-1)>>1;
    }
    heap[i]={k,d};
  }
  relax(target,0,-1);
  while(heap.length){
    const {k,d}=heap[0],tail=heap.pop();
    if(heap.length){
      let i=0;
      while(i*2+1<heap.length){
        let j=i*2+1;
        if(j+1<heap.length&&heap[j+1].d<heap[j].d)j++;
        if(heap[j].d>=tail.d)break;
        heap[i]=heap[j];i=j;
      }
      heap[i]=tail;
    }
    if(d!==cost[k])continue;
    for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
      const n=k+v*cols+u;
      if(n<0||n>=size||k%cols+u<0||k%cols+u>=cols||!weight[n]||n===k)continue;
      if(u&&v&&(!weight[k+u]||!weight[k+v*cols]))continue;
      relax(n,d+(u&&v?2.1213:1.5)*(weight[k]+weight[n]),k);
    }
  }
  function waypoint(x,y){
    const start=index(x,y);
    let at=start;
    if(!Number.isFinite(cost[at])){
      let best=Infinity;
      for(let j=0;j<size;j++)if(Number.isFinite(cost[j])){
        const q=point(j),d=Math.hypot(q.x-x,q.y-y);
        if(d<9&&d<best){at=j;best=d;}
      }
      if(!Number.isFinite(best))return null;
    }
    let previous;
    for(let step=0;step<13;step++){
      const q=at===target?board.goal:point(at);
      const dx=q.x-x,dy=q.y-y,d=Math.hypot(dx,dy);
      if(previous&&d>23)break;
      let clear=true;
      for(let j=3;j<=d;j+=3)if(clearance(x+dx*j/d,y+dy*j/d,board)<Math.min(3,j*.4)){clear=false;break;}
      if(!clear&&previous)break;
      previous=q;
      if(via[at]<0)break;
      at=via[at];
    }
    return previous;
  }
  return waypoint;
}
// Short presses tilt the board gradually. Estimate residual tilt from the
// visible level, then integrate drag and inertia before choosing a pulse.
function coast(s,dt,key){
  let {x,y,vx,vy,tx,ty}=s;
  const ux=key==='right'?1:key==='left'?-1:0;
  const uy=key==='down'?1:key==='up'?-1:0;
  const steps=Math.ceil(dt*120),h=dt/steps;
  for(let i=0;i<steps;i++){
    tx+=clamp(ux-tx,-4.5*h,4.5*h);
    ty+=clamp(uy-ty,-4.5*h,4.5*h);
    vx+=(66*tx-1.08*vx)*h;vy+=(66*ty-1.08*vy)*h;
    x+=h*vx;y+=h*vy;
  }
  return {x,y,vx,vy,tx,ty};
}
function marble(){
  const read=readMarble();
  let board,waypoint,previous;
  function reset(){
    board=null;waypoint=null;previous=null;
    return hold('checking the board, tilt gauge and moving ball');
  }
  return (p,at,locked)=>{
    const seen=read(p);
    if(!seen)return reset();
    const {x,y}=seen.ball;
    if(!board||Math.hypot(board.goal.x-seen.goal.x,board.goal.y-seen.goal.y)>2||
      seen.gates.some((g,i)=>Math.abs(g.x-board.gates[i].x)>2||Math.abs(g.top-board.gates[i].top)>3||
        Math.abs(g.bottom-board.gates[i].bottom)>3)||
      board.holes.length!==seen.holes.length||seen.holes.some(q=>!board.holes.some(h=>Math.hypot(q.x-h.x,q.y-h.y)<3))){
      board=seen;waypoint=marbleRoute(board);previous=null;
    }
    const before=previous;
    const s=previous={x,y,at,vx:0,vy:0,tx:seen.tx,ty:seen.ty,key:null};
    if(!waypoint||!before)return hold('measuring ball speed');
    const dt=(at-before.at)/1000;
    if(dt<.015||dt>.2)return reset();
    const estimated=coast(before,dt,before.key);
    if(Math.hypot(estimated.x-x,estimated.y-y)>6)return reset();
    s.vx=estimated.vx+.28*(x-estimated.x)/dt;
    s.vy=estimated.vy+.28*(y-estimated.y)/dt;
    s.tx=.6*estimated.tx+.4*s.tx;s.ty=.6*estimated.ty+.4*s.ty;
    if(!locked)return hold('checking tilt and the ball position');
    const goal=waypoint(x,y);
    if(!goal)return hold('waiting for an open lane');
    const dx=goal.x-x,dy=goal.y-y;
    let best=null,low=Infinity;
    for(const direction of [null,'up','down','right','left']){
      const a=coast(s,.1,direction),b=coast(a,.22,null);
      const c=Math.min(clearance(a.x,a.y,board),clearance(b.x,b.y,board));
      const cost=(b.vx-.82*dx)**2+(b.vy-.82*dy)**2+15*Math.max(0,6-c)**2;
      if(cost<low){low=cost;best=direction;}
    }
    s.key=best;
    return best?key(best,100):hold('letting the ball coast');
  };
}

// Extract the glowing orange player independently of the surrounding
// silhouettes. Blue water, white sparkles and tall plants are background.
function fishScan(){
  const player=segmenter((r,g,b)=>r>187&&r-g>60&&g-b>50&&g>81?1:0);
  const visitors=segmenter((r,g,b)=>{
    if(r>81&&r-g>25&&b-g>15)return 1;
    if(r>69&&r-g>13&&g-b>8)return 2;
    if(g>70&&g-r>22&&g-b>12)return 3;
    if(g>73&&g-r>30&&b-r>25&&b-g<14&&g-b<=12)return 4;
    if(b>118&&b-g>55&&b-r>72)return 5;
    return 0;
  });
  return p=>{
    let water=0;
    for(let i=0;i<p.length;i+=64)if(p[i+2]>p[i]+55&&p[i+2]>p[i+1]+21)water++;
    if(water<W*H*.56/16)return {me:null,obs:[]};
    const candidates=player(p).filter(a=>a.w>=6&&a.w<=63&&a.h>=4&&a.h<=42&&a.n>=20);
    const fish=visitors(p);
    const actors=candidates.map(q=>fish.find(b=>b.kind===2&&b.n>=42&&
      Math.abs(b.x-q.x)<3&&Math.abs(b.y-q.y)<3&&b.h>=7&&b.w>=10)).filter(Boolean);
    const me=actors.length===1?actors[0]:null;
    const obs=fish.filter(b=>b!==me&&b.w>=3&&b.h>=2&&b.n>=6&&b.w<76&&b.h<52&&
      (b.w>=b.h*.92||b.x0===0||b.x1===W-1)&&
      !(me&&b.kind===4&&Math.abs(me.x-b.x)<me.w*.7&&Math.abs(me.y-b.y)<me.h*.86));
    return {me,obs};
  };
}
// Reassociate by palette, size and predicted position. A clipped fish
// entering the view is a possible threat but never a pursuit target.
function shoal(){
  let tracks=[];
  return (obs,at)=>{
    const used=new Set();
    const next=obs.map(o=>{
      let best,low=Infinity;
      for(const q of tracks){
        if(used.has(q)||q.kind!==o.kind||Math.abs(q.y-o.y)>2.6)continue;
        const dt=(at-q.at)/1000,dx=o.x-q.x,dw=Math.abs(q.w-o.w),dh=Math.abs(q.h-o.h);
        if(dt<=0||dt>.27||dh>5||dw>8||Math.abs(dx)>dt*40+2.7)continue;
        const score=Math.abs(dx-q.v*dt)+Math.abs(q.y-o.y)*1.8+dh*.45+dw*.24;
        if(score<low){low=score;best=q;}
      }
      if(!best)return {...o,at,v:0,age:1};
      used.add(best);
      const measured=clamp(1000*(o.x-best.x)/(at-best.at),-39,39);
      const v=best.age===1?measured:.72*best.v+.28*measured;
      return {...o,at,v,age:best.age+1};
    });
    tracks=next;
    return tracks;
  };
}
function meeting(me,q){
  const u=q.x-me.x,v=q.y-me.y,speed=82;
  const a=speed*speed-q.v*q.v;
  const t=(u*q.v+Math.sqrt((u*q.v)**2+a*(u*u+v*v)))/a;
  const x=q.x+q.v*t;
  if(x<8||x>292||q.y<5||q.y>152||t>2.6)return null;
  return {x,y:q.y,t};
}
function reef(){
  const read=fishScan(),track=shoal();
  let prior;
  return (p,at,locked)=>{
    const {me,obs}=read(p),shoalNow=track(obs,at);
    if(!me)return hold('looking for the orange fish');
    const before=prior;prior={x:me.x,y:me.y,at};
    if(!before||!locked||at-before.at>380||Math.hypot(me.x-before.x,me.y-before.y)>5+.1*(at-before.at))
      return hold('checking the moving fish');
    if(!shoalNow.some(q=>q.age>=2&&Math.abs(q.v)>7))return hold('waiting for moving silhouettes');
    const food=[],danger=[];
    for(const q of shoalNow){
      if(q.h<me.h*.74&&q.w<me.w*.82&&q.n<me.n*.61){
        if(q.age>=2&&Math.abs(q.v)>8&&q.x0>3&&q.x1<296){
          const end=meeting(me,q);
          if(end)food.push(end);
        }
      }else danger.push(q);
    }
    function risk(x,y,t){
      let cost=0;
      for(const q of danger){
        let max=0;
        for(const sec of [.08,.17,.27,.39,.55,.75,1,1.25,1.5]){
          if(sec>t+.42)break;
          const ratio=Math.min(1,sec/Math.max(.01,t));
          const u=me.x+ratio*(x-me.x)-(q.x+q.v*sec);
          const v=me.y+ratio*(y-me.y)-q.y;
          const margin=Math.hypot(u,v)-.56*(me.h+q.h)-5-(q.age<2?17:4)*sec;
          max=Math.max(max,Math.max(0,7-margin)**2*(sec<.52?3:1.2));
        }
        cost+=max;
      }
      return cost;
    }
    let choice=null,low=Infinity;
    for(const q of food){
      const cost=q.t*82+risk(q.x,q.y,q.t);
      if(cost<low){choice=q;low=cost;}
    }
    if(!choice||low>137){
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6,x=me.x+39*Math.cos(a),y=me.y+39*Math.sin(a);
        if(x<9||x>291||y<8||y>151)continue;
        const cost=128+.27*Math.hypot(x-150,y-80)+risk(x,y,.48);
        if(cost<low){choice={x,y};low=cost;}
      }
    }
    if(!choice)return hold('watching the shoal');
    return move(choice.x,choice.y,83);
  };
}

function factoryFor(name){
  let create;
  if(name==="Marble Maze")create=marble;
  if(name==="Big Fish, Small Fish")create=reef;
  if(!create)return null;
  return ()=>{
    let advise=create(),sent;
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();sent=undefined;return hold('masked practice view');}
      const a=advise(p,frame.at,locked);
      if(a.state!=='suggest'&&sent===undefined)return a;
      if(a.state==='suggest'&&!locked)return hold('waiting for the visual lock');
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
