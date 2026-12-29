'use strict';
// Practice-only motion advisers. The caller validates freshness, viewport,
// scene continuity, motion lock and gesture starts. All outputs are tentative.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function key(names,ms,rest=0){
  return {state:'suggest',kind:'keys',keys:Array.isArray(names)?names:[names],ms,rest,tentative:true};
}
function click(x,y,ms=42,rest=58){
  return {state:'suggest',kind:'click',keys:[],x,y,ms,rest,tentative:true};
}
function drag(x,y,x2,y2,ms=75,rest=25){
  return {state:'suggest',kind:'drag',keys:[],x,y,x2,y2,ms,rest,tentative:true};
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


// The repeating window stripes mark the hanging floor and the top of
// the stack. Corroborate them with the cable at the top of the frame.
function litRows(p){
  const stripes=[];
  for(let y=5;y<148;y++){
    let first=-1,last=-1,bright=0,groups=0;
    for(let x=0;x<W+7;x++){
      const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
      if(x<W&&r>175&&g>153&&b<195&&g-b>24&&Math.abs(r-g)<65){
        if(first<0){first=x;groups=1;}
        else if(x-last>2)groups++;
        last=x;bright++;
      }else if(first>=0&&x-last>6){
        const w=last-first+1;
        if(groups>=3&&bright>=7&&w>=16&&w<=94)stripes.push({x:(first+last+1)/2,y,w,bright,groups});
        first=-1;bright=0;
      }
    }
  }
  const lines=[];
  for(const s of stripes){
    const t=lines.find(q=>s.y-q.y<=4&&Math.abs(q.x-s.x)<7);
    if(!t)lines.push(s);
    else if(s.bright>t.bright)Object.assign(t,s);
  }
  return lines;
}
function cable(p){
  let x=0,total=0;
  for(let u=2;u<W-2;u++){
    let score=0;
    for(let v=1;v<8;v++){
      const k=4*(v*W+u);
      score+=p[k-8]+p[k+8]-2*p[k]+p[k-6]+p[k+10]-2*p[k+2];
    }
    if(score>180){x+=(u+.5)*score;total+=score;}
  }
  return total>240?x/total:null;
}
function stack(){
  let prior,last=-Infinity;
  return (p,at,locked)=>{
    const rope=cable(p),rows=litRows(p);
    const floor=rope!=null&&rows.find(r=>Math.abs(r.x+1.5-rope)<3);
    const base=floor&&rows.find(r=>Math.abs(r.y-floor.y-24)<3&&Math.abs(r.w-floor.w)<11);
    if(!base){prior=null;return hold('waiting for the crane and top floor');}
    const prev=prior;
    prior={rope,at,base};
    if(!locked||!prev||at-last<260||Math.abs(prev.base.y-base.y)>3||
      Math.abs(prev.base.x-base.x)>3)return hold('measuring the moving crane');
    const vx=(rope-prev.rope)*1000/(at-prev.at);
    if(Math.abs(vx)<30||Math.abs(vx)>290)return hold('uncertain cable speed');
    const offset=rope-1.5-base.x;
    if(Math.abs(offset)>clamp(base.w*.067,3.8,5.3))return hold('waiting for floor alignment');
    last=at;prior=null;return key('space',50,50);
  };
}

// Keep the release and the projected path within the visible lane. The
// standing pin body is taller than a fallen pin and has a detached head.
function bowl(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(y<39||y>115||x<11||x>288)return 0;
    if(b>90&&b-r>64&&b-g>40)return 1;
    if(x>158&&b>180&&r>170&&g>170&&b>=r-4&&Math.abs(r-g)<12)return 2;
    return 0;
  });
  let prior,last=-Infinity;
  return (p,at,locked)=>{
    const parts=scan(p);
    const balls=parts.filter(b=>b.kind===1&&b.n>=62&&b.w>=9&&b.w<=13&&b.h>=9&&b.h<=13);
    const pins=parts.filter(b=>b.kind===2&&b.n>=22&&b.w>=3&&b.w<=6&&b.h>=6&&b.h<=9&&
      parts.some(q=>q.kind===2&&q.n>=4&&q.n<=12&&Math.abs(q.x-b.x)<=1.2&&b.y-q.y>4&&b.y-q.y<8));
    const ball=balls[0];
    if(balls.length!==1||ball.x>65||!pins.length||pins.length>10){prior=null;return hold('waiting for the ball and upright pins');}
    const prev=prior;
    prior={ball,pins};
    if(!locked||!prev||prev.pins.length!==pins.length||at-last<1350||
      pins.some((pin,i)=>Math.hypot(pin.x-prev.pins[i].x,pin.y-prev.pins[i].y)>.7)||
      Math.hypot(ball.x-prev.ball.x,ball.y-prev.ball.y)>.7)return hold('waiting for a new stationary ball');
    let best,cost=Infinity;
    for(const pin of pins){
      const slope=(pin.y+2.5-ball.y)/(pin.x-ball.x);
      let value=(pin.x-ball.x)*.02;
      for(const q of pins){
        const d=Math.abs(q.y+2.5-ball.y-(q.x-ball.x)*slope);
        value-=Math.max(0,1-(d/13)**2);
      }
      if(value<cost){best=pin;cost=value;}
    }
    prior=null;last=at;
    return drag(ball.x,ball.y,best.x,best.y+2.5);
  };
}

// Read an offset hexagonal lattice. Majority votes reduce errors from
// outlines, highlights and the anti-aliased edges of nearby spheres.
const STEP=13.5,ROW=11.81;
function orb(p,x,y){
  const votes=[0,0,0,0,0];
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
    const i=4*((Math.round(y)+dy)*W+Math.round(x)+dx);
    const r=p[i],g=p[i+1],b=p[i+2];
    let c=0;
    if(r>128&&r-g>60&&r-b>48&&g-b<75)c=1;
    else if(g>104&&g-r>59&&g-b>28)c=2;
    else if(b>118&&b-g>56&&b-r>72)c=3;
    else if(r>140&&g>98&&g-b>77&&r-b>105)c=4;
    votes[c]++;
  }
  const m=Math.max(...votes.slice(1));
  return m>=12?votes.lastIndexOf(m):0;
}
function cell(i,j){
  return {x:38.62+STEP*(i+.5*(j%2)),y:8.42+ROW*j};
}
function orbGrid(p){
  const board=[];
  for(let j=0;j<12;j++){
    const cells=[];
    for(let i=0;i<17;i++){
      const {x,y}=cell(i,j);
      cells.push(orb(p,x,y));
    }
    board.push(cells);
  }
  return board;
}
function adjacent(k){
  const row=Math.floor(k/17),c=k%17,results=[];
  for(const [x,y] of [[c-1,row],[c+1,row],[c,row-1],[c,row+1],
    [c+(row%2?1:-1),row-1],[c+(row%2?1:-1),row+1]]){
    if(x>=0&&x<17&&y>=0&&y<12)results.push(y*17+x);
  }
  return results;
}
const edges=Array.from({length:204},(_,i)=>adjacent(i));
const coords=edges.map((_,k)=>cell(k%17,Math.floor(k/17)));
function connected(board,start,any=false){
  const taken=new Set(start),queue=start.slice();
  for(let i=0;i<queue.length;i++)for(const n of edges[queue[i]]){
    if(!taken.has(n)&&board[n]&&(any||board[n]===board[queue[i]])){
      queue.push(n);taken.add(n);
    }
  }
  return taken;
}
function hanging(board){
  const roots=[];
  let count=0;
  for(let k=0;k<board.length;k++)if(board[k]){
    if(k<17)roots.push(k);
    count++;
  }
  return count-connected(board,roots,true).size;
}
// A straight trajectory or one wall reflection must reach the intended
// socket before another bubble. Penalize grazing paths at the board edge.
function pathTo(board,k,wall){
  const {x,y}=coords[k];
  const end=wall?2*wall-x:x;
  const dx=end-150,dy=y-149,length=Math.hypot(dx,dy);
  if(dy>=-17||Math.abs(dx)>-dy*2.85)return null;
  let early=0;
  for(let i=0;i<board.length;i++)if(board[i]){
    const q=coords[i],v=q.y-149;
    for(let m=0;m<=(wall?1:0);m++){
      const u=(m?2*wall-q.x:q.x)-150;
      const along=(u*dx+v*dy)/length;
      const side=Math.abs(u*dy-v*dx)/length;
      if(along<=0||side>=13)continue;
      const arrival=along-Math.sqrt(169-side*side);
      early=Math.max(early,length-arrival);
      if(early>6)return null;
    }
  }
  const scale=wall?Math.min(.9,97/Math.abs(dx)):1;
  return {x:150+scale*dx,y:149+scale*dy,cost:early*1.6+Math.abs(dx/dy)*.45+(wall?2:0)};
}
function chooseShot(board,current,next){
  let best;
  for(let k=0;k<187;k++){
    if(board[k]||!edges[k].some(i=>board[i]))continue;
    const ways=[0,38.5,261.5].map(w=>pathTo(board,k,w)).filter(Boolean);
    if(!ways.length)continue;
    const path=ways.sort((a,b)=>a.cost-b.cost)[0];
    const trial=board.slice();
    trial[k]=current;
    const group=connected(trial,[k]),row=Math.floor(k/17);
    let value;
    if(group.size>=3){
      for(const i of group)trial[i]=0;
      value=60+group.size*4+hanging(trial)*6+row;
    }else{
      const options=edges[k].filter(i=>!trial[i]).length;
      value=group.size*9+options*.4-row*1.3+(current===next&&group.size===2?9:0);
    }
    value-=path.cost;
    if(!best||value>best.value)best={value,path};
  }
  return best?.path;
}
function bubbles(){
  let prior,last=-Infinity;
  return (p,at,locked)=>{
    if(at-last<480)return hold('waiting for the shot to land');
    const current=orb(p,150,149),next=orb(p,126,151);
    const board=orbGrid(p).flat();
    const prev=prior;
    prior=board.join('')+current+next;
    if(!locked||!current||!next||prev!==prior||hanging(board)||!board.slice(0,17).some(Boolean))
      return hold('checking the rack and launcher');
    const target=chooseShot(board,current,next);
    if(!target)return hold('no clear path to a socket');
    last=at;
    return click(target.x,target.y);
  };
}

// Extract paired fences and their visible openings. Lift the centerline
// just beyond the fence to leave room for the next turn.
function golfLine(a,b,walls){
  if(b.x<=a.x+5)return false;
  const slope=(b.y-a.y)/(b.x-a.x);
  for(const wall of walls){
    if(wall.x<a.x-6||wall.x>b.x+6)continue;
    const crossing=a.y+slope*(wall.x-a.x);
    const margin=6+Math.abs(slope)*5;
    if(crossing<wall.low+margin||crossing>wall.high-margin)return false;
  }
  return true;
}
function nextPutt(ball,cup,walls){
  if(golfLine(ball,cup,walls))return cup;
  const near=walls.find(w=>w.x>ball.x+6);
  if(!near)return null;
  let best,cost=Infinity;
  for(const off of [0,-4,4])for(const extra of [16,24,10]){
    const slope=((near.low+near.high)/2+off-ball.y)/(near.x-ball.x);
    const target={x:near.x+extra,y:clamp(ball.y+slope*(near.x+extra-ball.x),19,141)};
    if(!golfLine(ball,target,walls))continue;
    const value=(golfLine(target,cup,walls)?0:20)+Math.abs(off)+Math.abs(extra-16)*.2;
    if(value<cost){best=target;cost=value;}
  }
  return best;
}
function golf(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(x<8||x>292||y<5||y>154)return 0;
    if(r>168&&g>166&&b>165&&Math.max(r,g,b)-Math.min(r,g,b)<37)return 1;
    if(r<37&&g<49&&b<43)return 2;
    if(r>113&&r-g>60&&r-b>50)return 3;
    if(x>=15&&x<285&&y>=12&&y<150&&r>58&&r-g>10&&g-b>8)return 4;
    return 0;
  });
  let prior,last;
  return (p,at,locked)=>{
    const parts=scan(p);
    const balls=parts.filter(b=>b.kind===1&&b.n>=12&&b.n<=32&&b.w>=4&&b.w<=7&&b.h>=4&&b.h<=7);
    const holes=parts.filter(b=>b.kind===2&&b.n>=27&&b.n<=74&&b.w>=6&&b.w<=11&&b.h>=6&&b.h<=11&&
      parts.some(q=>q.kind===3&&q.x>b.x&&q.x<b.x+15&&q.y<b.y-12&&q.y>b.y-24));
    const edges=parts.filter(b=>b.kind===4&&b.w>=4&&b.w<=9&&b.n>=32);
    const upper=edges.filter(b=>b.y0<=14).sort((a,b)=>a.x-b.x);
    const walls=[];
    for(const a of upper){
      const b=edges.find(c=>Math.abs(a.x-c.x)<2&&c.y1>=147&&c.y0-a.y1>=21&&c.y0-a.y1<=45);
      if(b)walls.push({x:a.x,low:a.y1+1,high:b.y0});
    }
    if(balls.length!==1||holes.length!==1||!walls.length||walls.length*2!==edges.length){
      prior=null;return hold('waiting for the green, ball and flag');
    }
    const ball=balls[0],cup=holes[0],prev=prior;
    const signature=[ball.x,ball.y,cup.x,cup.y,...walls.flatMap(w=>[w.x,w.low,w.high])].join('/');
    const age=prev?.signature===signature?prev.age+1:1;
    prior={signature,age};
    if(!locked||age<3||last===signature)return hold('waiting for the ball to settle');
    const target=nextPutt(ball,cup,walls);
    if(!target)return hold('no visible putting line');
    const dx=target.x-ball.x,dy=target.y-ball.y,d=Math.hypot(dx,dy);
    // Rolling drag measured from displacement of stationary endpoints.
    const gain=(d+4.5)/(4*d);
    last=signature;
    return drag(ball.x,ball.y,ball.x+dx*gain,ball.y+dy*gain);
  };
}

// Shortest distance from a visible obstruction to a finite cue path.
function pathClearance(q,start,end){
  const u=end.x-start.x,v=end.y-start.y;
  const k=clamp(((q.x-start.x)*u+(q.y-start.y)*v)/(u*u+v*v||1),0,1);
  return Math.hypot(start.x+u*k-q.x,start.y+v*k-q.y);
}
function shotLine(cue,balls,pockets){
  let best,cost=Infinity;
  for(const ball of balls)for(const pocket of pockets){
    const distance=Math.hypot(pocket.x-ball.x,pocket.y-ball.y);
    if(distance<5)continue;
    const nx=(pocket.x-ball.x)/distance,ny=(pocket.y-ball.y)/distance;
    // At impact the cue center is one diameter behind the object ball.
    const impact={x:ball.x-8*nx,y:ball.y-8*ny};
    if(impact.x<29||impact.x>271||impact.y<21||impact.y>139)continue;
    const d=Math.hypot(impact.x-cue.x,impact.y-cue.y);
    if(d<.1)continue;
    const ux=(impact.x-cue.x)/d,uy=(impact.y-cue.y)/d;
    const cut=ux*nx+uy*ny;
    if(cut<.26)continue;
    const others=balls.filter(q=>q!==ball);
    if(others.some(q=>pathClearance(q,cue,impact)<8.6))continue;
    const blocked=others.some(q=>pathClearance(q,ball,pocket)<8.4);
    const power=clamp((d+distance/cut+32)/5.4,11,72);
    const follow={x:impact.x+(ux-cut*nx)*distance/cut,y:impact.y+(uy-cut*ny)*distance/cut};
    const scratch=pockets.some(q=>pathClearance(q,impact,follow)<9);
    const value=distance+d*.38+160*(1-cut)+(blocked?420:0)+(scratch?180:0)+
      (ball.kind===1&&balls.length>1?260:0);
    if(value<cost){best={ux,uy,power};cost=value;}
  }
  if(best)return best;
  const first=balls.slice().sort((a,b)=>Math.hypot(a.x-cue.x,a.y-cue.y)-Math.hypot(b.x-cue.x,b.y-cue.y))[0];
  const d=Math.hypot(first.x-cue.x,first.y-cue.y);
  if(d<6)return null;
  return {ux:(first.x-cue.x)/d,uy:(first.y-cue.y)/d,power:clamp((d+70)/5.4,18,65)};
}
function pool(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(x<15||x>285||y<7||y>153)return 0;
    if(r<42&&g<49&&b<58)return 1;
    if(x<26||x>273||y<18||y>141)return 0;
    if(r>160&&g>160&&b>160&&Math.max(r,g,b)-Math.min(r,g,b)<35)return 2;
    if(r>100&&r-g>30||b>118&&b-g>36&&b-r>10||r>144&&g>96&&g-b>42)return 3;
    return 0;
  });
  let prior,last=-Infinity;
  return (p,at,locked)=>{
    const parts=scan(p);
    const pockets=parts.filter(b=>b.kind===1&&b.n>=138&&b.n<=230&&b.w>=14&&b.w<=19&&b.h>=13&&b.h<=18);
    const large=parts.filter(b=>b.n>=20&&b.n<=74&&b.w>=6&&b.w<=10&&b.h>=6&&b.h<=10);
    const cueBalls=large.filter(b=>b.kind===2);
    const balls=large.filter(b=>b.kind!==2);
    if(pockets.length!==6||cueBalls.length!==1||!balls.length||balls.length>7){
      prior=null;return hold('waiting for the table and cue ball');
    }
    const cue=cueBalls[0],prev=prior;
    const layout=large.map(b=>[b.kind,b.x,b.y].join('/')).join(' ');
    const age=prev?.layout===layout?prev.age+1:1;
    prior={layout,age};
    if(!locked||age<6||at-last<1350)return hold('waiting for the balls to settle');
    const line=shotLine(cue,balls,pockets);
    if(!line)return hold('no visible cue path');
    const {ux,uy,power}=line;
    const scale=Math.min(power,((ux>0?298:2)-cue.x)/(ux||-1e-6),((uy>0?158:2)-cue.y)/(uy||-1e-6));
    if(scale<6)return hold('no room for a stroke');
    prior=null;last=at;
    return drag(cue.x,cue.y,cue.x+ux*scale,cue.y+uy*scale);
  };
}

// Read the arrow and the bright strokes of the small on-screen wind digit.
// A non-matching display cannot authorize a launch.
function readWind(p){
  const red=(x,y)=>p[4*(W*y+x)];
  let dark=0,light=0;
  for(let y=7;y<=12;y++)for(let x=138;x<=160;x++){
    if(red(x,y)<70)dark++;
    if(red(x,y)>153)light++;
  }
  if(light<14||dark<48)return null;
  if(red(162,8)<80&&red(162,11)<80)return 0;
  const direction=red(157,10)-red(153,10);
  if(Math.abs(direction)<33)return null;
  let amount;
  if(red(160,11)<92)amount=red(162,11)<112?7:red(161,11)<94?4:1;
  else if(red(160,10)<85)amount=2;
  else if(red(160,9)<83)amount=3;
  else if(red(163,9)>127)amount=9;
  else if(red(161,10)<143)amount=5;
  else amount=red(160,9)>161?6:8;
  return Math.sign(direction)*amount;
}
function arc(start,target,walls,wind){
  // Solve the two image-space equations of motion over candidate flight
  // times. Coefficients were fitted to visible projectile displacements.
  const ax=1.25*wind,ay=88.5;
  for(let j=8;j<=92;j++){
    const t=j*.04;
    const vx=(target.x-start.x)/t-ax*t,vy=(target.y-start.y)/t-ay*t;
    const speed=Math.hypot(vx,vy);
    if(speed>326||speed<52||vx<25||vy>0)continue;
    let clear=true;
    for(const tower of walls){
      if(tower.x>=target.x-5)continue;
      for(const x of [tower.x0-3,tower.x1+4]){
        const d=x-start.x;
        const time=2*d/(vx+Math.sqrt(vx*vx+4*ax*d));
        const y=start.y+time*(vy+ay*time);
        if(!Number.isFinite(y)||y>tower.y0-7)clear=false;
      }
    }
    if(clear)return {x:start.x+vx/4,y:start.y+vy/4,t};
  }
  return null;
}
function catapult(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(x>65&&y>35&&r>178&&r-g>85&&r-b>68)return 1;
    if(x>15&&y>15&&y<149&&r>38&&r<183&&g>42&&b>46&&Math.abs(r-g)<12&&b-g>=-5&&b-g<19)return 2;
    if(x<55&&y>99&&r>46&&r<143&&r-g>14&&g-b>8)return 3;
    return 0;
  });
  let prior,last=-Infinity;
  return (p,at,locked)=>{
    const parts=scan(p);
    const targets=parts.filter(b=>b.kind===1&&b.n>=35&&b.n<=81&&b.w>=10&&b.w<=14&&b.h>=10&&b.h<=14&&
      parts.some(q=>q.kind===1&&q.n>=8&&q.n<=23&&Math.hypot(b.x-q.x,b.y-q.y)<2));
    const walls=parts.filter(b=>b.kind===2&&b.w>=12&&b.w<=19&&b.h>=21&&b.y1>142);
    const loaded=parts.find(b=>b.kind===2&&b.n>=14&&b.n<=33&&Math.abs(b.x-40)<3&&Math.abs(b.y-117)<3);
    const mount=parts.some(b=>b.kind===3&&b.h>=32&&b.x>28&&b.x<41);
    const wind=readWind(p);
    if(wind==null||!loaded||!mount||!targets.length||targets.length>6||!walls.length){
      prior=null;return hold('waiting for the launcher, towers and wind indicator');
    }
    const scene=[wind,loaded.x,loaded.y,...targets.flatMap(b=>[b.x,b.y]),
      ...walls.flatMap(b=>[b.x,b.y0])].join('/');
    const prev=prior;prior=scene;
    if(!locked||prev!==scene||at-last<440)return hold('checking the new aim');
    const start={x:loaded.x-12.1,y:loaded.y+13.7};
    for(const target of targets.sort((a,b)=>a.x-b.x)){
      // A ground ring just beyond a tall tower can require a steeper
      // approach to its far upper edge, still inside the visible circle.
      const end=arc(start,target,walls,wind)||
        arc(start,{x:target.x+5.9,y:target.y-3},walls,wind);
      if(!end)continue;
      prior=null;last=at;
      return drag(start.x,start.y,end.x,end.y,100,0);
    }
    return hold('no clear projectile trajectory');
  };
}

// The wheel's third spoke breaks the half-turn ambiguity. Estimate its
// direction from the first moment of the white pixels inside the rim.
function readWheel(p){
  let x=0,y=0,weight=0;
  for(let j=74;j<86;j++)for(let i=144;i<156;i++){
    const u=i+.5-150,v=j+.5-80;
    const k=4*(W*j+i);
    if(u*u+v*v>23)continue;
    const c=Math.max(0,Math.min(p[k],p[k+1],p[k+2])-100);
    x+=c*u;y+=c*v;weight+=c;
  }
  return {x,y,weight,angle:Math.atan2(-x,y)};
}
function steering(p){
  const w=readWheel(p),angle=Math.round(w.angle/.55);
  if(w.weight<1400||w.weight>3900||Math.hypot(w.x,w.y)<1000||
    Math.abs(angle)>3||Math.abs(w.angle-angle*.55)>.18)return null;
  return angle;
}
function bodyHeading(p,b){
  let xx=0,yy=0,xy=0;
  for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++){
    const i=4*(W*y+x),r=p[i],g=p[i+1],blue=p[i+2];
    if(r<=115||r-g<=60||r-blue<=55)continue;
    const u=x+.5-b.x,v=y+.5-b.y;
    xx+=u*u;yy+=v*v;xy+=u*v;
  }
  return Math.atan2(2*xy,xx-yy)/2;
}
function initialDirection(p,body){
  let sum=0;
  for(let y=Math.round(body.y)-6;y<=body.y+6;y++){
    for(let x=Math.max(0,Math.round(body.x)-15);x<Math.min(W,body.x+16);x++){
      const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
      if(r>182&&g>170&&r-b>=36&&g-b>=21)sum+=Math.sign(x-body.x);
    }
  }
  return Math.abs(sum)>=3?Math.sign(sum):0;
}
function markedBay(p,target){
  let visible=0;
  for(let j=-14;j<=14;j++)for(const d of [-9,9]){
    const i=4*(W*Math.floor(target.y+j)+Math.floor(target.x+d));
    if(p[i+1]>92&&p[i+1]-p[i]>37&&p[i+1]-p[i+2]>8)visible++;
  }
  return visible>=10;
}
function parking(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(r>115&&r-g>60&&r-b>55)return 1;
    if(g>92&&g-r>37&&g-b>8)return 2;
    return 0;
  });
  let state;
  return (p,at,locked)=>{
    const wheel=steering(p),parts=scan(p);
    const bays=parts.filter(b=>b.kind===2&&b.n>=436&&b.w>=18&&b.w<=24&&b.h>=29&&b.h<=36);
    const bodies=parts.filter(b=>b.kind===1&&b.y>50&&b.y<111&&b.n>=95&&b.n<230&&b.w>=9&&b.h>=9);
    const body=bodies[0];
    if(state&&(!markedBay(p,state.target)||bays.some(q=>Math.hypot(q.x-state.target.x,q.y-state.target.y)>10)))state=null;
    if(wheel==null)return hold('waiting for the steering dial');
    if(!state){
      if(bodies.length!==1||bays.length!==1||body.y<55||body.y>105||
        Math.abs(bodyHeading(p,body))>.2)return hold('waiting for the car and parking bay');
      if(Math.abs(body.y-bays[0].y)<27)return hold('waiting for an off-lane bay');
      const sign=initialDirection(p,body);
      if(!sign)return hold('looking for the headlights');
      state={sign,x:body.x,y:body.y,target:bays[0],theta:0,toward:Math.sign(bays[0].y-body.y)};
      return hold('checking the approach');
    }
    const s=state;
    const seen=parts.find(b=>b.kind===1&&b.n>=44&&Math.hypot(s.x-b.x,s.y-b.y)<8);
    // The central gauge can split the red body into smaller visible patches.
    const occluded=Math.abs(s.x-150)<21&&Math.abs(s.y-82)<23;
    const local=parts.filter(q=>q.kind===1&&Math.abs(q.x-s.x)<14&&Math.abs(q.y-s.y)<11);
    const support=occluded?local.reduce((total,q)=>total+q.n,0):0;
    if(!seen&&support<32){
      if(body&&Math.hypot(s.x-body.x,s.y-body.y)>22)state=null;
      return hold('waiting for a matching car body');
    }
    if(!occluded&&seen.n>=115){
      const theta=bodyHeading(p,seen)*s.sign*s.toward;
      const angle=2*(theta-s.theta);
      const delta=Math.atan2(Math.sin(angle),Math.cos(angle))/2;
      if(Math.abs(delta)>.38){state=null;return hold('unexpected car orientation');}
      s.x=.45*s.x+.55*seen.x;s.y=.45*s.y+.55*seen.y;
    }
    if(!locked)return hold('checking the traffic lane');
    // Ignore unrelated animation until the car or steering dial changes.
    const pose=wheel+'/'+local.map(q=>[q.x,q.y,q.n].join('/')).join(' ');
    if(pose===s.sent)return hold('waiting for the car to move');
    s.sent=pose;
    // Project the center of the visible body through a minimum-radius
    // quarter turn before committing to the marked space.
    const distance=(s.target.x-s.x)*s.sign;
    const entering=s.theta>.07||Math.abs(distance-17)<1.9;
    const turn=entering&&s.theta<1.46?3*s.sign*s.toward:0;
    if(wheel!==turn)return key(wheel<turn?'right':'left',50,50);
    if(s.theta>1.46&&(Math.abs(distance)>5||Math.abs(s.target.y-s.y)<5))return hold('checking the final parking alignment');
    const motion=entering||distance>=17?1:-1;
    const change=motion*wheel*s.sign*s.toward*.0575;
    const mid=s.theta+.5*change;
    s.x+=s.sign*(motion*3.5*Math.cos(mid)+3.5*(Math.cos(s.theta+change)-Math.cos(s.theta)));
    s.y+=s.toward*(motion*3.5*Math.sin(mid)+3.5*(Math.sin(s.theta+change)-Math.sin(s.theta)));
    s.theta+=change;
    return key(motion>0?'up':'down',50,50);
  };
}

function factoryFor(name){
  let create;
  if(name==="Tower Stack")create=stack;
  if(name==="Bowling")create=bowl;
  if(name==="Bubble Shooter")create=bubbles;
  if(name==="Mini Golf")create=golf;
  if(name==="Pool")create=pool;
  if(name==="Catapult")create=catapult;
  if(name==="Parking")create=parking;
  if(!create)return null;
  return ()=>{
    let advise=create(),sent;
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();sent=undefined;return hold('masked practice view');}
      const a=advise(p,frame.at,locked);
      if(a.state!=='suggest'&&sent===undefined)return a;
      if(a.state==='suggest'&&!locked)return hold('waiting for the visual lock');
      if(a.kind==='drag'){
        // Current visual-policy wrapper scales only the gesture start.
        // Validate the second endpoint in reference space before resizing.
        if(!(a.x2>=0&&a.x2<W&&a.y2>=0&&a.y2<H))return hold('outside playfield');
        a.x2*=frame.width/W;a.y2*=frame.height/H;
      }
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
