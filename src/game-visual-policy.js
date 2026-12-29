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
  return (frame,locked=true,actor=false)=>{
    if(!valid(frame)){last=-Infinity;decide=factory();return hold('invalid practice image');}
    const {at,width:w,height:h}=frame;
    if(at<=last)return hold('stale practice image');
    if(Number.isFinite(last)&&(w!==width||h!==height||at-last>200))decide=factory();
    last=at;width=w;height=h;
    const a=decide(frame,locked,actor);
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

function keyPress(keys,ms,rest=0){
  return {state:'suggest',kind:'keys',keys,ms,rest,tentative:true};
}
function median(values){
  const n=values.length;
  values.sort((a,b)=>a-b);
  return n%2?values[n>>1]:(values[(n>>1)-1]+values[n>>1])/2;
}

// Scan road edges at two different distances. A converging pavement and
// the centered red rear of the car must be visible in the selected crop.
function road({data,width:w,height:h}){
  let car=0,center=0,minX=182,maxX=118;
  for(let y=87;y<142;y++)for(let x=118;x<=182;x++){
    const i=4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
    if(data[i+3]<200)return null;
    if(data[i]>119&&data[i]-data[i+1]>108&&data[i]-data[i+2]>85){
      car++;center+=x;minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    }
  }
  if(car<62||car>900||Math.abs(center/car-150)>15)return null;
  function lane(y0){
    const offsets=[],widths=[];
    for(let y=y0-3;y<=y0+3;y++){
      let left=w,right=-1,count=0,run=0;
      for(let x=0,i=4*Math.floor((y+.5)*h/H)*w;x<w;x++,i+=4){
        if(data[i+3]<200)return null;
        const r=data[i],g=data[i+1],b=data[i+2];
        if(r>=50&&r<=110&&Math.abs(r-g)<=4&&b-r>=0&&b-r<=7){
          count++;
          if(++run>=4){left=Math.min(left,x-run+1);right=x;}
        }else run=0;
      }
      const span=(right-left+1)*W/w;
      if(span<25||count*W/w<span*.36)continue;
      offsets.push((left*.25+right*.75+.5)*W/w-150);widths.push(span);
    }
    if(widths.length<4)return null;
    return {offset:median(offsets),span:median(widths)};
  }
  const far=lane(90),near=lane(117);
  if(!far||!near||Math.abs(far.offset)>104||far.span>134||near.span<77||near.span>250||near.span<far.span+21)return null;
  return {far:far.offset,near:near.offset,size:maxX-minX+1,
    confirmed:chassis({data,width:w,height:h},minX,maxX,car)};
}
// A compact dark patch inside the predicted lane, with consecutive
// horizontal spans above the driver's roof. Perspective growth indicates
// closing distance. Reject isolated dark pixels, edge trees and the road.
function leadVehicle({width:w,height:h,data},offset){
  const center=150+offset,spans=[];
  for(let y=70;y<=90;y++){
    let run=0,best=0;
    for(let x=Math.round(center)-22;x<=Math.round(center)+23;x++){
      const i=4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
      if(x<center+22&&data[i]<32&&data[i+1]<39&&data[i+2]<50){run++;continue;}
      if(run>=5&&run<26&&Math.abs(center-(x-run/2))<11)best=Math.max(run,best);
      run=0;
    }
    if(best)spans.push(best);
  }
  return spans.length>=3?median(spans):0;
}
// Check the driver's centered rear lights and dark rear window, plus
// a compact plate below the lights. A roadside red patch is insufficient.
function chassis({data,width:w,height:h},left,right,red){
  if(left<120||right>181||right-left<29||right-left>54||red<94)return false;
  const cx=Math.round((left+right)/2);
  if(Math.abs(cx-150)>6)return false;
  const px=(x,y)=>4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
  let glass=0,light=-1;
  for(let y=85;y<137;y++){
    let dark=0,bright=0;
    for(let x=cx-10;x<=cx+10;x++){
      const i=px(x,y),r=data[i],g=data[i+1],b=data[i+2];
      if(r<=26&&g<=34&&b<=48&&b>r+6)dark++;
      if(r>=155&&r>g+115&&r>b+97)bright++;
    }
    if(dark>=14)glass++;
    if(bright>=12&&glass>=3){light=y;break;}
  }
  if(light<0)return false;
  for(let y=light+3;y<=light+17;y++){
    let plate=0;
    for(let x=cx-7;x<=cx+7;x++){
      const i=px(x,y),r=data[i],g=data[i+1],b=data[i+2];
      if(Math.min(r,g,b)>93&&Math.max(r,g,b)-Math.min(r,g,b)<=50)plate++;
    }
    if(plate>=6)return true;
  }
  return false;
}
function coast(){
  const history=[];
  let traffic=0;
  return (frame,locked,actor)=>{
    const lane=road(frame);
    if(!lane){history.length=0;traffic=0;return hold('road or car unclear');}
    const at=frame.at;
    traffic=Math.max(leadVehicle(frame,lane.far),traffic-.55);
    while(history.length>=40||(history.length&&at-history[0].at>250))history.shift();
    const seen=history[0];
    const last=history.at(-1);
    history.push({...lane,at});
    const ready=actor ? lane.confirmed&&last?.confirmed&&at-last.at<=120&&
      Math.abs(lane.size-last.size)<=6&&Math.abs(lane.far-last.far)<19&&
      Math.abs(lane.near-last.near)<29 : locked;
    if(!seen||!ready)return hold('waiting for road lock');
    // Extrapolate the lane error early enough to counter-steer before
    // the near edge catches the car. A larger car indicates lower speed.
    const rate=(lane.far-seen.far)*1000/(at-seen.at);
    const error=lane.far+.215*Math.max(-60,Math.min(60,rate))+.12*(lane.near-lane.far)+1.2;
    const keys=[];
    const target=40+Math.min(5,Math.max(0,(traffic-6)*.65));
    if(lane.size>=target)keys.push('up');
    else if(traffic>=12&&lane.size<target-2)keys.push('down');
    if(Math.abs(error)>3.8){
      keys.push(error<0?'left':'right');
      return keyPress(keys,Math.abs(error)>13?58:25,17);
    }
    return keys.length?keyPress(keys,75):hold('regulating speed');
  };
}

// Rail lanes converge on a horizon. Read the cap, the rail ties, warning
// paint and train windscreens in perspective. A coin lacks the dark bands
// of a high obstacle. The jumper's hat briefly obscures low barricades.
function railField({data,width:w,height:h}){
  const at=(x,y)=>4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
  let ties=0;
  const caps=[-1,0,1].map(player=>({player,n:0,x:0,y:0,shirt:0,pack:0}));
  for(let y=72;y<149;y++)for(let x=86;x<214;x++){
    const i=at(x,y);
    if(data[i+3]<200)return null;
    const r=data[i],g=data[i+1],b=data[i+2];
    if(y>=108&&r>68&&r<142&&r-g>14&&g-b>8)ties++;
    const lane=Math.round((x-149.5)/17);
    if(Math.abs(lane)>1||Math.abs(x-149.5-17*lane)>7)continue;
    const c=caps[1+lane];
    if(y>=93&&y<=110&&b>144&&r<67&&g-r>57&&g-r<86&&b-g>68&&b-g<97){c.n++;c.x+=x;c.y+=y;}
    if(y>=106&&y<121&&r>170&&r-g>60&&g-b>=12)c.shirt++;
    if(y>=106&&y<121&&r<49&&g>18&&g<58&&b>26&&b<85&&b-g>10)c.pack++;
  }
  if(ties<130)return null;
  const plausible=caps.filter(c=>c.n>=56&&c.n<=194&&Math.abs(c.x/c.n-149.5-17*c.player)<3.5);
  const supported=plausible.filter(c=>c.shirt>=18&&c.pack>=48);
  const visible=supported.length?supported:plausible;
  if(visible.length!==1)return null;
  const {player,n,y}=visible[0],py=y/n;
  const lanes=[];
  for(let lane=-1;lane<=1;lane++){
    const d=lane-player*.70;
    let low=0,high=0,train=0,darkRows=0,coins=0;
    for(let y=62;y<=120;y++){
      const span=y-55;
      const center=Math.round(150+.76*span*d);
      const half=Math.max(4,Math.round(.27*span));
      let red=0,white=0,run=0,windshield=0;
      if(y>=80){
        const trail=Math.round(150+.83*span*d);
        let gold=0;
        for(let x=trail-6;x<=trail+6;x++){
          const i=at(x,y),r=data[i],g=data[i+1],b=data[i+2];
          if(r>140&&g>100&&b<42)gold++;
        }
        if(gold>=1&&gold<=7)coins++;
      }
      for(let x=center-half;x<=center+half;x++){
        const i=at(x,y),r=data[i],g=data[i+1],b=data[i+2];
        if(r>122&&g<53&&b<58&&r-g>95)red++;
        if(r>=155&&g>=137&&b>=135&&Math.abs(r-b)<37)white++;
      }
      if(red>=3&&white>=2&&red+white>=half*.8)low=y;
      // A cab window appears well above its contact point on the tracks.
      // Its lateral displacement at a given image row is greater than
      // the displacement of a low fence at the same row.
      if(y<90){
        const front=Math.round(150+span*1.52*d);
        const radius=Math.max(5,Math.round(span*.42));
        for(let x=front-radius;x<=front+radius;x++){
          const i=at(x,y);
          if(data[i]<37&&data[i+1]<38&&data[i+2]<47)windshield=Math.max(windshield,++run);else run=0;
        }
      }
      if(windshield>=7){
        if(++darkRows>=4)train=y;
      }else darkRows=0;
      if(y<70)continue;
      let yellow=0,black=0,switches=0,last=0;
      const middle=Math.round(150+span*1.1*d);
      for(let x=middle-13;x<=middle+13;x++){
        const i=at(x,y),r=data[i],g=data[i+1],b=data[i+2];
        const shade=r>145&&g>100&&b<58?1:r<46&&g<46&&b<45?2:0;
        if(shade===1)yellow++;
        if(shade===2)black++;
        if(shade&&last&&shade!==last)switches++;
        last=shade;
      }
      if(yellow>=8&&black>=4&&switches>=3)high=y;
    }
    // A cab can have passed the runner while the train's flank is still
    // alongside. Look for its broad wall or windows against the near ties.
    let side=0;
    for(let y=107;y<129;y++){
      const x0=Math.round(150+.82*(y-55)*d);
      let wall=0;
      for(let x=x0-8;x<=x0+8;x++){
        const i=at(x,y),r=data[i],g=data[i+1],b=data[i+2];
        const ochre=(b<15&&r-g>35&&g-b>=29)||(b<44&&r-g>=58&&g-b>=65);
        if(ochre||(r<36&&g<38&&b<47)||b-r>=56||r-g>=80)wall++;
      }
      if(wall>=8)side++;
    }
    lanes.push({low,high,train,coins,side});
  }
  return {player,py,lanes,confirmed:supported.length===1};
}
function rail(){
  let last=-Infinity,previous,delay=0,landing=null;
  return (frame,locked,actor)=>{
    const view=railField(frame),seen=previous;
    previous=view&&{...view,at:frame.at};
    if(!view||!seen||view.player!==seen.player)return hold('waiting for the rail lane');
    const {player,lanes,py}=view,own=lanes[player+1],prior=seen.lanes[player+1];
    // The following camera can transiently put the cap across the
    // center lane during a side step. Check the actual landing first.
    if(landing!==null&&frame.at-last<520&&landing!==player)return hold('waiting for the next lane');
    // The camera and passing trains can occupy both automatic motion
    // slots. A player-specific pulse instead requires a unique cap,
    // shirt and pack in the same lane on two consecutive fresh views.
    const ready=actor ? view.confirmed&&seen.confirmed&&frame.at-seen.at<=120 : locked;
    if(!ready||frame.at-last<delay||py<95||py>110)return hold('waiting for runner lock');
    // Estimate approach in inverse depth. An accelerating scene may need
    // an earlier jump than a fixed image row alone would indicate.
    function imminent(y,before,min){
      if(before<65||y<=before||y<min)return false;
      const rate=(1/(before-55)-1/(y-55))/(frame.at-seen.at);
      return (1/(y-55)-1/65)/rate<380;
    }
    const keys=[];
    if(own.train>=(player&&lanes[1].train>=66?66:70)&&prior.train){
      const free=[-1,0,1].filter(i=>Math.abs(player-i)===1&&!lanes[i+1].train&&lanes[i+1].side<5);
      const risk=i=>Math.max(lanes[i+1].low,lanes[i+1].high+10);
      free.sort((a,b)=>risk(a)-risk(b));
      // When both nearby cabs block the route and there is time to
      // cross, aim for the far opening. Recheck the second move after
      // the camera settles. Never step into the side of another train.
      if(!free.length&&player&&own.train<=78&&prior.train>0&&
         lanes[1].train>=65&&lanes[1].train<=78&&lanes[1].side<5&&
         !lanes[1-player].train&&lanes[1-player].side<5)free.push(0);
      if(free.length){
        keys.push(free[0]<player?'left':'right');
        const next=lanes[free[0]+1];
        landing=free[0];
        if(next.low>=89)keys.push('up');
        else if(next.high>=80)keys.push('down');
      }
    }else if((own.low>=95&&prior.low>=78)||imminent(own.low,prior.low,95)||own.low>=90&&prior.low>=68&&own.low-prior.low>7)keys.push('up');
    else if((own.high>=82&&prior.high>=72)||imminent(own.high,prior.high,80))keys.push('down');
    if(!keys.length)return hold('no immediate obstacle');
    if(keys[0]==='up'||keys[0]==='down')landing=null;
    last=frame.at;delay=keys.some(k=>k==='up'||k==='down')?560:190;
    return keyPress(keys,58);
  };
}

// Map the checkered floor into a local ground plane around the marble.
// The camera follows the ball with a small velocity-dependent offset.
function course({data,width:w,height:h}){
  let x0=W,y0=H,x1=0,y1=0,count=0,sky=0;
  const mask=new Uint8Array(W*H),amber=new Uint16Array(H),cyan=new Uint16Array(H);
  const deckMass=new Uint16Array(H),deckSum=new Uint32Array(H);
  let postX=0,postCount=0,paint=0,gold=0,gx=0,gy=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=4*(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W));
    if(data[i+3]<200)return null;
    const r=data[i],g=data[i+1],b=data[i+2];
    if(Math.abs(r-201)<4&&Math.abs(g-212)<5&&Math.abs(b-226)<5)sky++;
    if(x>=128&&x<=172&&y>=84&&y<=121&&r>162&&r-g>30&&r-b>33){
      if(r>185&&g-b>27&&b<152&&!(Math.abs(r-218)<=2&&Math.abs(g-167)<=2&&Math.abs(b-55)<=2)){
        gold++;gx+=x;gy+=y;
      }
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);count++;
    }
    if(x>=70&&x<=230&&r>210&&r-g>7&&r-g<27&&g-b>15&&g-b<46){
      deckMass[y]++;deckSum[y]+=x;
      if(x>=120&&x<=180){amber[y]++;mask[y*W+x]=1;}
    }
    if(x>=120&&x<=180&&b-r>65&&b-g>30&&g>110)cyan[y]++;
    if(y>=50&&y<=132&&x>=78&&x<=222){
      if(r>154&&r-g>86&&r-b>81&&Math.abs(g-b)<22){mask[y*W+x]=1;paint++;}
      if(r<86&&g<79&&b<130&&b-g>23){postX+=x;postCount++;}
    }
    if((r>=219&&r<=233&&r-g>=2&&r-g<=6&&b>=224&&b<=231&&g-b<=1)||
       (r>76&&r<199&&b>=221&&b-r>=29&&b-g>15))mask[y*W+x]=1;
  }
  if(sky<5000||gold<21||gold>102)return null;
  const isolated=count>=29&&count<=149&&x1-x0<=15&&y1-y0<=15;
  const x=isolated?(x0+x1)/2:gx/gold,y=isolated?(y0+y1)/2:gy/gold;
  if(!isolated){x0=Math.round(x)-5;x1=x0+10;y0=Math.round(y)-5;y1=y0+10;}
  let support=0;
  for(let u=-12;u<=12;u++)for(let v=6;v<=15;v++)
    support+=mask[(Math.round(y)+v)*W+Math.round(x)+u];
  if(support<33)return null;
  let ferryTop=H,ferryBottom=0,pier=0,bank=H;
  for(let j=25;j<H;j++){
    if(amber[j]>12){ferryTop=Math.min(ferryTop,j);ferryBottom=j;}
    if(cyan[j]>10){if(j<ferryTop)pier=j;else bank=Math.min(bank,j);}
  }
  for(let j=y0-1;j<=y1+2;j++)for(let i=x0-1;i<=x1+1;i++)mask[j*W+i]=1;
  if(y<90||y>112)return null;
  const cols=67,rows=73,size=cols*rows,cx=33,cy=10,step=5;
  const distance=new Uint8Array(size);
  for(let row=1;row<rows-1;row++){
    const k=1/(1+(row-cy)*step/220),v=Math.round((y+16)*k-10);
    for(let col=1;col<cols-1;col++){
      const u=Math.round(150+(x-150+(col-cx)*step)*k);
      if(u<1||u>=W-1)continue;
      let yes=0;
      for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)yes+=mask[(v+j)*W+u+i];
      if(yes>=4)distance[row*cols+col]=32;
    }
  }
  for(let i=cols;i<size-cols;i++)
    if(distance[i])distance[i]=1+Math.min(distance[i-cols],distance[i-1]);
  for(let i=size-cols-1;i>=cols;i--)
    if(distance[i])distance[i]=Math.min(distance[i],1+distance[i+cols],1+distance[i+1]);
  let aligned=0;
  for(let j=76;j<=94;j++){
    let safe=0;
    for(let i=142;i<=157;i++)safe+=mask[j*W+i];
    if(safe>=12)aligned++;
  }
  const probe=Math.max(70,Math.min(93,bank-6));
  const deck=deckMass[probe]>=27?deckSum[probe]/deckMass[probe]-150:null;
  return {x,y,distance,cx,cy,cols,rows,step,pier,bank,ferryTop,ferryBottom,aligned,deck,post:paint>10&&postCount>16?postX/postCount:null};
}
// Forward and lateral passes find a connected path while penalizing
// patches with little clearance. The back pointers are local to one frame.
function planPath({distance:d,cx,cy,cols,rows,step}){
  const n=cols*rows,start=cy*cols+cx;
  const back=new Uint16Array(n),cost=new Float32Array(n).fill(1e8);
  if(!d[start])return null;
  let end=start,best=-Infinity;
  cost[start]=0;
  function relax(i,p){
    if(!d[i])return;
    const next=cost[p]+1+Math.max(0,4-d[i])**2*1.6;
    if(next<cost[i]){cost[i]=next;back[i]=p;}
  }
  for(let y=cy;y<rows-1;y++){
    const first=y*cols+1,last=first+cols-3;
    if(y>cy)for(let i=first;i<=last;i++)relax(i,i-cols);
    for(let i=first+1;i<=last;i++)relax(i,i-1);
    for(let i=last-1;i>=first;i--)relax(i,i+1);
    for(let i=first;i<=last;i++){
      const value=y*20-cost[i]+d[i]*2;
      if(value>best){best=value;end=i;}
    }
  }
  const route=[];
  for(let i=end;i!==start&&i&&route.length<n;i=back[i])route.push(i);
  if(!route.length||route.length===n)return null;
  const i=route[Math.max(0,route.length-8)];
  return {dx:(i%cols-cx)*step,dy:(Math.floor(i/cols)-cy)*step};
}
function marble(){
  let last;
  return (frame,locked)=>{
    const view=course(frame),seen=last;
    last=view&&{at:frame.at,deck:view.deck};
    if(!view||!seen||!locked)return hold('waiting for the visible floor');
    const target=planPath(view);
    if(!target)return hold('track continuation unclear');
    const vx=(view.x-149.5)*9,vy=(101.75-view.y)*17;
    const {pier,bank,ferryTop,ferryBottom,post}=view;
    if(ferryBottom>0&&ferryTop<119&&bank>=82){
      // Several side-moving decks form a long band. Advance while the
      // visible corridor to the next deck overlaps the current footprint.
      if(ferryBottom-ferryTop>.0037*(ferryTop+8)**2+15){
        if(bank<=109&&view.deck!==null&&seen.deck!==null){
          // A moving platform may leave the steering line while the
          // marble accelerates. Start while it still covers the landing.
          const rate=(view.deck-seen.deck)*1000/(frame.at-seen.at);
          const aim=view.deck+Math.max(-18,Math.min(18,rate*.35));
          if(Math.abs(aim)>17){
            if(vy>28)return keyPress(['down'],83);
            return hold('waiting for the landing');
          }
          if(Math.abs(view.deck)<20)return keyPress(['up'],167);
        }
        if(view.aligned>=13)return keyPress(['up'],175);
        if(vy>38)return keyPress(['down'],83);
        return hold('waiting for the next deck');
      }
      if(bank<=113&&ferryBottom<bank-3){
        if(bank>90&&vy>Math.max(14,(107-bank)*1.9))return keyPress(['down'],67);
        return bank<92&&vy<18?keyPress(['up'],83):hold('waiting for the platform');
      }
      if(pier>=ferryTop-4&&ferryTop>=65)return keyPress(['up'],142);
      if(ferryBottom>=88&&bank<=120&&ferryBottom>=bank-4)return keyPress(['up'],150);
      if(ferryBottom>=110&&ferryTop<=105)return hold('riding the platform');
    }
    if(post!==null&&Math.abs(post-150)<29){
      const offset=post-150;
      const keys=['up'];
      const turn=offset+15-vx;
      if(Math.abs(turn)>10)keys.push(turn<0?'left':'right');
      return keyPress(keys,keys.length>1?83:175);
    }
    const keys=[];
    const lateral=target.dx*.98-vx,forward=target.dy*1.14-vy;
    if(Math.abs(lateral)>9)keys.push(lateral<0?'left':'right');
    if(Math.abs(forward)>10)keys.push(forward<0?'down':'up');
    if(!keys.length)return hold('coasting');
    return keyPress(keys,100);
  };
}

// The same lookup drives dispatch and measurement. Never attribute a
// hand-written specialist to learned weights for the same activity.
function specialist(name){
  for(const [source,mod] of [
    ['game-lunar-policy.js',require('./game-lunar-policy')],
    ['game-racing-policy.js',require('./game-racing-policy')],
    ['game-motion-policy.js',require('./game-motion-policy')],
    ['game-tactics-policy.js',require('./game-tactics-policy')],
    ['game-rapid-policy.js',require('./game-rapid-policy')],
    ['game-navigation-policy.js',require('./game-navigation-policy')],
    ['game-puzzle-policy.js',require('./game-puzzle-policy')],
    ['game-flight-policy.js',require('./game-flight-policy')],
    ['game-exploration-policy.js',require('./game-exploration-policy')],
    ['game-path-policy.js',require('./game-path-policy')],
    ['game-aim-policy.js',require('./game-aim-policy')],
    ['game-forklift-policy.js',require('./game-forklift-policy')],
    ['game-claw-policy.js',require('./game-claw-policy')]
  ]){
    const create=mod.factoryFor(name);
    if(create)return {source,create};
  }
  return null;
}
function createVisualPolicy(name){
  if(name==='Coast Race')return wrap(coast);
  if(name==='Rail Runner')return wrap(rail);
  if(name==='Sky Marble')return wrap(marble);
  if(name==='City Shield'||name==='Missile Defense')return wrap(()=>intercept(name==='City Shield'));
  if(name==='Mole Patrol')return wrap(popups);
  if(name==='Bead Towers')return wrap(towers);
  if(name==='Four in a Row')return wrap(connect);
  const custom=specialist(name);
  return custom?wrap(custom.create):null;
}
// A passing train can hide a lane in under 100 ms. Request another
// observation sooner after a hold. Durations use 120 Hz physics ticks.
function observationTicks(name){
  return name==='Rail Runner'?4:12;
}
module.exports={createVisualPolicy,specialist,observationTicks};
