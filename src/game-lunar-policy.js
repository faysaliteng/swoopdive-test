'use strict';
// Practice-only motion advisers. The caller validates freshness, viewport,
// scene continuity, motion lock and endpoints. All outputs are tentative.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function key(names,ms,rest=0){
  return {state:'suggest',kind:'keys',keys:Array.isArray(names)?names:[names],ms,rest,tentative:true};
}
function clamp(x,lo,hi){return Math.max(lo,Math.min(x,hi));}
function median(values){
  values.sort((a,b)=>a-b);
  return values.length?values[Math.floor(values.length/2)]:0;
}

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


// The projected landing target is the center of the green marker ring.
// Infer depth from the aircraft's ground marker, not its raised body.
function landerSignals(){
  const scan=segmenter((r,g,b,x,y)=>{
    if(x<65&&y>=96)return 0;
    if(r-g>75&&r-b>80&&g<85&&r>136)return 2;
    if(r>136&&g>73&&r-b>75&&g-b>45)return 3;
    return 0;
  });
  return p=>{
    const parts=scan(p);
    const ships=parts.filter(b=>{
      if(b.kind!==3||b.x<58||b.x>243||b.y<23||b.y>115||
         b.n<22||b.n>244||b.w<7||b.w>28||b.h<5||b.h>35)return false;
      let nose=0,window=0;
      for(let y=b.y0-12;y<b.y0+3;y++)for(let x=Math.round(b.x)-7;x<Math.round(b.x)+8;x++){
        const i=(y*W+x)*4;
        if(p[i]>170&&p[i+1]>166&&p[i+2]>163)nose++;
        if(p[i]<68&&p[i+1]<77&&p[i+2]>p[i]+12)window++;
      }
      return nose>=15&&(b.n>=77||window>=5);
    }).sort((a,b)=>b.n-a.n);
    if(!ships.length||ships[1]&&ships[1].n>ships[0].n*.65)return null;
    const ship=ships[0];
    const shadow=parts.filter(b=>b.kind===2&&Math.abs(b.x-ship.x)<18&&b.y>ship.y+4&&
      b.w>=5&&b.w<=14&&b.h>=3&&b.h<=9).sort((a,b)=>b.n-a.n)[0];
    const upper=[];
    let y0=H,y1=0,base=0;
    for(let y=0;y<H;y++){
      let row=0,sum=0;
      for(let x=0;x<W;x++){
        if(x<65&&y>=96)continue;
        const i=(y*W+x)*4,r=p[i],g=p[i+1],b=p[i+2];
        if(g-r<25||g-b<6||g<62)continue;
        if(y<16){row++;sum+=x+.5;}
        else if(y>=25&&Math.abs(x-base)<48&&Math.abs(x-base)>11){
          y0=Math.min(y0,y);y1=Math.max(y1,y);
        }
      }
      if(y<16&&row>=1&&row<=10)upper.push(sum/row);
      if(y===15){
        if(upper.length<12)return null;
        const x=median(upper);
        if(upper.some(v=>Math.abs(v-x)>5))return null;
        base=x+(W/2-x)*.12;
      }
    }
    const pad=y1>y0+2?(y0+y1)/2+1:null;
    return {ship,shadow,x:base,y:pad};
  };
}
// A damped alpha-beta filter combines motion from projected centers with
// the last proposed acceleration. Correct the next prediction on every crop.
function axis(current,prev,dt,floor=-Infinity){
  if(!prev)return {x:current,v:0,a:0};
  const v=prev.v+prev.a*dt;
  const x=Math.max(floor,prev.x+dt*(prev.v+v)*.5);
  const residual=current===null?0:clamp(current-x,-8,8);
  return {x:x+.55*residual,v:v+.135*residual/dt,a:0};
}
// A camera change can move the beacon and ship together. Restart
// acquisition on a large displacement, even on a locked frame.
function lunar(){
  const read=landerSignals();
  let prev,still=0,total=0;
  return (p,at,locked)=>{
    const seen=read(p);
    if(!seen){prev=null;return hold('waiting for the spacecraft and green beacon');}
    const {ship,shadow}=seen;
    const dt=prev?(at-prev.at)/1000:0;
    if(prev&&(dt<.01||dt>.2||Math.abs(prev.beacon-seen.x)>16||Math.abs(prev.sx-ship.x)>13)){
      prev=null;return hold('measuring new flight geometry');
    }
    // Perspective also raises the launch site in the picture as the
    // craft ascends. A visible red ground mark corrects that estimate.
    const neutral=prev?.neutral??clamp(ship.y,86,98);
    const inferred=(neutral-ship.y)*2;
    const height=shadow?Math.max(0,shadow.y-ship.y-8):Math.max(0,inferred+(prev?.bias??0));
    const bias=shadow?clamp(.65*(prev?.bias??0)+.35*(height-inferred),-15,12):prev?.bias??0;
    const z=axis(height,prev?.z,dt,0);
    const groundX=shadow?shadow.x:ship.x;
    const groundY=shadow?shadow.y:ship.y+8+z.x;
    // Offset the leftward approach slightly to clear the station dome.
    // Keep that offset fixed until a new flight is acquired.
    const west=prev?.west??(seen.x<W/2);
    const dx=groundX-seen.x+(west?13:1);
    const dy=seen.y===null?null:groundY-seen.y+5;
    const x=axis(dx,prev?.x,dt);
    const y=axis(dy??(prev?null:45),prev?.y,dt);
    const old=prev;
    const duty=old?.duty??.65;
    const missing=dy===null?(old?.missing??0)+dt:0;
    prev={x,y,z,at,west,bias,neutral,missing,beacon:seen.x,sx:ship.x,sy:ship.y,
      duty:duty+((locked?1:0)-duty)*Math.min(.5,dt*.72)};
    z.a=-15.5;
    if(!old)return hold('measuring drift toward the beacon');
    const change=Math.abs(ship.x-old.sx)+Math.abs(ship.y-old.sy)+Math.abs(seen.x-old.beacon);
    if(change>.55)still=0;
    else if(old.sent&&change<.13)still++;
    if(!locked)return hold('waiting for flight lock');
    if(still>3||total>=540)return hold('flight response uncertain');
    if(missing>1.8)return hold('waiting for the landing ring');
    if(z.x<7&&(Math.abs(old.sx-ship.x)>4||Math.abs(old.beacon-seen.x)>4)){
      prev=null;return hold('waiting for a stable view of the launch site');
    }
    const horizontal=Math.hypot(x.x,y.x*1.6);
    const targetHeight=clamp((horizontal-9)*2.8,0,west?59:54);
    // Keep some braking authority before a possible loss of tracking.
    // Never apply thrust during the loss itself.
    const reserve=clamp((.63-duty)*15,0,6);
    const ascent=clamp((targetHeight-z.x)*.8,Math.max(-4.8,-z.x*.17-2.6),25);
    const thrust=(duty<.39&&z.x<65&&horizontal>16)||
      z.v<ascent+1.6+reserve||(z.x<6&&horizontal>13);
    const vxGoal=west?clamp(-x.x*.5,-20,20):clamp(-x.x*.36,-11,11);
    const vyGoal=west?clamp(-y.x*.46,-10,10):clamp(-y.x*.37,-6,6);
    const ex=vxGoal-x.v,ey=vyGoal-y.v;
    const keys=[];
    if(thrust){keys.push('space');z.a=23;}
    // Rise vertically before crossing. The eastbound camera tended to
    // lose tracks on fast flybys, so use smaller simultaneous targets.
    const clear=z.x>14||horizontal<32;
    if(clear&&Math.abs(ex)>1.9&&(!west||Math.abs(ex)>1.30*Math.abs(ey))){
      keys.push(ex<0?'left':'right');x.a=Math.sign(ex)*20;
    }
    if(clear&&dy!==null&&((!x.a&&Math.abs(ey)>1.3)||(!west&&Math.abs(ey)>1.6))){
      keys.push(ey<0?'up':'down');y.a=Math.sign(ey)*16;
    }
    const pulse=horizontal>22||(thrust&&ascent-z.v>1.5)?175:142;
    if(!keys.length)return hold('coasting toward the beacon');
    prev.sent=true;total++;
    return key(keys,pulse);
  };
}

function factoryFor(name){
  let create;
  if(name==='Lunar Hop')create=lunar;
  if(!create)return null;
  return ()=>{
    let advise=create(),sent;
    return (frame,locked)=>{
      const p=pixels(frame);
      if(!p){advise=create();sent=undefined;return hold('masked practice view');}
      const a=advise(p,frame.at,locked);
      if(a.state!=='suggest'&&sent===undefined)return a;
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
