'use strict';
// Practice-only visual advisers. The caller validates the selected viewport,
// freshness, focus and action bounds. These functions only return inert data.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function keys(key,ms,rest){
  return {state:'suggest',kind:'keys',keys:[key],ms,rest,tentative:true};
}
function clamp(x,lo,hi){return Math.max(lo,Math.min(x,hi));}

// Work in the same reference coordinates as the existing practice profiles.
// Keep the original data when possible. A masked pixel invalidates the crop.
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

// The four dim columns have colored outlines on either side of the timing
// line. A moving tile spans several rows. A single outline never qualifies.
function stripe(c,r,g,b){
  if(c===0)return r>153&&r-g>70&&r-b>75;
  if(c===1)return r>150&&g>104&&g-b>62&&r-g>14;
  if(c===2)return g>127&&g-r>68&&g-b>18;
  return b>150&&b-g>56&&g-r>22;
}
function musicField(p){
  let outlines=0,dark=0;
  const notes=[];
  for(let c=0;c<4;c++){
    const cx=97+c*35;
    let top=-1,bottom=-1,start=0,run=0,note=-1;
    for(let y=48;y<=153;y++){
      let color=0;
      for(let x=cx-10,i=4*(W*y+cx-10);x<=cx+10;x++,i+=4){
        const r=p[i],g=p[i+1],b=p[i+2];
        if(stripe(c,r,g,b))color++;
        if(r<55&&g<62&&b<90)dark++;
      }
      if(color>=14){
        if(y>=128&&y<=132)top=y;
        if(y>=137&&y<=141)bottom=y;
        if(!run)start=y;
        run++;
      }else{
        if(run>=3&&run<=9)note=(start+y-1)/2-1;
        run=0;
      }
    }
    if(top>0&&bottom-top>=6)outlines++;
    notes.push(note);
  }
  return outlines>=3&&dark>4700?notes:null;
}
function fallingNotes(){
  const last=[-Infinity,-Infinity,-Infinity,-Infinity];
  let prev;
  return (p,at,locked)=>{
    const seen=prev,notes=musicField(p);
    prev=notes&&{at,notes};
    if(!notes||!seen||!locked)return hold('waiting for the note lanes');
    const dt=at-seen.at;
    let hit=-1,error=Infinity;
    for(let c=0;c<4;c++){
      const y=notes[c],old=seen.notes[c],speed=(y-old)/dt;
      if(old<48||speed<.025||speed>.19||at-last[c]<260)continue;
      // Trigger only on an approaching tile that has reached the shaded
      // strike region. A hold can defer the next observation by 100 ms.
      const distance=134.5-y;
      if(distance< -11.5||distance>Math.min(12.5,speed*145+1))continue;
      if(Math.abs(distance)<error){hit=c;error=Math.abs(distance);}
    }
    if(hit<0)return hold('no tile at the strike line');
    last[hit]=at;
    return keys('dfjk'[hit],42,25);
  };
}

// Classify only the cell interiors on the selected 24 by 12 board. Require
// the alternating grass pattern, a connected body, eyes and one red target.
const COLS=24,ROWS=12,COUNT=COLS*ROWS;
const step=[1,-1,COLS,-COLS],direction=['right','left','down','up'];
function adjacent(cell,d){
  if((d===0&&cell%COLS===COLS-1)||(d===1&&cell%COLS===0))return -1;
  const j=cell+step[d];
  return j<0||j>=COUNT?-1:j;
}
function readSnake(p){
  const pitch=(W-7)/COLS,body=new Uint8Array(COUNT);
  const grass=new Uint16Array(8),lightSum=new Float64Array(8);
  let head=-1,food=-1,occupied=0;
  for(let j=0;j<ROWS;j++)for(let i=0;i<COLS;i++){
    const id=j*COLS+i;
    const cx=Math.floor(W/2+(i+.5-COLS/2)*pitch),cy=Math.floor(H/2+(j+.5-ROWS/2)*pitch);
    let blue=0,red=0,eyes=0,light=0,n=0;
    for(let y=cy-4;y<=cy+4;y++)for(let x=cx-4,k=4*(y*W+cx-4);x<=cx+4;x++,k+=4){
      const r=p[k],g=p[k+1],b=p[k+2];
      if(g>r+22&&g>b+46){light+=g;n++;}
      if(b>r+72&&b>g+47&&b>100)blue++;
      if(r>g+55&&r>b+72&&r>106)red++;
      if(r>165&&g>170&&b>170)eyes++;
    }
    if(n>=50){
      const shade=(i+j)%2+(i>=COLS/2?2:0)+(j>=ROWS/2?4:0);
      grass[shade]++;lightSum[shade]+=light/n;
    }
    if(blue>=32){
      body[id]=1;occupied++;
      if(eyes>=4){
        if(head>=0)return null;
        head=id;
      }
    }
    if(red>=20){
      if(food>=0)return null;
      food=id;
    }
  }
  if(head<0||food<0||body[food]||occupied<3||occupied>90||Math.min(...grass)<16)return null;
  let sign=0;
  for(let k=0;k<8;k+=2){
    const difference=lightSum[k]/grass[k]-lightSum[k+1]/grass[k+1];
    if(Math.abs(difference)<5||difference*sign<0)return null;
    sign=Math.sign(difference);
  }
  const queue=[head],seen=body.slice();
  seen[head]=0;
  for(let i=0;i<queue.length;i++)for(let d=0;d<4;d++){
    const j=adjacent(queue[i],d);
    if(j>=0&&seen[j]){queue.push(j);seen[j]=0;}
  }
  return queue.length===occupied?{body,head,food,occupied}:null;
}

// A breadth-first search measures both the path to the visible target and
// the free area after each possible turn. Never guess which tail cell leaves.
function chooseTurn({head,food,body,occupied},forward){
  const q=new Uint16Array(COUNT),dist=new Int16Array(COUNT);
  let selected=-1,score=-Infinity;
  for(let d=0;d<4;d++){
    const next=adjacent(head,d);
    if(next<0||body[next])continue;
    q[0]=next;dist.fill(-1);dist[next]=0;
    let size=1;
    for(let i=0;i<size;i++)for(let k=0;k<4;k++){
      const j=adjacent(q[i],k);
      if(j<0||body[j]||dist[j]>=0)continue;
      dist[j]=dist[q[i]]+1;q[size++]=j;
    }
    const route=dist[food];
    let value=route<0?-COUNT:-route;
    if(size<occupied+2)value-=COUNT;
    value+=size*.0001+(step[d]===forward ? .1 : 0);
    if(value>score){selected=d;score=value;}
  }
  return selected;
}
function snake(){
  let prev,sent=-1;
  return (p,at,locked)=>{
    const seen=prev,view=readSnake(p);
    if(!view){prev=null;sent=-1;return hold('waiting for a connected board');}
    const {head}=view;
    const delta=seen?head-seen.head:0;
    prev={head,forward:delta||seen?.forward||0};
    if(!seen||!locked||delta&&!step.some((_,d)=>adjacent(seen.head,d)===head))return hold('waiting for the player');
    if(sent===head)return hold('waiting for the next square');
    const d=chooseTurn(view,prev.forward);
    if(d<0)return hold('no free neighbor');
    sent=head;
    if(step[d]===prev.forward)return hold('continuing safely');
    return keys(direction[d],50,0);
  };
}

// Extract the two paddle end caps and the compact bright ball. White text
// near the serve prompt has many separated pixels, so look for a tightly
// packed round component surrounded by a blue halo instead of a text row.
function paddleField(p){
  let left=W,right=-1,red=0;
  for(let x=0,i=4*(W*148);x<W;x++,i+=4){
    const r=p[i],g=p[i+1],b=p[i+2];
    if(r>155&&r>g+85&&g<138&&b<145){
      left=Math.min(x,left);right=x;red++;
    }
  }
  if(right-left<36||right-left>45||red<9||red>23)return null;
  let gray=0;
  for(let x=left+9;x<=right-9;x++){
    const i=4*(W*148+x),r=p[i],g=p[i+1],b=p[i+2];
    if(r>130&&b>=g&&g>=r&&b-r<50)gray++;
  }
  if(gray<16)return null;
  const bat=(left+right+1)/2;
  const blocks=[];
  for(let row=0;row<4;row++)for(let col=0;col<8;col++){
    const cx=35+33*col,cy=20+10*row;
    let colored=0;
    for(let y=cy-2;y<=cy+2;y++)for(let x=cx-9;x<=cx+9;x+=3){
      const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
      if(r>139&&r-b>50||g>123&&g-r>55&&g-b>15)colored++;
    }
    if(colored>=22)blocks.push({x:cx,y:cy});
  }
  if(!blocks.length)return null;
  let count=0,minX=W,maxX=0,minY=H,maxY=0,sx=0,sy=0;
  let prompt=0,low=W,high=0,near=0,nx=0,ny=0;
  function bright(i){
    const r=p[i],g=p[i+1],b=p[i+2];
    return r>=105&&g>=120&&b>=138&&b>=r-6&&b-r<=65&&g>=r-6&&g-r<=49;
  }
  for(let y=0;y<146;y++)for(let x=0,i=4*y*W;x<W;x++,i+=4){
    // The vignette near either wall dims a white ball without changing
    // its hue. Reject strongly saturated blocks and isolated stars.
    if(!bright(i))continue;
    if(!(x>0&&bright(i-4)||x<W-1&&bright(i+4)))continue;
    if(y>=94&&y<=107&&x>=117&&x<182){prompt++;low=Math.min(low,x);high=Math.max(high,x);}
    if(y>=140&&Math.abs(x-bat)<=4){near++;nx+=x;ny+=y;}
    count++;sx+=x;sy+=y;
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(y<minY)minY=y;if(y>maxY)maxY=y;
  }
  const serve=prompt>=18&&prompt<220&&high-low>28&&near>=11&&near<=40&&count===prompt+near;
  if(serve)return {x:nx/near+.5,y:ny/near+.5,bat,blocks,serve};
  if(count<11||count>40||maxX-minX>8||maxY-minY>8)return null;
  const x=sx/count+.5,y=sy/count+.5;
  let halo=0;
  for(const [dx,dy] of [[4,0],[-4,0],[0,4],[0,-4]]){
    const u=Math.floor(x)+dx,v=Math.floor(y)+dy;
    if(u<0||u>=W||v<0||v>=H)continue;
    const i=4*(W*v+u);
    if(p[i+2]>p[i]+42&&p[i+1]>p[i]+13&&p[i+2]>92)halo++;
  }
  return halo>=1?{x,y,bat,blocks,serve}:null;
}
// Reflect a projected center across both walls. This also handles a
// second bounce without hard-coding an assumed horizontal direction.
function reflect(x){
  const edge=3,span=W-2*edge;
  const phase=((x-edge)%(2*span)+2*span)%(2*span);
  return edge+Math.min(phase,2*span-phase);
}
function bricks(){
  let prev,canServe=true;
  return (p,at,locked)=>{
    const seen=prev,field=paddleField(p);
    if(!field){prev=null;return hold('waiting for the paddle and ball');}
    const {x,y,bat,blocks,serve}=field;
    prev={x,y,at,serve};
    if(!seen||!locked)return hold('waiting for a ball track');
    const dt=(at-seen.at)/1000;
    const vx=(x-seen.x)/dt,vy=(y-seen.y)/dt;
    function act(kind,target){
      return {state:'suggest',kind,keys:[],x:clamp(target,22,278),y:148,ms:kind==='click'?25:75,
        rest:kind==='click'?50:0,tentative:true};
    }
    // A stationary prompt must not cause repeated clicks if the first
    // suggestion was ignored. Rearm only after seeing the ball in play.
    if(!serve&&!seen.serve&&Math.hypot(vx,vy)>20)canServe=true;
    if(serve&&seen.serve&&canServe&&y>141&&y<145&&Math.abs(x-bat)<1.5&&Math.abs(vx)+Math.abs(vy)<5){
      canServe=false;return act('click',bat);
    }
    if(serve||seen.serve||vy<25||Math.hypot(vx,vy)>360)return hold('waiting for a descending ball');
    const eta=(143-y)/vy;
    if(eta<0||eta>.86)return hold('outside the return window');
    const meeting=reflect(x+vx*eta);
    // Angle the return toward a remaining colored tile. Preserve a generous
    // catch margin when the ball is moving quickly or heading near an edge.
    let slope=0,best=Infinity;
    for(const block of blocks){
      const angle=(block.x-meeting)/(143-block.y);
      const cost=Math.abs(angle)+.001*(143-block.y);
      if(cost<best){best=cost;slope=angle;}
    }
    const offset=clamp(slope*16,-12,12);
    const target=clamp(meeting-offset,22,278);
    if(Math.abs(target-bat)<1.25)return hold('paddle already aligned');
    return act('move',target);
  };
}

function factoryFor(name){
  const create=name==='Falling Notes'?fallingNotes:name==='Snake'?snake:name==='Brick Breaker'?bricks:null;
  if(!create)return null;
  return ()=>{
    let advise=create();
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();return hold('masked practice view');}
      return advise(p,frame.at,locked);
    };
  };
}
module.exports={factoryFor};
