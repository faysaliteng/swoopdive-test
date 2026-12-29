'use strict';
// Visual advisers for offline practice. Only the cropped pixels and the
// monotonic sample time enter a decision. A proposal grants no permission.
const W=300,H=160;
const hold=reason=>({state:'hold',reason});
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
function move(x,y,ms=50) {return {state:'suggest',kind:'move',x:clamp(x,.5,W-1),y:clamp(y,.5,H-1),keys:[],ms,rest:0,tentative:true};}
function keys(key,ms,rest=0) {return {state:'suggest',kind:'keys',keys:[key],ms,rest,tentative:true};}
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
function scan(p,left,top,right,bottom,test){
  let x=0,y=0,n=0,l=W,r=0,t=H,b=0;
  for(let j=top;j<=bottom;j++)for(let i=left,k=4*(W*j+i);i<=right;i++,k+=4){
    if(!test(p[k],p[k+1],p[k+2],i,j))continue;
    n++;x+=i;y+=j;
    if(i<l)l=i;if(i>r)r=i;if(j<t)t=j;if(j>b)b=j;
  }
  return n?{n,x:x/n+.5,y:y/n+.5,l,r,t,b,w:r-l+1,h:b-t+1}:null;
}
function tennis(){
  let last;
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{last=null;return hold('waiting for the table and ball');};
    if(!p)return stop();
    const ball=scan(p,5,4,294,155,(r,g,b)=>r>187&&g>100&&g<222&&g>b+65&&r>g+25);
    if(!ball||ball.n<4||ball.n>44||ball.w>9||ball.h>9)return stop();
    const lines=scan(p,148,5,151,154,(r,g,b)=>r>151&&g>150&&b>135);
    const foe=scan(p,10,5,17,154,(r,g,b)=>r>145&&r>g+62&&r>b+41);
    const mine=scan(p,283,4,291,155,(r,g,b)=>b>186&&b>r+87&&b>g+62);
    if(!lines||lines.n<120||!mine||mine.h<19||mine.h>34||!foe||foe.h<18||foe.h>34)return stop();
    const prev=last;
    last={...ball,at:frame.at};
    if(!prev||!locked)return hold('watching the serve');
    const dt=frame.at-prev.at,dx=ball.x-prev.x,dy=ball.y-prev.y;
    if(dt<5||dt>200||Math.hypot(dx,dy)>dt*.46+1)return stop();
    if(dx<.2)return move(286,80,82);
    // Reflect the visual velocity at the horizontal sideline. Meet near
    // the edge of our paddle to return the ball away from the other bat.
    const impact=(281-ball.x)/dx;
    if(impact>3.5)return move(286,clamp(ball.y+dy,21,139),65);
    const bounce=y=>6+148-Math.abs((((y-6)%296)+296)%296-148);
    const aim=bounce(ball.y+dy*clamp(impact,0,4));
    const offset=aim>80?11:-11;
    return move(286,clamp(aim+offset,20,140),44);
  };
}
function blobs(p,match,min=3){
  const mask=new Uint8Array(W*H),q=new Int32Array(W*H),out=[];
  for(let i=0,k=0;i<mask.length;i++,k+=4)if(match(p[k],p[k+1],p[k+2]))mask[i]=1;
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    q[0]=i;mask[i]=0;let x=0,y=0,l=W,t=H,r=0,b=0,n=1;
    for(let j=0;j<n;j++){
      const c=q[j],u=c%W,v=(c/W)|0;
      x+=u;y+=v;if(u<l)l=u;if(v<t)t=v;if(u>r)r=u;if(v>b)b=v;
      for(let m=Math.max(0,v-1);m<=Math.min(H-1,v+1);m++)
        for(let a=Math.max(0,u-1);a<=Math.min(W-1,u+1);a++){
          const idx=m*W+a;if(mask[idx]){mask[idx]=0;q[n++]=idx;}
        }
    }
    if(n>=min)out.push({x:x/n+.5,y:y/n+.5,l,r,t,b,n,w:r-l+1,h:b-t+1});
    if(out.length>=128)return [];
  }
  return out;
}
function fruit(){
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p||!locked)return hold('waiting for fruit');
    let planks=0;
    for(let y=0;y<160;y+=10)for(let k=4*W*y;k<4*W*(y+1);k+=40){
      const r=p[k],g=p[k+1],b=p[k+2];
      if(r<132&&r>36&&r>g+15&&g>b+4&&g-b<30)planks++;
    }
    if(planks<365)return hold('wooden board not visible');
    const choices=blobs(p,(r,g,b)=>r>151&&r-b>75&&r>g+16&&g<225||g>81&&g-r>25&&g-b>26,36)
      .filter(o=>o.w>=9&&o.w<=23&&o.h>=9&&o.h<=23&&o.n/(o.w*o.h)>.48&&o.x>11&&o.x<289&&o.y<148);
    choices.sort((a,b)=>a.y-b.y);
    for(const o of choices){
      const x=Math.floor(o.x),y=Math.floor(o.y);
      if(y<8||scan(p,x-10,y-7,x+10,y+7,(r,g,b)=>Math.max(r,g,b)<37))continue;
      return {state:'suggest',kind:'drag',x:x-8,y,x2:x+8,y2:y,keys:[],ms:25,rest:58,tentative:true};
    }
    return hold('no isolated visible fruit');
  };
}
function canyon(){
  let last=0,previous=null,start=-Infinity;
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{previous=null;last=0;return hold('waiting for glider and gap');};
    if(!p)return stop();
    const plane=scan(p,52,1,77,146,(r,g,b)=>r>189&&g>194&&b>219&&g>b-37&&r>g-29&&r<b+10);
    if(!plane||plane.n<10||plane.n>108||plane.w<6||plane.w>22||plane.h<3||plane.h>19||Math.abs(plane.x-64)>5)return stop();
    const bands=blobs(p,(r,g,b)=>g>r+15&&g>b+24&&g>86&&g<188,7)
      .filter(o=>o.x>53&&o.h<=5&&o.w>=8&&o.w<=25);
    let goal=null;
    for(const a of bands)for(const b of bands){
      if(Math.max(a.w,b.w)<13||Math.abs(a.x-b.x)>7||b.y-a.y<35||b.y-a.y>64)continue;
      // A label sometimes covers a piece of the upper rim. Use the
      // complete edge as the reference for horizontal motion.
      const x=Math.abs(a.w-b.w)>4?(a.w>b.w?a.x:b.x):(a.x+b.x)*.5;
      if(!goal||x<goal.x)goal={x,y:(a.y+b.y)*.5};
    }
    if(!goal)return stop();
    const dy=last?plane.y-last:0;
    last=plane.y;
    const takeoff=scan(p,105,10,188,19,(r,g,b)=>r>194&&g>194&&b>194);
    const was=previous,elapsed=frame.at-(was?.at??frame.at);
    const prompt=!!takeoff&&takeoff.n>30&&takeoff.w>36&&takeoff.h<=10;
    previous={at:frame.at,x:goal.x,y:goal.y,prompt};
    // Require two complete views. A gate must move toward the plane or
    // be replaced by the following gate as the glider passes through.
    if(!was||elapsed<1||elapsed>170||Math.abs(dy)>.28*elapsed+2||
       frame.at-start<125)return hold('observing lift');
    const advance=was.x-goal.x;
    const closing=Math.abs(was.y-goal.y)<2 && Math.abs(advance-.053*elapsed)<3.6;
    const passed=was.x<=68&&goal.x>was.x+59&&goal.x<was.x+97;
    const waiting=prompt&&was.prompt&&Math.abs(advance)<1&&Math.abs(dy)<1;
    if(!waiting&&!closing&&!passed)return hold('waiting for consistent gate motion');
    if(waiting||plane.y+clamp(1.05*dy,-5,8)>goal.y+4){
      start=frame.at;
      return keys('space',33,50);
    }
    return hold('coasting through opening');
  };
}
function runner(){
  let last=-Infinity;
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p||!locked||frame.at-last<460)return hold('observing runner');
    const body=scan(p,54,112,65,128,(r,g,b)=>r>155&&g<121&&b<105&&r>g+78);
    const ground=scan(p,53,128,65,135,(r,g,b)=>g>r+28&&g>b+43&&g>99);
    if(!body||body.n<6||!ground||ground.n<24)return hold('waiting for a landing');
    const crate=scan(p,69,106,108,129,(r,g,b)=>r>112&&r>g+34&&g>b+30&&g>70&&b<110);
    const floor=scan(p,69,129,99,134,(r,g,b)=>g>r+28&&g>b+43&&g>99);
    if((crate&&crate.n>20)||!floor||floor.n<88){
      last=frame.at;
      return keys('space',50,50);
    }
    return hold('watching the next obstacle');
  };
}
// This activity verifies the plane and gate directly and only requests
// a single, short lift. It never acquires an arbitrary pointer or key.
function actorKey(name){
  if(typeof name!=='string')return null;
  switch(name.trim().toLowerCase()){
    case 'canyon glider':return ['space'];
    case 'platform dash':return ['right','space'];
    default:return null;
  }
}
function traffic(p,y,actor){
  const row=[];
  for(let x=0;x<W;x++){
    if(actor&&Math.abs(y-actor.y)<6&&Math.abs(x-actor.x)<6)continue;
    let ink=0;
    for(let i=y-5;i<=y+5;i++){
      const k=4*(i*W+x),r=p[k],g=p[k+1],b=p[k+2];
      if(r>121&&r-g>60&&g-b<23||r>141&&g>80&&g-b>56&&r>b+80||g>100&&g-r>42&&g-b>24||b>135&&b-g>56&&b-r>28)ink++;
    }
    if(!ink)continue;
    const tail=row[row.length-1];
    if(!tail||x-tail.r>9)row.push({l:x,r:x});
    else tail.r=x;
  }
  for(const a of row){a.x=.5*(a.l+a.r+1);a.w=a.r+1-a.l;}
  return row.filter(a=>a.w>=10);
}
function laneSpeed(cars,before,dt){
  const moves=[];
  for(const c of cars)if(c.l>5&&c.r<W-6){
    const hits=before.filter(a=>a.l>5&&a.r<W-6&&Math.abs(c.w-a.w)<5&&Math.abs(c.x-a.x)<.114*dt+2);
    if(hits.length!==1)continue;
    moves.push((c.x-hits[0].x)/dt);
  }
  if(!moves.length)return null;
  moves.sort((a,b)=>a-b);
  const mid=moves[Math.floor(moves.length/2)];
  return Math.abs(mid)>.009&&Math.abs(mid)<.116?mid:null;
}
function crossing(){
  let last;
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{last=null;return hold('waiting for the crossing');};
    if(!p)return stop();
    const turtle=blobs(p,(r,g,b)=>r>128&&g>62&&r>g+37&&g>b+24&&b<105,21)
      .filter(o=>o.x>36&&o.x<W-36&&o.w>=7&&o.w<=12&&o.h>=7&&o.h<=11);
    if(turtle.length!==1)return stop();
    const {x,y}=turtle[0],row=Math.round((y-8)/16);
    if(row<1||row>9||Math.abs(y-(8+row*16))>3)return stop();
    const lanes=[1,2,3,4,6,7,8],scene={at:frame.at},speed={};
    for(const lane of lanes){
      const cars=traffic(p,8+16*lane,turtle[0]);
      if(!cars.length||cars.length>7||cars.some(c=>c.w>52))return stop();
      scene[lane]=cars;
    }
    const before=last;
    last=scene;
    if(!before||!locked)return hold('watching traffic');
    const dt=frame.at-before.at;
    if(dt<9||dt>200)return hold('waiting for traffic timing');
    for(const lane of lanes){
      speed[lane]=laneSpeed(scene[lane],before[lane],dt);
      if(speed[lane]===null)return hold('waiting for car velocity');
    }
    const rest=row>5?5:0;
    const safe=(lane,u,start,end)=>{
      if(u<43||u>257)return false;
      if(!scene[lane])return true;
      const v=speed[lane];
      return !scene[lane].some(c=>u>=c.l+Math.min(start*v,end*v)-8&&u<=c.r+Math.max(start*v,end*v)+8);
    };
    // Predict the whole straight crossing to the next safe strip, including
    // uncertainty in the next observation. Recompute it after every step.
    const ms=50;
    function open(u,delay){
      for(let lane=row-1;lane>rest;lane--){
        const t=delay+(row-1-lane)*ms;
        if(!safe(lane,u,t,t+ms+36))return false;
      }
      return true;
    }
    if(open(x,0))return keys('up',25,25);
    for(const d of [-1,1]){
      const u=x+d*16;
      if(safe(row,u,0,ms+36)&&open(u,ms))return keys(d<0?'left':'right',25,25);
    }
    if(!safe(row,x,0,132)){
      if(safe(row-1,x,0,125))return keys('up',25,25);
      for(const d of [-1,1])if(safe(row,x+d*16,0,125))return keys(d<0?'left':'right',25,25);
    }
    return hold('watching for a clear crossing');
  };
}
// Compare possible steering directions to the relative paths of the
// visible shots. A newly seen hazard gets no assumed outgoing velocity.
function squadron(){
  let last;
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{last=null;return hold('waiting for the squadron');};
    if(!p)return stop();
    const ship=blobs(p,(r,g,b)=>g>167&&b>180&&r>143&&r<249,17)
      .filter(o=>o.y>=141&&o.y<154&&o.w>=7&&o.w<=19&&o.h>=6&&o.h<=16);
    const enemies=blobs(p,(r,g,b)=>r>147&&r-g>27&&g<150&&r-b>80||r>211&&g>131&&b<100||g>123&&g-r>61&&b>80,14)
      .filter(o=>o.y<133&&o.w>=7&&o.w<22&&o.h>=5&&o.h<=17);
    const shots=blobs(p,(r,g,b)=>r>135&&r-g>62&&r-b>35&&b>g+3,4)
      .filter(o=>o.w>=3&&o.w<=10&&o.h>=3&&o.h<=10);
    if(ship.length!==1||!enemies.length||enemies.length>35||shots.length>15)return stop();
    const x=(ship[0].l+ship[0].r)/2+1;
    const before=last,dt=frame.at-before?.at;
    const a=last={at:frame.at,enemies,shots,v:0};
    if(!before||dt<8||dt>200)return hold('watching formation');
    const rates=[];
    for(const o of enemies){
      const neighbors=before.enemies.filter(q=>Math.abs(o.x-q.x)<Math.min(11,2+dt*.085)&&Math.abs(o.y-q.y)<3.5);
      if(neighbors.length===1)rates.push((o.x-neighbors[0].x)/dt);
    }
    rates.sort((a,b)=>a-b);
    const v=rates.length?rates[Math.floor(rates.length/2)]:0;
    a.v=before.v*v>0?.68*before.v+.32*v:v;
    for(const shot of shots){
      const prev=before.shots.find(q=>Math.abs(q.x-shot.x)<2&&Math.abs(q.y+dt*.075-shot.y)<4);
      shot.v=prev?clamp((shot.y-prev.y)/dt,.058,.094):.075;
    }
    if(!locked)return hold('checking ship lock');
    const bounds=[Math.min(...enemies.map(o=>o.x)),Math.max(...enemies.map(o=>o.x))];
    function forecast(o){
      const time=clamp((140-o.y)/.20,0,700)+clamp(Math.abs(o.x-x)/.11,0,325);
      const shift=time*clamp(a.v,-.068,.068);
      return o.x+shift-2*Math.max(0,bounds[1]+shift-291)+2*Math.max(0,9-bounds[0]-shift);
    }
    function safe(u){
      for(const s of shots){
        const t0=Math.max(0,(133-s.y)/s.v),t1=Math.min(315,(158-s.y)/s.v);
        if(t1<t0)continue;
        const x0=x+clamp(u-x,-t0*.112,t0*.112);
        const x1=x+clamp(u-x,-t1*.112,t1*.112);
        if(s.x>=Math.min(x0,x1)-13&&s.x<=Math.max(x0,x1)+13)return false;
      }
      return true;
    }
    let best=null,low=Infinity;
    for(const o of enemies){
      const u=clamp(forecast(o),9,291);
      if(!safe(u))continue;
      const score=Math.abs(x-u)-o.y*.10;
      if(score<low){low=score;best=u;}
    }
    if(best===null)for(let step=0;step<145&&best===null;step+=5)for(const d of [1,-1]){
      const u=x+d*step;
      if(u>=8&&u<=292&&safe(u)){best=u;break;}
    }
    return best===null?hold('waiting for a clear lane'):move(best,147,66);
  };
}
// Fit a single angular displacement to the handles around the rim.
// The centre and ready handle must both remain visible. New or occluded
// handles may change the count, but never supply a rotation by themselves.
function wheel(){
  let last;
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{last=null;return hold('waiting for the wheel');};
    if(!p)return stop();
    const wood=scan(p,129,34,170,75,(r,g,b)=>r>113&&r>g+19&&g>b+17&&b<154);
    const ready=scan(p,147,145,153,156,(r,g,b)=>r>65&&r>g+17&&g>b+6&&g<82&&b<62);
    if(!wood||wood.n<1150||!ready||ready.n<7||ready.w>6||ready.h>10)return stop();
    const angles=blobs(p,(r,g,b)=>r>65&&r>g+17&&g>b+6&&g<82&&b<62,3)
      .filter(o=>Math.abs(Math.hypot(o.x-150,o.y-55)-51)<5&&o.w<11&&o.h<12)
      .map(o=>Math.atan2(o.y-55,o.x-150));
    if(angles.length<2||angles.length>15)return stop();
    const a=last,dt=frame.at-a?.at;
    last={angles,at:frame.at,v:null};
    if(!a||dt<15||dt>220)return hold('watching the wheel');
    const shifts=[];
    for(const next of angles)for(const prev of a.angles){
      const d=wrap(next-prev);
      if(Math.abs(d)<dt*.0045+.03)shifts.push(d);
    }
    const choices=shifts.map(d=>{
      const near=shifts.filter(u=>Math.abs(d-u)<.047);
      return {delta:near.reduce((v,t)=>v+t,0)/near.length,n:near.length};
    }).sort((u,v)=>v.n-u.n||Math.abs(u.delta-(a.v||0)*dt)-Math.abs(v.delta-(a.v||0)*dt));
    const fit=choices[0];
    if(!fit||fit.n<Math.max(2,Math.min(a.angles.length,angles.length)-1)||
       choices.some(u=>u.n===fit.n&&Math.abs(u.delta-fit.delta)>.085))
      return hold('checking rotation');
    last.v=fit.delta/dt;
    if(!locked||Math.abs(last.v)<.00025||a.v!==null&&Math.abs(a.v-last.v)>.00035)
      return hold('rotation changing');
    const gap=Math.min(...angles.map(u=>Math.abs(wrap(u+last.v*133-Math.PI/2))));
    if(gap<.36)return hold('waiting for a clear opening');
    return keys('space',33,142);
  };
}
// A used platform fades. Look for an unvisited rim above the faded line
// on every sample, even when the camera recentres after a bounce.
function hopper(){
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>hold('waiting for the ball and platform');
    if(!p||!locked)return stop();
    const ball=blobs(p,(r,g,b)=>r>162&&g<117&&b>41&&r>g+76,20)
      .filter(o=>o.w>=7&&o.w<=14&&o.h>=6&&o.h<=13);
    if(ball.length!==1)return stop();
    const x=ball[0].x,y=ball[0].y;
    const decks=blobs(p,(r,g,b)=>g>r+24&&g>b+35&&r>45&&b<119||r>142&&g<139&&b-g>14&&r-g>51||r>195&&g>135&&r-g>15&&g-b>78,24)
      .filter(o=>o.w>=26&&o.w<=58&&o.h<=11&&o.y>=4&&o.y<=y+43)
      .sort((a,b)=>b.y-a.y);
    if(!decks.length)return stop();
    const d=decks[0].x-x;
    if(Math.abs(d)<3.6)return hold('above the landing area');
    return keys(d<0?'left':'right',clamp(Math.round(Math.abs(d)/.068),25,100));
  };
}
// Compare the avatar's shoes with the turf edge. Predict the next rise,
// drop or hazard before the player reaches it.
function dash(){
  let jumped=-Infinity,previous;
  return (frame,locked)=>{
    const p=pixels(frame);
    const stop=()=>{previous=null;return hold('waiting for the runner and terrain');};
    if(!p)return stop();
    const hats=blobs(p,(r,g,b)=>b>138&&r<94&&b-g>48,6)
      .filter(o=>o.w>=4&&o.w<=10&&o.h>=2&&o.h<=6&&o.y>=15&&o.y<=H-13&&o.x>=4&&o.x<=W-7)
      .filter(o=>{
        const x=Math.floor(o.x),y=1+Math.floor(o.y);
        const jacket=scan(p,x-3,y+3,x+3,y+8,(r,g,b)=>r>143&&g>55&&r-g>47&&g>b+28);
        return jacket&&jacket.n>=6;
      });
    if(hats.length!==1)return stop();
    const x=Math.floor(hats[0].x),y=1+Math.floor(hats[0].y);
    const path=[];
    function turf(u){
      for(let j=25;j<154;j++){
        const k=4*(W*j+u),r=p[k],g=p[k+1],b=p[k+2];
        if(!(g>r+28&&g>b+39&&b<105))continue;
        for(let l=k+W*12;l<=k+W*24;l+=W*4)
          if(p[l]>93&&p[l]>p[l+1]+19&&p[l+1]>p[l+2]+13)return j;
      }
      return 165;
    }
    for(let i=-6;i<=Math.min(W-x-1,36);i++)path.push(turf(Math.max(0,x+i)));
    if(!path.some(v=>v<160))return stop();
    const before=previous,elapsed=frame.at-before?.at;
    previous={at:frame.at,x,y};
    if(!before||elapsed<10||elapsed>180||Math.abs(x-before.x)>2+.085*elapsed||
       Math.abs(y-before.y)>5+.26*elapsed)return hold('checking runner motion');
    const y0=y+10.5,onFloor=path.slice(0,13).some(v=>Math.abs(v-y0)<3);
    const ledge=path.findIndex((v,i)=>i>=10&&(v===165||v<y0-6))-6;
    const lower=Math.floor(y0-2);
    const danger=scan(p,x+3,lower-7,Math.min(W-1,x+20),lower,(r,g,b)=>
      r>165&&g>169&&b>165&&b>r&&g>=r&&b-r<37||r>99&&b>142&&r-g>33&&b-r>29);
    const jump=frame.at-jumped>500&&onFloor&&
      (ledge>0&&ledge<=12||danger&&danger.n>=4&&danger.l-x<=17);
    if(jump)jumped=frame.at;
    return {...keys('right',75),keys:jump?['right','space']:['right']};
  };
}
// Read labeled tower pads and the red wave button. Only act after
// independent observations, then wait for a visible state transition.
function defense(){
  const wait=()=>hold('waiting for the next visible wave');
  let last,seen=false,cycle=0,expected=0,pending=null;
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p||!locked){last=null;return wait();}
    const button=scan(p,117,142,183,158,(r,g,b)=>r>130&&r>g+57&&r>b+41);
    const caption=scan(p,124,145,176,154,(r,g,b)=>r>186&&g>186&&b>186);
    if(!button||button.n<515||button.n>904||button.w<53||button.h<12||!caption||caption.n<43){
      if(seen){cycle++;seen=false;expected=0;pending=null;}
      last=null;
      return wait();
    }
    const pads=blobs(p,(r,g,b)=>b>r+9&&b>g+4&&g>=r&&g>75&&r<142&&b<171,56)
      .filter(o=>o.w>=13&&o.w<=23&&o.h>=12&&o.h<=25&&o.x>=8&&o.x<=290&&
        (Math.abs(o.y-54)<4||Math.abs(o.y-105)<4));
    const top=pads.filter(o=>o.y<82).sort((a,b)=>a.x-b.x);
    const low=pads.filter(o=>o.y>82).sort((a,b)=>a.x-b.x);
    if(top.length!==5||low.length!==5){last=null;return wait();}
    const levels=[];
    for(const o of [low[3],top[2],low[4]]){
      const x=Math.floor(o.x),y=Math.floor(o.y),count=fn=>scan(p,x-7,y-7,x+7,y+7,fn)?.n||0;
      const blue=count((r,g,b)=>b>r+44&&b>g+25);
      const purple=count((r,g,b)=>r>90&&b>g+60&&r>g+18);
      const plus=count((r,g,b)=>r>184&&g>184&&b>184);
      const red=count((r,g,b)=>r>143&&r>g+69&&r>b+78);
      const level=purple>=54?2:blue>=57?1:red>=56?3:plus>=6&&o.n>188?0:-1;
      if(level===-1){last=null;return wait();}
      levels.push({x,y,level});
    }
    const snapshot=JSON.stringify(levels);
    const stable=last===snapshot;
    last=snapshot;
    if(!stable)return wait();
    if(pending){
      if(levels[pending.index].level!==pending.level)return wait();
      expected++;
      pending=null;
    }
    if(seen)return wait();
    const atCycle=[[0,1,2],[0],[1],[2],[0],[1]][cycle];
    if(!atCycle)return wait();
    const index=atCycle[expected];
    if(expected>=atCycle.length){seen=true;return {state:'suggest',kind:'click',x:button.x,y:button.y,keys:[],ms:35,rest:75,tentative:true};}
    const tgt=levels[index];
    if(tgt.level!==(cycle===0?0:cycle<=3?1:2))return wait();
    pending={index,level:tgt.level+1};
    return {state:'suggest',kind:'click',x:tgt.x,y:tgt.y,keys:[],ms:35,rest:75,tentative:true};
  };
}
// Match the four roof colors, track the approaching wagon and read each
// switch arrow by the tilt of its yellow pixels in the circular control.
function railSwitch(){
  const tone=(r,g,b)=>r>147&&r-g>63&&r-b>55?0:b>146&&b-r>63&&b-g>39?1:r>158&&g>112&&r-g>19&&g-b>56?2:g>75&&g-r>28&&b>69&&g-b>10&&g-b<46&&b>r+15?3:-1;
  const terminals=[12,53,88,127];
  const switches=[[75,80],[140,42.5],[140,117.5]];
  const wait=()=>hold('looking for a clear switch and an approaching train');
  let prior,pending;
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p){prior=null;return wait();}
    for(let i=0;i<4;i++){
      const y=terminals[i];
      if((scan(p,274,y-1,294,y+2,(r,g,b)=>tone(r,g,b)===i)?.n||0)<31){prior=null;return wait();}
    }
    const arrow=([x,y])=>{
      let skew=0;
      const a=scan(p,x-5,Math.floor(y-4),x+4,Math.floor(y+4),(r,g,b,u,v)=>{
        if(r<161||g<93||g-b<43)return false;
        skew+=(u-x+.5)*(v-y+.5);
        return true;
      });
      if(!a||a.n<16||a.n>32||a.w<6||Math.abs(skew)<5)return -1;
      return skew>0?1:0;
    };
    const position=switches.map(arrow);
    if(pending){
      if(position[pending.id]!==pending.value)return wait();
      pending=null;
    }
    const trains=[];
    for(let color=0;color<4;color++){
      for(const o of blobs(p,(r,g,b)=>tone(r,g,b)===color,43)){
        if(o.w<11||o.w>23||o.h<6||o.h>20||o.n>170)continue;
        if(o.x<6||o.x>132||Math.abs(Math.abs(o.y-80)-Math.max(0,o.x-75)*.58)>5)continue;
        trains.push({...o,color});
      }
    }
    const old=prior;prior=trains;
    // Keep observing while the generic tracker is uncertain. Only a new,
    // locked frame can issue a command, even when a train is in range.
    if(!old||!locked)return wait();
    const changes=[];
    for(const o of trains){
      const seen=old.filter(v=>v.color===o.color&&v.x<o.x&&o.x-v.x<13&&Math.abs(v.y-o.y)<9);
      if(seen.length!==1)continue;
      const joint=o.x<64?0:o.x>86&&o.x<129&&Math.abs(o.y-80)>5?o.y<80?1:2:-1;
      if(joint<0||position[joint]<0)continue;
      const lane=o.color>>1;
      if(joint!==0&&lane!==joint-1)continue;
      const want=joint===0?lane:(o.color&1);
      if(position[joint]!==want)changes.push({id:joint,value:want,remaining:switches[joint][0]-o.x});
    }
    if(!changes.length)return wait();
    changes.sort((a,b)=>a.remaining-b.remaining);
    pending=changes[0];
    const [x,y]=switches[pending.id];
    return {state:'suggest',kind:'click',x,y,keys:[],ms:35,rest:65,tentative:true};
  };
}
// Pair a moving wing shape with its matching marked runway. Observe
// again after each drag. Do not select either stationary runway marker.
function controlTower(){
  let last=[];
  const pads=[[90,110],[210,52.5]];
  const wait=()=>hold('looking for a plane and its runway');
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p||!locked){last=[];return wait();}
    const colors=[(r,g,b)=>r>153&&r-g>55&&r-b>55,(r,g,b)=>b>156&&b-r>61&&b-g>30];
    const flying=[];
    for(const [color,[tx,ty]] of pads.entries()){
      const nearby=(x,y)=>Math.hypot(tx-x,ty-y);
      const runway=scan(p,tx-9,Math.floor(ty-9),tx+9,Math.floor(ty+9),colors[color]);
      const mark=scan(p,tx-6,Math.floor(ty-6),tx+6,Math.floor(ty+6),(r,g,b)=>r>195&&g>195&&b>195);
      if(!runway||runway.n<26||runway.w<12||runway.h<12||!mark||mark.n<31){last=[];return wait();}
      for(const a of blobs(p,colors[color],29)){
        if(a.w<7||a.h<7||a.w>19||a.h>19||a.n>113||nearby(a.x,a.y)<12)continue;
        if(a.l<=0||a.r>=299||a.t<=0||a.b>=159)continue;
        flying.push({...a,color,d:nearby(a.x,a.y),tx,ty,at:frame.at});
      }
    }
    const before=last;last=flying;
    const plans=[];
    for(const a of flying){
      const neighbors=before.filter(b=>a.color===b.color&&frame.at>b.at&&frame.at-b.at<=240&&
        Math.hypot(a.x-b.x,a.y-b.y)<(frame.at-b.at)*.085+2);
      if(neighbors.length!==1)continue;
      const b=neighbors[0],dx=a.x-b.x,dy=a.y-b.y,speed=Math.hypot(dx,dy);
      // Measure progress over several observations to suppress one-pixel
      // heading jitter. A fresh route remains active while the plane
      // actually moves down the observed line toward its destination.
      a.route=b.route;
      if(a.route){
        const r=a.route;
        const along=((a.x-r.x)*(a.tx-r.x)+(a.y-r.y)*(a.ty-r.y))/r.length;
        const across=Math.abs((a.x-r.x)*(a.ty-r.y)-(a.y-r.y)*(a.tx-r.x))/r.length;
        if(a.at-r.at<650)continue;
        if(along>=2&&across<4&&a.d<r.length-1.5){
          a.route={x:a.x,y:a.y,at:a.at,length:a.d};
          continue;
        }
      }
      if(speed<.65)continue;
      if(flying.some(c=>a!==c&&Math.hypot(a.x-c.x,a.y-c.y)<14))continue;
      plans.push(a);
    }
    plans.sort((a,b)=>a.d-b.d);
    if(!plans.length)return wait();
    const a=plans[0];
    a.route={x:a.x,y:a.y,at:a.at,length:a.d};
    return {state:'suggest',kind:'drag',x:a.x,y:a.y,x2:a.tx*frame.width/W,y2:a.ty*frame.height/H,keys:[],ms:75,rest:25,tentative:true};
  };
}
// Pair opposite signals only. Observe red on both previous approaches
// and wait for an empty intersection before opening the other road.
function junction(){
  const marks=[[128,57],[171,103],[126,101],[173,59]];
  const wait=()=>hold('observing traffic and signal feedback');
  let chosen=null,since=0,clear=null,pending,stopFor=null;
  return (frame,locked)=>{
    const p=pixels(frame);
    if(!p||!locked){clear=null;return wait();}
    const at=frame.at;
    const lamps=marks.map(([x,y])=>{
      const n=f=>scan(p,x-5,y-5,x+5,y+5,f)?.n||0;
      const red=n((r,g,b)=>r>164&&r-g>60&&r-b>50);
      const green=n((r,g,b)=>g>167&&g-r>37&&g-b>13);
      return red>46&&red<100&&!green?0:green>46&&green<100&&!red?1:-1;
    });
    if(lamps.includes(-1)){clear=null;return wait();}
    const open=[lamps[0]+lamps[1],lamps[2]+lamps[3]];
    if(open[0]&&open[1])return wait();
    if(pending){
      if(lamps[pending.i]!==pending.value)return wait();
      pending=null;
    }
    const traffic=(l,t,r,b)=>scan(p,l,t,r,b,
      (red,green,blue)=>Math.max(Math.abs(red-69),Math.abs(green-75),Math.abs(blue-86))>15)?.n||0;
    const dirs=[traffic(139,1,145,51),traffic(155,109,161,158),
      traffic(1,85,121,90),traffic(178,69,298,74)];
    const queue=[Math.max(...dirs.slice(0,2)),Math.max(...dirs.slice(2))];
    const click=(i,value)=>{
      const [x,y]=marks[i];pending={i,value};clear=null;
      return {state:'suggest',kind:'click',x,y,keys:[],ms:35,rest:58,tentative:true};
    };
    if(chosen===null){
      chosen=open[0]?0:open[1]?1:queue[0]+queue[1]<29?null:queue[0]>.74*queue[1]?0:1;
      since=at;
    }
    if(chosen===null)return wait();
    const other=1-chosen;
    if(open[other])return wait();
    const pressure=queue[other]>(other===0?125:268);
    if(open[chosen]&&stopFor===null&&at-since>900&&queue[other]>34&&
      (pressure||queue[chosen]<30||at-since>(chosen===0?3300:2500)))stopFor=other;
    if(stopFor!==null){
      for(const i of [chosen*2,chosen*2+1])if(lamps[i]===1)return click(i,0);
      chosen=stopFor;stopFor=null;since=at;clear=null;
    }
    if(!open[chosen]){
      if(traffic(136,66,163,93)>9){clear=null;return wait();}
      if(clear===null){clear=at;return wait();}
      if(at-clear<340)return wait();
      since=at;
    }
    for(const i of [chosen*2,chosen*2+1])if(lamps[i]===0)return click(i,1);
    return wait();
  };
}
function factoryFor(name){
  if(name==='Traffic Control')return junction;
  if(name==='Control Tower')return controlTower;
  if(name==='Train Switch')return railSwitch;
  if(name==='Tower Defense')return defense;
  if(name==='Platform Dash')return dash;
  if(name==='Sky Hopper')return hopper;
  if(name==='Knife Wheel')return wheel;
  if(name==='Space Squadron')return squadron;
  if(name==='Road Crossing')return crossing;
  if(name==='Fruit Slicer')return fruit;
  if(name==='Canyon Glider')return canyon;
  if(name==='Dusk Runner')return runner;
  if(name==='Table Tennis')return tennis;
  return null;
}
module.exports={factoryFor,actorKey};
