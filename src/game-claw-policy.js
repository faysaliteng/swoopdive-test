'use strict';
// Practice-only adviser. All measurements use the active crop. The caller
// checks focus, frame age and the game lock before accepting any suggestion.
const W=300,H=160,TAU=2*Math.PI;
const hold=reason=>({state:'hold',reason});
function press(k,ms){
  return {state:'suggest',kind:'keys',keys:Array.isArray(k)?k:[k],ms,rest:17,tentative:true};
}
function pixels({width:w,height:h,data}){
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)return null;
  if(w===W&&h===H)return data;
  const p=new Uint8ClampedArray(4*W*H);
  for(let y=0,d=0;y<H;y++){
    const row=w*Math.floor((y+.5)*h/H);
    for(let x=0;x<W;x++,d+=4){
      const i=4*(row+Math.floor((x+.5)*w/W));
      p[d]=data[i];p[d+1]=data[i+1];p[d+2]=data[i+2];p[d+3]=255;
    }
  }
  return p;
}
function tone(r,g,b){
  if(g>63&&g-r>16&&g-b>8)return 1;
  if(b>89&&b-r>37&&b-g>26&&g>r+6)return 2;
  if(r>96&&r-g>35&&b-g>18&&r-b<102&&r-b>12)return 5;
  if(r>75&&r-g>42&&r-b>39&&g-b<48)return 3;
  if(r>133&&g>94&&r-b>58&&g-b>38&&r>g-3)return 4;
  if(Math.min(r,g,b)>110&&Math.max(r,g,b)-Math.min(r,g,b)<27&&r>=g-8)return 6;
  return 0;
}
function paper(r,g,b){return r>247&&g>230&&b>204&&r-b>30;}
function card(p){
  let wall=0;
  for(let y=16;y<69;y+=3)for(let x=65;x<231;x+=6){
    const j=4*(W*y+x);
    if(p[j+2]>p[j]+39&&p[j+2]>p[j+1]+49)wall++;
  }
  if(wall<335)return null;
  const count=new Uint16Array(7);
  let seen=0,u=50,v=0,l=50,h=0;
  for(let y=5;y<48;y++)for(let x=6,i=4*(W*y+x);x<49;x++,i+=4){
    const r=p[i],g=p[i+1],b=p[i+2];
    if(paper(r,g,b))continue;
    if(x<9||x>46||y<7||y>45)return null;
    seen++;count[tone(r,g,b)]++;
    l=Math.min(l,x);h=Math.max(h,x);u=Math.min(u,y);v=Math.max(v,y);
  }
  if(seen<140||seen>725||v-u<16||h-l<9||Math.abs(l+h-54)>11)return null;
  let kind=1;
  for(let i=2;i<=5;i++)if(count[i]>count[kind])kind=i;
  if(count[kind]<68&&count[6]>=170)kind=6;
  if(count[kind]<68)return null;
  const shape=u<=11?'robot':u===12?'rocket':u<=15?'bear':
    kind!==6&&count[6]>=78?'cap':'round';
  return {kind,shape,seen,count,u,v,l,h};
}
function rig(p){
  let left=W,right=0,top=H,bottom=0,n=0,sx=0,sy=0;
  for(let y=0;y<25;y++){
    let first=-1;
    for(let x=51,i=4*(W*y+x);x<=265;x++,i+=4){
      const r=p[i],g=p[i+1],b=p[i+2];
      // The front face catches a bright rose highlight at the rear rail.
      if(r>155&&r-g>76&&b>g+19&&r>b+38){
        if(first<0)first=x;
      }else if(first>=0){
        const span=x-first;
        if(span>=14){
          left=Math.min(left,first);right=Math.max(right,x);
          top=Math.min(top,y);bottom=y+1;
          n+=span;sx+=span*(first+x)/2;sy+=span*(y+.5);
        }
        first=-1;
      }
    }
  }
  if(n>454||right-left>39||bottom-top>15)return null;
  // When the trolley clips the top edge, use its remaining lower edge
  // instead of the biased centroid. Never extrapolate a hidden carriage.
  const clipped=top===0&&bottom<9;
  if(clipped?n<48||right-left<17:n<100)return null;
  const u=sx/n,v=sy/n;
  const d=clipped?2*v-9.8:v-5.8;
  const z=d/((clipped ? .171 : .157)+.0034*d);
  let hits=0,x=0,y=0;
  const row=Math.round(39.1+.246*z/(1-.0034*z));
  for(let j=row-7;j<=row+7;j++)for(let i=Math.floor(u)-24;i<=u+24;i++){
    const k=4*(W*j+i),r=p[k],g=p[k+1],b=p[k+2];
    if(i>51&&r>160&&g>118&&r-b>50&&g-b>26){
      x+=i+.5;y+=j+.5;hits++;
    }
  }
  return {u,v,x:(u-150)*(1-.0034*z),z,head:hits>=6&&hits<80?{x:x/hits,y:y/hits}:null};
}
// A local map of color densities permits inexpensive template comparisons
// across both near and far sides of the rotating display.
const S=W+1;
function table(){
  const ink=new Int32Array(S*(H+1)),pale=new Int32Array(S*(H+1));
  function update(p,kind){
    for(let y=0;y<H;y++){
      const x0=y<50?8:72,x1=y<50?47:242;
      let m=0,w=0;
      for(let x=x0,i=4*(W*y+x0),k=(y+1)*S+1+x0;x<x1;x++,i+=4,k++){
        const r=p[i],g=p[i+1],b=p[i+2];
        const t=y<50&&paper(r,g,b)?0:tone(r,g,b);
        if(t===kind)m++;
        if(t===6&&kind!==6)w++;
        ink[k]=m+ink[k-S];pale[k]=w+pale[k-S];
      }
    }
  }
  const N=9,M=11;
  const col=new Int16Array(N+1),row=new Int32Array(M+1);
  function sample(x,y,scale,out){
    for(let i=0;i<=N;i++)col[i]=Math.round(x+3*scale*(i-N/2));
    for(let i=0;i<=M;i++)row[i]=S*Math.round(y+3*scale*(i-M/2));
    let norm=0,k=0;
    for(let j=0;j<M;j++)for(let i=0;i<N;i++){
      const a=row[j]+col[i],b=row[j]+col[i+1];
      const c=row[j+1]+col[i],d=row[j+1]+col[i+1];
      const f=S/((b-a)*(c-a));
      const m=f*(ink[d]-ink[c]-ink[b]+ink[a]);
      const w=f*(pale[d]-pale[c]-pale[b]+pale[a]);
      out[k++]=m;out[k++]=w;
      norm+=m*m+.32*w*w;
    }
    return norm;
  }
  const view=new Float32Array(2*N*M);
  function target(){
    const a=new Float32Array(view.length);
    return {a,norm:sample(27.5,28,1,a)};
  }
  function score(x,y,scale,ref){
    const norm=sample(x,y,scale,view);
    if(norm<ref.norm*.35||norm>ref.norm*2.35)return 0;
    let dot=0;
    for(let i=0;i<view.length;i+=2)dot+=view[i]*ref.a[i]+.32*view[i+1]*ref.a[i+1];
    return 2*dot/(norm+ref.norm);
  }
  return {update,target,score,clear(){ink.fill(0);pale.fill(0);}};
}
// Fit a perspective circle to the observed toy centroids. Coordinates are
// expressed in top-rail pixels at the initial depth.
function pose(r,a){
  const x=10.4+r*Math.sin(a),z=r*Math.cos(a);
  const k=1/(1.16-.0036*z);
  return {x,z,u:150+x*k,v:80+(24+.435*z)*k,k};
}
// The rings of toys have regularly spaced gaps. Find the dominant phase
// of their color pattern in the current view, separately at each depth.
function makeLattice(){
  // Projection is fixed for this practice display. Reuse coordinates only.
  const map=new Uint8Array(W*H),count=new Uint8Array(7),m=24;
  function ring(r,n){
    const samples=[];
    for(let i=0;i<m;i++){
      const a=TAU*i/m;
      for(let j=0;j<n;j++){
        const angle=(a+TAU*j)/n,q=pose(r,angle);
        const cells=new Uint16Array(54);
        let at=0;
        for(let dy=-8;dy<=8;dy+=2){
          const y=W*Math.floor(q.v+q.k*dy);
          for(let dx=-5;dx<=5;dx+=2)cells[at++]=y+Math.floor(q.u+q.k*dx);
        }
        samples.push({cells,weight:1+.45*Math.cos(angle)});
      }
    }
    return ()=>{
      let x=0,y=0;
      for(let i=0;i<m;i++){
        let weight=0;
        const a=TAU*i/m;
        for(let j=0;j<n;j++){
          const sample=samples[i*n+j];
          count.fill(0);
          for(let k=0;k<sample.cells.length;k++)count[map[sample.cells[k]]]++;
          const s=Math.max(count[1],count[2],count[3],count[4],count[5],count[6]);
          weight+=s*sample.weight;
        }
        x+=weight*Math.cos(a);y+=weight*Math.sin(a);
      }
      return {r,angle:Math.atan2(y,x)/n,strength:Math.hypot(x,y)/n/m};
    };
  }
  const outer=ring(58.3,14),inner=ring(29.5,7);
  return p=>{
    for(let y=59;y<151;y++)for(let i=W*y+79;i<W*y+236;i++)map[i]=tone(p[4*i],p[4*i+1],p[4*i+2]);
    const rings=[outer(),inner()];
    map.fill(0);
    return rings;
  };
}
// Unwrap the visible ring spacing. Fit the last second of phase observations
// so a stop, reversal, or sudden speed change suspends interception.
function spin(scene,grid,at){
  const outer=grid[0].angle,delta=displacement(outer,scene.origin,14);
  const dt=at-scene.last;
  if(Math.abs(delta)>dt*.00085+.04)return false;
  scene.origin=outer;scene.phase+=delta;
  const h=scene.samples;
  if(h.length>=2&&at-h[h.length-2].t<48)h.pop();
  h.push({t:at,a:scene.phase});
  while(h.length>16||at-h[0].t>1050)h.shift();
  scene.rate=0;
  if(h.length<4||at-h[0].t<350)return true;
  let sx=0,sy=0,xx=0,xy=0;
  for(const sample of h){
    const t=sample.t-at;
    sx+=t;sy+=sample.a;xx+=t*t;xy+=t*sample.a;
  }
  const rate=(xy-sx*sy/h.length)/(xx-sx*sx/h.length);
  const angle=(sy-rate*sx)/h.length;
  // A line through older observations can still point forward immediately
  // after braking or a reversal. Require recent motion in the same direction.
  let i=h.length-2;
  while(i>0&&at-h[i].t<70)i--;
  const recent=(scene.phase-h[i].a)/(at-h[i].t);
  if(Math.abs(rate)>=.00016&&Math.abs(rate)<=.00068&&recent/rate>.17&&
      h.every(q=>Math.abs(q.a-angle-rate*(q.t-at))<.035))scene.rate=rate;
  return true;
}

function tracks(grid){
  const out=[];
  for(const [index,n] of [[0,14],[1,7]]){
    const {r,angle}=grid[index];
    for(let i=0;i<n;i++)out.push({r,a:angle+TAU*i/n,value:0,weight:0,tries:0});
  }
  out.push({r:0,a:0,value:0,weight:0,tries:0});
  return out;
}
function displacement(a,b,n){
  return Math.atan2(Math.sin((a-b)*n),Math.cos((a-b)*n))/n;
}
// Use small, local details to separate similarly colored silhouettes. A
// yellow aerial is compact, a rocket has a pale center, and animal paws
// give another visible cue as the toys turn toward or away from us.
function markings(p,{u,v,k},q){
  let button=0,base=0,paws=0,ears=0,belly=0,band=0;
  for(let y=-17;y<=14;y++)for(let x=-7;x<=7;x++){
    const i=4*(W*Math.floor(v+k*y)+Math.floor(u+k*x));
    const r=p[i],g=p[i+1],b=p[i+2],kind=tone(r,g,b);
    if(y<=-11&&Math.abs(x)<=4&&kind===4)button++;
    if(y>=9){
      if(kind===4)paws++;
      if(b>r+6&&b<178&&r>41&&r>g-18&&b-g<37)base++;
    }
    if(y<=-9&&Math.abs(x)>=3&&kind===q.kind)ears++;
    if(y>=-2&&y<=5&&Math.abs(x)<5){
      if(kind===6)belly++;
      if(kind===q.kind)band++;
    }
  }
  const aerial=button>=4&&button<=29?1:0;
  const shoes=Math.min(1,base/26),feet=Math.min(1,paws/17);
  if(q.shape==='robot')return .19*aerial+.16*shoes-.13;
  if(q.shape==='rocket'&&q.kind!==6)return .16*belly/72-.08*band/72;
  if(q.shape==='bear')return .12*Math.min(1,ears/22)-.05-.11*shoes-.06*aerial-.05*feet;
  if(q.shape==='round')return .075*feet-.047*aerial-.07*shoes-.09*Math.min(1,ears/33);
  return 0;
}
function match(t,p,items,q,da){
  t.update(p,q.kind);
  const ref=t.target();
  for(const b of items){
    const point=pose(b.r,b.a+da);
    let s=0;
    for(const dy of [-2,0,2])s=Math.max(s,t.score(point.u,point.v+dy*point.k,point.k,ref));
    b.now=s;
    if(s>.28)s+=markings(p,point,q);
    b.value=.94*b.value+s;
    b.weight=.94*b.weight+1;
    b.q=b.value/b.weight;
    b.rank=b.q+.0005*point.z-.17*b.tries;
  }
  t.clear();
  return [...items].sort((a,b)=>b.rank-a.rank);
}

// Recompute a single key pulse from current positions. There is no queue.
// A rolling trolley coasts after release, and the claw takes about a second
// to descend. Predict both positions before selecting the next direction.
function drive(b,da,car,speed){
  const x=car.x+.13*car.vx,z=car.z+.13*car.vz;
  for(let wait=0;wait<=4500;wait+=60){
    const dest=pose(b.r,b.a+da+speed*(wait+1070));
    // Intercept on the near half, keeping enough trolley and cable in view.
    if(dest.z< -12)continue;
    const dx=dest.x-x,dz=dest.z-z;
    if(Math.hypot(dx,dz)<=5.3){
      if(wait>60)return hold('watching the approach');
      if(Math.hypot(car.vx,car.vz)>28||!car.head)return hold('settling the claw');
      return press('space',50);
    }
    const distance=Math.max(Math.abs(dx),Math.abs(dz))+.3*Math.min(Math.abs(dx),Math.abs(dz));
    if(wait<distance*27+90)continue;
    const xkey=dx<0?'left':'right',zkey=dz<0?'up':'down';
    if(Math.min(Math.abs(dx),Math.abs(dz))>=5.4){
      const ticks=Math.min(14,Math.round(Math.min(Math.abs(dx),Math.abs(dz))*120/65.7));
      return press([xkey,zkey],Math.round(ticks/.12));
    }
    const side=Math.abs(dx)>Math.abs(dz);
    const ticks=Math.min(14,Math.round(Math.abs(side?dx:dz)*120/65.7));
    if(ticks<3)return hold('checking alignment');
    const k=side?xkey:zkey;
    return press(k,Math.round(ticks/.12));
  }
  return hold('waiting for approach');
}
function make(){
  const density=table(),lattice=makeLattice();
  let scene,dropped;
  return (frame,locked)=>{
    const at=frame.at,p=pixels(frame);
    const q=p&&card(p),car=q&&rig(p);
    if(!car){scene=null;return hold(q?'unconfirmed trolley':'unconfirmed prize card');}
    const grid=lattice(p);
    if(grid[0].strength<1.4||grid[1].strength<.7){
      scene=null;return hold('unclear rotating table');
    }
    if(!scene||scene.kind!==q.kind||scene.shape!==q.shape||at-scene.last>200){
      scene={kind:q.kind,shape:q.shape,last:at,origin:grid[0].angle,items:tracks(grid),
        samples:[],cars:[],phase:0,rate:0,steady:0};
    }
    if(!spin(scene,grid,at)){scene=null;return hold('unconfirmed turn');}
    const da=scene.phase;
    // Adjacent 60 Hz frames can differ by less than one rail pixel.
    // Estimate coast over a short baseline, even at high capture rates.
    const cars=scene.cars;
    while(cars.length>=2&&at-cars[1].at>=40)cars.shift();
    const prior=cars[0],dt=prior?(at-prior.at)/1000:0;
    car.vx=prior&&dt>0?(car.x-prior.x)/dt:0;
    car.vz=prior&&dt>0?(car.z-prior.z)/dt:0;
    if(!cars.length||at-cars[cars.length-1].at>=8)cars.push({at,x:car.x,z:car.z});
    scene.last=at;
    const ranked=match(density,p,scene.items,q,da),b=ranked[0];
    scene.steady=scene.best===b?scene.steady+1:1;
    scene.best=b;
    // A temporary motion-lock loss can leave the display visible. Track it
    // without input. Only the current frame can authorize a suggestion.
    if(dropped&&!car.head&&at-dropped.at>100)dropped.observed=true;
    if(locked!==true)return hold('waiting for the practice lock');
    if(dropped){
      const age=at-dropped.at;
      if(age<2630||!car.head)return hold('watching the claw');
      const changed=q.kind!==dropped.kind||q.shape!==dropped.shape;
      if(car.x< -56&&age>=3350&&(changed||age>6550)){
        if(!changed)dropped.b.tries++;
      }else if(age>2920&&Math.abs(car.x-dropped.x)<4&&Math.abs(car.z-dropped.z)<6){
        // If no descent was visible, an unchanged view cannot justify
        // repeating the same drop. Wait for fresh target evidence.
        if(!dropped.observed&&!changed)return hold('confirm claw response');
        scene.steady=0;
      }else if(age<7500)return hold('watching delivery');
      dropped=null;
      return hold('recheck prize');
    }
    if(!scene.rate||!prior||dt<.025||dt>.2||Math.hypot(car.vx,car.vz)>112)
      return hold('confirm table motion');
    const rocket=q.shape==='rocket'&&q.kind!==6;
    if(!car.head||scene.steady<2||b.rank<(rocket ? .49 : .615)||b.now<(rocket ? .35 : .43)||
       b.rank-ranked[1].rank<(rocket ? .033 : .013))
      return hold('checking toy shape');
    const action=drive(b,da,car,scene.rate);
    if(action.keys?.[0]==='space')dropped={b,kind:q.kind,shape:q.shape,observed:false,at,x:car.x,z:car.z};
    return action;
  };
}
function factoryFor(name){return name==='Claw Machine'?make:null;}
module.exports={factoryFor};
