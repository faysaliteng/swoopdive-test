'use strict';
// Practice-only board strategies. Coordinates refer to the current crop.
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
function nearest([r,g,b],palette,limit){
  let index=-1,best=limit*limit;
  for(let i=0;i<palette.length;i++){
    const [u,v,w]=palette[i],d=(r-u)**2+(g-v)**2+(b-w)**2;
    if(d<best){best=d;index=i;}
  }
  return index;
}
function gridPoint(i,columns,x,y,pitch){
  return [x+pitch*(i%columns),y+pitch*Math.floor(i/columns)];
}
function signature(board){return String.fromCharCode(...board);}

// Four-by-four slide puzzle. Ranks are powers of two. A tile can merge once per slide.
function slide(board,d){
  const next=new Uint8Array(16);
  const step=[1,-1,4,-4][d],jump=d<2?4:1;
  let changed=false,benefit=0;
  for(let i=0,line=[0,3,0,12][d];i<4;i++,line+=jump){
    let target=line;
    for(let n=0,j=line;n<4;n++,j+=step){
      const rank=board[j];
      if(!rank)continue;
      if(next[target]===rank){
        next[target]++;
        target+=step;
        benefit+=rank;
      }else{
        if(next[target])target+=step;
        next[target]=rank;
      }
    }
  }
  for(let i=0;i<16;i++)if(next[i]!==board[i])changed=true;
  return changed?{next,benefit}:null;
}
function mergeValue(b){
  let free=0,rough=0,peak=0,bad=0,score=0;
  for(let i=0;i<16;i++){
    const r=b[i],x=i%4,y=i>>2;
    if(!r)free++;
    if(r>peak)peak=r;
    // Keep larger tiles in a corner. Alternate the order of subsequent rows.
    const index=4*y+(y%2?3-x:x);
    score+=(1<<r)*(16-index)*.07;
    if(y<3){
      const z=b[i+4];
      if(z>r)bad+=(z-r)*z;
      if(z&&r)rough+=Math.abs(z-r);
    }
    if(x<3){
      const z=b[i+1];
      if(y%2===0&&z>r)bad+=(z-r)*z;
      if(y%2===1&&r>z)bad+=(r-z)*r;
      if(z&&r)rough+=Math.abs(z-r);
    }
  }
  return free*44+score-rough*3-bad*1.1-(b[0]===peak?0:peak*15);
}
// For each legal direction, evaluate the best reply to every possible
// new tile. Use only visible cells and a prior favoring smaller spawns.
function chooseMerge(board){
  let best=-Infinity,choice=-1;
  for(let d=0;d<4;d++){
    const moved=slide(board,d);
    if(!moved)continue;
    const {next,benefit}=moved;
    if(next.includes(9))return d;
    let score=0,n=0;
    for(let i=0;i<16;i++)if(!next[i]){
      for(let r=1;r<=2;r++){
        next[i]=r;
        let reply=-10000;
        for(let e=0;e<4;e++){
          const child=slide(next,e);
          if(child)reply=Math.max(reply,mergeValue(child.next)+child.benefit*3);
        }
        score+=reply*(r===1 ? .9 : .1);
      }
      next[i]=0;n++;
    }
    const value=score/n+mergeValue(next)*.22+benefit*3;
    if(value>best){best=value;choice=d;}
  }
  return choice;
}
const ranks=[[81,53,32],[225,235,246],[174,219,255],[107,188,255],
  [63,133,255],[130,90,249],[200,78,226],[255,77,137],[255,147,48]];
function mergeBoard(p){
  for(const x of [44,255])for(const y of [26,76,132]){
    const [r,g,b]=color(p,x,y,3);
    if(r<78||r>162||r-g<17||g-b<9)return null;
  }
  const board=new Uint8Array(16);
  let live=0;
  for(let i=0;i<16;i++){
    const [x,y]=gridPoint(i,4,93.75,23.75,37.5);
    const rank=nearest(color(p,x-10,y-9,2),ranks,19);
    if(rank<0)return null;
    const bottom=color(p,x+10,y+10,2);
    for(let j=0;j<3;j++){
      if(Math.abs(bottom[j]-ranks[rank][j]*(rank ? .79 : 1))>24)return null;
    }
    board[i]=rank;
    if(rank)live++;
  }
  return live>=2?board:null;
}
function merge(){
  let last;
  return p=>{
    const board=mergeBoard(p);
    if(!board)return hold('unrecognized numbered tiles');
    const seen=signature(board);
    if(last===seen)return hold('waiting for the slide');
    const d=chooseMerge(board);
    if(d<0)return hold('no visible merge move');
    last=seen;
    return key(directions[d]);
  };
}

// A legal adjacent swap forms a straight run at one or both endpoints.
// Wait for the selection glow and a settled board between exchanges.
const gems=[[249,207,96],[249,163,96],[249,108,128],[189,132,250],[105,169,250],[96,211,157]];
const gemPoint=i=>gridPoint(i,8,83.5,13.5,19);
function gemBoard(p){
  let selected=-1;
  const board=new Uint8Array(64);
  for(let i=0;i<64;i++){
    const [x,y]=gemPoint(i),id=nearest(color(p,x,y,2),gems,32);
    if(id<0)return null;
    board[i]=id;
    let light=0;
    for(const u of [-7,7])for(const v of [-7,7]){
      const [r,g,b]=color(p,x+u,y+v);
      if(r+g+b>235)light++;
      else if(b<r+6||b<g+6)return null;
    }
    if(light){
      if(light!==4||selected>=0)return null;
      selected=i;
    }
  }
  return {board,selected};
}
function gemRun(b,i){
  let length=0;
  for(const step of [1,8]){
    const pos=step===1?i%8:i>>3;
    let n=1;
    for(let k=1;k<=pos&&b[i-k*step]===b[i];k++)n++;
    for(let k=1;k<8-pos&&b[i+k*step]===b[i];k++)n++;
    if(n>=3)length+=n-(length?1:0);
  }
  return length;
}
function exchange(b){
  let best=0,pair=null;
  for(let i=0;i<64;i++)if(gemRun(b,i))return null;
  for(let i=0;i<64;i++)for(const step of [1,8]){
    const j=i-step;
    if(j<0||(step===1&&i%8===0)||b[i]===b[j])continue;
    const a=b[i];b[i]=b[j];b[j]=a;
    const count=gemRun(b,i)+gemRun(b,j);
    b[j]=b[i];b[i]=a;
    if(count>best){best=count;pair=[j,i];}
  }
  return pair;
}
function gem(){
  let last='',sent='';
  return p=>{
    const game=gemBoard(p);
    if(!game){last='';return hold('waiting for the gems');}
    const {board,selected}=game,seen=signature(board);
    if(last!==seen){last=seen;return hold('checking the gem layout');}
    const pair=exchange(board);
    if(!pair)return hold('no visible match');
    const [a,b]=pair,tag=seen+':'+selected;
    if(tag===sent||selected!==-1&&(selected!==a||sent!==seen+':-1'))return hold('checking the gem selection');
    sent=tag;
    const action=click(...gemPoint(selected<0?a:b));
    // Cascades can produce several successive flashes. Wait for them to
    // settle, then let the ordinary view guard demand fresh evidence.
    if(selected>=0)action.rest=900;
    return action;
  };
}

// Five-in-a-row intersections. Read the margins and crossing pattern as
// well as the stones. A red last-move ring can tint the center.
const crossPoint=i=>gridPoint(i,13,79.5,9.5,11.75);
function readCrossings(p){
  const black=color(p,40,50,5),white=color(p,260,50,5);
  if(black[0]>80||black[2]<black[0]+7||Math.min(...white)<175)return null;
  let dark=0,pale=0,grid=0;
  const board=new Uint8Array(169);
  for(let i=0;i<169;i++){
    const [x,y]=crossPoint(i),[r,g,b]=color(p,x,y,3);
    if(r<125&&g<87&&b<108){board[i]=1;dark++;}
    else if(r>182&&g>152&&b>158){board[i]=2;pale++;}
    else if(r<154||r>238||r-g<17||g-b<26||b>145)return null;
    if(i<156&&i%13<12){
      const k=4*(W*Math.floor(y+6)+Math.floor(x))+1;
      if(p[k+24]-Math.min(p[k-4],p[k],p[k+4])>12)grid++;
    }
  }
  return grid>=80&&dark===pale?board:null;
}
function linesOfFive(){
  const lines=Array.from({length:169},()=>[]);
  for(let y=0;y<13;y++)for(let x=0;x<13;x++)for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]){
    if(x+4*dx<0||x+4*dx>=13||y+4*dy>=13)continue;
    const run=Array.from({length:5},(_,k)=>(y+k*dy)*13+x+k*dx);
    for(const i of run)lines[i].push(run);
  }
  return lines;
}
const fives=linesOfFive();
function threat(b,i,side){
  let score=0,threes=0,finish=-1;
  for(const line of fives[i]){
    let count=0,gap=-1;
    for(const j of line){
      if(j===i)continue;
      if(!b[j])gap=j;
      else if(b[j]===side)count++;
      else {count=-1;break;}
    }
    if(count===4)return 1e8;
    if(count===3){
      if(finish>=0&&finish!==gap)score+=5e6;
      finish=gap;
    }
    if(count===2)threes++;
    if(count>=0)score+=[1,21,540,42000][count];
  }
  if(threes>=3)score+=13000;
  if(threes>=2)score+=2000;
  if(finish>=0&&threes)score+=30000;
  return score;
}
// Search only forcing continuations. An attack that leaves four in a
// line requires the opponent to block that square, unless they can win now.
// Two different winning replies cannot both be blocked in a single turn.
const allLines=fives.flatMap((lines,i)=>lines.filter(line=>line[0]===i));
function forcing(board,side){
  let budget=96;
  function search(depth){
    if(--budget<0)return -1;
    let block=-1;
    const replies=new Map();
    for(const run of allLines){
      let ours=0,theirs=0,first=-1,second=-1;
      for(const i of run){
        if(board[i]===side)ours++;
        else if(board[i])theirs++;
        else if(first<0)first=i;
        else second=i;
      }
      if(ours===4&&!theirs)return first;
      if(theirs===4&&!ours){
        if(block===-1)block=first;
        else if(block!==first)block=-2;
      }
      if(ours!==3||theirs)continue;
      replies.set(first,replies.has(first)&&replies.get(first)!==second?-1:second);
      replies.set(second,replies.has(second)&&replies.get(second)!==first?-1:first);
    }
    if(block===-2)return -1;
    for(const [move,answer] of replies){
      if(block>=0&&move!==block)continue;
      if(answer<0)return move;
    }
    if(!depth)return -1;
    for(const [move,answer] of replies){
      if(block>=0&&move!==block)continue;
      board[move]=side;board[answer]=3-side;
      const won=search(depth-1)>=0;
      board[move]=board[answer]=0;
      if(won)return move;
      if(budget<=0)break;
    }
    return -1;
  }
  return search(3);
}
function five(){
  let last;
  return p=>{
    const board=readCrossings(p);
    if(!board)return hold('waiting for the black turn');
    const seen=signature(board);
    if(last===seen)return hold('waiting for the new stone');
    let best=-Infinity,target=-1;
    for(let i=0;i<169;i++){
      if(board[i]){
        if(fives[i].some(run=>run.every(j=>board[j]===board[i])))return hold('completed line');
        continue;
      }
      const attacker=threat(board,i,1),block=threat(board,i,2);
      const value=attacker+.85*block-.1*((i%13-6)**2+((i/13|0)-6)**2);
      if(value>best){best=value;target=i;}
    }
    if(best<8e7){
      const win=forcing(board,1);
      const danger=win<0?forcing(board,2):-1;
      if(win>=0)target=win;
      else if(danger>=0)target=danger;
    }
    if(target<0)return hold('no free crossing');
    last=seen;
    return click(...crossPoint(target));
  };
}

// Identify the connected falling shape above an empty row. Dim outlines
// projected onto the stack are visual guides, not solid blocks.
function stackImage(p){
  let edges=0;
  for(const x of [92,207])for(let y=8;y<156;y+=11){
    const i=4*(W*y+x);
    if(p[i+2]>114&&p[i+2]-p[i]>76)edges++;
  }
  let preview=0;
  for(let y=41;y<72;y+=11)for(let x=232;x<275;x+=11){
    if(Math.max(...color(p,x,y,2))>135)preview++;
  }
  if(edges<20||preview<1||preview>4)return null;
  const stack=new Uint8Array(140),piece=[];
  let top=-1,left=10,bottom=-1,split=false,paint;
  for(let y=0;y<14;y++){
    let count=0;
    for(let x=0;x<10;x++){
      const [r,g,b]=color(p,100.5+x*11,8.5+y*11,3);
      if(r<68&&g<70&&b<105)continue;
      if(Math.max(r,g,b)<133||(Math.max(r,g,b)-Math.min(r,g,b)<50&&Math.min(r,g,b)<201))return null;
      count++;
      if(split){stack[10*y+x]=1;continue;}
      if(top<0){top=y;paint=[r,g,b];}
      if(Math.max(Math.abs(r-paint[0]),Math.abs(g-paint[1]),Math.abs(b-paint[2]))>38)return null;
      left=Math.min(left,x);
      bottom=y;
      piece.push([x,y]);
    }
    if(!count&&top>=0)split=true;
  }
  if(top<0||top>8||!split||piece.length<1||piece.length>4||bottom-top>3)return null;
  const cells=piece.map(([x,y])=>[x-left,y-top]);
  const connected=new Set([cells[0]]);
  for(const [x,y] of connected)for(const v of cells)
    if(Math.abs(x-v[0])+Math.abs(y-v[1])===1)connected.add(v);
  if(connected.size!==cells.length)return null;
  return {stack,cells,top,left};
}
function stackScore(board){
  let lines=0,rough=0,holes=0,height=0,peak=0,prev;
  const heights=new Uint8Array(10);
  for(let y=13;y>=0;y--){
    let filled=0;
    for(let x=0;x<10;x++)filled+=board[10*y+x];
    if(filled===10){lines++;continue;}
    for(let x=0;x<10;x++)if(board[10*y+x])heights[x]=14-y-lines;
    height+=filled;
  }
  for(const h of heights){
    if(prev!=null)rough+=Math.abs(h-prev);
    prev=h;peak=Math.max(peak,h);holes+=h;
  }
  holes-=height;
  return 86*lines-42*holes-4*height-5*rough-peak*peak;
}
function chooseDrop({stack,cells,left,top}){
  let best=-Infinity,action;
  for(let rotation=0;rotation<4;rotation++){
    const width=1+Math.max(...cells.map(c=>c[0])),depth=1+Math.max(...cells.map(c=>c[1]));
    for(let x=0;x<=10-width;x++){
      const clear=y=>cells.every(([u,v])=>!stack[(v+y)*10+u+x]);
      if(top+depth>14||!clear(top))continue;
      let y=top;
      while(y+depth<14&&clear(y+1))y++;
      const board=stack.slice();
      for(const [u,v] of cells)board[(v+y)*10+u+x]=1;
      const score=stackScore(board)-rotation*.1-Math.abs(x-left)*.01;
      if(score>best){
        best=score;
        action=rotation?'up':x<left?'left':x>left?'right':'space';
      }
    }
    cells=cells.map(([u,v])=>[depth-1-v,u]);
  }
  return action;
}
function drop(){
  let last;
  return p=>{
    const game=stackImage(p);
    if(!game)return hold('waiting for the falling blocks');
    const seen=signature(game.stack)+':'+game.left+':'+game.top+':'+game.cells.join('/');
    if(last===seen)return hold('waiting for a block to move');
    const k=chooseDrop(game);
    if(!k)return hold('no supported placement');
    last=seen;
    return key(k);
  };
}

// Box Pusher uses a nine by eight enclosed floor. A green crate already
// covers a target. The person can temporarily obscure a known red dot.
const crates=[[77,82,96],[122,120,119],[201,102,84],[159,106,58],[83,149,83],[112,140,205]];
const walk=[-1,1,-9,9];
function warehouse(p,prior){
  const walls=new Uint8Array(72),goals=new Uint8Array(72),boxes=[];
  let player=-1,n=0;
  for(let i=0;i<72;i++){
    const [x,y]=gridPoint(i,9,72,11.75,19.5);
    const tile=nearest(color(p,x,y,3),crates,32);
    if(tile<0)return null;
    if(tile===0){walls[i]=1;continue;}
    if(i<9||i>=63||i%9===0||i%9===8)return null;
    if(tile===2||tile===4){goals[i]=1;n++;}
    if(tile===3||tile===4)boxes.push(i);
    if(tile===5){
      if(player>=0||color(p,x,y+4)[2]<130)return null;
      player=i;
    }
  }
  if(player<0||boxes.length!==3)return null;
  if(n===2&&prior?.goals[player]&&signature(walls)===signature(prior.walls)){goals[player]=1;n++;}
  return n===3?{walls,goals,boxes,player}:null;
}
// Reverse each possible push from the goals to prune unreachable squares.
// Explore pushes, using a local flood fill to find each walking route.
function pushPlan({walls,goals,boxes,player}){
  const reachable=goals.slice(),queue=[];
  for(let i=0;i<72;i++)if(goals[i])queue.push(i);
  for(let k=0;k<queue.length;k++)for(const d of walk){
    const j=queue[k]+d;
    if(!walls[j]&&!reachable[j]&&!walls[j+d]){reachable[j]=1;queue.push(j);}
  }
  const todo=[{boxes,player,path:[]}],seen=new Set();
  const floor=new Uint8Array(72),prev=new Int8Array(72),cells=new Uint8Array(72);
  for(let t=0;t<todo.length&&t<6000;t++){
    const node=todo[t],{boxes:b,player:me,path}=node;
    if(b.every(i=>goals[i]))return path;
    floor.set(walls);
    for(const i of b)floor[i]=1;
    prev.fill(-1);prev[me]=4;cells[0]=me;
    let first=me,size=1;
    for(let k=0;k<size;k++)for(let d=0;d<4;d++){
      const i=cells[k]+walk[d];
      if(floor[i]||prev[i]>=0)continue;
      cells[size++]=i;prev[i]=d;first=Math.min(first,i);
    }
    const label=((b[0]*72+b[1])*72+b[2])*72+first;
    if(seen.has(label))continue;
    seen.add(label);
    for(let k=0;k<3;k++)for(let d=0;d<4;d++){
      const pos=b[k],to=pos+walk[d],from=pos-walk[d];
      if(!reachable[to]||floor[to]||prev[from]<0)continue;
      const segment=[d],next=b.slice();
      for(let j=from;j!==me;j-=walk[prev[j]])segment.push(prev[j]);
      next[k]=to;next.sort((a,b)=>a-b);
      todo.push({player:pos,boxes:next,path:path.concat(segment.reverse())});
    }
  }
  return [];
}
function box(){
  let prior,last,plan=[];
  return p=>{
    const game=warehouse(p,prior);
    if(!game)return hold('waiting for the warehouse');
    const {player,boxes,walls,goals}=game;
    const seen=signature(walls)+signature(goals)+signature(boxes)+player;
    if(seen===last)return hold('waiting for the next square');
    const matches=prior&&player===prior.player&&signature(boxes)===signature(prior.boxes)
      &&signature(walls)===signature(prior.walls)&&signature(goals)===signature(prior.goals);
    if(!matches)plan=pushPlan(game);
    last=seen;
    if(!plan.length)return hold('no supported pushing route');
    const d=plan.shift(),next=player+walk[d],pushed=boxes.indexOf(next);
    if(pushed>=0){boxes[pushed]+=walk[d];boxes.sort((a,b)=>a-b);}
    prior={walls,goals,boxes,player:next};
    return key(directions[d]);
  };
}

// Matching icons can share a color. The two upper corners distinguish
// hearts from triangles, rectangular tiles from diamonds and balls from crosses.
const linkPoint=i=>gridPoint(i,12,42.75,21.5,19.5);
const icons=[[44,115,235],[17,154,168],[216,86,149],[86,96,124],[144,99,54],
  [28,161,99],[239,60,74],[129,74,236],[239,115,29],[239,165,29],[221,208,210]];
function iconId(p,x,y){
  const tone=color(p,x,y),kind=nearest(tone,icons,39);
  if(kind<0)return -1;
  if(kind===10){
    const [r,g,b]=color(p,x-3,y-1);
    return b>g+55&&b>r+30?11:-1;
  }
  if(kind!==0&&kind!==4&&kind!==8)return kind+1;
  const a=color(p,x-3,y-4,0),b=color(p,x+3,y-4,0);
  const c=kind===0?0:2,top=(a[c]+b[c])/2;
  if(top<119)return kind+1;
  if(top>165)return kind===0?12:kind===4?13:14;
  return -1;
}
function linkBoard(p,pending){
  const cells=new Uint8Array(84),counts=new Uint8Array(15);
  let selected=-1,live=0;
  for(let i=0;i<84;i++){
    const [x,y]=linkPoint(i);
    let floor=0,highlight=0,light=0;
    for(const dx of [-6,6])for(const dy of [-6,6]){
      const [r,g,b]=color(p,x+dx,y+dy);
      if(g>r+35&&g>b+10&&b>36)floor++;
      if(r>162&&g>141&&r-b>70)highlight++;
      if(r>147&&g>140&&b>127)light++;
    }
    if(floor>=3)continue;
    let id;
    if(highlight>=3){
      if(selected>=0||!pending||pending.a!==i)return null;
      selected=i;id=pending.cells[i];
      // The gold halo hides the top corners. Recheck the symbol color
      // and the unchanged board before finishing a previously planned pair.
      if(id===11){
        const [r,g,b]=color(p,x-3,y-1);
        if(b<g+55||b<r+30)return null;
      }else{
        const expected=id>=12?(id-12)*4:id-1;
        if(nearest(color(p,x,y),icons,39)!==expected)return null;
      }
    }else{
      if(light<3)return null;
      id=iconId(p,x,y);
    }
    if(!(id>0))return null;
    cells[i]=id;counts[id]++;live++;
  }
  if(!live||counts.some(n=>n%2))return null;
  return {cells,selected};
}
// The middle section of a two-bend path is horizontal or vertical.
// Include the visible empty rim, and prefer close pairs.
function linkPath(cells,a,b){
  const x=a%12,y=a/12|0,u=b%12,v=b/12|0;
  function free(x,y){
    if(x<0||x>=12||y<0||y>=7)return true;
    const i=y*12+x;
    return i===a||i===b||!cells[i];
  }
  function row(r,s,t){
    for(let i=Math.min(s,t);i<=Math.max(s,t);i++)if(!free(i,r))return false;
    return true;
  }
  function col(c,s,t){
    for(let i=Math.min(s,t);i<=Math.max(s,t);i++)if(!free(c,i))return false;
    return true;
  }
  for(let r=-1;r<=7;r++)if(col(x,y,r)&&row(r,x,u)&&col(u,r,v))return true;
  for(let c=-1;c<=12;c++)if(row(y,x,c)&&col(c,y,v)&&row(v,c,u))return true;
  return false;
}
function link(){
  let pending,last='';
  return p=>{
    const game=linkBoard(p,pending);
    if(!game)return hold('waiting for the matching tiles');
    const {cells,selected}=game,seen=signature(cells);
    if(selected>=0){
      if(!pending||seen!==pending.seen)return hold('checking the highlighted tile');
      const target=pending.b;
      pending=null;
      return click(...linkPoint(target));
    }
    if(seen===last)return hold('waiting for the pair to clear');
    let best=Infinity;
    pending=null;
    for(let a=0;a<84;a++)if(cells[a])for(let b=a+1;b<84;b++){
      if(cells[a]!==cells[b])continue;
      const d=Math.abs(a%12-b%12)+Math.abs((a/12|0)-(b/12|0));
      if(d<best&&linkPath(cells,a,b)){pending={a,b,cells,seen};best=d;}
    }
    if(!pending)return hold('no matching path');
    last=seen;
    return click(...linkPoint(pending.a));
  };
}

// Locate the occupied seams between adjacent parking spaces, checking
// that every car is one straight strip and the exit markers are visible.
const parkingPoint=i=>gridPoint(i,6,89,18.75,24.5);
function carMap(p){
  let yellow=0;
  for(let y=8;y<154;y++){
    const i=4*(W*y+73);
    if(p[i]>158&&p[i+1]>109&&p[i+2]<135)yellow++;
  }
  if(yellow<38||yellow>110)return null;
  for(const x of [241,252.5,264]){
    const [r,g,b]=color(p,x,67);
    if(r<185||g<150||g-b<80)return null;
  }
  const cars=[],filled=new Uint8Array(36),seams=new Uint8Array(36);
  let red=-1;
  for(let i=0;i<36;i++){
    const [x,y]=parkingPoint(i);
    for(const delta of [1,6]){
      if(delta===1?i%6===5:i>=30)continue;
      const [r,g,b]=color(p,x+(delta===1?12:0),y+(delta===6?12:0));
      if(Math.max(r,g,b)<111&&Math.max(r,g,b)-Math.min(r,g,b)<40)continue;
      if(seams[i])return null;
      seams[i]=delta;
      if(i>=12&&i<17&&delta===1&&r>189&&g<85&&b<83){
        if(red>=0)return null;
        red=i;
      }
    }
  }
  for(let i=0;i<36;i++)if(seams[i]){
    const step=seams[i],length=seams[i+step]===step?3:2;
    if(length===3)seams[i+step]=0;
    for(let n=0,j=i;n<length;n++,j+=step){
      if(filled[j])return null;
      filled[j]=1;
    }
    const car={start:i,step,length};
    if(i===red)cars.unshift(car);else cars.push(car);
  }
  if(cars.length<2||cars[0].start!==red||cars[0].length!==2)return null;
  for(let i=0;i<36;i++)if(!filled[i]){
    const [x,y]=parkingPoint(i),[r,g,b]=color(p,x,y,4);
    if(r<42||r>100||g<r||b<g||b>118||b-r>26)return null;
  }
  return cars;
}
// Breadth-first search over legal whole-car moves. Keep just the first
// gesture for each branch. Verify the complete board again after dispatch.
function carStep(cars){
  const start=Uint8Array.from(cars,c=>c.start);
  const todo=[{pos:start}],seen=new Set([signature(start)]),busy=new Uint8Array(36);
  for(let n=0;n<todo.length&&n<5000;n++){
    const {pos,first}=todo[n];
    busy.fill(0);
    for(let i=0;i<cars.length;i++){
      const {step,length}=cars[i];
      for(let j=0;j<length;j++)busy[pos[i]+j*step]=1;
    }
    let open=true;
    for(let j=pos[0]+2;j<18;j++)if(busy[j])open=false;
    if(open)return first||{cell:pos[0]+1,exit:true};
    for(let i=0;i<cars.length;i++){
      const {step,length}=cars[i],k=pos[i],u=step===6?k/6|0:k%6;
      for(const sign of [-1,1]){
        const space=sign===1?6-u-length:u;
        const edge=sign===1?k+(length-1)*step:k;
        for(let distance=1;distance<=space;distance++){
          const by=distance*step*sign;
          if(busy[edge+by])break;
          const next=pos.slice();next[i]+=by;
          const tag=signature(next);
          if(seen.has(tag))continue;
          seen.add(tag);
          todo.push({pos:next,first:first||{cell:k,to:k+by}});
        }
      }
    }
  }
  return null;
}
function car(){
  let last;
  return (p,at,w,h)=>{
    const cars=carMap(p);
    if(!cars)return hold('waiting for the parking lane');
    const seen=cars.map(c=>[c.start,c.step,c.length].join(':')).join('/');
    if(last===seen)return hold('waiting for the car to move');
    const move=carStep(cars);
    if(!move)return hold('no supported escape path');
    last=seen;
    const [x,y]=parkingPoint(move.cell),[u,v]=move.exit?[241,y]:parkingPoint(move.to);
    // wrap() scales the first endpoint. The drag endpoint is already in sample pixels.
    return {state:'suggest',kind:'drag',keys:[],x,y,x2:u*w/W,y2:v*h/H,ms:67,rest:58,tentative:true};
  };
}

// Require the on-screen board, turn control, team badges and selection
// feedback. Move only to a lit cell and attack only a ringed opponent.
const unitPoint=i=>gridPoint(i,12,23,13,23);
const distance=(a,b)=>Math.abs(a%12-b%12)+Math.abs((a/12|0)-(b/12|0));
function field(p){
  const ours=[],foes=[],moves=[],attacks=[],rock=new Set();
  let selected=-1,grass=0;
  for(const x of [126,173]){
    const [r,g,b]=color(p,x,150,2);
    if(r<157||r-g<30||g-b<75)return null;
  }
  for(let i=0;i<72;i++){
    const [x,y]=unitPoint(i);
    const [r,g,b]=color(p,x-8,y-8,2);
    const blue=b>155&&b-r>68&&b-g>41,red=r>154&&r-g>72&&r-b>75;
    if(blue||red){
      let strength=0,ring=0;
      for(let dx=-8;dx<=8;dx++){
        const k=4*(W*(y-11)+x+dx);
        if(p[k]>147||p[k+1]>147||p[k+2]>147)strength++;
        if(Math.abs(dx)<5)continue;
        for(let dy=4;dy<=10;dy++){
          const u=4*(W*(y+dy)+x+dx);
          if(blue?Math.min(p[u],p[u+1],p[u+2])>165:p[u]-p[u+1]>92&&p[u]>161&&p[u+2]<100)ring++;
        }
      }
      if(blue){
        ours.push(i);
        if(ring>=5){
          if(selected!==-1)return null;
          selected=i;
        }
      }else{
        foes.push(i);
        if(ring>=5)attacks.push({i,strength});
      }
      continue;
    }
    const [u,v,w]=color(p,x,y,3);
    if(v>u+33&&w>u+32&&w>119&&Math.abs(v-w)<22)moves.push(i);
    else if(v>u+23&&v>w+33)grass++;
    else if(w>u+12&&v>u-10)rock.add(i);
  }
  if(grass<20||rock.size<2||ours.length<1||ours.length>3||foes.length<1||foes.length>5)return null;
  return {ours,foes,moves,attacks,rock,selected};
}
function tactic(){
  let current=-1,moved=false,ended=null;
  const acted=new Set();
  return p=>{
    const f=field(p);
    if(!f)return hold('waiting for the battle grid');
    const {ours,foes,moves,attacks,selected}=f;
    const seen=ours.join(',')+':'+foes.join(',')+':'+selected;
    if(current<0&&selected>=0&&!acted.has(selected))return hold('unconfirmed unit selection');
    if(ended===seen)return hold('waiting for the enemy turn');
    ended=null;
    if(current>=0){
      if(selected!==current)return hold('confirming the selected unit');
      if(attacks.length){
        attacks.sort((a,b)=>a.strength-b.strength||distance(a.i,current)-distance(b.i,current));
        acted.add(current);current=-1;
        return click(...unitPoint(attacks[0].i));
      }
      if(!moved&&moves.length){
        const range=Math.max(...moves.map(i=>distance(current,i)))<=2?3:1;
        let best=Infinity,choice=-1;
        for(const target of moves){
          const near=Math.min(...foes.map(i=>distance(target,i)));
          const team=Math.min(8,...ours.filter(i=>i!==current).map(i=>distance(target,i)));
          const score=near*10+(near<=range?-50:0)+team*2;
          if(score<best){best=score;choice=target;}
        }
        if(choice>=0){
          current=choice;moved=true;
          return click(...unitPoint(choice));
        }
      }
      acted.add(current);current=-1;
    }
    for(const i of ours)if(!acted.has(i)){
      current=i;moved=false;
      return click(...unitPoint(i));
    }
    acted.clear();ended=seen;
    return click(150,150);
  };
}

// The rank occupies five raster rows at the calibrated practice resolution.
// Compare each ink stroke with the neighboring paper on that same row.
function cardLabel(p,x,y){
  const width=[],left=[],right=[];
  let red=0,suitInk=0,paper=0;
  for(let dy=0;dy<5;dy++){
    const offset=4*(W*(y+dy)+x),level=p[offset+61];
    if(level>185)paper++;
    let row=0,a=0,b=0;
    for(let dx=0,i=offset;dx<12;dx++,i+=4){
      const amount=Math.max(0,Math.min(9,Math.round((level-p[i+1])/22)));
      if(p[i]>p[i+1]+50)red++;
      if(dx<6){
        row+=amount;
        if(dx<2)a+=amount;
        if(dx>2)b+=amount;
      }
      if(dx>=7)suitInk+=amount;
    }
    width.push(row);left.push(a);right.push(b);
  }
  const mass=width.reduce((s,n)=>s+n,0);
  if(paper<3||mass<22)return 0;
  if(mass<42||mass>125||suitInk<34||suitInk>83||suitInk===54)return -1;
  let rank;
  if(width[3]>24)rank=left[4]>4?1:4;
  else if(width[4]>24)rank=2;
  else if(width[0]>25&&right[3]<3)rank=7;
  else if(left[1]>right[1]+1)rank=left[2]>=5?6:5;
  else if(right[3]>left[3]+3)rank=3;
  else return -1;
  const suit=red>4?(suitInk>54?0:1):(suitInk>54?2:3);
  return suit*8+rank;
}
const fileX=i=>i<6?54+38*i:i<9?54+28*(i-6):156.5+28*(i-9);
function cardPoint(piles,i){
  return [fileX(i),i<6?56+12*Math.max(0,piles[i].length-1):22];
}
function readDeal(p){
  const piles=[],home=[],seen=new Set();
  let selected=-1;
  for(let i=0;i<9;i++){
    const a=[],x=fileX(i),base=i<6?50:10;
    for(let j=0;j<(i<6?7:1);j++){
      const y=base+12*j;
      let gold=0;
      for(const dx of [-12,11])for(let dy=0;dy<8;dy++){
        const k=4*(W*(y+dy)+x+dx);
        if(p[k]>184&&p[k]-p[k+1]>40&&p[k+1]-p[k+2]>73)gold++;
      }
      const raised=gold>=10;
      const label=cardLabel(p,x-9,y-(raised?2:0));
      if(!label)break;
      if(label<0||seen.has(label))return null;
      seen.add(label);a.push(label);
      if(raised){
        if(selected>=0)return null;
        selected=i;break;
      }
    }
    piles.push(a);
  }
  // Missing cards must be an unbroken run from the ace, with a matching
  // occupied home cell. Reject duplicates, unreadable ranks and gaps.
  for(let suit=0;suit<4;suit++){
    let n=0;
    while(n<7&&!seen.has(suit*8+n+1))n++;
    for(let j=n+1;j<=7;j++)if(!seen.has(suit*8+j))return null;
    const [r,g,b]=color(p,fileX(9+suit)+6,16,2);
    if(n?Math.min(r,g,b)<173:g<r+26||g<b+7)return null;
    home.push(n);
  }
  return seen.size?{piles,home,selected}:null;
}
function dealKey({home,piles}){
  return signature(home)+':'+piles.map(signature).join('/');
}
function cardPlan({piles,home}){
  const seen=new Set(),plan=[];
  let budget=2200;
  function search(){
    if(--budget<0||plan.length>=98)return false;
    if(home.every(n=>n===7))return true;
    const board=piles.map(signature);
    const tag=signature(home)+board.slice(0,6).sort().join('/')+':'+board.slice(6).sort().join('/');
    if(seen.has(tag))return false;
    seen.add(tag);
    const choices=[];
    for(let a=0;a<9;a++){
      const source=piles[a],v=source[source.length-1];
      if(!v)continue;
      const rank=v%8,suit=v>>3,buried=source[source.length-2];
      if(rank===home[suit]+1)choices.push({a,b:suit+9,value:100-rank});
      let empty=false,reserve=false;
      for(let b=0;b<9;b++){
        if(a===b||piles[b].length>=7)continue;
        const top=piles[b][piles[b].length-1];
        if(b>=6){
          if(a>=6||top||reserve)continue;
          reserve=true;
        }else if(top){
          if((top<16)===(v<16)||top%8!==rank+1)continue;
        }else{
          if(empty||source.length<2)continue;
          empty=true;
        }
        const expose=buried?(home[buried>>3]+1===buried%8?18:8-buried%8):0;
        const value=(top?10:b<6?2:0)+expose+(a>=6?6:0);
        choices.push({a,b,value});
      }
    }
    choices.sort((x,y)=>y.value-x.value);
    for(const {a,b} of choices){
      const v=piles[a].pop();
      // The visible free cells compact left when a card leaves.
      if(a>=6){piles.splice(a,1);piles.push([]);}
      if(b<9)piles[b].push(v);else home[b-9]++;
      plan.push([a,b]);
      const success=search();
      if(b<9)piles[b].pop();else home[b-9]--;
      if(a>=6)piles.splice(a,0,piles.pop());
      piles[a].push(v);
      if(success)return true;
      plan.pop();
      if(budget<=0)break;
    }
    return false;
  }
  return search()?plan:[];
}
function cards(){
  let expected='',pending=null,plan=[],prior='';
  return (p,at,w,h)=>{
    if(w!==W||h!==H)return hold('card labels require the original crop');
    const game=readDeal(p);
    if(!game)return hold('waiting for the full deck');
    const {piles,home,selected}=game,seen=dealKey(game);
    if(pending){
      const [a,b]=pending;
      if(selected!==a||expected!==seen)return hold('checking the card selection');
      pending=null;
      const point=cardPoint(piles,b),v=piles[a].pop();
      if(a>=6){piles.splice(a,1);piles.push([]);}
      if(b<9)piles[b].push(v);else home[b-9]++;
      expected=dealKey(game);
      const action=click(...point);
      action.rest=125;
      return action;
    }
    if(selected>=0)return hold('unconfirmed selected card');
    if(prior!==seen){prior=seen;return hold('checking the card layout');}
    if(!expected){plan=cardPlan(game);expected=seen;}
    if(seen!==expected||!plan.length)return hold('waiting for the planned deal');
    pending=plan.shift();
    return click(...cardPoint(piles,pending[0]));
  };
}

function factoryFor(name){
  const create=name==='Number Merge'?merge:name==='Gem Match'?gem:name==='Five in a Row'?five:
    name==='Block Drop'?drop:name==='Box Pusher'?box:name==='Pair Link'?link:
    name==='Car Escape'?car:name==='Tactics'?tactic:name==='Free Cell Seven'?cards:null;
  if(!create)return null;
  return ()=>{
    let advise=create();
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();return hold('masked practice board');}
      if(locked!==true)return hold('waiting for a locked practice board');
      return advise(p,frame.at,frame.width,frame.height);
    };
  };
}
module.exports={factoryFor};
