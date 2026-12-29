'use strict';
// Inert, practice-only key suggestions from the selected 300 x 160 crop.
// No screen access, dispatch, simulator, game result or random seed.
const W=300,H=160;
const hold=reason=>({state:'hold',reason});
function press(key,ms=50,rest=50){
  return {state:'suggest',kind:'keys',keys:Array.isArray(key)?key:[key],ms,rest,tentative:true};
}
const directions=['left','right','up','down'];
function pixels({width:w,height:h,data}){
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)return null;
  if(w===W&&h===H)return data;
  const p=new Uint8ClampedArray(4*W*H);
  for(let y=0,d=0;y<H;y++){
    const row=w*Math.floor((y+.5)*h/H);
    for(let x=0;x<W;x++,d+=4){
      const i=4*(row+Math.floor((x+.5)*w/W));
      p[d]=data[i];p[d+1]=data[i+1];p[d+2]=data[i+2];
    }
  }
  return p;
}
function color(p,x,y,r=1){
  const u=Math.floor(x)-r,v=Math.floor(y)-r,n=2*r+1;
  let a=0,b=0,c=0;
  for(let j=0;j<n;j++){
    for(let k=0,i=4*((v+j)*W+u);k<n;k++,i+=4){
      a+=p[i];b+=p[i+1];c+=p[i+2];
    }
  }
  return [a/(n*n),b/(n*n),c/(n*n)];
}
function grid(width,height){
  const size=width*height,steps=[-1,1,-width,width];
  function next(i,d){
    const j=i+steps[d];
    return j>=0&&j<size&&(d>1||Math.floor(j/width)===Math.floor(i/width))?j:-1;
  }
  function distance(i,j){
    return Math.abs(i%width-j%width)+Math.abs(Math.floor(i/width)-Math.floor(j/width));
  }
  return {size,next,distance};
}

// Look for tread pixels to separate tanks from red walls and projectile
// glows. The route cost prices cover differently from solid steel.
function tankBattle(){
  const {size,next,distance}=grid(20,10);
  return p=>{
    let facing=-1;
    const board=new Uint8Array(size),enemies=[],shots=[];
    let actor=-1,ground=0,steel=0;
    for(let i=0;i<size;i++){
      const x=7+15*(i%20),y=12+15*Math.floor(i/20);
      const [r,g,b]=color(p,x,y,4);
      const center=4*(y*W+x);
      if(p[center]>90&&p[center]<167&&p[center+1]<48&&p[center+2]<69&&
         p[center+8]>188&&p[center+8]>p[center+9]+82)shots.push(i);
      if(g>r+27&&g>b+17&&b>55){
        if(actor!==-1)return hold('multiple tank markers');
        // Read the barrel again after every move and respawn. A previous
        // direction request is not evidence that the tank actually turned.
        if(Math.min(...color(p,x,y,0))<146)return hold('unclear tank marker');
        for(let d=0;d<4;d++){
          const [u,v,w]=color(p,x+[-5,5,0,0][d],y+[0,0,-5,5][d],0);
          if(w>u+14&&v>u+2&&w>v+8&&w>66&&w<131){
            if(facing>=0)return hold('uncertain barrel');
            facing=d;
          }
        }
        actor=i;continue;
      }
      if(b>r+15&&g>112&&g>r){steel++;board[i]=2;continue;}
      if(r>g+48&&g<110){
        let dark=0,red=0;
        for(let v=-5;v<=5;v++){
          for(let u=-5,j=4*((v+y)*W+x-5);u<=5;u++,j+=4){
            if(p[j]<84&&p[j+1]<69&&p[j+2]<76)dark++;
            if(p[j]>151&&p[j]>p[j+1]+87&&p[j+2]>p[j+1]-7)red++;
          }
        }
        if(dark>=21&&red>=5){enemies.push(i);board[i]=3;}
        else board[i]=1;
      }else if(r>145&&g>115&&b<178&&r>b+25){
        ground++;
      }
    }
    if(actor<0||facing<0||!enemies.length||enemies.length>14||ground<105||steel<1)
      return hold('missing tank, rival or terrain');
    const aligned=(i,j)=>i%20===j%20||Math.floor(i/20)===Math.floor(j/20);
    const risk=i=>shots.reduce((v,j)=>v+(aligned(i,j)&&distance(i,j)<5?10:0),0);
    // A shell crosses several squares between two actions. Leave its row
    // or column now rather than waiting until its center reaches the tank.
    if(risk(actor)){
      let move=-1,best=Infinity;
      for(let d=0;d<4;d++){
        const j=next(actor,d);
        if(j<0||board[j])continue;
        const cost=risk(j)+enemies.reduce((s,k)=>s+(distance(k,j)<2?7:aligned(k,j)?2:0),0);
        if(cost<best){best=cost;move=d;}
      }
      if(move>=0&&best<10)return press(directions[move],92,33);
      const gap=i=>Math.min(...shots.map(j=>distance(i,j)));
      for(let d=0;d<4;d++){
        const j=next(actor,d);
        if(j>=0&&!board[j]&&gap(j)>gap(actor))return press(directions[d],92,33);
      }
    }
    // Compare all paths up to their first clear firing lane. Reroute
    // immediately when an enemy moves or a newly opened lane appears.
    const costs=new Float64Array(size).fill(Infinity),first=new Int8Array(size);
    const done=new Uint8Array(size);
    costs[actor]=0;first[actor]=-1;
    let best=Infinity,move=-1,shoot=false;
    for(let step=0;step<size;step++){
      let i=-1;
      for(let j=0;j<size;j++)if(!done[j]&&costs[j]<best&&(i<0||costs[j]<costs[i]))i=j;
      if(i<0)break;
      done[i]=1;
      for(let d=0;d<4;d++){
        let range=0,walls=0;
        for(let j=next(i,d);j>=0&&board[j]!==2;j=next(j,d)){
          range++;
          if(board[j]===1)walls++;
          if(board[j]!==3)continue;
          const cost=costs[i]+.65*range+walls*3+(range<=2?0:risk(i));
          if(cost<best){
            best=cost;move=i===actor?d:first[i];shoot=i===actor||board[next(actor,move)]===1;
          }
          break;
        }
        const j=next(i,d);
        if(j<0||board[j]>=2||done[j])continue;
        const cost=costs[i]+1+(board[j]===1?2:0)+risk(j);
        if(cost<costs[j]){costs[j]=cost;first[j]=i===actor?d:first[i];}
      }
    }
    if(move<0)return hold('no visible firing lane');
    if(shoot&&facing===move)return press('space',75,33);
    const dir=directions[move];
    return press(shoot?[dir,'space']:dir,92,42);
  };
}

// Plan a safe exit before suggesting a bomb. The danger map stops at
// pillars and the first crate. Observe it afresh before every step.
function bombHunter(){
  const {size,next,distance}=grid(17,9);
  let plant=null;
  return (p,at)=>{
    const board=new Uint8Array(size),monsters=[],gems=[],bombs=[];
    let actor=-1,grass=0,flash=false;
    for(let i=0;i<size;i++){
      const col=i%17,row=Math.floor(i/17),x=14+17*col,y=12+17*row;
      const [r,g,b]=color(p,x,y,4);
      if(!col||!row||col===16||row===8||(!(col%2)&&!(row%2))){
        if(b<104||b<r+18||b<g+10||r<78)return hold('missing maze pillar');
        board[i]=1;continue;
      }
      const [u,v,w]=color(p,x,y+2);
      if(w>142&&w>v+52&&v>u+23&&u<92){
        const [capR,capG,capB]=color(p,x,y-6);
        if(actor!==-1||capR<138||capR<capG+18||capG<capB+45)return hold('unclear hunter marker');
        actor=i;
        if(Math.max(...color(p,x+4,y,0))<80&&Math.max(...color(p,x-4,y,0))<128){
          board[i]=3;bombs.push(i);
        }
        continue;
      }
      if(r>g+28&&g>b+22&&r>110&&r<192){board[i]=2;continue;}
      if(g>r+31&&g>b+43){grass++;continue;}
      if(r<102&&g<106&&b<117){
        const q=color(p,x+3,y+2);
        if(Math.max(...q)<94){board[i]=3;bombs.push(i);continue;}
      }
      if(b>r+25&&b>g+34){monsters.push(i);board[i]=4;continue;}
      if(r>160&&r>g+43&&b>g&&w>v+23&&u>v+65){gems.push(i);continue;}
      if(r>180&&g>115){flash=true;continue;}
      let purple=0;
      for(let j=y-6;j<=y+6;j++)for(let k=4*(j*W+x-6);k<=4*(j*W+x+6);k+=4)
        if(p[k+2]>p[k+1]+62&&p[k+2]>p[k]+20&&p[k+2]>135)purple++;
      if(purple>=5){board[i]=4;monsters.push(i);continue;}
      return hold('unsure of maze square');
    }
    if(grass<15||bombs.length>1||flash)return hold('unclear maze or blast');
    if(actor<0){
      // A newly planted bomb temporarily covers the hunter. Resolve that
      // occlusion only at the same observed square, never by dead reckoning.
      if(plant&&at-plant.at<410&&bombs[0]===plant.square)actor=plant.square;
      else return hold('hunter not visible');
    }else if(plant&&plant.square===actor&&!bombs.length){
      return hold('waiting for placement');
    }else plant=null;
    function blast(start,pending){
      const danger=new Set([start]);
      let count=0,opens=0;
      for(let d=0;d<4;d++){
        let j=start;
        for(let k=0;k<2;k++){
          j=next(j,d);
          if(j<0||board[j]===1)break;
          danger.add(j);
          if(board[j]===2){
            if(!pending?.has(j)){
              count++;
              // Crates next to other crates can open a new firing lane.
              const adjacent=[0,1,2,3].filter(t=>board[next(j,t)]===2).length;
              opens=Math.max(opens,adjacent);
            }
            break;
          }
        }
      }
      return {danger,count,opens};
    }
    const threat=i=>monsters.some(j=>distance(i,j)<2);
    // Require one more square of clearance while choosing a new site.
    // Once the fuse is burning, accept any currently safe exit.
    function escape(start,danger,planning=false){
      const queue=[{i:start,first:-1,depth:0}],seen=new Set([start]);
      for(const {i,first,depth} of queue){
        if(first>=0&&!danger.has(i)&&!threat(i))return first;
        if(depth>=4)continue;
        for(let d=0;d<4;d++){
          const j=next(i,d);
          if(j<0||board[j]||seen.has(j)||threat(j))continue;
          if(!danger.has(start)&&danger.has(j))continue;
          if(planning&&monsters.some(k=>distance(j,k)<=2))continue;
          seen.add(j);queue.push({i:j,first:depth?first:d,depth:depth+1});
        }
      }
      return -1;
    }
    const pending=bombs.length?blast(bombs[0]).danger:null;
    if(pending&&(pending.has(actor)||threat(actor))){
      const d=escape(actor,pending);
      return d>=0?press(directions[d],100,33):hold('escape blocked');
    }
    // While waiting, collect a visible gem or approach a second site
    // without entering the active blast area or double-counting crates.
    const queue=[{i:actor,first:-1,depth:0}],seen=new Set([actor]);
    let best=-Infinity,move=-1;
    for(const {i,first,depth} of queue){
      if(gems.includes(i)&&first>=0)return press(directions[first],100,33);
      const {count,danger,opens}=blast(i,pending),value=8*count+4*opens-depth;
      if(count&&value>best&&!threat(i)&&escape(i,danger,true)>=0){
        move=first;best=value;
      }
      for(let d=0;d<4;d++){
        const j=next(i,d);
        if(j<0||board[j]||seen.has(j)||threat(j)||pending?.has(j))continue;
        seen.add(j);queue.push({i:j,first:depth?first:d,depth:depth+1});
      }
    }
    if(move>=0)return press(directions[move],100,33);
    if(pending)return hold('waiting outside blast');
    if(best===-Infinity)return hold('no supported route');
    plant={at,square:actor};
    return press('space',50,50);
  };
}

// Look ahead from a dead end, including bends, to the first junction.
// A runner cannot evade a guard along a single long passage. Wait for
// the guard to leave unless a nearer gem can be collected first.
function patrolInPassage(actor,board,gems,guards,next){
  let cell=actor,last=-1,blocked=false;
  for(let steps=0;steps<board.length;steps++){
    let exit=-1;
    for(let d=0;d<4;d++){
      const j=next(cell,d);
      if(j<0||board[j]||j===last)continue;
      if(exit>=0)return steps>=7&&blocked;
      exit=j;
    }
    if(exit<0)return false;
    last=cell;cell=exit;
    if(guards.includes(cell))blocked=true;
    if(!blocked&&gems.includes(cell))return false;
  }
  return false;
}

// Pick a route through visible corridors. A later directional suggestion
// queues the next turn. Penalize both guards and recently repeated edges.
function mazeHeist(){
  const {size,next,distance}=grid(21,11);
  const visits=new Uint8Array(4*size);
  let previous=-1;
  return p=>{
    const board=new Uint8Array(size),gems=[],guards=[];
    let walls=0,left=W,right=0,top=H,bottom=0,ax=0,ay=0,n=0;
    for(let y=13;y<145;y++)for(let x=14,j=4*(W*y+14);x<286;x++,j+=4){
      const r=p[j],g=p[j+1],b=p[j+2];
      if(r>143&&r-g>54&&g-b>26&&g>74&&b<71){
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
        ax+=x;ay+=y;n++;
      }else if(r>146&&r-g>92&&Math.abs(g-b)<18&&g<94){
        const i=Math.round((x-10)/14)+21*Math.round((y-5)/14);
        if(!guards.includes(i))guards.push(i);
      }
    }
    if(n<5||n>40||right-left>7||bottom-top>6||!guards.length||guards.length>9)
      return hold('unconfirmed runner or patrol');
    const actor=Math.round((ax/n-9.5)/14)+21*Math.round((ay/n-11)/14);
    for(let i=0;i<size;i++){
      const col=i%21,row=Math.floor(i/21),x=10+14*col,y=10+14*row;
      let dark=0;
      for(const dx of [-5,5])for(const dy of [-5,5]){
        const [r,g,b]=color(p,x+dx,y+dy,0);
        if(r<132&&g<130&&b<145)dark++;
      }
      if(dark===4){
        board[i]=1;walls++;
      }else{
        if(!col||!row||col===20||row===10)return hold('missing maze boundary');
        const [r,g,b]=color(p,x,y,2);
        if(g>r+44&&b>r+25&&g>130&&i!==actor)gems.push(i);
      }
    }
    if(walls<85||walls>156||board[actor]||!gems.length||gems.length>12)
      return hold('unclear heist map');
    if(patrolInPassage(actor,board,gems,guards,next))return hold('waiting for the passage');
    if(previous!==actor){
      for(let d=0;d<4;d++)if(previous>=0&&next(previous,d)===actor){
        const edge=4*previous+d;visits[edge]=Math.min(16,visits[edge]+1);
      }
      previous=actor;
    }
    const costs=new Float64Array(size).fill(Infinity),first=new Int8Array(size);
    const done=new Uint8Array(size);
    costs[actor]=0;
    for(let step=0;step<size;step++){
      let i=-1;
      for(let j=0;j<size;j++)if(!done[j]&&costs[j]<(i<0?Infinity:costs[i]))i=j;
      if(i<0)break;
      if(gems.includes(i))return press(directions[first[i]],58,33);
      done[i]=1;
      for(let d=0;d<4;d++){
        const j=next(i,d);
        if(j<0||board[j]||done[j])continue;
        const near=Math.min(...guards.map(k=>distance(j,k)));
        const risk=near===0?16:near===1?6:near===2?1:0;
        const cost=costs[i]+1+.65*visits[4*i+d]+risk;
        if(cost<costs[j]){costs[j]=cost;first[j]=i===actor?d:first[i];}
      }
    }
    return hold('no supported heist route');
  };
}

// Calibrated optical character reader. The 25 lowercase prototypes below
// summarize stroke geometry from visible practice samples. No complete
// words are stored. No key is proposed for a low-confidence match.
// Estimate ascenders, descenders, lateral bias and spread around the baseline.

function panels(p){
  const found=[],seen=new Uint8Array(W*146),queue=new Uint16Array(seen.length);
  for(let i=0;i<seen.length;i++)if(p[4*i]>110&&p[4*i+1]>118&&p[4*i+2]>75)seen[i]=1;
  for(let i=0;i<seen.length;i++){
    if(!seen[i])continue;
    let end=1;queue[0]=i;seen[i]=0;
    let left=W,right=0,top=H,bottom=0;
    for(let q=0;q<end;q++){
      const k=queue[q],x=k%W,y=Math.floor(k/W);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(seen[k-W]){queue[end++]=k-W;seen[k-W]=0;}
      if(x>0&&seen[k-1]){queue[end++]=k-1;seen[k-1]=0;}
      if(x<W-1&&seen[k+1]){queue[end++]=k+1;seen[k+1]=0;}
      if(seen[k+W]){queue[end++]=k+W;seen[k+W]=0;}
    }
    const w=right-left+1,h=bottom-top+1;
    if(left<1||right>=W-1||w<34||w>44||h<12||h>15||top<1||bottom>=145||end<235)continue;
    let x=0,hot=0,cold=0;
    for(let y=top+3;y<top+8;y++){
      let l=left-1,r=right+1;
      while(l<right&&p[4*(y*W+l)+1]<130)l++;
      while(r>left&&p[4*(y*W+r)+1]<130)r--;
      x+=(l+r+1)/2;
      const tint=p[4*(y*W+l)]-p[4*(y*W+l)+2];
      if(tint>30)hot++;
      if(tint<0)cold++;
    }
    if(hot<3&&cold<3)continue;
    const y=(top+bottom+1)/2;
    if(x/5>=18&&x/5<W-18)found.push({x:x/5,y,hot:hot>=3,n:w>=39?6:5});
  }
  return found.sort((a,b)=>a.y-b.y);
}

function letters(p,{x,y,n}){
  // The card has a gradient and a different tint during typing.
  // Estimate its local brightness before measuring stroke weight.
  const pitch=5.21;
  const bg=new Uint8Array(W),mid=Math.floor(y);
  for(let i=Math.floor(x-17);i<=x+17;i++){
    let max=0;
    for(let j=mid-5;j<=mid+4;j++)for(let q=i-1;q<=i+1;q++)max=Math.max(max,p[4*(j*W+q)+1]);
    if(max<109)return null;
    bg[i]=max;
  }
  const ink=(i,j)=>Math.max(0,Math.min(1,(.83*bg[i]-p[4*(j*W+i)+1])/(bg[i]*.64)));
  let base=-1,best=0;
  const start=Math.round(x-n*pitch/2),end=Math.round(x+n*pitch/2);
  for(let m=Math.floor(y)-1;m<=Math.floor(y)+1;m++){
    let dark=0;
    for(let i=start;i<end;i++)for(let j=m-2;j<=m+2;j++)dark+=ink(i,j);
    if(dark>best){best=dark;base=m;}
  }
  if(best<4||base<5||base>140)return null;
  const out=[];
  for(let k=0;k<n;k++){
    const c=x+(k-(n-1)/2)*pitch;
    const moments=new Array(17).fill(0);
    for(let i=Math.floor(c-pitch/2);i<Math.ceil(c+pitch/2);i++){
      const dx=i+.5-c;
      const weight=Math.max(0,Math.min(1,pitch/2+.5-Math.abs(dx)));
      for(let j=-4;j<=4;j++){
        const a=weight*ink(i,base+j),idx=Math.max(0,Math.min(6,j+3));
        moments[idx]+=a;
        moments[7+idx]+=a*dx/1.6;
        if(j>=-2&&j<=2)moments[15+Math.sign(j)]+=a*(Math.abs(dx)-1.2);
      }
    }
    out.push(moments);
  }
  return out;
}

// Per-letter median moments, quantized at 20 units per stroke.
const alphabet={
  a:[0,46,21,59,44,56,9,0,0,15,12,0,7,0,-19,-15,0],
  b:[32,46,44,38,44,50,1,-26,-2,4,6,3,-3,0,-13,9,-11],
  c:[0,39,23,21,25,43,2,0,8,-12,-14,-12,8,0,-24,1,-25],
  d:[34,48,45,38,42,52,0,28,8,-1,-2,-1,8,0,-11,9,-8],
  e:[0,35,35,69,18,43,0,0,3,1,2,-13,10,0,-15,-11,-17],
  f:[52,66,19,19,20,21,3,15,1,0,0,-1,-2,2,-46,-19,-40],
  g:[0,48,44,36,44,50,68,0,8,1,-2,0,7,8,-11,8,-11],
  h:[29,44,41,37,38,39,1,-23,-7,-2,1,2,1,1,-17,2,4],
  i:[15,40,18,18,19,79,7,2,-11,2,2,2,11,0,-35,-14,-28],
  j:[20,43,20,20,21,21,69,5,-5,5,5,5,5,-11,-41,-14,-29],
  k:[38,38,41,46,40,40,0,-27,-1,-14,-15,-5,2,0,-15,-17,0],
  l:[58,17,18,19,20,40,0,-25,-3,-3,-4,-2,20,0,-28,-14,-25],
  m:[0,54,46,44,45,47,2,0,-5,5,3,3,2,-1,-6,3,6],
  n:[0,45,39,36,37,38,0,0,-3,-1,1,1,1,0,-16,2,4],
  o:[0,35,37,35,37,36,0,0,1,-2,1,-1,1,0,-17,11,-16],
  p:[0,47,40,38,46,52,41,0,-5,3,4,2,-4,-31,-8,9,-10],
  q:[0,46,40,34,44,51,42,0,8,4,1,4,10,37,-10,7,-11],
  r:[0,47,22,19,19,20,0,0,15,-7,-8,-7,-7,0,-22,-9,-18],
  s:[0,41,22,41,22,50,2,0,3,-14,3,14,0,0,-26,-20,-20],
  t:[18,71,16,17,19,36,0,-2,-3,-1,-2,-1,18,0,-33,-14,-31],
  u:[0,36,37,38,43,53,11,0,3,3,3,3,9,0,4,2,-15],
  v:[0,32,35,34,34,31,1,0,-1,1,-2,-1,-1,1,7,-10,-42],
  w:[0,21,31,48,49,44,1,0,0,3,2,2,-1,1,22,-6,-8],
  y:[0,36,34,35,37,24,53,0,-3,2,-1,-2,-1,-25,11,-12,-46],
  z:[0,62,19,20,20,67,1,0,12,10,2,-6,6,1,-21,-14,-31],
};

function classify(a){
  let first=Infinity,next=Infinity,key='';
  for(const [letter,expected] of Object.entries(alphabet)){
    // Reduce sensitivity to the horizontal subpixel phase of the glyph.
    let offset=0;
    for(let i=8;i<13;i++)offset+=a[i]-expected[i]/20;
    let cost=0;
    for(let i=0;i<17;i++){
      let d=a[i]-expected[i]/20;
      if(i>=8&&i<13)d-=.15*offset;
      if(i===14)d*=1.65;
      cost+=d*d;
    }
    if(cost<first){next=first;first=cost;key=letter;}
    else next=Math.min(next,cost);
  }
  return {key,first,next};
}

function typingDefense(){
  let last;
  return (p,at)=>{
    for(let x=6;x<295;x+=71){
      const [r,g,b]=color(p,x,147,0);
      if(r<132||r<g+61||r<b+55){last=null;return hold('missing defense line');}
    }
    const cards=panels(p),active=cards.filter(b=>b.hot);
    if(active.length>1||cards.length>9){last=null;return hold('ambiguous falling target');}
    for(const box of active.length?active:cards.reverse()){
      const same=last&&Math.abs(last.x-box.x)<=1&&last.n===box.n&&
        box.y>=last.y&&box.y-last.y<4&&at-last.at>=35&&at-last.at<=200;
      // The lock tint changes the measured edge by half a pixel. Reuse
      // the horizontal alignment only while the same card falls in view.
      if(same)box.x=last.x;
      const glyphs=letters(p,box);
      if(!glyphs)continue;
      const legible=a=>a[1]+a[2]+a[3]+a[4]+a[5]>2.5;
      const index=glyphs.findIndex(legible);
      if(index<0||!!index!==box.hot||!glyphs.slice(index).every(legible))continue;
      const {key,first,next}=classify(glyphs[index]);
      if(first>4||first>.78*next)continue;
      const seen=same&&box.y>last.y&&
        (last.index===index&&last.key===key||last.sent&&index===last.index+1);
      const waiting=same&&last.sent&&index===last.index;
      last={...box,index,key,at,sent:!!waiting};
      if(waiting)return hold('waiting for visible letter progress');
      if(!seen)return hold('confirm falling letter');
      last.sent=true;
      return press(key,58,42);
    }
    last=null;
    return hold('no readable falling letter');
  };
}

// Wrap each adviser in a fresh session. The caller also renews the factory
// on a viewport change, a bad frame or a discontinuity over 200 ms.
function factoryFor(name){
  const make=name==='Tank Battle'?tankBattle:name==='Bomb Hunter'?bombHunter:
    name==='Maze Heist'?mazeHeist:name==='Typing Defense'?typingDefense:null;
  if(!make)return null;
  return ()=>{
    let advise=make();
    return (frame,locked)=>{
      const p=locked===true&&pixels(frame);
      if(!p){advise=make();return hold('unconfirmed practice view');}
      return advise(p,frame.at);
    };
  };
}
module.exports={factoryFor};
