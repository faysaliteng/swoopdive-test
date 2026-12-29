'use strict';
// Visual advisers for explicitly selected practice profiles. Their evidence comes
// only from the current crop and its timestamp. A suggestion carries no authority.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function click(x,y,ms=50,rest=75){return {state:'suggest',kind:'click',keys:[],x,y,ms,rest,tentative:true};}
function valid(frame){
  if(!frame)return false;
  const {width:w,height:h,data,at}=frame;
  return Number.isFinite(at)&&Number.isInteger(w)&&Number.isInteger(h)&&
    w>=200&&w<=640&&h>=100&&h<=360&&Math.abs(w/h-W/H)<.1&&
    ArrayBuffer.isView(data)&&data.BYTES_PER_ELEMENT===1&&data.length===w*h*4;
}
function wrap(factory){
  let decide=factory(),last=-Infinity,width,height;
  return (frame,locked=true)=>{
    if(!valid(frame)){last=-Infinity;decide=factory();return hold('invalid practice image');}
    const {at,width:w,height:h}=frame;
    if(at<=last)return hold('stale practice image');
    if(Number.isFinite(last)&&(w!==width||h!==height||at-last>200))decide=factory();
    last=at;width=w;height=h;
    const a=decide(frame,locked);
    if(a?.state!=='suggest')return a||hold('no confirmed target');
    if(a.x!=null){
      a.x=a.x*w/W;a.y=a.y*h/H;
      if(!(a.x>=0&&a.x<w&&a.y>=0&&a.y<h))return hold('outside playfield');
    }
    return a;
  };
}

// Consolidate adjacent red pixels before tracking. A large red area is
// usually an effect or an unrelated view, never a new aim point.
function projectiles({width:w,height:h,data},city){
  const blobs=[];
  let blue=0,sky=0,lower=0,red=0,lights=0,green=0;
  for(let y=0;y<h;y++)for(let x=0,i=y*w*4;x<w;x++,i+=4){
    const r=data[i],g=data[i+1],b=data[i+2];
    if(data[i+3]<200)return null;
    if(b-r>20&&b-g>30)blue++;
    if(y<h*.5)sky+=b;
    if(y>=h*.75){
      lower+=b;
      if(r>170&&g>150&&b>120)lights++;
      if(g>r+15&&g>b+15)green++;
    }
    if(y>=h*.77||r<120||r-g<85||r-b<70||g>(city?95:73)||b>102)continue;
    if(++red>w*h*.012)return null;
    const u=(x+.5)*W/w,v=(y+.5)*H/h;
    let found=false;
    for(const c of blobs){
      if((c.x-u)**2+(c.y-v)**2>77)continue;
      c.n++;c.x+=(u-c.x)/c.n;c.y+=(v-c.y)/c.n;found=true;break;
    }
    if(!found){if(blobs.length>=32)return null;blobs.push({x:u,y:v,n:1});}
  }
  sky*=2/(w*h);lower*=4/(w*h);blue/=w*h;
  if(city ? lights<w*h*.008||blue<.58||sky<110||sky>182||lower<90||lower>161
          : green<w*h*.018||blue<.45||sky<54||sky>110||lower<30||lower>81)return null;
  return blobs.filter(c=>c.n>=Math.max(2,w*h*.00005)&&c.n<=w*h*.0008);
}

// Estimate the target velocity from several observations. Travel time depends
// on the distance to the predicted meeting point, so refine it iteratively.
function intercept(city){
  let tracks=[],lastShot=-Infinity;
  return (frame,locked)=>{
    const candidates=projectiles(frame,city);
    if(!candidates){tracks=[];return hold('unrecognized defense field');}
    const now=frame.at;
    tracks=tracks.filter(t=>now-t.at<=230);
    let best=null;
    for(const c of candidates){
      let t=null,d=Infinity,next=Infinity;
      for(const p of tracks){
        if(p.at===now)continue;
        const dt=(now-p.at)/1000;
        const dd=Math.hypot(c.x-p.x-p.vx*dt,c.y-p.y-p.vy*dt);
        if(dd<d){next=d;d=dd;t=p;}else if(dd<next)next=dd;
      }
      if(next-d<1.5)continue;
      if(!t||d>6){
        if(tracks.length>=64)continue;
        tracks.push({...c,at:now,history:[],vx:0,vy:0,retry:-Infinity});continue;
      }
      t.x=c.x;t.y=c.y;t.at=now;
      const h=t.history;
      // Keep enough elapsed time for a velocity fit even at 60–120 Hz.
      if(h.length>=2&&now-h[h.length-2].at<40)h.pop();
      h.push({x:c.x,y:c.y,at:now});
      while(h.length>18||now-h[0].at>800)h.shift();
      if(h.length<4||now-h[0].at<(city?300:450))continue;
      let sx=0,sy=0,st=0,sxx=0,sxy=0,stt=0;
      for(const p of h){
        const dt=(p.at-now)/1000;
        sx+=p.x;sy+=p.y;st+=dt;sxx+=dt*p.x;sxy+=dt*p.y;stt+=dt*dt;
      }
      const n=h.length,den=stt-st*st/n;
      t.vx=(sxx-st*sx/n)/den;t.vy=(sxy-st*sy/n)/den;
      const speed=Math.hypot(t.vx,t.vy);
      if(t.vy<1||speed>(city?26:36)||now<t.retry||c.y<(city?12:18))continue;
      if(!best||t.y>best.y)best=t;
    }
    if(!locked||!best||now-lastShot<(city?400:600))return hold('waiting for an incoming track');
    const {vx,vy,x,y}=best;
    let travel=1;
    for(let i=0;i<3;i++)travel=Math.hypot(x+vx*travel-150,y+vy*travel-140)/(city?143:129);
    const lead=travel+.24;
    const tx=x+vx*lead,ty=y+vy*lead;
    if(tx<3||tx>297||ty<8||ty>129)return hold('no clear intercept');
    lastShot=now;best.retry=now+1000*(travel+.7);
    return click(tx,ty);
  };
}

// A regular array of dark openings in a green playfield. A tan face
// must be visible inside a raised brown head. Red helmets veto a tap.
function popups(){
  const holes=[];
  for(const y of [51,99,146])for(const x of [60,120,180,240])holes.push({x,y,seen:0,last:-Infinity});
  return ({width:w,height:h,data,at},locked)=>{
    const candidates=[];
    let grass=0,rims=0;
    for(const hole of holes){
      const {x,y}=hole;
      let coat=0,belly=0,red=0;
      for(let v=-25;v<=2;v++)for(let u=-17;u<=17;u++){
        const i=4*(Math.floor((v+y)*h/H)*w+Math.floor((x+u)*w/W));
        if(data[i+3]<200){
          for(const cell of holes)cell.seen=0;
          return hold('masked practice field');
        }
        const r=data[i],g=data[i+1],b=data[i+2];
        if(v<-20&&g-r>25&&g-b>38)grass++;
        if(Math.abs(u)>=13&&v>=-2&&r<110&&g<75&&b<58&&r>g)rims++;
        if(r-g>80&&r-b>70)red++;
        if(v<-10&&Math.abs(u)<9&&r>100&&r<190&&r-g>21&&g-b>=14)coat++;
        if(v>=-9&&Math.abs(u)<7&&r>=175&&r-g>=18&&g>122&&g-b>16)belly++;
      }
      hole.seen=red<26&&coat>39&&belly>46?hole.seen+1:0;
      if(hole.seen>=2&&at-hole.last>600)candidates.push(hole);
    }
    if(grass<900||rims<125){
      for(const h of holes)h.seen=0;
      return hold('unrecognized popup field');
    }
    if(!locked||!candidates.length)return hold('no exposed target');
    const target=candidates.sort((a,b)=>b.seen-a.seen)[0];
    target.last=at;
    return click(target.x,target.y-7,50,50);
  };
}

// Gravity boards share the same local game tree. Generate straight lines
// from box dimensions, then update only lines touched by a trial move.
function gravity(cols,rows,height){
  const base=cols*rows,size=base*height,lines=[];
  const touching=Array.from({length:size},()=>[]);
  for(let dz=0;dz<=1;dz++)for(let dy=dz?-1:0;dy<=1;dy++)for(let dx=dz||dy?-1:1;dx<=1;dx++){
    for(let z=0;z<height;z++)for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const endX=x+3*dx,endY=y+3*dy,endZ=z+3*dz;
      if(endX<0||endX>=cols||endY<0||endY>=rows||endZ>=height)continue;
      const line=[];
      for(let j=0;j<4;j++){
        const pos=x+j*dx+(y+j*dy)*cols+(z+j*dz)*base;
        line.push(pos);touching[pos].push(lines.length);
      }
      lines.push(line);
    }
  }
  return grid=>{
    if(grid.length!==size)return -1;
    const tops=new Uint8Array(base),own=new Uint8Array(lines.length),other=own.slice();
    let balance=0;
    for(let pos=0;pos<size;pos++){
      if(!grid[pos])continue;
      const us=grid[pos]===1;
      if(!us&&grid[pos]!==2)return -1;
      if(tops[pos%base]++!==Math.floor(pos/base))return -1;
      balance+=us?1:-1;
      const side=us?own:other;
      for(const line of touching[pos])if(++side[line]===4)return -1;
    }
    if(balance!==0)return -1;
    const values=[0,3,28,270,50000],order=[0,4,50,730,96000];
    let choice=-1;
    const maxDepth=rows===1?5:3;
    function evaluate(){
      let v=0;
      for(let i=0;i<lines.length;i++){
        if(!other[i])v+=values[own[i]];
        else if(!own[i])v-=values[other[i]];
      }
      return v;
    }
    function search(depth,alpha,beta,us){
      if(!depth)return evaluate();
      const mine=us?own:other,theirs=us?other:own,moves=[];
      let forced=-1;
      for(let p=0;p<base;p++){
        if(tops[p]===height)continue;
        const pos=p+base*tops[p];
        let value=0;
        for(const i of touching[pos]){
          if(mine[i]===3){
            if(depth===maxDepth)choice=p;
            return (us?1:-1)*(50000+depth);
          }
          if(theirs[i]===3)forced=pos;
          if(!theirs[i])value+=order[mine[i]+1];
          if(!mine[i])value+=order[theirs[i]+1]*.8;
        }
        moves.push({pos,value});
      }
      moves.sort((a,b)=>b.value-a.value);
      let v=us?-Infinity:Infinity;
      for(const {pos} of moves){
        if(forced!==-1&&pos!==forced)continue;
        const p=pos%base;
        tops[p]++;for(const i of touching[pos])mine[i]++;
        let bias=0;
        if(rows>1&&depth===maxDepth){
          // Favor threats on the near, unobscured half of a perspective board.
          const row=Math.floor(p/cols);
          bias+=row*18;
          for(const j of touching[pos])if(lines[j][1]-lines[j][0]===base&&!other[j])bias+=own[j]*225;
        }
        const score=bias+search(depth-1,alpha-bias,beta-bias,!us);
        tops[p]--;for(const i of touching[pos])mine[i]--;
        if(us?score>v:score<v){
          v=score;
          if(depth===maxDepth)choice=p;
        }
        if(us)alpha=Math.max(alpha,v);else beta=Math.min(beta,v);
        if(alpha>=beta)break;
      }
      return moves.length?v:0;
    }
    search(maxDepth,-Infinity,Infinity,true);
    return choice;
  };
}

// Measured centers of the 16 peg bases in a 300 by 160 practice view.
// The action order depends on detected red and blue additions.
const pegs=[[102,90],[124,84],[145,78],[163,73],[111,103],[134,96],[155,89],[175,82],[121,116],[145,108],[167,100],[188,92],[133,133],[158,123],[181,115],[203,106]];
const targets=[[98,42],[122,40],[144,34],[164,30],[106,53],[132,48],[155,43],[176,40],[117,68],[144,100],[168,60],[192,52],[132,100],[158,92],[184,88],[206,84]];
function beadImage({width:w,height:h,data}){
  let wood=0,base=0,cup=0,book=0,pieces=0;
  const colors=new Uint8Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
    if(data[i+3]<200)return null;
    const r=data[i],g=data[i+1],b=data[i+2];
    if(r>185&&g>150&&r-g>10&&r-g<49&&g-b>20&&g-b<67)wood++;
    if(y>60&&y<140&&x>97&&x<210&&r>70&&r<166&&r-g>33&&g-b>15)base++;
    if(x<45&&y>45&&y<81&&r-g>75&&r-b>55)cup++;
    if(x>230&&y>48&&y<80&&b-r>45&&b>90)book++;
    if(x<85||x>222||y>144)continue;
    const v=r>143&&r-g>85&&r-b>55&&g<110&&b<100?1:b>110&&b-r>45&&b-g>36?2:0;
    if(v){colors[y*W+x]=v;pieces++;}
  }
  if(wood<23000||base<460||cup<180||book<65)return null;
  return {colors,pieces};
}
function location(column,layer){
  const [x,y]=pegs[column];
  return {x:x+(x-150)*(.012+.02*layer),y:y-5-(y*.085+2.8)*layer};
}
function added(current,previous,side,x,y){
  let v=0;
  for(let j=-7;j<=7;j++)for(let i=-8;i<=8;i++){
    const k=(Math.round(y)+j)*W+Math.round(x)+i;
    if(current[k]===side&&previous[k]!==side)v+=Math.max(0,1-(i*i+j*j)/68);
  }
  return v;
}
// A near stack can hide the landing. The falling sphere crosses the
// unobstructed space above the pegs first. Use its horizontal projection
// as independent evidence and never infer an invisible reply from turn order.
function falling(colors,previous,side){
  let n=0,sx=0,sy=0,minX=222,maxX=85;
  for(let y=0;y<45;y++)for(let x=85,i=y*W+x;x<222;x++,i++){
    if(colors[i]!==side||previous[i]===side)continue;
    n++;sx+=x;sy+=y;minX=Math.min(minX,x);maxX=Math.max(maxX,x);
  }
  if(n<50||maxX-minX>30)return null;
  const x=sx/n,y=sy/n;
  return {x:150+(x-150)*625/(625-y),y};
}
function topX(column){
  const [x,y]=pegs[column];
  return 150+(x-150)*625/(625-y);
}
function towers(){
  const solve=gravity(4,4,4);
  const board=new Uint8Array(64),tops=new Uint8Array(16);
  let ownFlight=false,flight=[];
  let previous=null,accepted=0,pending=-1,sent=-Infinity,retried=false,priorCount=-1,stable=0,wait=false;
  return (frame,locked)=>{
    const v=beadImage(frame);
    if(!v){wait=true;pending=-1;stable=0;priorCount=-1;previous=null;return hold('unrecognized tabletop');}
    const {colors,pieces}=v;
    if(pending>=0&&previous&&frame.at-sent<1600){
      const side=frame.at-sent<700?1:2;
      const moving=falling(colors,previous,side);
      if(moving&&side===1&&Math.abs(moving.x-topX(pending))<6)ownFlight=true;
      if(moving&&side===2&&flight.length<8)flight.push(moving);
    }
    stable=priorCount>=0&&Math.abs(priorCount-pieces)<5?stable+1:0;
    priorCount=pieces;
    if(stable<1||!locked)return hold('waiting for the board to settle');
    if(pending>=0&&frame.at-sent<1700)return hold('waiting for a response');
    if(pieces<10&&(pending<0||accepted>10)){
      board.fill(0);tops.fill(0);wait=false;previous=colors;pending=-1;accepted=pieces;
    }
    if(wait||!previous)return hold('need a clear starting position');
    if(pending>=0){
      const {x,y}=location(pending,tops[pending]);
      if(!ownFlight&&added(colors,previous,1,x,y)<10){
        if(!retried&&frame.at-sent>2300&&Math.abs(pieces-accepted)<10){
          retried=true;sent=frame.at;
          return click(...targets[pending]);
        }
        return hold('waiting for visible placement');
      }
      board[pending+16*tops[pending]++]=1;
      let p=-1,first=0,second=0;
      const seen=flight.length>=2&&Math.abs(flight[0].x-flight[1].x)<4&&flight[1].y>flight[0].y+2;
      const top=seen?(flight[0].x+flight[1].x)*.5:0;
      for(let i=0;i<16;i++){
        if(tops[i]>=4)continue;
        const at=location(i,tops[i]);
        const motion=seen?Math.max(0,40-10*Math.abs(topX(i)-top)):0;
        const value=added(colors,previous,2,at.x,at.y)+motion;
        if(value>first){p=i;second=first;first=value;}else second=Math.max(second,value);
      }
      pending=-1;
      if(first<9||first-second<2){wait=true;return hold('opponent position unclear');}
      board[p+16*tops[p]++]=2;
      previous=colors;accepted=pieces;
    }
    const p=solve(board);
    if(p<0){wait=true;return hold('board complete or inconsistent');}
    pending=p;retried=false;sent=frame.at;ownFlight=false;flight=[];
    return click(...targets[p]);
  };
}

// Seven columns above a visible stack of six rows. Read the entire board
// anew before each recommendation, including the opponent's last reply.
function connect(){
  const solve=gravity(7,1,6);
  let previous='',pending='',sent=-Infinity,attempts=0;
  return ({data,width:w,height:h,at},locked)=>{
    // Side markers establish the board's orientation and whose pieces are red.
    for(const side of [0,1]){
      const x=side?267:32;
      let matching=0;
      for(let y=51;y<=59;y+=2)for(let u=x-4;u<=x+4;u+=2){
        const i=4*(Math.floor(y*h/H)*w+Math.floor(u*w/W));
        const r=data[i],g=data[i+1],b=data[i+2];
        if(data[i+3]>=200&&(side?r>154&&g>105&&g-b>56:r>136&&r-g>60&&r-b>55))matching++;
      }
      if(matching<16){previous='';return hold('board markers unavailable');}
    }
    const grid=new Uint8Array(42);
    for(let i=0;i<42;i++){
      const x=79.5+(i%7)*23.5,y=143.5-Math.floor(i/7)*23.5;
      let red=0,yellow=0,blue=0;
      for(let v=-4;v<=4;v+=2)for(let u=-4;u<=4;u+=2){
        const p=4*(Math.floor((y+v)*h/H)*w+Math.floor((x+u)*w/W));
        const r=data[p],g=data[p+1],b=data[p+2];
        if(data[p+3]<200){previous='';return hold('masked board');}
        if(r>140&&r-g>60&&r-b>55)red++;
        if(r>155&&g>100&&g-b>60)yellow++;
        if(b-r>34&&b-g>13&&g<110)blue++;
      }
      if(red>12)grid[i]=1;
      else if(yellow>12)grid[i]=2;
      else if(blue<18){previous='';return hold('unrecognized four-in-a-row board');}
    }
    const current=grid.join('');
    if(previous!==current){previous=current;return hold('waiting for stable pieces');}
    if(!locked||at-sent<1000)return hold('waiting for a reply');
    if(current!==pending)attempts=0;
    if(attempts>=2)return hold('no placement confirmed');
    const column=solve(grid);
    if(column<0)return hold('board complete or inconsistent');
    attempts++;sent=at;pending=current;
    return click(79.5+23.5*column,75);
  };
}
function createVisualPolicy(name){
  if(name==='City Shield'||name==='Missile Defense')return wrap(()=>intercept(name==='City Shield'));
  if(name==='Mole Patrol')return wrap(popups);
  if(name==='Bead Towers')return wrap(towers);
  if(name==='Four in a Row')return wrap(connect);
  return null;
}
module.exports={createVisualPolicy};
