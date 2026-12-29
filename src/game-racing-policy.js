'use strict';
// Practice-only steering adviser. The caller validates freshness, viewport,
// scene continuity, motion lock and gesture bounds. All outputs are tentative.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function key(name,ms){
  return {state:'suggest',kind:'keys',keys:Array.isArray(name)?name:[name],ms,rest:0,tentative:true};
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

// Eliminate long, thin red guard rails by looking for dense patches, then
// fit the car's longitudinal axis from the red body around its windows.
function raceCar(){
  const ink=new Uint8Array(W*H),sum=new Uint32Array((W+1)*(H+1));
  return p=>{
    for(let y=0;y<H;y++){
      let total=0;
      for(let x=0;x<W;x++){
        const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
        const on=r>105&&g<106&&r-g>63&&r-b>58&&Math.abs(g-b)<18;
        ink[W*y+x]=on?1:0;
        total+=ink[W*y+x];
        sum[(y+1)*(W+1)+x+1]=total+sum[y*(W+1)+x+1];
      }
    }
    const size=W+1;
    let x=0,y=0,n=0,left=W,right=0,top=H,bottom=0;
    for(let j=4;j<H-4;j++)for(let i=4;i<W-4;i++){
      const k=(j-4)*size+i-4;
      const count=sum[k]+sum[k+9*size+9]-sum[k+9*size]-sum[k+9];
      if(count<30)continue;
      x+=i+.5;y+=j+.5;n++;
      left=Math.min(i,left);right=Math.max(i,right);
      top=Math.min(j,top);bottom=Math.max(j,bottom);
    }
    sum.fill(0);
    // Widely separated patches cannot belong to one practice vehicle.
    if(!n||n>105||right-left>17||bottom-top>17){ink.fill(0);return null;}
    x/=n;y/=n;
    let xx=0,yy=0,xy=0,dx=0,dy=0,m=0;
    for(let j=Math.max(0,Math.floor(y)-8);j<Math.min(H,y+8);j++)for(let i=Math.max(0,Math.floor(x)-8);i<Math.min(W,x+8);i++){
      const u=i+.5-x,v=j+.5-y;
      if(u*u+v*v>50||!ink[j*W+i])continue;
      xx+=u*u;yy+=v*v;xy+=u*v;dx+=u;dy+=v;m++;
    }
    ink.fill(0);
    if(m<34||m>96)return null;
    xx-=dx*dx/m;yy-=dy*dy/m;xy-=dx*dy/m;
    // A round or square blob gives no reliable longitudinal axis.
    if(Math.hypot(xx-yy,2*xy)<.08*(xx+yy))return null;
    return {x:x+dx/m,y:y+dy/m,angle:.5*Math.atan2(2*xy,xx-yy)};
  };
}
// Scan the pair of road edges at successive angles around the infield.
// A road is accepted only when the two shoulders enclose enough asphalt.
function raceRibbon(p){
  const count=180,circle=[];
  let recognized=0;
  for(let j=0;j<count;j++){
    const a=2*Math.PI*j/count,dx=Math.cos(a),dy=.53*Math.sin(a);
    let lo=Infinity,hi=-Infinity,road=0;
    for(let i=40;i<=296;i++){
      const x=Math.floor(150+i*.5*dx),y=Math.floor(80+i*.5*dy);
      const k=4*(W*y+x),r=p[k],g=p[k+1],b=p[k+2];
      if(r>120&&r-g>42&&r-b>45&&g<127){lo=Math.min(lo,i);hi=i;}
      if(r>50&&r<103&&b-r>=9&&g>r&&b>g)road++;
    }
    const width=(hi-lo)*.5*Math.hypot(dx,dy);
    if(width>=24&&width<64&&road>23){
      const radius=.25*(lo+hi);
      circle.push({x:150+radius*dx,y:80+radius*dy});
      recognized++;
    }else circle.push(null);
  }
  if(recognized<count*.78)return null;
  const lane=[];
  for(let j=0;j<count;j++){
    let x=0,y=0,total=0;
    for(let d=-3;d<=3;d++){
      const q=circle[(j+d+count)%count],weight=4-Math.abs(d);
      if(!q)continue;
      x+=weight*q.x;y+=weight*q.y;total+=weight;
    }
    if(!total)return null;
    lane.push({x:x/total,y:y/total});
  }
  return lane;
}
// Follow a point ahead on the ribbon, using the clockwise traffic rule
// for this practice course. The initial start needs the checkerboard.
// After a stop the same visual prompt can appear at the last checkpoint.
function startFlag(p,car){
  let light=0,dark=0;
  for(let y=Math.max(0,Math.floor(car.y)-14);y<Math.min(H,car.y+14);y++)for(let x=Math.max(0,Math.floor(car.x)-14);x<Math.min(W,car.x+14);x++){
    const i=4*(W*y+x);
    if(Math.min(p[i],p[i+1],p[i+2])>184)light++;
    if(Math.max(p[i],p[i+1],p[i+2])<39)dark++;
  }
  return light>=11&&dark>=11;
}
function startPrompt(p){
  let dark=0,left=0,right=0,shaft=0,head=0;
  for(let y=74;y<=85;y++)for(let x=123;x<=177;x++){
    const i=4*(W*y+x),r=p[i],g=p[i+1],b=p[i+2];
    if(y<76||y>83){
      if(r<67&&g<96&&b<70)dark++;
      continue;
    }
    if(Math.min(r,g,b)<150)continue;
    if(x<144)left++;
    if(x>=152)right++;
    if(x===147&&y>=78&&y<=82)shaft++;
    if(y===78&&x>=146&&x<=148)head++;
  }
  return dark>175&&left>25&&right>32&&shaft>=4&&head>=2;
}
function laneVisible(p,lane){
  let found=0;
  for(let j=0;j<lane.length;j+=5){
    const q=lane[j],i=4*(W*Math.floor(q.y)+Math.floor(q.x));
    if(p[i]>45&&p[i]<165&&p[i+2]>=p[i]-12&&p[i+1]<=p[i]+29)found++;
  }
  return found>=26;
}
function race(){
  const read=raceCar();
  let lane,prior,lastDriving=-Infinity,deviation,lastStart=null,repeats=0;
  // Remember visible excursions in this lane only. A later stationary
  // checkpoint and prompt can corroborate an unsuccessful approach.
  const bias=new Float32Array(180);
  function adjust(at){
    if(!deviation||at-deviation.at>650)return;
    // Countersteer on the approach to the observed drift. Each update
    // is at most 5.5 degrees and total trim stays under 17 degrees.
    for(let d=0;d<=20;d++){
      const i=(deviation.index-d+bias.length)%bias.length;
      const weight=.4+.6*Math.sin(Math.PI*d/20);
      bias[i]=clamp(bias[i]-Math.sign(deviation.side)*.095*weight,-.285,.285);
    }
  }
  return (p,at,locked)=>{
    const car=read(p);
    if(!car){prior=null;return hold('waiting for the car');}
    if(!lane||!laneVisible(p,lane)){
      lane=raceRibbon(p);prior=null;lastDriving=-Infinity;deviation=null;bias.fill(0);lastStart=null;repeats=0;
      if(!lane)return hold('waiting for the track');
    }
    const before=prior;prior={...car,at};
    if(!before)return hold('checking the heading');
    const dt=(at-before.at)/1000;
    const dx=car.x-before.x,dy=car.y-before.y;
    const speed=Math.hypot(dx,dy)/dt;
    if(speed>95||dt<.02)return hold('checking the car position');
    let best=-1,near=Infinity;
    for(let i=0;i<lane.length;i++){
      const q=lane[i],d=(car.x-q.x)**2+(car.y-q.y)**2;
      if(d<near){best=i;near=d;}
    }
    if(near>15*15)return hold('waiting for a car in the lane');
    const ahead=lane[(best+2)%lane.length],behind=lane[(best+lane.length-2)%lane.length];
    const ax=ahead.x-behind.x,ay=ahead.y-behind.y;
    const side=(ax*(car.y-lane[best].y)-ay*(car.x-lane[best].x))/Math.max(1,Math.hypot(ax,ay));
    if(speed>20&&Math.abs(side)>6)deviation={index:best,side,at};
    if(!locked)return hold('checking the heading');
    if(speed<7){
      const checkpoint=at-lastDriving<1200&&near<36;
      if(!startPrompt(p)||!(startFlag(p,car)||checkpoint))return hold('waiting for the visible start prompt');
      // Do not keep restarting a short approach that repeatedly fails.
      if(repeats>=4)return hold('repeated unsuccessful starts');
      const gap=lastStart?Math.abs(best-lastStart.index):Infinity;
      const nearby=lastStart&&Math.min(gap,lane.length-gap)<=4;
      repeats=nearby&&at-lastStart.at<4000?repeats+1:0;
      if(repeats>=4)return hold('repeated unsuccessful starts');
      lastStart={index:best,at};
      if(checkpoint)adjust(at);
      lastDriving=-Infinity;deviation=null;
      // A tight bend at the restart needs steering from the first pulse.
      // A sharp tangent change can consume the whole turn radius. On
      // gentler bends require a corroborating correction as well.
      const enter=lane[(best+6)%lane.length],exit=lane[(best+10)%lane.length];
      const ex=exit.x-enter.x,ey=exit.y-enter.y;
      const bend=Math.atan2(ax*ey-ay*ex,ax*ex+ay*ey);
      const recovery=checkpoint&&repeats>0&&Math.abs(bend)>.47&&bias[best]*Math.sign(bend)>.03;
      if(Math.abs(bend)>.9||recovery)
        return key(['up',bend>0?'right':'left'],125);
      return key('up',100);
    }
    const ux=Math.cos(car.angle),uy=Math.sin(car.angle);
    const sign=Math.sign(dx*ux+dy*uy);
    if((ax*ux+ay*uy)*sign<=0)return hold('watching the direction of travel');
    lastDriving=at;
    // Compare the local tangent with a downstream tangent. On sharp
    // bends, look farther ahead to begin steering before the apex.
    const enter=lane[(best+8)%lane.length],exit=lane[(best+12)%lane.length];
    const ex=exit.x-enter.x,ey=exit.y-enter.y;
    const bend=Math.atan2(ax*ey-ay*ex,ax*ex+ay*ey);
    const reach=14+clamp(Math.abs(bend)-.2,0,1)*11;
    let target=best;
    for(let i=1;i<=16;i++){
      target=(best+i)%lane.length;
      const q=lane[target];
      if(Math.hypot(q.x-car.x,q.y-car.y)>=reach)break;
    }
    const a=lane[target].x-car.x,b=lane[target].y-car.y;
    const error=Math.atan2(sign*(ux*b-uy*a),sign*(ux*a+uy*b))+bias[best];
    if(Math.abs(error)<.079)return hold('coasting along the lane');
    // Pulse durations are calibrated for this practice vehicle. The
    // adviser has to see a changed image before another command.
    // A correction can saturate at the old pulse limit. Give it a
    // little extra duration only after a confirmed failed approach.
    const extra=clamp(Math.round(180*Math.sign(error)*bias[best]),0,30);
    const ms=clamp(Math.round(Math.abs(error)*525),42,150+extra);
    return key(error>0?'right':'left',ms);
  };
}

function factoryFor(name){
  let create;
  if(name==="Race Track")create=race;
  if(!create)return null;
  return ()=>{
    let advise=create(),sent;
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();sent=undefined;return hold('masked practice view');}
      const a=advise(p,frame.at,locked===true);
      if(a.state!=='suggest'&&sent===undefined)return a;
      if(a.state==='suggest'&&locked!==true)return hold('waiting for the visual lock');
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
