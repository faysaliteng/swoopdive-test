'use strict';
// Visual adviser for the selected Forklift practice crop. No external
// calls or full frame retention. The wrapper supplies current lock and time.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function keys(names,ms=125){return {state:'suggest',kind:'keys',keys:names.split(' '),ms,rest:0,tentative:true};}
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const wrapAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Normalize viewport scale before measuring geometry. Discard partial masks.
function pixels({width:w,height:h,data}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<200||w>640||h<100||h>360||Math.abs(w/h-W/H)>=.1||
     !ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.length!==4*w*h)return null;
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
// X points right and Z forward. The heading grows clockwise. Distances
// are expressed in inset floor pixels relative to the starting truck.
function world(p,x,z){
 const c=Math.cos(p.a),s=Math.sin(p.a);
 return {x:p.x+c*x+s*z,z:p.z+c*z-s*x};
}
function local(p,t){
 const c=Math.cos(p.a),s=Math.sin(p.a);
 return {x:c*(t.x-p.x)-s*(t.z-p.z),z:c*(t.z-p.z)+s*(t.x-p.x)};
}

// The corner inset turns with the truck. Only near-neutral floor samples
// contribute to motion. The cab, cargo, walls and colored markings are outliers.
function readFloor(p,grid){
 grid.fill(0);
 let count=0;
 for(let y=0;y<61;y++){
  for(let x=0,i=4*(300*(y+95)+4);x<61;x++,i+=4){
   const r=p[i],g=p[i+1],b=p[i+2];
   if(r<174||r>211||g<r||g>r+2||b<r||b>r+5)continue;
   grid[61*y+x]=r;
   count++;
  }
 }
 return count;
}
// Keep sparse floor luminance and centered derivatives, never a source crop.
// Local gradients must have neutral support at both ends of each axis.
function signatures(grid){
 const x=new Int8Array(900),y=new Int8Array(900),l=new Uint8Array(900);
 const gx=new Float32Array(900),gy=new Float32Array(900);
 let n=0;
 for(let j=1;j<60;j+=2)for(let i=1;i<60;i+=2){
  const k=61*j+i;
  if(grid[k]&&grid[k+1]&&grid[k-1]&&grid[k+61]&&grid[k-61]){
   x[n]=i-30;y[n]=j-41;l[n]=grid[k];
   gx[n]=.5*(grid[k+1]-grid[k-1]);gy[n]=.5*(grid[k+61]-grid[k-61]);n++;
  }
 }
 return {x,y,l,gx,gy,n};
}
// Score a rigid planar warp with a bounded loss. Missing floor is excluded.
function translation(g,ref,dx,dy,c,s,best){
 const maximum=Math.ceil(ref.n/4),limit=best*maximum;
 let n=0,error=0;
 for(let i=0;i<ref.n;i+=4){
  const x=Math.round(30+dx+c*ref.x[i]+s*ref.y[i]);
  const y=Math.round(41+dy+c*ref.y[i]-s*ref.x[i]);
  if(x<0||y<0||x>=61||y>=61)continue;
  const q=g[y*61+x];
  if(!q)continue;
  const e=q-ref.l[i];
  error+=Math.min(81,e*e);
  // Even perfect remaining samples cannot beat the current minimum.
  if(error>=limit)return Infinity;
  n++;
 }
 return n>=Math.max(26,.36*maximum)?error/n:Infinity;
}
// Subpixel Gauss-Newton refinement with bilinear luminance sampling. The
// third Jacobian column is the derivative with respect to the heading. The
// rotated reference gradient avoids bias from a noisy new sample. A
// rank-deficient normal matrix or too little overlap rejects the observation.
function refine(g,ref,dx,dy,a){
 let err,n;
 for(let iter=0;iter<8;iter++){
  const c=Math.cos(a),s=Math.sin(a);
  let aa=0,ab=0,ac=0,bb=0,bc=0,cc=0,ae=0,be=0,ce=0;
  n=0;err=0;
  for(let j=0;j<ref.n;j++){
   const u=c*ref.x[j]+s*ref.y[j],v=c*ref.y[j]-s*ref.x[j];
   const x=30+dx+u,y=41+dy+v;
   if(x<1||y<1||x>=59||y>=59)continue;
   const i=x|0,k=y|0,z=k*61+i;
   const Q=g[z],R=g[z+1],S=g[z+61],T=g[z+62];
   if(!(Q&&R&&S&&T))continue;
   const l=x-i,b=y-k;
   const e=(1-b)*(Q+l*(R-Q))+b*(S+l*(T-S))-ref.l[j];
   err+=Math.min(81,e*e);n++;
   const mx=c*ref.gx[j]+s*ref.gy[j],my=c*ref.gy[j]-s*ref.gx[j];
   const ma=v*mx-u*my;
   const w=Math.abs(e)>3?3/Math.abs(e):1;
   aa+=w*mx*mx;ab+=w*mx*my;ac+=w*mx*ma;
   bb+=w*my*my;bc+=w*my*ma;cc+=w*ma*ma;
   ae-=w*mx*e;be-=w*my*e;ce-=w*ma*e;
  }
  if(n<100)return null;
  const a1=bb*cc-bc*bc,a2=ac*bc-ab*cc,a3=ab*bc-ac*bb;
  const b2=aa*cc-ac*ac,b3=ab*ac-aa*bc,c3=aa*bb-ab*ab;
  const det=aa*a1+ab*a2+ac*a3;
  if(det<1e-4)return null;
  const ux=(a1*ae+a2*be+a3*ce)/det,uy=(a2*ae+b2*be+b3*ce)/det,ua=(a3*ae+b3*be+c3*ce)/det;
  dx+=ux;dy+=uy;a+=ua;
  if(ux*ux+uy*uy+900*ua*ua<.00002)break;
 }
 return {dx,dy,a,n,err:err/n};
}
// Search physically plausible short arcs, then refine without quantization.
function shift(g,ref,dt){
 // Lift and brake holds frequently leave the inset unchanged. Require an
 // zero residual on the complete fit before omitting the coarse search.
 if(translation(g,ref,0,0,1,0,Infinity)===0){
  const same=refine(g,ref,0,0,0);
  if(same&&same.err===0)return same;
 }
 let min=Infinity,best;
 const limit=Math.ceil(dt*2/.04);
 for(let j=-limit;j<=limit;j++){
  const a=j*.04,c=Math.cos(a*.5),s=Math.sin(a*.5),ca=Math.cos(a),sa=Math.sin(a);
  for(let d=-Math.ceil(24*dt);d<=Math.ceil(32*dt);d++){
   const v=translation(g,ref,d*s,d*c,ca,sa,min);
   if(v<min){min=v;best={dx:d*s,dy:d*c,a};}
  }
 }
 return best?refine(g,ref,best.dx,best.dy,best.a):null;
}
function compose(p,t){
 const a=p.a+t.a,c=Math.cos(a),s=Math.sin(a);
 return {x:p.x-t.dx*c+t.dy*s,z:p.z+t.dx*s+t.dy*c,a};
}
// Re-register against a recent reference over a longer interval to reduce
// drift from chaining adjacent estimates. Replace it after travel or a turn.
function keyPose(g,pose,memo,current){
 let ref=memo.anchor;
 if(ref){
  const q=local(pose,ref.pose);
  const fit=refine(g,ref.sig,q.x,-q.z,pose.a-ref.pose.a);
  if(fit&&fit.err<3.0&&fit.n>132){
   const fixed=compose(ref.pose,fit);
   if(Math.hypot(fixed.x-pose.x,fixed.z-pose.z)<3&&Math.abs(fixed.a-pose.a)<.1){
    const w=0.85;
    pose={a:pose.a+w*(fixed.a-pose.a),x:pose.x+w*(fixed.x-pose.x),z:pose.z+w*(fixed.z-pose.z)};
   }
  }
 }
 if(!ref||Math.abs(pose.a-ref.pose.a)>.6||Math.hypot(pose.x-ref.pose.x,pose.z-ref.pose.z)>10){
  memo.anchor={pose,sig:current||signatures(g)};
 }
 return pose;
}
function boxColour(r,g,b){
 if(r>170&&r<247&&g<128&&b<105&&g-b<34&&r-g>99)return 1;
 if(g>=126&&g-r>60&&g-b>41&&b>41)return 2;
 if(r<132&&b>165&&b-g>56&&g-r>37)return 3;
 if(r>193&&g>146&&r-g<49&&g-b>92&&b<120)return 4;
 return 0;
}
function regionColour(p,x0,y0,x1,y1,required){
 const rows=Array.from({length:5},()=>({n:0,x:0,y:0,x0:300,y0:160,x1:0,y1:0}));
 for(let j=y0;j<=y1;j++)for(let i=x0,k=4*(300*j+x0);i<=x1;i++,k+=4){
  const c=boxColour(p[k],p[k+1],p[k+2]);
  if(!c||required&&c!==required)continue;
  const r=rows[c];
  r.n++;r.x+=i;r.y+=j;r.x0=Math.min(r.x0,i);r.x1=Math.max(r.x1,i);r.y0=Math.min(r.y0,j);r.y1=Math.max(r.y1,j);
 }
 let c=1;
 for(let i=2;i<=4;i++)if(rows[i].n>rows[c].n)c=i;
 const r=rows[c];
 return r.n?{c,...r,x:r.x/r.n,y:r.y/r.n}:null;
}
function truck(p){
 let dark=0,gold=0,body=0,front=0;
 for(let y=129;y<=142;y++)for(let i=4*(300*y+30);i<4*(300*y+39);i+=4){
  if(p[i]<82&&p[i+1]<82&&p[i+2]<95)dark++;
  if(p[i]>158&&p[i+1]>121&&p[i+2]<115)gold++;
 }
 for(let y=71;y<=132;y++)for(let i=4*(300*y+130);i<4*(300*y+170);i+=4){
  if(p[i]<70&&p[i+1]<70&&p[i+2]<85)body++;
  if(p[i]>156&&p[i+1]>95&&p[i+2]<110)front++;
 }
 // At a side wall the camera moves close to the vehicle. Confirm the
 // enlarged hood independently between a dark roof and the rear wheels.
 let cab=body>520&&front>=88;
 if(!cab&&dark>65&&body>440){
  let roof=0,hood=0,wheels=0,rx=0,hx=0,wx=0;
  for(let y=70;y<=156;y++)for(let x=109,i=4*(300*y+x);x<=190;x++,i+=4){
   const r=p[i],g=p[i+1],b=p[i+2];
   if(r<82&&g<82&&b<95){
    if(y<=92){roof++;rx+=x;}
    if(y>=135){wheels++;wx+=x;}
   }
   if(y>=104&&y<=142&&r>=163&&g>119&&r>=g+8&&g>=b+42&&b<=173){hood++;hx+=x;}
  }
  cab=roof>=430&&wheels>=190&&hood>=140&&Math.abs(rx/roof-hx/hood)<14&&Math.abs(wx/wheels-hx/hood)<14;
 }
 return {dark,gold,body,front,cab,ok:dark>65&&gold>8&&cab};
}
// The front-camera projection provides provisional bearings. The
// truck must observe each target again at insertion and each bay at release.
function initialCargo(p){
 const slots=[
  regionColour(p,72,54,130,80),regionColour(p,169,54,227,80),
  regionColour(p,80,25,101,41),regionColour(p,198,25,219,41)
 ];
 if(slots.some((c,i)=>!c||c.n<(i<2?95:52))||new Set(slots.map(r=>r.c)).size!==4)return null;
 return slots.map((q,i)=>({
  c:q.c,high:i>1,x:(q.x-149.5)*(i>1 ? .735 : .535),
  z:i>1?83.5:45.5+(70-q.y1)*1.75
 }));
}
function insetCargo(p,c){
 const q=regionColour(p,4,95,64,128,c);
 if(!q||q.n<51||q.x0<=4||q.y0<=95||q.x1>=64||q.x1-q.x0>16||q.y1-q.y0>16)return null;
 return {x:.87*(q.x-34),z:.87*(136-q.y)+1.69,n:q.n};
}
// The projected shelf face needs a warm upright on both sides.
function shelfFace(p,c){
 const q=regionColour(p,85,31,214,53,c);
 if(!q||q.n<111||q.x0<=85||q.x1>=214||q.x1-q.x0<12||q.x1-q.x0>48||q.y0>44||q.y1<43)return null;
 const x=Math.round(q.x);
 for(const side of [-1,1]){
  let rows=0;
  for(let j=20;j<=72;j++)for(let d=14;d<=51;d++){
   const k=4*(300*j+x+side*d),r=p[k],g=p[k+1],b=p[k+2];
   if(r>165&&r<233&&g>=62&&g<133&&r-g>75&&g-b>39) { rows++;break; }
  }
  if(rows<23)return null;
 }
 return q;
}
// The top cartons obscure the pallet in the inset. Recover their principal
// axis and center from the footprint. A clipped or fragmented shelf is unsafe.
function overhead(p){
 const pts=[];
 let x=0,y=0;
 for(let j=95;j<=134;j++)for(let i=4,k=4*(300*j+4);i<=64;i++,k+=4){
  const r=p[k],g=p[k+1],b=p[k+2];
  if(r<193||r>232||r-g<31||r-g>65||g-b<54||g-b>83||b<67||b>130)continue;
  x+=i;y+=j;pts.push(i,j);
 }
 const n=pts.length/2;
 if(n<240||n>490)return null;
 x/=n;y/=n;
 let xx=0,yy=0,xy=0;
 for(let i=0;i<pts.length;i+=2){
  const dx=pts[i]-x,dy=pts[i+1]-y;
  xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
 }
 const a=-.5*Math.atan2(2*xy,xx-yy);
 if(Math.abs(a)>.55)return null;
 const c=Math.cos(a),s=Math.sin(a);
 let u=0,v=0;
 for(let i=0;i<pts.length;i+=2){
  const dx=pts[i]-x,dy=pts[i+1]-y;
  if(pts[i]<=4||pts[i]>=64||pts[i+1]<=95)return null;
  u=Math.max(u,Math.abs(c*dx-s*dy));v=Math.max(v,Math.abs(c*dy+s*dx));
 }
 if(u<14||u>20||v<4||v>9.5)return null;
 return {x:.60*(x-34),z:.60*(136-y)+4,a};
}
// The cargo face can enter shadow during a turn. Require independent
// corroboration from the inset before interpreting any such change as a load.
function cargoShade(r,g,b){
 if(r>124&&r<219&&g<105&&b<97&&g-b<30&&r-g>76)return 1;
 if(g>=89&&g-r>44&&g-b>30&&b>32)return 2;
 if(b>117&&b-g>39&&g-r>28&&r<120)return 3;
 if(r>=149&&g>=109&&r>g+18&&r-g<49&&g-b>86&&b<58)return 4;
 return boxColour(r,g,b);
}
function bayColour(r,g,b){
 if(r>=247&&g>=98&&g<156&&b>=70&&b<136&&r-g>85&&g-b>16)return 1;
 if(r>=85&&r<140&&g>=206&&g-r>54&&g-b>37&&b>135)return 2;
 if(r>78&&r<=178&&b>=232&&b-g>42&&g>=148&&g-r>=21)return 3;
 if(r>=238&&g>=214&&r-g<33&&g-b>=59&&b>97)return 4;
 return 0;
}
function bayPixels(p,camera){
 const rows=[[],[],[],[],[]];
 const y0=camera?53:95,y1=camera?153:155,x0=camera?0:4,x1=camera?299:64;
 for(let j=y0;j<=y1;j++)for(let i=x0,k=4*(300*j+x0);i<=x1;i++,k+=4){
  if(camera&&(i<65&&j>=95||i>117&&i<182&&j>55))continue;
  const c=bayColour(p[k],p[k+1],p[k+2]);
  if(c)rows[c].push({x:i,y:j});
 }
 return rows;
}
// Two complete center squares give a measured pitch. Infer the far-left
// bearing by elimination only after seeing the far-right color in the camera.
function surveyBays(p,pose,slots){
 const marks=bayPixels(p,false),pair=[];
 for(const sign of [-1,1]){
  const list=[];
  for(let c=1;c<=4;c++){
   const points=marks[c].filter(q=>(q.x-34)*sign>5);
   if(points.length<60)continue;
   const a=points.map(q=>q.x),b=points.map(q=>q.y);
   const l=Math.min(...a),r=Math.max(...a),t=Math.min(...b),v=Math.max(...b);
   if(r-l<16||r-l>21||v-t<16||v-t>21)continue;
   list.push({c,...world(pose,(l+r)/2-34,136-(t+v)/2)});
  }
  if(list.length!==1)return null;
  pair.push(list[0]);
 }
 const [l,r]=pair,span=r.x-l.x;
 if(l.c===r.c||Math.abs(l.z-r.z)>2||span<34||span>42)return null;
 const outer=slots.filter(q=>q.c!==l.c&&q.c!==r.c);
 const camera=bayPixels(p,true);
 const far=outer.filter(q=>camera[q.c].filter(v=>v.x>275&&v.y>83&&v.y<135).length>=8);
 if(far.length===1){
  const remaining=outer.find(q=>q.c!==far[0].c);
  pair.push({c:far[0].c,x:r.x+span,z:r.z});
  pair.push({c:remaining.c,x:l.x-span,z:l.z});
 }
 return pair;
}
// Measure a matching square in floor coordinates. Three corners suffice
// only if the truck itself hides the missing corner and the edges agree.
function square(p,pose,site){
 const cloud=bayPixels(p,false)[site.c].map(q=>world(pose,q.x-34,136-q.y))
    .filter(q=>Math.abs(q.x-site.x)<25&&Math.abs(q.z-site.z)<25);
 if(cloud.length<52)return null;
 const xs=cloud.map(q=>q.x),zs=cloud.map(q=>q.z);
 const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...zs),b=Math.max(...zs);
 if(r-l<15.5||r-l>22||b-t<15.5||b-t>22)return null;
 const x=(l+r)/2,z=(t+b)/2;
 if(Math.hypot(x-site.x,z-site.z)>14)return null;
 let mask=0;
 for(const q of cloud){
  const dx=q.x-x,dz=q.z-z;
  if(Math.abs(dx)>=6.7&&Math.abs(dz)>=6.7)mask|=1<<((dx>0?1:0)+(dz>0?2:0));
 }
 if(mask!==15&&[7,11,13,14].includes(mask)){
  const corner=Math.log2(15-mask);
  const localCorner=local(pose,{x:x+(corner&1?9:-9),z:z+(corner&2?9:-9)});
  let edges=0;
  for(const q of cloud){
   const dx=q.x-x,dz=q.z-z;
   if(Math.abs(dx)>7&&Math.abs(dz)<5)edges|=dx>0?1:2;
   if(Math.abs(dz)>7&&Math.abs(dx)<5)edges|=dz>0?4:8;
  }
  if(Math.abs(localCorner.x)<6.5&&localCorner.z>-7.5&&localCorner.z<18.5&&
     [7,11,13,14,15].includes(edges))mask=15;
 }
 return {x,z,full:mask===15};
}
function trayLoad(p,c){
 const floor=regionColour(p,28,115,41,128,c);
 return floor&&floor.n>=58&&Math.abs(floor.x-34)<4&&Math.abs(floor.y-123)<4;
}
function carrying(p,c,release){
 let rows=0,count=0,center=0;
 const match=release?boxColour:cargoShade;
 for(let y=release?61:56;y<=71;y++){
  let n=0,middle=0;
  for(let x=128,i=4*(300*y+x);x<172;x++,i+=4){
   if(match(p[i],p[i+1],p[i+2])!==c)continue;
   n++;
   if(x>=143&&x<=156)middle++;
  }
  count+=n;if(n>=11)rows++;if(middle>=7)center++;
 }
 // A diagonal yellow wall stripe can cross many rows without occupying
 // the middle of the mast. It cannot confirm a remaining yellow package.
 return count>=70&&rows>=5&&(!release||c!==4||center>=5)&&trayLoad(p,c);
}
// Aim through the axle and compensate for continued travel after a pulse.
// Increase the lateral gain on distant approaches so the final heading
// straightens. Distances and turn rates come from measured floor motion.
function steerTo(pose,site,velocity,yaw,align=false){
 const dx=site.x-pose.x-2.7*Math.sin(pose.a);
 const dz=site.z-pose.z-2.7*Math.cos(pose.a);
 const gain=align?1+clamp((dz-12)/9,0,1)*1.9:1+clamp((Math.abs(dz)-12)/13,0,1)*1.1;
 const ang=Math.atan2(dx*gain,dz);
 const err=wrapAngle(ang-pose.a-.09*yaw);
 const offset=local(pose,site);
 const distance=Math.hypot(offset.x,offset.z)-13-.16*Math.max(0,velocity);
 if(distance<=1&&offset.z>8&&Math.abs(offset.x)<7)return null;
 const ms=clamp(Math.round(distance*35),50,125);
 if(Math.abs(err)>.065)return keys(err<0?'up left':'up right',Math.min(ms,clamp(Math.round(Math.abs(err)*660),58,125)));
 return keys('up',ms);
}
function driver(){
 const grid=new Uint8Array(61*61),memo={};
 let old,at,pose={x:0,z:0,a:0},slots=null,target=null,proof=0;
 let velocity=0,yaw=0,stopped='',phase='read',since=0,raise=0,quiet=0;
 let bays,dest,turn=0,move=false,lower=0,tries=0,job=0,stuck=0,returning=false,clearFrom;
 let shelfAnchor=null,obscured=0,clearFrames=0;
 function stop(message){
  stopped=message;old=null;memo.anchor=null;grid.fill(0);
  return hold(message);
 }
 function enter(stage,time){phase=stage;since=time;}
 function travel(advice){move=true;return advice;}
 function retry(time){
  if(++tries>3)return stop('pallet insertion blocked');
  clearFrom=pose;stuck=0;enter('reacquire',time);
  return hold('checking clearance before a new approach');
 }
 function turnToward(goal,time){
  const q=local(pose,goal);
  turn=Math.abs(q.x)>12?Math.sign(q.x):Math.sign(pose.x*Math.cos(pose.a))||1;
  enter('retreat',time);
 }
 return (frame,locked)=>{
  if(stopped)return hold(stopped);
  const time=frame?.at;
  if(!Number.isFinite(time))return stop('invalid crop time');
  const p=pixels(frame);
  if(!p)return stop('masked crop');
  const body=truck(p),coverage=readFloor(p,grid);
  const unloading=phase==='lower'||phase==='delivered';
  const cabVisible=body.dark>65&&body.cab;
  if(coverage<850||!body.ok&&(!unloading||!cabVisible))return stop('warehouse landmarks absent');
  const dt=(time-at)/1000;
  let step=null;
  if(old){
   if(!(dt>0&&dt<=.2))return stop('observation interval uncertain');
   step=shift(grid,old,dt);
   if(!step||step.err>3||Math.hypot(step.dx,step.dy)>36*dt+1||Math.abs(step.a)>2.25*dt+.045)
    return stop('uncertain floor motion');
   pose=compose(pose,step);
   velocity=step.dy/dt;
   yaw=step.a/dt;
   if(Math.abs(velocity)>.45||Math.abs(yaw)>.04)quiet=0;
   else if(move)quiet++;
  }
  move=false;
  old=signatures(grid);
  pose=keyPose(grid,pose,memo,old);
  grid.fill(0);
  at=time;
  // Brief unloading particles can obscure the inset stripe. Remain still
  // and require two clear frames. Missing cab or motion still aborts.
  if(!body.ok){
   if(++obscured>3||Math.abs(velocity)>1||Math.abs(yaw)>.08)return stop('cab stripe uncertain');
   clearFrames=0;return hold('waiting for the cab stripe');
  }
  if(obscured){
   if(++clearFrames<2)return hold('confirming the cab stripe');
   obscured=0;
  }
  if(phase==='read'){
   if(locked!==true)return hold('waiting for motion lock');
   const found=initialCargo(p);
   if(!found)return stop('waiting for the initial warehouse layout');
   if(slots&&slots.some((q,i)=>q.c!==found[i].c||Math.abs(q.x-found[i].x)>2.5))return stop('uncertain cargo colours');
   slots=found;target=slots[0];
   if(++proof<2)return hold('confirming the cargo');
   enter('reverse',time);
  }
  const obs=insetCargo(p,target.c);
  const rack=target.high&&raise?overhead(p):null;
  const sight=target.high?rack:obs;
  if(sight&&phase==='pickup'){
   const now=world(pose,sight.x,sight.z);
   if(Math.hypot(now.x-target.x,now.z-target.z)<10){
    target.x=.6*now.x+.4*target.x;
    target.z=.6*now.z+.4*target.z;
   }
  }
  const rel=local(pose,target);
  const loaded=carrying(p,target.c,phase==='delivered'),marked=dest?square(p,pose,dest):null;
  if(locked!==true)return hold('waiting for motion lock');
  if(time-since>18000)return stop('warehouse manoeuvre timeout');
  if(quiet>=(phase==='reverse'?3:7))return stop('no visible response to travel');
  // Reverse just far enough for the center pads and outward bay to enter view.
  if(phase==='reverse'){
   if(pose.z+.155*velocity>-35.5)return travel(keys('down'));
   enter('wait',time);
  }
  if(phase==='wait'){
   if(time-since<520)return hold('settling');
   bays=surveyBays(p,pose,slots);
   if(!bays||bays.length!==4)return stop('delivery colours uncertain');
   dest=bays.find(q=>q.c===target.c);
   enter('pickup',time);
  }
  // An oblique or blocked approach needs more turning room in the aisle.
  if(phase==='reacquire'){
   const dz=target.z-pose.z;
   // A high load needs additional room to straighten before the fork is raised.
   const wide=Math.abs(target.x-clearFrom.x)>9;
   const depth=target.high?62:wide?56:44,room=target.high?44:wide?38:27;
   if(dz<depth&&Math.hypot(pose.x-clearFrom.x,pose.z-clearFrom.z)<room){
    if(target.high&&dz<25)return travel(keys('down'));
    const ang=clamp(Math.atan2(pose.x-target.x,Math.max(14,depth+3-dz)),-.41,.41);
    const err=wrapAngle(ang-pose.a-.08*yaw);
    if(Math.abs(err)>.065)return travel(keys(err<0?'down right':'down left'));
    return travel(keys('down'));
   }
   enter('waiting',time);
  }
  if(phase==='waiting'){
   if(time-since<600)return hold('settling for a new approach');
   enter('pickup',time);
  }
  if(target.high&&phase==='pickup'&&!raise&&rel.z>0&&Math.hypot(rel.x,rel.z)-.16*velocity<32)enter('shelfCheck',time);
  if(phase==='shelfCheck'){
   if(time-since<550)return hold('looking at the rack');
   const face=shelfFace(p,target.c);
   if(!face)return stop('shelf colour absent');
   if(raise===0){
    // Use the front-camera bearing to remove side drift before insertion.
    const side=(face.x-149.5)*(rel.z+24)/138;
    const m=world(pose,side,rel.z);
    if(Math.hypot(m.x-target.x,m.z-target.z)>16)return stop('shelf pose uncertain');
    target.x=m.x;target.z=m.z;
    if(Math.abs(side)>6||Math.abs(wrapAngle(pose.a))>.38)return retry(time);
   }
   if(raise<9){raise++;return keys('w',raise===9?75:125);}
   enter('pickup',time);
  }
  if(phase==='pickup'){
   const depth=target.z-pose.z;
   const near=depth<26&&Math.abs(target.x-pose.x)<20;
   const angle=Math.abs(wrapAngle(pose.a));
   stuck=near&&Math.abs(velocity)<1.5?stuck+1:0;
   if(near&&(angle>.39||Math.abs(rel.x)>5||stuck>3&&rel.z>17))return retry(time);
   // After an outer delivery, cross the open aisle before turning back
   // toward the remaining floor package. Leave a full turning radius.
   const across=target.x-pose.x;
   if(job===1&&!tries&&Math.abs(across)>22&&depth>30){
    const ang=Math.sign(across)*(Math.PI/2+clamp((45-depth)*.055,-.35,.35));
    const err=wrapAngle(ang-pose.a-.09*yaw);
    if(Math.abs(err)>.065)return travel(keys(err<0?'up left':'up right'));
    return travel(keys('up'));
   }
   const proposal=steerTo(pose,target,velocity,yaw,job>0||tries>0);
   if(proposal)return travel(proposal);
   enter('settle',time);
  }
  if(phase==='settle'){
   if(time-since<530)return hold('checking pickup');
   if(target.high){
    const q=shelfFace(p,target.c);
    if(!rack||!q)return stop('shelf footprint absent');
    if(Math.abs(rack.x)>1.65||Math.abs(rack.z-13)>2.7||Math.abs(rack.a)>.32||
       Math.abs(q.x-149.5)>6.5)return retry(time);
    // The aligned shelf gives an independent angle and position reference.
    const da=wrapAngle(rack.a-pose.a);
    if(shelfAnchor&&Math.abs(da)<.18){
     const next={...pose,a:pose.a+.65*da};
     const q=world(next,rack.x,rack.z);
     next.x+=clamp(shelfAnchor.x-q.x,-6,6);
     next.z+=clamp(shelfAnchor.z-q.z,-5,5);
     pose=next;memo.anchor=null;
    }
    enter('shelfLift',time);
   }else{
    if(!obs)return stop('package out of view');
    if(Math.abs(obs.x)>2.35||Math.abs(obs.z-13)>2)return retry(time);
    enter('lift',time);
   }
  }
  if(phase==='shelfLift'){
   if(raise<15){raise++;return keys('w');}
   clearFrom=pose;enter('shelfReverse',time);
  }
  if(phase==='shelfReverse'){
   if(Math.hypot(pose.x-clearFrom.x,pose.z-clearFrom.z)<19)return travel(keys('down'));
   enter('shelfLower',time);
  }
  if(phase==='shelfLower'){
   if(time-since<600)return hold('watching shelf withdrawal');
   if(!trayLoad(p,target.c)){
    // Retry an empty pickup only if the package is still visible between
    // the uprights and the tray is visibly clear after reversing.
    const empty=!regionColour(p,28,115,41,128,target.c);
    if(!empty||!shelfFace(p,target.c)||tries>=3||lower)return stop('package did not leave the shelf');
    enter('forkReset',time);
    return hold('checking the clear tray');
   }
   if(lower<4){lower++;return keys('s');}
   lower=0;
   if(!loaded)return stop('shelf load uncertain');
   turnToward(dest,time);
  }
  if(phase==='forkReset'){
   if(regionColour(p,28,115,41,128,target.c)||!shelfFace(p,target.c))return stop('fork clearance uncertain');
   if(lower<16){lower++;return keys('s');}
   lower=0;raise=0;return retry(time);
  }
  if(phase==='lift'){
   if(raise<6){raise++;return keys('w');}
   if(!loaded)return stop('load not raised');
   turnToward(dest,time);
  }
  // The truck steers in reverse while the new heading is behind it, then
  // coasts before changing direction. Clear the first row before the shelves.
  if(phase==='retreat'){
   if(!returning&&!loaded)return stop('carrying cue missing');
   const d=local(pose,returning?target:dest);
   const drift=pose.x+2.7*Math.sin(pose.a)+turn*19*(Math.cos(pose.a)-1);
   const turnClear=returning&&Math.abs(wrapAngle(pose.a-clearFrom.a))<1.04;
   const more=returning?(turnClear||d.z< -14||d.z<19&&turn*(target.x-drift)>4):d.z< -3;
   if(more)return travel(keys(turn>0?'down left':'down right'));
   enter('brake',time);
  }
  if(phase==='brake'){
   if(time-since<550)return hold('settling from reverse');
   enter(returning?'pickup':'deliver',time);returning=false;
  }
  if(phase==='deliver'){
   if(!loaded)return stop('load uncertain');
   const proposal=steerTo(pose,marked?.full?marked:dest,velocity,yaw);
   if(proposal)return travel(proposal);
   enter('verify',time);
  }
  // A remembered destination cannot authorize lowering. Reobserve its
  // matching square in the inset after braking and correct accumulated drift.
  if(phase==='verify'){
   if(time-since<490)return hold('confirming the drop square');
   if(!marked?.full||!loaded)return stop('square or load uncertain');
   const q=local(pose,marked);
   if(Math.abs(q.x)>4.8||Math.abs(q.z-13)>4)return stop('delivery out of alignment');
   pose={...pose,x:pose.x+dest.x-marked.x,z:pose.z+dest.z-marked.z};memo.anchor=null;
   enter('lower',time);
  }
  if(phase==='lower'){
   if(lower<(target.high?14:7)){lower++;return keys('s');}
   enter('delivered',time);
  }
  if(phase==='delivered'&&time-since>600){
   if(loaded||!marked?.full)return stop('unloading not confirmed');
   clearFrom=pose;enter('withdraw',time);
  }
  if(phase==='withdraw'){
   if(Math.hypot(pose.x-clearFrom.x,pose.z-clearFrom.z)<11)return travel(keys('down'));
   if(job===3)return stop('checking final clearance');
   if(job===1&&pose.x>0)[slots[2],slots[3]]=[slots[3],slots[2]];
   target=slots[++job];dest=bays.find(q=>q.c===target.c);
   shelfAnchor=target.high?{x:target.x,z:target.z}:null;
   raise=0;lower=0;tries=0;stuck=0;returning=true;
   turnToward(target,time);
   return hold('assessing the return aisle');
  }
  return hold('checking the delivery');
 };
}
function factoryFor(name){return name==='Forklift'?driver:null;}
module.exports={factoryFor};
