'use strict';
// Local visual advisers for explicitly selected practice titles. Coordinates refer to the current crop.
// The caller owns focus, lock, frame-age, scope and endpoint validation.
const W=300,H=160;
const hold=reason=>({state:'hold',reason});
const click=(x,y)=>({state:'suggest',kind:'click',keys:[],x,y,ms:42,rest:58,tentative:true});
const key=k=>({state:'suggest',kind:'keys',keys:[k],ms:42,rest:42,tentative:true});
const directions=['left','right','up','down'];
// The visual-policy wrapper already validates the RGBA dimensions and time.
// A masked sample invalidates any pending click and its inferred board.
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
function gridPoint(i,columns,x,y,pitch){
  return [x+pitch*(i%columns),y+pitch*Math.floor(i/columns)];
}
function signature(board){return String.fromCharCode(...board);}

// Dark Maze. Retain the walkable graph observed by torchlight, never infer
// walls beyond the four nearby squares. Explore by shortest visible route.
const mazePoint=i=>gridPoint(i,21,7.5,8.75,14.25);
const mazeMoves=[-1,1,-21,21];
function torch(p){
  let dark=0,player=-1;
  for(let i=0;i<231;i++){
    const [x,y]=mazePoint(i);
    const [r,g,b]=color(p,x,y+1);
    if(Math.max(r,g,b)<35)dark++;
    if(b-r<59||b-g<40||b<135)continue;
    const [u,v,w]=color(p,x+5,y-4);
    if(u<148||v<101||u-w<62)continue;
    if(player>=0||i<21||i>=210||i%21===0||i%21===20)return -1;
    player=i;
  }
  return dark>198?player:-1;
}
function nearby(p,i){
  const [x,y]=mazePoint(i);
  const mid=color(p,x,y,2),floor=color(p,x,y+5),a=color(p,x-4,y+4),b=color(p,x+4,y+4);
  const [r,g,c]=mid;
  if(Math.max(r,g,c)<37)return 0;
  if(r>115&&r-g>38&&g-c>28)return 4;  // bronze door
  if(g>130&&g-r>37&&g-c>36)return 5;  // green door
  if(g>130&&g-r>37&&c>=g-18)return 3; // crystal
  const light=[floor[0],a[0],b[0]].sort((u,v)=>u-v)[1];
  if(light>91)return 2;
  if(light<89&&g>42)return 1;
  return 0;
}
function maze(){
  const map=new Uint8Array(231),visited=map.slice();
  const crystals=new Set();
  let prev=-1,expected=-1,issued=0,door=-1;
  return (p,at)=>{
    const me=torch(p);
    if(me<0)return hold('waiting for the torch');
    if(prev>=0&&me!==expected){
      if(me!==prev)return hold('unexpected maze position');
      if(at-issued<155)return hold('waiting for the step');
      map[expected]=1;
    }
    const seen=mazeMoves.map(d=>nearby(p,me+d));
    if(seen.includes(0))return hold('incomplete torch view');
    for(let d=0;d<4;d++){
      const i=me+mazeMoves[d];
      if((i<21||i>=210||i%21===0||i%21===20)&&seen[d]!==1)return hold('unconfirmed maze edge');
    }
    if(map[me]===3)crystals.add(me);
    visited[me]=1;
    if(!map[me])map[me]=2;
    for(let d=0;d<4;d++){
      const i=me+mazeMoves[d];
      if(seen[d]>=4)door=i;
      if(!map[i]||seen[d]===5)map[i]=seen[d];
    }
    const exit=door>=0&&(crystals.size===3||map[door]===5);
    if(exit&&me===door)return hold('arrived at the door');
    const queue=[me],first=new Int8Array(231);
    first.fill(-1);first[me]=4;
    for(let n=0;n<queue.length;n++){
      const cell=queue[n];
      if(exit?cell===door:!visited[cell]){
        const d=first[cell];
        prev=me;expected=me+mazeMoves[d];issued=at;
        return key(directions[d]);
      }
      for(let d=0;d<4;d++){
        const i=cell+mazeMoves[d];
        if(!(map[i]>=2)||first[i]>=0)continue;
        queue.push(i);first[i]=n===0?d:first[cell];
      }
    }
    return hold('no unexplored route');
  };
}

// Confirm a fully enclosed dungeon, one blue explorer, distinct stairs
// and the visible equipment. Only propose the next step or adjacent attack.
const roomPoint=i=>gridPoint(i,19,10.5,10.25,15.5);
const roomMoves=[-1,1,-19,19];
// Blade brightness varies during animation. A silver diagonal and bronze
// hilt together identify it even when the middle loses its blue tint.
function blade(p,x,y){
  const [r,g,b]=color(p,x+3,y-3),[u,v,w]=color(p,x-3,y+3);
  return g>133&&b>151&&b>r+15&&u>88&&u>w+23&&u>v+9;
}
function room(p){
  const cells=new Uint8Array(190),foes=[],health=[];
  let player=-1,stairs=-1,token=-1,sword=-1,locked=false,walls=0;
  for(let i=0;i<190;i++){
    const [x,y]=roomPoint(i),[r,g,b]=color(p,x,y,2),z=color(p,x,y+6)[2];
    const edge=i<19||i>=171||i%19===0||i%19===18;
    if(edge){
      if(z>80||(r>136&&!(r>g+18&&g>b+32))||b<48)return null;
      cells[i]=1;walls++;continue;
    }
    const [a,c,d]=color(p,x,y+1);
    let hp=0;
    for(let dx=-5;dx<=5;dx++){
      const k=4*(W*Math.floor(y-7)+Math.floor(x+dx));
      if(p[k]>155&&p[k]-p[k+1]>60&&p[k+1]>62)hp++;
    }
    if(d-a>70&&d-c>48&&d>145){
      if(player>=0)return null;
      player=i;cells[i]=2;
    }else if(hp||(g>r+44&&g>b+35&&g>141)||(b>146&&b-g>36&&b-r>18&&r>94)){
      cells[i]=3;foes.push(i);health.push(hp);
    }else if(z>73&&r>170&&g>132&&g-b>71){
      if(token>=0)return null;
      token=i;cells[i]=4;
    }else if(r>164&&r-g>63&&b>78){
      cells[i]=6;
    }else if(r>125&&((g>148&&b>153&&b>r+12)||(g>145&&b>148&&blade(p,x,y)))){
      if(sword>=0)return null;
      sword=i;cells[i]=7;
    }else if(z<73||r<93){
      const high=color(p,x-3,y-5,0),low=color(p,x-3,y+5,0);
      if(high[2]>138&&high[2]-high[0]>21&&low[2]<81&&low[2]-low[0]>21){
        if(stairs>=0)return null;
        stairs=i;cells[i]=5;
        const [u,v,w]=color(p,x+3,y+4);
        locked=u>127&&v>96&&u-w>61;
      }else{cells[i]=1;walls++;}
    }else if(b<64||r>170||Math.abs(r-g)>49)return null;
  }
  if(player<0||walls<64||foes.length>16)return null;
  return {cells,player,stairs,token,sword,locked,foes,health};
}
function route({cells,player,stairs,token,sword,locked,foes},covered=-1,heal=false,back=-1){
  for(let d=0;d<4;d++)if(cells[player+roomMoves[d]]===3)return d;
  const goal=token>=0?token:locked?covered:stairs;
  if(goal<0&&sword<0)return -1;
  // A sword behind locked stairs is unreachable. Keep the route to
  // the primary objective as a fallback while checking for equipment.
  let fallback=-1;
  const cost=new Float32Array(190),first=new Int8Array(190),done=new Uint8Array(190);
  cost.fill(Infinity);first.fill(-1);cost[player]=0;
  for(let n=0;n<190;n++){
    let best=Infinity,index=-1;
    for(let i=0;i<190;i++)if(!done[i]&&cost[i]<best){best=cost[i];index=i;}
    if(index<0)return fallback;
    if(index===sword||heal&&sword<0&&cells[index]===6)return first[index];
    if(index===goal){
      if(sword<0)return first[index];
      fallback=first[index];
    }
    done[index]=1;
    for(let d=0;d<4;d++){
      const next=index+roomMoves[d],kind=cells[next];
      if(kind===1||done[next]||kind===5&&locked)continue;
      let value=cost[index]+(kind===6 ? .5 : 1);
      if(kind===3)value+=5;
      if(index===player&&next===back)value+=6;
      for(const monster of foes){
        const dist=Math.abs(next%19-monster%19)+Math.abs((next/19|0)-(monster/19|0));
        if(dist===1)value+=2;
      }
      if(value<cost[next]){
        first[next]=index===player?d:first[index];cost[next]=value;
      }
    }
  }
  return fallback;
}
function dungeon(){
  let last='',repeat=0,seen;
  const observe=(p,at)=>{
    const prior=seen;
    seen=null;
    const game=room(p);
    if(!game)return hold('waiting for the dungeon layout');
    // A visible monster can step onto an item or the stairs. Allow a
    // single step when the room, player movement and adjacent monster
    // match the previous turn. After that only an adjacent attack against
    // the same visible blocker may proceed, for at most 480 ms.
    const {cells,player,token}=game;
    const floor=signature(cells.map(q=>q===1?1:0));
    const same=prior&&at-prior.at<=120&&floor===prior.floor&&player===prior.expected;
    const visible=game.stairs>=0;
    if(!visible){
      if(!same||!prior.nearExit||cells[prior.stairs]!==3)return hold('waiting for the staircase');
      if(prior.hidden&&(at-prior.clear>480||!roomMoves.includes(prior.stairs-player)))
        return hold('checking the staircase blocker');
      game.stairs=prior.stairs;
      game.locked=prior.locked;
    }
    const {stairs,locked}=game;
    const covered=visible&&locked&&token<0&&same&&prior.nearKey&&
      stairs===prior.stairs&&cells[prior.token]===3 ? prior.token : -1;
    // After an apparent reset in the same room, repeated fights can
    // exhaust a runner. Prefer a closer visible potion after combat.
    const continuous=visible&&prior&&!prior.hidden&&at-prior.at<=120&&
      floor===prior.floor&&stairs===prior.stairs;
    const reset=continuous&&locked&&token>=0&&prior.attack&&
      game.foes.length>prior.count&&player!==prior.expected&&
      !roomMoves.includes(player-prior.expected);
    const recovering=!!(reset||continuous&&same&&prior.recovering);
    const fought=!!(recovering&&same&&!prior.potion&&(prior.fought||prior.attack));
    // A monster following a parallel passage can keep flipping the
    // cheapest direction. Penalize returning across that same edge only
    // after two consecutive reversals with the same visible objective.
    const moving=continuous&&same&&player!==prior.player&&
      locked===prior.locked&&token===prior.token&&game.sword===prior.sword;
    const turns=moving&&player===prior.from?Math.min(2,prior.turns+1):0;
    const d=route(game,covered,fought&&covered<0,turns>=2?prior.player:-1);
    if(d<0)return hold('no supported dungeon route');
    const mark=signature(game.cells)+signature(game.health);
    repeat=last===mark?repeat+1:0;last=mark;
    if((repeat&&game.cells[game.player+roomMoves[d]]!==3)||repeat>2)return hold('waiting for the dungeon turn');
    const nearExit=!visible||roomMoves.some(step=>cells[stairs+step]===3);
    const nearKey=visible&&locked&&token>=0&&roomMoves.some(step=>cells[token+step]===3);
    const next=player+roomMoves[d];
    if(!visible&&prior.hidden&&next!==stairs)return hold('checking the staircase blocker');
    seen={at,floor,stairs,token,locked,nearExit,nearKey,expected:cells[next]===3?player:next,
      clear:visible?at:prior.clear,hidden:!visible,recovering,fought,
      player,from:moving?prior.player:-1,turns,sword:game.sword,
      count:game.foes.length,attack:cells[next]===3,potion:cells[next]===6};
    return key(directions[d]);
  };
  observe.clearOcclusion=()=>{seen=null;};
  return observe;
}

// Trade Route. Compare the printed price bands for a single commodity.
// Detect hundreds from label width, then estimate tens from the middle
// glyph. Never read or estimate the player's score, balance or progress.
function band(p,x,active){
  const rows=[];
  let mass=0,edge=0;
  for(let dy=active?-3:-1;dy<=3;dy++){
    const i=4*(W*(125+dy)+x)+1,bg=(p[i-44]+p[i+44])/2;
    if(bg<136||bg>254)return 0;
    const row=[];
    for(let k=-8;k<=8;k++){
      const ink=Math.min(9,Math.max(0,Math.round((bg-p[i+4*k])/17)));
      row.push(ink);mass+=ink;
      if(Math.abs(k)>=(active?6:5))edge+=ink;
    }
    rows.push(row);
  }
  if(mass<85||mass>(active?550:280))return 0;
  const wide=edge>=3;
  // Red labels use a different font size. Treat them as low or high.
  if(active)return wide?100:80;
  const sum=(j,k)=>rows[j][k-1]+rows[j][k]+rows[j][k+1];
  if(wide&&sum(4,4)>13)return 200;
  const k=wide?8:6;
  const top=sum(0,k),base=sum(4,k),mid=rows[2],low=rows[3];
  let tens;
  if(base<12)tens=top>=18?7:sum(3,k)>18?4:1;
  else if(base>20)tens=2;
  else if(top>19)tens=5;
  else if(mid[k]<3)tens=rows[1][k-1]>rows[1][k+1]+2?6:0;
  else if(rows[1][k-1]<5)tens=3;
  else tens=low[k-1]>=6?8:9;
  return (wide?100:0)+10*tens+5;
}
function market(p){
  let city=-1;
  for(const x of [5,150,292]){
    const [r,g,b]=color(p,x,15,2);
    if(r>142||g>92||r-g<13||g<b)return null;
  }
  for(let i=0;i<5;i++){
    const x=56+28*i;
    const [r,g,b]=color(p,x-11,27);
    if(r>180&&r-g>95&&g>=b){
      if(city>=0)return null;
      city=i;
    }else if(Math.min(r,g,b)<205||Math.max(r,g,b)-Math.min(r,g,b)>14)return null;
  }
  if(city<0)return null;
  const [a,c,d]=color(p,11,57,3),[u,v,w]=color(p,11,126,3);
  if(c<a+27||c<d+24||u<v+33||v<w+12)return null;
  const prices=[];
  for(let i=0;i<5;i++){
    const value=band(p,56+28*i,i===city);
    if(!value)return null;
    prices.push(value);
  }
  let buy=false,sell=false;
  for(let j=0;j<4;j++){
    const y=61+23*j;
    const [r,g,b]=color(p,233,y),[s,t,l]=color(p,280,y);
    const blue=l-s>83&&l-t>39&&l>123,green=g-r>63&&g-b>26&&g>90;
    if(!blue&&Math.max(s,t,l)-Math.min(s,t,l)>61)return null;
    if(!green&&Math.max(r,g,b)-Math.min(r,g,b)>61)return null;
    if(j<3&&blue)return null;
    if(j===3){buy=green;sell=blue;}
  }
  return {city,prices,buy,sell};
}
function trade(){
  let phase='empty',from=-1,to=-1,trips=0,waiting=-1;
  return (p,at,w,h)=>{
    if(w!==W||h!==H)return hold('trade labels need the original crop');
    const board=market(p);
    if(!board)return hold('waiting for the price table');
    const {city,prices,buy,sell}=board;
    if(to>=0&&city!==to||waiting>=0&&city!==waiting)return hold('confirming the destination');
    const arrived=to>=0;
    to=-1;
    const go=i=>{
      if(trips>=30||i<0||i===city)return hold('no supported market trip');
      trips++;to=i;waiting=-1;return click(56.5+28*i,33.5);
    };
    let cheap=-1,high=-1;
    for(let i=0;i<5;i++)if(i!==city){
      if(cheap<0||prices[i]<prices[cheap])cheap=i;
      if(high<0||prices[i]>prices[high])high=i;
    }
    if(phase==='sold'){
      if(sell)return hold('waiting for empty cargo');
      phase='empty';from=-1;
    }
    if(phase==='empty'){
      if(sell)return hold('unconfirmed inventory');
      if(!buy)return hold('buy control unavailable');
      if(prices[city]>=100&&(!arrived||prices[cheap]<100))return go(cheap);
      if(prices[high]<120)return hold('no clear price spread');
      phase='loaded';from=city;waiting=city;
      return click(233,126);
    }
    if(!sell)return hold('waiting for the cargo');
    if(city===from||prices[city]<100)return go(high);
    phase='sold';waiting=city;
    return click(280,126);
  };
}

// 100-Piece Jigsaw. Read the loose pieces and the faint reference once.
// Compare their colors using the observed tint, then solve a one-to-one
// assignment. No artwork or reference image is stored outside this session.
const jigPoint=i=>gridPoint(i,10,98.25,28.25,11.5);
function table(p){
  for(const x of [4,295])for(const y of [20,80,138]){
    const [r,g,b]=color(p,x,y,2);
    if(r>36||g-r<36||g-b<6||b<43||g>116)return false;
  }
  let frame=0;
  for(const x of [90,209])for(let y=31;y<136;y+=12){
    const [r,g,b]=color(p,x,y);
    if(r>113&&r-g>16&&g-b>24)frame++;
  }
  return frame>=15;
}
function felt(p,x,y){
  let n=0;
  for(let i=-3;i<3;i++)for(let j=-3;j<3;j++){
    const k=4*((Math.floor(y)+i)*W+Math.floor(x)+j);
    const r=p[k],g=p[k+1],b=p[k+2];
    if(r<36&&g-r>43&&g-b>=7&&g-b<=28&&g<117)n++;
  }
  return n;
}
function sample(p,x,y,c){
  const u=x-.5,v=y-.5,a=u-Math.floor(u),b=v-Math.floor(v);
  const i=4*(W*Math.floor(v)+Math.floor(u))+c;
  return (p[i]*(1-a)+p[i+4]*a)*(1-b)+(p[i+4*W]*(1-a)+p[i+4*W+4]*a)*b;
}
function patch(p,x,y,reference=false){
  // The cutouts are near the center of each side. Compare the inner
  // square and four corners instead, compensating for fractional pitch.
  const out=new Float32Array(123);
  let k=0;
  for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
    if((Math.abs(i)>2)!==(Math.abs(j)>2))continue;
    for(let c=0;c<3;c++)out[k++]=sample(p,x+i,y+j,c)-(reference?(c===2?146:153):0);
  }
  return out;
}
function side(p,x,y,dx,dy){
  // Sample just inside and outside the edge. The felt shows through a
  // cutout. An outward tab hides it. Uncertain colors carry no penalty.
  function foreground(distance){
    const rgb=[0,0,0];
    for(let k=-1;k<=1;k++)for(let c=0;c<3;c++){
      rgb[c]+=sample(p,x+distance*dx+dy*k*.7,y+distance*dy+dx*k*.7,c)/3;
    }
    const [r,g,b]=rgb;
    if(r<42&&b<105&&g>r+28&&g-b>2&&g-b<35)return -1;
    if(r>54||b-g>=17||g-b>40||g>125)return 1;
    return 0;
  }
  const inner=foreground(4.4),outer=foreground(6.6);
  if(inner===-1||outer===1)return 'shaped';
  if(inner===1&&outer===-1)return 'flat';
  return '';
}
function fit(a,b,power,sides,slot){
  // The light fades toward the tray corners. Estimate the best bounded
  // brightness scale for this pair, then cap the influence of edge shadows.
  let dot=0;
  for(let i=0;i<a.length;i++)dot+=a[i]*b[i];
  const gain=Math.max(.35,Math.min(.48,dot/power));
  let total=0;
  for(let i=0;i<a.length;i++){
    const d=a[i]*gain-b[i];
    total+=Math.min(1600,d*d);
  }
  let cost=total/a.length;
  const border=[slot%10===0,slot%10===9,slot<10,slot>=90];
  for(let k=0;k<4;k++){
    if(border[k]&&sides[k]==='shaped')cost+=7;
    if(!border[k]&&sides[k]==='flat')cost+=1.75;
  }
  return cost;
}
function mismatch(a,b){
  let sum=0;
  for(let i=0;i<a.length;i++){
    const d=a[i]-b[i];
    sum+=Math.min(1600,d*d);
  }
  return sum/a.length;
}
// Keep short, averaged descriptors for later checks. Discard all sampled
// image blocks after the initial assignment costs have been calculated.
function stamp(p,x,y){
  const out=[];
  for(const a of [-1,1])for(const b of [-1,1])out.push(...color(p,x+a,y+b));
  return out;
}
function jigSetup(p){
  const pieces=[],targets=[];
  for(let i=0;i<190;i++){
    const [x,y]=gridPoint(i,19,15,12.5,15);
    if(x>75&&x<225&&y>13&&y<147)continue;
    const green=felt(p,x,y);
    if(green>=31)continue;
    if(green>=26)return null;
    pieces.push({x,y,stamp:stamp(p,x,y),tried:0});
  }
  if(pieces.length!==100||new Set(pieces.map(v=>signature(v.stamp))).size<64)return null;
  for(let i=0;i<100;i++){
    const [x,y]=jigPoint(i);
    if(Math.min(...color(p,x,y,2))<139)return null;
    targets.push(patch(p,x,y,true));
  }
  for(const piece of pieces){
    const {x,y}=piece,source=patch(p,x,y),power=source.reduce((n,v)=>n+v*v,0);
    if(power<1)return null;
    const sides=[side(p,x,y,-1,0),side(p,x,y,1,0),side(p,x,y,0,-1),side(p,x,y,0,1)];
    piece.cost=targets.map((target,i)=>fit(source,target,power,sides,i));
  }
  const slots=Array.from({length:100},(_,i)=>i);
  return {pieces,targets:slots.map(i=>stamp(p,...jigPoint(i))),slots,queue:[]};
}
function pairPieces(state){
  const {pieces,slots}=state;
  const matrix=pieces.map(piece=>slots.map(i=>piece.cost[i]));
  const chosen=require('./assignment').assign(matrix);
  if(!chosen.length||chosen.some((j,i)=>matrix[i][j]>390))return [];
  const ranking=chosen.map((j,i)=>{
    const piece=pieces[i],slot=slots[j];
    let other=391;
    for(let k=0;k<slots.length;k++){
      if(k!==j)other=Math.min(other,matrix[i][k]);
      if(k!==i)other=Math.min(other,matrix[k][j]);
    }
    return {piece,slot,margin:other-piece.cost[slot]};
  });
  if(pieces.length===100&&ranking.filter(q=>q.margin>10).length<24)return [];
  return ranking.sort((a,b)=>b.margin-a.margin);
}
function drag(x,y,x2,y2){
  return {state:'suggest',kind:'drag',keys:[],x,y,x2,y2,ms:67,rest:58,tentative:true};
}
// Confirm a snap from opposite edges of the piece. A loose piece remains
// slightly offset at the end of the drag. Return it before trying a new fit.
function rims(p,x,y){
  const out=[];
  for(const dx of [-5,-4,6.5,7.5])for(const dy of [-4,-3,3,4]){
    out.push(...color(p,x+dx,y+dy,0));
  }
  return out;
}
function snapped(before,after,piece,center,offset){
  let left=0,right=0;
  for(let n=0;n<before.length;n++){
    const d=Math.abs(before[n]-after[n]);
    if(n<before.length/2)left+=d;else right+=d;
  }
  if(left>480&&left>right*1.65)return true;
  // A pale tile can have faint edges. Require both a directional
  // difference and better color alignment at the snapped position.
  return left>144&&left>right*1.3&&mismatch(piece.stamp,center)<.8*mismatch(piece.stamp,offset);
}
function jigsaw(){
  let state,pending;
  return (p,at,w,h)=>{
    if(w!==W||h!==H||!table(p))return hold('waiting for the puzzle frame');
    if(!state)state=jigSetup(p);
    if(!state)return hold('waiting for a complete tray');
    const {pieces,targets,slots}=state;
    if(pending){
      const {piece,slot,before,returning}=pending,[x,y]=jigPoint(slot);
      const empty=felt(p,piece.x,piece.y)>=31;
      if(!empty){
        if(!returning||mismatch(stamp(p,piece.x,piece.y),piece.stamp)>90||
           mismatch(stamp(p,x,y),targets[slot])>90)return hold('checking the loose piece');
        piece.cost[slot]=1e5;state.queue=[];
      }else{
        const current=stamp(p,x,y);
        const changed=mismatch(current,targets[slot]);
        if(returning&&mismatch(current,pending.placed)>90)return hold('unexpected piece movement');
        if(changed<64)return hold('checking the attempted fit');
        if(!returning&&!snapped(before,rims(p,x,y),piece,current,stamp(p,x+2.5,y))){
          pending.returning=true;pending.placed=current;
          return drag(x+2.5,y,piece.x,piece.y);
        }
        pieces.splice(pieces.indexOf(piece),1);
        slots.splice(slots.indexOf(slot),1);
      }
      pending=null;
    }
    if(!pieces.length)return hold('completed puzzle');
    if(!state.queue.length)state.queue=pairPieces(state);
    if(!state.queue.length)return hold('no supported piece assignment');
    const {piece,slot}=state.queue[0],[x,y]=jigPoint(slot);
    if(mismatch(stamp(p,piece.x,piece.y),piece.stamp)>90)return hold('moved tray piece');
    if(mismatch(stamp(p,x,y),targets[slot])>90)return hold('occupied puzzle space');
    if(piece.tried>=4)return hold('uncertain piece placement');
    piece.tried++;state.queue.shift();
    pending={piece,slot,before:rims(p,x,y)};
    return drag(piece.x,piece.y,x+2.5,y);
  };
}

function factoryFor(name){
  const create=name==='Dark Maze'?maze:name==='Dungeon Crawl'?dungeon:name==='Trade Route'?trade:name==='100-Piece Jigsaw'?jigsaw:null;
  if(!create)return null;
  return ()=>{
    let advise=create();
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();return hold('masked practice view');}
      if(locked!==true){
        advise.clearOcclusion?.();
        return hold('waiting for a locked practice view');
      }
      return advise(p,frame.at,frame.width,frame.height);
    };
  };
}
module.exports={factoryFor};
