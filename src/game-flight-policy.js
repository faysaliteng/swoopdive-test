'use strict';
// Inert, explicitly selected practice advisers. Each observation is in the
// existing 300 by 160 reference crop. No renderer or input API is available.
const W=300,H=160;
function hold(reason){return {state:'hold',reason};}
function keys(keys,ms=100){return {state:'suggest',kind:'keys',keys,ms,rest:0,tentative:true};}
const clamp=(x,low,high)=>Math.max(low,Math.min(x,high));
function pixels({width:w,height:h,data}){
  for(let i=3;i<data.length;i+=4)if(data[i]<200)return null;
  if(w===W&&h===H)return data;
  const out=new Uint8ClampedArray(W*H*4);
  for(let y=0,d=0;y<H;y++){
    const row=w*Math.floor((y+.5)*h/H);
    for(let x=0;x<W;x++,d+=4){
      const i=4*(row+Math.floor((x+.5)*w/W));
      out[d]=data[i];out[d+1]=data[i+1];out[d+2]=data[i+2];out[d+3]=255;
    }
  }
  return out;
}

// Combine the camera beacon with the inset pad and the drone's heading
// arrow. Require the aircraft and its sky tint independently of the pad.
function droneView(p){
  let n=0,sx=0,sy=0,tint=0,orange=0,ax=0,cross=0;
  let beamX=0,best=0,run=0;
  for(let x=0;x<=W;x++){
    let bright=0;
    for(let y=0;y<21&&x<W;y+=3){
      const i=4*(y*W+x),r=p[i],g=p[i+1],b=p[i+2];
      if(r>215&&g>165&&g-b>45&&r-b>64)bright++;
      if(r>135&&g>100&&b>58&&r>=b-10)tint++;
    }
    if(bright>=4)run++;
    else{
      if(run>best){best=run;beamX=x-run/2-150;}
      run=0;
    }
  }
  for(let y=67;y<104;y++)for(let x=128,i=4*(y*W+x);x<172;x++,i+=4){
    const r=p[i],g=p[i+1],b=p[i+2];
    if(y>=84&&r>170&&r-g>74&&g>=28&&b<94)orange++;
    if(y<86&&r>=250&&g>200&&g<220&&b<42){
      n++;sx+=x+.5-150;sy+=y+.5-76;ax+=(x+.5-150)**2;cross+=(x+.5-150)*(y+.5-76);
    }
  }
  if(n<58||n>210||Math.abs(sx/n)>5||Math.abs(sy/n)>5||tint<690||orange<9||ax/n<9)return null;
  let yellow=0,px=0,py=0,green=0,minX=62,maxX=0,minY=155,maxY=0;
  for(let y=99;y<155;y++)for(let x=5,i=4*(y*W+x);x<62;x++,i+=4){
    const r=p[i],g=p[i+1],b=p[i+2];
    if(r>244&&g>=198&&g<=226&&b<50){
      yellow++;px+=x+.5-33;py+=127-y-.5;
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);
      minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    }
    if(x>=30&&x<36&&y>=124&&y<130){
      if(r<72&&g>190&&g<245&&b>85&&b<150&&g-b>57)green++;
    }
  }
  return {beam:best>=5&&best<=108?beamX:null,width:best,arrow:sx/n,vertical:sy/n,tilt:cross/n-(sx/n)*(sy/n),
    yellow,span:Math.max(maxX-minX,maxY-minY),px:yellow?px/yellow:0,py:yellow?py/yellow:0,green};
}
// Prefer the close overhead view to the projected beacon. Vertical
// clearance comes first. The green landing cue must disappear after each
// drop so an unchanged picture cannot trigger another parcel.
function flightPose(){
  let x=0,z=0,h=0,vx=0,vz=0,w=0,stamp=null,accel=0,turn=0,moveTo=0,turnTo=0;
  let points=[],mx=0,mz=0,mc=0;
  // Positions and speeds use the inset's pixel scale. Pulse response,
  // braking and the marker's forward projection were fitted on development
  // traces. A rejected or delayed key can bias the fit, so measured pad
  // positions have a short lifetime and always precede another suggestion.
  const projectionSeconds=1.29;
  // Track substantial turns in a well-supported course. A guessed corner
  // only changes the steering point. It cannot authorize a parcel release.
  let course=null,straight=0,courseSeen=-Infinity,change=null;
  // The approximate development interval supplies a prior, in seconds.
  // Never extrapolate a corner before a turn has actually been observed.
  let corner=-Infinity,period=25,bend=0;
  function anticipate(v,at){
    if(at-courseSeen>2500){course=null;change=null;}
    if(v.yellow>=3&&Math.hypot(mx,mz)>2.7&&at-mc<200){
      courseSeen=at;
      const bearing=Math.atan2(mx,mz);
      if(course===null){course=bearing;straight=at;}
      const delta=Math.atan2(Math.sin(bearing-course),Math.cos(bearing-course));
      if(Math.abs(delta)<.41){course+=.08*delta;change=null;}
      else if(Math.abs(delta)>.72&&Math.abs(delta)<2.13&&at-straight>1650){
        if(!change||change.sign!==Math.sign(delta))change={at,sign:Math.sign(delta)};
        if(at-change.at>=350&&Math.abs(delta)>1.04){
          const observed=change.at-1700;
          const time=(observed-corner)*.001;
          if(time>=17&&time<=34&&bend===change.sign)period=.65*period+.35*time;
          bend=change.sign;corner=observed;course=bearing;change=null;straight=at;
        }
      }else if(Math.abs(delta)>2.25){course=bearing;change=null;straight=at;}
    }
    const until=period-(at-corner)/1000;
    return {until,bend};
  }
  // Track a moving course outside the inset. A projected shaft is a
  // coarser measurement than the local yellow patch. The prediction below
  // changes steering only and requires a recent, measured change of course.
  let trail=[],axis=null,steady=0,lastTrack=-Infinity,transition=null;
  let previous=-Infinity,periodWide=25,sense=0;
  function farLead(v,at,c,s,side,fwd){
    let dx,dz;
    if(v.yellow>=4&&v.yellow<=75&&Math.abs(v.px)<26&&Math.abs(v.py)<26){
      dx=v.px+projectionSeconds*side;dz=v.py+projectionSeconds*fwd;
    }else if(v.beam!==null&&v.width>=10&&v.width<=46&&Math.abs(v.beam)<106){
      dx=4.7*v.beam/v.width;dz=650/v.width-4;
    }else return null;
    if(at-lastTrack>2100){axis=null;transition=null;trail=[];}
    lastTrack=at;
    trail=trail.filter(q=>at-q.at<4400).slice(-72);
    trail.push({at,x:x+c*dx+s*dz,z:z-s*dx+c*dz});
    if(trail.length<12||at-trail[0].at<2910)return null;
    let u=0,n=0,j=0,k=0;
    for(const q of trail)u+=q.at;
    u/=trail.length;
    for(const q of trail){
      const dt=(q.at-u)/1000;
      n+=dt*dt;j+=q.x*dt;k+=q.z*dt;
    }
    const magnitude=Math.hypot(j,k)/n;
    if(magnitude<2.8||magnitude>8.3)return null;
    const bearing=Math.atan2(j,k);
    if(axis===null){axis=bearing;steady=at;return null;}
    const change=Math.atan2(Math.sin(bearing-axis),Math.cos(bearing-axis));
    if(Math.abs(change)<.51){
      axis+=.075*change;transition=null;
    }else if(Math.abs(change)>.82&&Math.abs(change)<2.06&&at-steady>4200){
      if(!transition||transition.sense!==Math.sign(change))transition={sense:Math.sign(change),at};
      if(at-transition.at>=595&&Math.abs(change)>1.12){
        const measured=transition.at-2180;
        const span=(measured-previous)/1000;
        if(span>18&&span<32&&transition.sense===sense)periodWide=.65*periodWide+.35*span;
        sense=transition.sense;previous=measured;
        axis=bearing;steady=at;transition=null;
      }
    }else if(Math.abs(change)>2.24){axis=bearing;steady=at;transition=null;}
    const due=periodWide-(at-previous)/1000;
    const range=Math.hypot(dx,dz);
    if(!sense||due>9.5||due<-.75||range<13||range>61||Math.abs(change)>.84)return null;
    const tx=5.35*Math.sin(axis-h),tz=5.35*Math.cos(axis-h);
    if(tx*dx+tz*dz<range*2.35||tz<2.18)return null;
    const cornerX=dx+due*tx,cornerZ=dz+due*tz;
    // Refine the meeting point along the next observed direction. Reach
    // depends on average travel through intermittent visual locks.
    let leg=4;
    for(let i=0;i<4;i++){
      const route=Math.hypot(cornerX+sense*tz*leg,cornerZ-sense*tx*leg);
      leg=clamp(route/5.85-due-.65,2.4,8.5);
    }
    return {x:cornerX+sense*tz*leg,z:cornerZ-sense*tx*leg};
  }
  function observe(v,at){
    if(stamp===null)stamp=at;
    // Integrate an approximate horizontal pose using bounded time steps.
    const steps=clamp(Math.round((at-stamp)*.12),0,24);
    const dt=steps?(at-stamp)/steps/1000:0;
    for(let i=0;i<steps;i++){
      const now=stamp+i*dt*1000;
      const yaw=now<turnTo?turn:0,run=now<moveTo?accel:0;
      w+=(yaw*2.23-w)*(1-Math.exp(-dt/(yaw ? .195 : .135)));
      h+=w*dt;
      const k=1-Math.exp(-dt/(run ? .35 : .19));
      vx+=(Math.sin(h)*(run<0?10.3:15.8)*run-vx)*k;
      vz+=(Math.cos(h)*(run<0?10.3:15.8)*run-vz)*k;
      x+=vx*dt;z+=vz*dt;
    }
    stamp=at;
    const c=Math.cos(h),s=Math.sin(h);
    const fwd=vx*s+vz*c,side=vx*c-vz*s;
    // Rotate the observed pad out of the aircraft frame. Least squares in
    // this frame separates estimated self-motion from a moving vehicle.
    points=points.filter(q=>at-q.at<2560).slice(-60);
    if(v.yellow>=4&&v.yellow<=75&&Math.abs(v.px)<26&&Math.abs(v.py)<26){
      const px=x+vx*projectionSeconds+c*v.px+s*v.py;
      const pz=z+vz*projectionSeconds-s*v.px+c*v.py;
      points.push({x:px,z:pz,at});
    }
    if(points.length>=6&&at-points.at(-1).at<260&&at-points[0].at>1140){
      let a=0,b=0,j=0,k=0,u=0,n=0;
      for(const q of points){a+=q.x;b+=q.z;u+=(q.at-at)/1000;}
      a/=points.length;b/=points.length;u/=points.length;
      for(const q of points){
        const dt=(q.at-at)/1000-u;
        j+=(q.x-a)*dt;k+=(q.z-b)*dt;n+=dt*dt;
      }
      const mag=Math.hypot(j,k)/n;
      const scale=mag<1.6?0:Math.min(1,4.7/mag);
      mx=.8*mx+.2*j*scale/n;mz=.8*mz+.2*k*scale/n;
      mc=at;
    }
    if(at-mc>700){mx=0;mz=0;}
    return {lead:farLead(v,at,c,s,side,fwd),...anticipate(v,at),tx:c*mx-s*mz,tz:s*mx+c*mz,fwd,side,spin:w*.135};
  }
  function apply(a){
    if(!a.keys)return a;
    const q=(a.keys.includes('right')?1:0)-(a.keys.includes('left')?1:0);
    const u=(a.keys.includes('up')?1:0)-(a.keys.includes('down')?1:0);
    if(q){turn=q;turnTo=stamp+Math.max(a.ms,100);}
    if(u){accel=u;moveTo=stamp+Math.max(a.ms,100);}
    return a;
  }
  return {observe,apply};
}
function drone(){
  let last=null,proof=0,drop=-Infinity,search=0,seen=-Infinity,velocity=0,steer=-Infinity;
  let heading=0,history=[],rate=0;
  // Count suggested releases only. This never asserts that a parcel landed.
  let releases=0,pose=flightPose(),fine=false;
  let signature=null,changed=-Infinity;
  // A new timestamp cannot by itself prove progress after a motion request.
  // Keep a sampled checksum, never the caller's crop.
  function frozen(p,v,at){
    let sig=0;
    for(let y=2;y<H;y+=5)for(let x=2;x<W;x+=6){
      const i=4*(y*W+x);
      sig=Math.imul(sig^(p[i]<<16|p[i+1]<<8|p[i+2]),16777619);
    }
    const now=[sig,v.yellow,v.green,v.px,v.py,v.beam,v.width].join('/');
    if(signature!==now){signature=now;changed=at;}
    return at-changed>=950;
  }
  // The aircraft continues rotating after a short tap. On the first
  // post-release approach the camera often passes a dense skyline.
  // Leave 108 ms to observe the turn, then let its residual motion decay
  // before requesting another heading change. Count suggestions only.
  function yaw(at,direction){
    if(at-steer<(releases===1 ? 395 : releases>=2 ? 290 : 240)||velocity*direction<-.54)return hold('settling a turn');
    steer=at;heading+=.161*Math.sign(direction);
    const a=keys([direction<0?'left':'right'],17);
    a.rest=releases===1 ? 91 : releases>=2 ? 83 : 42;
    return a;
  }
  // Only for a locked approach with a modest residual angular error.
  // Continue forward briefly while the previous yaw tap settles.
  function coast(a,at,err,drive){
    if(releases>=2&&a.state==='hold'&&at-steer>0&&at-steer<285&&
        Math.abs(err)<.50&&velocity*err>=-.54&&drive==='up')
      return keys(['up'],at-steer<190?100:150);
    return a;
  }
  function advise(p,at,locked){
    const v=droneView(p);
    if(!v){signature=null;pose=flightPose();heading=0;history=[];rate=0;proof=0;last=null;velocity=0;search=0;return hold('waiting for the drone and arrow');}
    proof++;
    if(frozen(p,v,at)||v.yellow>=3&&v.span>15){
      if(proof>1)pose=flightPose();
      heading=0;history=[];rate=0;proof=0;last=null;velocity=0;search=0;
      return hold('waiting for a fresh, unambiguous flight view');
    }
    const ego=pose.observe(v,at);
    fine=v.yellow>=3&&v.yellow<=60&&Math.hypot(v.px,v.py)<16&&
      (Math.hypot(v.px+ego.tx*2.35,v.py+ego.tz*2.35)<7.5||
        Math.abs(ego.fwd)>6&&(Math.abs(v.py)<3||v.py*ego.fwd<0));
    if(at-drop<2870||(drop>-Infinity&&v.green>=4)){last=null;velocity=0;return hold('waiting for parcel descent');}
    drop=-Infinity;
    // The projected landing point can lead the yellow pad during travel.
    // Require a compact pad and the green signal in the central 6 by 6 area.
    const near=v.yellow>=6&&v.yellow<=75;
    const ready=v.yellow>=3&&v.yellow<=75&&v.span<=15&&v.green>=4&&Math.hypot(v.px,v.py)<18;
    if(ready&&locked&&proof>1){releases++;pose=flightPose();drop=at;search=0;heading=0;history=[];rate=0;return keys(['space'],58);}
    if(releases>=2&&ego.lead&&ego.lead.z>3&&locked&&proof>1){
      velocity=0;last=null;
      const err=Math.atan2(ego.lead.x,ego.lead.z)-ego.spin;
      if(Math.abs(err)>.15){
        const a=yaw(at,err);
        if(a.state==='suggest'&&Math.abs(err)<.72)a.keys.push('up');
        return coast(a,at,err,'up');
      }
      return keys(['up'],166);
    }
    if(releases>=2&&v.yellow>=3&&v.yellow<50&&locked&&proof>1&&Math.hypot(ego.tx,ego.tz)>1.65){
      const vx=ego.tx,vz=ego.tz,speed=Math.hypot(vx,vz);
      const lx=v.px+vx*2.35,lz=v.py+vz*2.35;
      const rx=lx+ego.side*1.07,rz=lz+ego.fwd*1.07;
      let t=.35;
      // Refine fore-aft travel when the lateral intercept is already close.
      if(Math.abs(lx)<2.9&&Math.abs(lz)<16){
        if(Math.abs(lz)<1.9)return hold('watching the landing point');
        return keys(['w',lz<0?'down':'up'],clamp(Math.round(Math.abs(lz)*24),42,166));
      }
      const crossing=-(rx*vx+rz*vz)/(speed*speed);
      if(crossing>=0&&crossing<=6&&Math.hypot(rx+vx*crossing,rz+vz*crossing)<2.8)
        return hold('watching the pad cross');
      // Include travel to the interception point. A recent turn can move
      // that point ahead on the following leg while the pad recedes.
      for(let j=0;j<4;j++)t=clamp(.15+Math.hypot(rx+vx*t,rz+vz*t)/6,.15,4.2);
      let x=rx+vx*t,z=rz+vz*t;
      if(ego.bend&&ego.until<10&&ego.until>-.6&&vz>1.3&&speed>2.65){
        const ahead=clamp(4.2-ego.until*.09,2.4,4.2);
        x=rx+vx*(ego.until-2.35)+ego.bend*vz*ahead;
        z=rz+vz*(ego.until-2.35)-ego.bend*vx*ahead;
      }
      const forward=z>=0;
      const err=Math.atan2(forward?x:-x,Math.abs(z))-ego.spin;
      velocity=0;last=null;
      if(Math.abs(err)>.16){
        const a=yaw(at,err);
        if(a.state==='suggest'&&Math.abs(err)<.72)a.keys.push(forward?'up':'down');
        return coast(a,at,err,forward?'up':'down');
      }
      return keys(['w',forward?'up':'down'],166);
    }
    let error,drive='up',source;
    if(near){
      source='pad';drive=v.py>=0?'up':'down';
      error=Math.atan2(drive==='up'?v.px:-v.px,Math.abs(v.py));
    }else if(v.beam!==null){
      source='beam';error=Math.atan(v.beam/131);
    }else{
      last=null;velocity=0;
      if(Math.abs(v.arrow)>.65||(v.vertical>1.3&&Math.abs(v.arrow)>.16)){
        search=Math.sign(v.arrow);seen=at;
      }else if(Math.abs(v.tilt)>1.15){
        search=Math.sign(v.tilt)*(v.vertical>1.3?1:-1);seen=at;
      }
      if(at-seen>1300)search=0;
      if(releases>=2&&locked&&proof>1&&v.width<5&&v.yellow<3&&v.vertical>.35&&v.vertical<.89&&Math.abs(v.tilt)<1.09&&Math.abs(v.arrow)<.43)
        return keys(['w','up'],150);
      if(locked&&proof>1&&v.vertical>1.7&&Math.abs(v.tilt)<.85&&Math.abs(v.arrow)<.32)
        return keys(['w','down'],150);
      if(!locked||proof<2||!search)return hold('waiting for a clear heading');
      return yaw(at,search);
    }
    if(v.beam!==null&&v.width>=9&&v.width<55&&Math.abs(v.beam)<108&&(!near||v.py>=6)){
      const bearing=heading+Math.atan(v.beam/131);
      history=history.filter(h=>at-h.at<=3700).slice(-100);
      const old=history[0];
      history.push({at,bearing});
      if(old&&at-old.at>1800){
        rate=.90*rate+.10*clamp((bearing-old.bearing)*1000/(at-old.at),-.25,.25);
      }
      if(Math.abs(rate)>.035){
        const ahead=clamp(rate*clamp(125/v.width,2,6),-.76,.76);
        error=Math.atan(v.beam/131)+ahead;source='predicted';
      }
    }else if(!near){rate=0;history=[];}
    const dt=last&&last.source===source&&at-last.at<=200?(at-last.at)/1000:0;
    const raw=dt?(error-last.error)/dt:0;
    velocity=dt&&Math.abs(raw)<4?.45*velocity+.55*raw:0;
    last={at,error,source};
    if(!locked||proof<2)return hold('waiting for flight lock');
    const lead=error+.23*velocity;
    if(Math.abs(lead)>(source==='predicted'?.14:near?.22:.11)){
      const cmd=yaw(at,lead);
      if(cmd.state==='suggest'&&Math.abs(error)<(near?.8:.45))cmd.keys.push(drive);
      return coast(cmd,at,error,drive);
    }
    if(at-steer<285&&source!=='predicted')return hold('watching the turn');
    if(Math.abs(error)<(near?.52:.22)&&Math.abs(velocity)<.52)return keys(['w',drive],source==='predicted'?166:near?125:150);
    return hold('stabilizing the drone');
  }
  return (p,at,locked)=>{
    const a=advise(p,at,locked);
    // Early approaches climb for clearance. Later ones preserve altitude
    // and use shorter taps to see a rapidly changing signal between keys.
    if(releases>=2&&a.keys?.includes('w')){
      a.keys=a.keys.filter(k=>k!=='w');
      if(fine)a.ms=Math.min(a.ms,33);
    }
    // A long translation immediately after a turn compounds the apparent
    // image motion. Keep the next observation close during this interval.
    if(releases>=2&&at-steer>0&&at-steer<190&&a.keys?.some(k=>k==='up'||k==='down')){
      a.ms=Math.min(a.ms,100);
    }
    return pose.apply(a);
  };
}

function factoryFor(name){
  const create=name==='Drone Delivery'?drone:null;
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
