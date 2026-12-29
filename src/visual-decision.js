'use strict';
// A local decision covers the most credible future positions at the time
// an action can land. Coordinates never represent authority to operate the OS.
(function(root){
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
  function reflect(x,margin,n){
    const span=n-2*margin;
    if(span<=0)return n*.5;
    return margin+span-Math.abs(((x-margin)%(span*2)+span*2)%(span*2)-span);
  }
  // For equal tolerance circles a maximum weight intersection contains a
  // circle center or a boundary intersection. Test both, plus the mean
  // for tie breaking. Exhaustive only over this small discrete hypothesis set.
  function cover(points,weights,r){
    let best=-1,cost=Infinity,choice;
    const square=r*r;
    function consider(x,y){
      let mass=0,loss=0;
      for(let i=0;i<points.length;i++){
        const d=(points[i].x-x)**2+(points[i].y-y)**2;
        if(d<=square+1e-7)mass+=weights[i];
        loss+=weights[i]*Math.min(d,4*square);
      }
      if(mass>best+1e-9||(Math.abs(best-mass)<1e-9&&loss<cost)){
        best=mass;cost=loss;choice={x,y,mass};
      }
    }
    let x=0,y=0,total=0;
    for(let i=0;i<points.length;i++){
      const a=points[i];
      consider(a.x,a.y);x+=a.x*weights[i];y+=a.y*weights[i];total+=weights[i];
      for(let j=0;j<i;j++){
        const b=points[j],dx=a.x-b.x,dy=a.y-b.y,d=dx*dx+dy*dy;
        if(d<1e-8||d>4*square)continue;
        const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,z=Math.sqrt(Math.max(0,square/d-.25));
        consider(mx,my);consider(mx+z*dy,my-z*dx);consider(mx-z*dy,my+z*dx);
      }
    }
    consider(x/total,y/total);
    return choice;
  }

  // Fit a trend plus smooth deviations with a band-limited (sinc) covariance.
  // Normalizing a visible arc to [-1,1] lets every target reuse one small
  // bank of Gaussian process regression weights at different lookaheads.
  const columns=17, intervals=40;
  const priors=[.2,.5,1.1,1.8,10];
  const dot=(a,b)=>{let sum=0;for(let i=0;i<columns;i++)sum+=a[i]*b[i];return sum;};
  const projections=(()=>{
    const grid=Array.from({length:columns},(_,i)=>2*i/(columns-1)-1);
    const kernel=(a,b)=>1+a*b+(a===b?1:Math.sin(3*(a-b))/(3*(a-b)));
    // Cholesky factor of the observation covariance. This fixed matrix only
    // needs to be factored once. Diagonal noise limits extrapolated pixel jitter.
    const lower=grid.map(()=>new Float64Array(columns));
    for(let i=0;i<columns;i++)for(let j=0;j<=i;j++){
      const d=kernel(grid[i],grid[j])-dot(lower[i],lower[j]);
      lower[i][j]=i===j?Math.sqrt(d+.000025):d/lower[j][j];
    }
    function weights(t){
      const v=Float64Array.from(grid,x=>kernel(t,x));
      for(let i=0;i<columns;i++){
        for(let j=0;j<i;j++)v[i]-=lower[i][j]*v[j];
        v[i]/=lower[i][i];
      }
      for(let i=columns-1;i>=0;i--){
        for(let j=i+1;j<columns;j++)v[i]-=lower[j][i]*v[j];
        v[i]/=lower[i][i];
      }
      return v;
    }
    return Array.from({length:intervals+1},(_,j)=>weights(1+2*j/intervals));
  })();

  function smooth(h,key,lead,fallback,tmp){
    const n=h.length,now=h[n-1],last=now[key];
    let start=n-1;
    while(start>0 && h[start-1].at>=Math.max(last.begin,now.at-600))start--;
    const span=now.at-h[start].at;
    // Never extrapolate this fit beyond the time span that supports it.
    if(n-start<8 || span<245 || lead>=span)return fallback;
    const steps=n-start-1,tick=span/steps;
    let jitter=0,maxGap=0;
    for(let i=start+1;i<n;i++){
      const dt=h[i].at-h[i-1].at;
      jitter+=(dt-tick)**2;
      if(dt>maxGap)maxGap=dt;
    }
    // Distinguish small capture jitter from a missing frame. Under jitter
    // blend the time interpolation with the positions by frame index. A
    // real gap must keep its full duration.
    const blend=maxGap>1.8*tick?0:clamp((Math.sqrt(jitter/steps)/tick-.08)*6,0,1);
    for(let i=0,j=start+1;i<columns;i++){
      const target=h[start].at+span*i/(columns-1);
      while(j<n-1 && h[j].at<target)j++;
      const a=h[j-1],b=h[j],u=(target-a.at)/(b.at-a.at);
      const current=a[key].value*(1-u)+b[key].value*u;
      const slot=i*steps/(columns-1),lo=Math.min(steps-1,Math.floor(slot)),mix=slot-lo;
      const grid=h[start+lo][key].value*(1-mix)+h[start+lo+1][key].value*mix;
      tmp[i]=current+blend*(grid-current)-last.value;
    }
    // Prefer a line when the deviation is below raster quantization noise.
    let mean=0,tilt=0,mass=0;
    for(let i=0;i<columns;i++){
      const u=i-(columns-1)/2;
      mean+=tmp[i];tilt+=tmp[i]*u;mass+=u*u;
    }
    const residuals=dot(tmp,tmp)-mean*mean/columns-tilt*tilt/mass;
    if(residuals<.15*columns){
      const offset=mean/columns+tilt/mass*(columns-1)*(.5+lead/span);
      return last.value+offset;
    }
    // A jittery feed may still show the preceding frame at the deadline.
    const pos=intervals*Math.max(0,lead-.4*tick*blend)/span;
    const lo=Math.min(intervals-1,Math.floor(pos)),f=pos-lo;
    const projected=(1-f)*dot(tmp,projections[lo])+f*dot(tmp,projections[lo+1]);
    // Bound the risk adjustment to a few pixels. Reject a curve that
    // does not even reproduce the latest visible sample.
    const adjustment=projected-Math.sign(projected)*Math.min(4,Math.abs(projected)*lead*last.risk*1.5);
    const residual=Math.abs(dot(tmp,projections[0]));
    const fit=clamp(2.2-residual*1.3,0,1);
    const delta=last.value+adjustment-fallback;
    const support=clamp(1.6*blend+.23+lead/105,.5,1);
    return fallback+fit*support*delta;
  }

  // Work in continuous coordinates only for callers that opt in to known
  // reflecting edges. A wall bounce can then keep its pre-contact history.
  function unfold(value,margin,size,predict){
    const period=2*(size-2*margin);
    if(!(period>0))return value;
    const direct=value+period*Math.round((predict-value)/period);
    const mirror=2*margin-value;
    const bounce=mirror+period*Math.round((predict-mirror)/period);
    return Math.abs(direct-predict)<=Math.abs(bounce-predict)?direct:bounce;
  }
  // On a reflecting board contact can occur between observed frames.
  // Split the difference between exact reflection and contact up to one
  // sample earlier. Adjust just the smooth hypothesis and keep the exact
  // one in the ensemble. The correction fades for longer forecasts.
  function contact(path,size,margin,radius,lead,dt){
    const value=path[0],forecast=path[4],delta=forecast-value;
    const sign=Math.sign(delta),span=size-2*margin;
    if(span<=0||!sign||lead>=105)return;
    const cell=(value-margin)/span;
    const edge=margin+(sign>0?Math.floor(cell)+1:Math.ceil(cell)-1)*span;
    const overflow=sign*(forecast-edge);
    const inset=Math.min(.6*radius,Math.abs(delta)*dt/lead,span*.5)*clamp((105-lead)/40,0,1);
    if(overflow>=-inset&&overflow+inset<span)path[4]=edge+sign*(Math.max(0,overflow)+inset);
  }

  function advance(history,key,value,at,margin,size,reflectEdges){
    const n=history.length;
    const prev=history[n-1],prior=history[n-2];
    // Track sharp reversals as a decaying event rate per millisecond.
    // The short and long secants catch turns straddling a slow frame.
    let begin=-Infinity,risk=0;
    if(prev){
      const dt=at-prev.at;
      const p=prev[key];
      begin=p.begin;
      risk=p.risk*Math.exp(-dt/800);
      if(prior){
        const prevDt=prev.at-prior.at;
        const old=(p.value-prior[key].value)/prevDt;
        const expected=p.value+old*dt;
        if(reflectEdges){
          // A wall may be inset from the visible edge. When the expected
          // crossing would invent a large jump, prefer the nearest position
          // and let the measured reversal restart the fit.
          const lifted=unfold(value,margin,size,expected);
          value=Math.abs(lifted-expected)>Math.max(2,margin*.5)?
            unfold(value,margin,size,p.value):lifted;
        }
        const speed=(value-p.value)/dt;
        const change=Math.abs(speed-old)*Math.min(dt,prevDt);
        const older=history[Math.max(0,n-4)];
        const trend=(p.value-older[key].value)/(prev.at-older.at);
        if((change>2.6 && old*speed<-.006)||(trend*speed<-.015&&Math.abs(speed-old)*dt>1.3)){
          begin=prev.at;
          risk+=1/800;
        }else if(change>2.5 && (Math.abs(old)<.02 || Math.abs(speed)<.02)){
          // A hard stop or a right-angle turn may have no sign change.
          // Discard the old arc before it can extrapolate past the stop.
          begin=prev.at;
        }else if(change>Math.max(7,dt*.35) && old*speed<0)begin=prev.at;
      }
    }
    return {value,begin,risk};
  }

  // Braking can span multiple samples, with no sharp change on either
  // scalar axis. A single repeated pixel at low speed is weak evidence.
  function changedCourse(history,a,b){
    const n=history.length;
    if(n<2)return false;
    const prev=history[n-1],prior=history[n-2];
    if(a.begin===prev.at || b.begin===prev.at)return true;
    const dx=a.value-prev.a.value,dy=b.value-prev.b.value;
    const current=dx*dx+dy*dy;
    const last=(prev.a.value-prior.a.value)**2+(prev.b.value-prior.b.value)**2;
    if((current===0&&(last===0||last>=2.25))||(last===0&&current>=2.25))return true;
    if(n<3||current<2.25)return false;
    const older=history[n-3];
    const ux=prev.a.value-older.a.value,uy=prev.b.value-older.b.value;
    const trend=ux*ux+uy*uy;
    return trend>=9 && dx*ux+dy*uy<.4*Math.sqrt(trend*current);
  }

  // Estimate a local quadratic on irregular timestamps. Center the time
  // basis and remove its slope from the quadratic term. Weak curvature
  // shrinks towards a straight line in proportion to measured residual noise.
  function project(h,key,lead,radius){
    const n=h.length,now=h[n-1],prev=h[n-2];
    const {value,begin,risk}=now[key];
    const instant=(value-prev[key].value)/(now.at-prev.at);
    let first=n-2;
    while(first>0 && h[first-1].at>=begin && now.at-h[first].at<130)first--;
    const m=n-first,span=now.at-h[first].at;
    const short=value+instant*lead;
    if(m<3 || span<12)return [value,short,short,short,short];
    let u=0,v=0;
    for(let i=first;i<n;i++){
      u+=h[i].at-now.at;
      v+=h[i][key].value-value;
    }
    u/=m;v/=m;
    let s2=0,s3=0,s4=0,t1=0,t2=0,yy=0;
    for(let i=first;i<n;i++){
      const a=h[i].at-now.at-u,b=h[i][key].value-value-v;
      const sq=a*a;
      s2+=sq;s3+=sq*a;s4+=sq*sq;
      t1+=a*b;t2+=sq*b;yy+=b*b;
    }
    const skew=s3/s2,k=s4-s2*s2/m-skew*s3;
    const slope=t1/s2;
    const curve=k>1e-5?(t2-skew*t1)/k:0;
    const power=curve*curve*k;
    const noise=Math.max(.10,(yy-t1*slope-power)/Math.max(1,m-3));
    const weight=power/(power+3*noise);
    const a=clamp(curve,-.004,.004)*weight;
    const damp=clamp(1.05-.0025*lead,.5,1);
    const bend=slope+a*(lead-2*u-skew)*damp;
    let j=n-2;
    // A short secant reacts to course changes in about two 60 Hz samples.
    while(j>first&&now.at-h[j].at<30)j--;
    const fast=(value-h[j][key].value)/(now.at-h[j].at);
    // Short deadlines already include a displacement cushion. Taper in
    // the full turn penalty from 50 to 80 ms to avoid counting risk twice.
    const penalty=1-Math.exp(-1.3*lead*risk*clamp((lead-30)/50,.4,1));
    const shrink=d=>d-Math.sign(d)*Math.min(.35*radius,Math.abs(d)*penalty);
    const line=value+shrink(fast*lead);
    const local=value+shrink(bend*lead);
    return [value,short,line,local,local];
  }

  const obscured=t=>t.hidden||t.occluded||t.visible===false;
  const uncertain=t=>t.ambiguous||t.identityUncertain;
  function createDecision({reflectEdges=false}={}){
    let history=[],pending=[],loss=[],last=-Infinity,width,height;
    const tmp=new Float64Array(columns);
    function reset(){
      history=[];pending=[];loss=[1.9,.55,.4,.6,.7];last=-Infinity;
      tmp.fill(0);
    }
    reset();
    function update(t,frame,delay){
      const {at}=frame;
      const hold=(why)=>({action:'hold',why});
      if(!Number.isFinite(at)||at<=last)return hold('stale frame');
      if(!t||t.state!=='tracking'||obscured(t)||uncertain(t)||
        ![t.x,t.y,t.w,t.h,t.confidence,frame.width,frame.height,delay].every(Number.isFinite)||
        delay<0||t.w<=0||t.h<=0||t.w>frame.width||t.h>frame.height||
        t.x<0||t.y<0||t.x>=frame.width||t.y>=frame.height||t.confidence<.6||t.confidence>1){
        reset();last=at;
        return hold(t&&(t.state==='ambiguous'||uncertain(t))?'ambiguous appearance':'target unavailable');
      }
      if(frame.width!==width||frame.height!==height||at-last>200)reset();
      width=frame.width;height=frame.height;last=at;
      const {x,y}=t,prev=history[history.length-1];
      const horizonMs=clamp(Math.round(delay),1,220);
      const radius=clamp(Math.min(t.w,t.h)*.44,2,24);
      if(prev){
        // Reject an implausible jump before it can corrupt the direction
        // estimate or teach the deadline scorer to trust a discontinuity.
        if(at-prev.at<.1||Math.max(Math.abs(x-prev.x),Math.abs(y-prev.y))>10*(at-prev.at)){
          reset();last=at;return hold('unreliable velocity');
        }
        // Update only from matured predictions, interpolated to their OWN deadline.
        while(pending.length&&pending[0].due<=at){
          const old=pending.shift(),u=(old.due-prev.at)/(at-prev.at);
          if(u<0||at-prev.at>120)continue;
          const xx=prev.x+u*(x-prev.x),yy=prev.y+u*(y-prev.y);
          old.points.forEach((p,i)=>{
            const miss=Math.hypot(p.x-xx,p.y-yy)/old.radius;
            loss[i]+=.18*(Math.min(6,miss)-loss[i]);
          });
        }
      }
      const a=advance(history,'a',x,at,t.w/2,width,reflectEdges);
      const b=advance(history,'b',y,at,t.h/2,height,reflectEdges);
      // A sharp turn on one axis can also invalidate the orthogonal fit.
      if(changedCourse(history,a,b))a.begin=b.begin=prev.at;
      history.push({x,y,at,a,b});if(history.length>48)history.shift();
      if(history.length<3)return hold('learning velocity');
      const u={x:(x-prev.x)/(at-prev.at),y:(y-prev.y)/(at-prev.at)};
      const xs=project(history,'a',horizonMs,radius),ys=project(history,'b',horizonMs,radius);
      // Candidate order is stationary, instantaneous velocity, a short
      // secant, local curvature and a longer fit. Favor near-term evidence
      // after a reversal until a fresh smooth arc has accumulated.
      if(a.risk+b.risk>.00055){
        xs[4]=.7*xs[2]+.3*xs[3];ys[4]=.7*ys[2]+.3*ys[3];
      }else{
        xs[4]=smooth(history,'a',horizonMs,xs[3],tmp);
        ys[4]=smooth(history,'b',horizonMs,ys[3],tmp);
      }
      // Reserve a small part of the tolerance for an unobserved short-term
      // change of direction. Leave slow targets and strong bends alone.
      for(const path of [xs,ys]){
        const direction=path[2]-path[0];
        const gap=Math.abs(path[2]-path[3]);
        const factor=clamp((100-horizonMs)/35,0,1)*clamp(1.7-gap/radius*3,0,1);
        const cushion=clamp((Math.abs(direction)-radius)*.18,0,.32*radius);
        path[4]-=Math.sign(direction)*factor*cushion;
      }

      if(reflectEdges){
        contact(xs,width,t.w/2,radius,horizonMs,at-prev.at);
        contact(ys,height,t.h/2,radius,horizonMs,at-prev.at);
      }
      const points=xs.map((xx,i)=>({x:xx,y:ys[i]}));
      if(reflectEdges)for(const p of points){
        p.x=reflect(p.x,t.w/2,width);p.y=reflect(p.y,t.h/2,height);
      }
      if(points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y))){
        reset();last=at;return hold('unreliable velocity');
      }
      const weights=loss.map((q,i)=>Math.exp(-2.2*q)*priors[i]);
      const sum=weights.reduce((s,n)=>s+n,0);
      const best=cover(points,weights,radius*.80);
      // Use the weighted centroid if it preserves the chosen coverage. A
      // boundary-only solution can otherwise overreact to a weak hypothesis.
      const accepted=points.map(p=>Math.hypot(p.x-best.x,p.y-best.y)<=radius*.8+1e-6);
      let ax=0,ay=0;
      for(let i=0;i<points.length;i++)if(accepted[i]){
        ax+=weights[i]*points[i].x/best.mass;ay+=weights[i]*points[i].y/best.mass;
      }
      if(points.every((p,i)=>!accepted[i]||Math.hypot(p.x-ax,p.y-ay)<=radius*.8)){
        best.x=ax;best.y=ay;
      }
      // Changing the lead or capture age can put a new deadline ahead of
      // older ones. Learn from it on the correct pair of observations.
      const due=at+horizonMs;
      let i=pending.length;
      while(i && pending[i-1].due>due)i--;
      pending.splice(i,0,{points,due,radius});
      if(pending.length>48)pending.shift();
      const agreement=best.mass/sum;
      if(agreement<.56||best.x<0||best.x>=width||best.y<0||best.y>=height)return hold('predictions disagree or leave view');
      return {action:'aim',kind:'focus',width,height,x,y,px:best.x,py:best.y,
        vx:1000*u.x,vy:1000*u.y,radius,confidence:t.confidence,horizonMs,agreement,at};
    }
    return {update,reset};
  }
  // A remote model needs revisions when the last extrapolation becomes wrong.
  // Coalesce redundant updates, and bound both silence and bursts.
  function eventFor(plan,previous,now){
    if(plan?.action!=='aim'||!Number.isFinite(now)||now-plan.at>120||now<plan.at)return null;
    if(previous){
      const elapsed=plan.at-previous.at;
      if(elapsed<200)return null;
      const s=elapsed/1000;
      const drift=Math.hypot(plan.x-previous.x-previous.vx*s,plan.y-previous.y-previous.vy*s);
      const heading=Math.hypot(plan.vx-previous.vx,plan.vy-previous.vy)*plan.horizonMs*.001;
      if(elapsed<1300&&Math.max(drift,heading)<Math.max(4,.9*plan.radius))return null;
    }
    const {kind,width,height,x,y,px,py,vx,vy,radius,confidence,horizonMs}=plan;
    return {kind,width,height,ageMs:Math.ceil(now-plan.at),x,y,px,py,vx,vy,radius,confidence,horizonMs};
  }
  // Optional second input lane. Accept an existing local detector track.
  // The prediction deadline includes the age of the original image.
  function createBoxDecision(width,height){
    const decision=createDecision();
    let id=null,last=-Infinity,seen=-Infinity;
    function reset(){decision.reset();id=null;seen=last=-Infinity;}
    function update(boxes,at,now,delayMs){
      const hold=why=>({action:'hold',why,at});
      if(![at,now,delayMs].every(Number.isFinite)||now<at||at<=last)return hold('stale frame');
      if(delayMs<0||delayMs>180){decision.reset();return hold('invalid delay');}
      if(at-seen>320&&Number.isFinite(seen))reset();
      last=at;
      if(id===null)return hold('select a new box');
      const matches=boxes.filter(b=>b.id===id);
      // A missed observation has no authority. Preserve just the selected ID
      // over a short dropout, never transfer it to a nearby box.
      if(!matches.length){decision.reset();return hold('missing detection');}
      if(matches.length!==1||uncertain(matches[0])){reset();return hold('target lost');}
      if(now-at>120 || now-at+delayMs>220){decision.reset();return hold('detection too late');}
      const b=matches[0];
      if(obscured(b)||!Number.isFinite(b.score)||b.score<.6||b.score>1){decision.reset();return hold('weak detection');}
      seen=at;
      return decision.update({state:'tracking',x:b.x+b.w/2,y:b.y+b.h/2,w:b.w,h:b.h,confidence:b.score},
        {width,height,at},delayMs+now-at);
    }
    function select(boxes,x,y,at,now){
      reset();
      if(![x,y,at,now].every(Number.isFinite)||now-at>120||now<at)return false;
      const hits=boxes.filter(b=>!uncertain(b)&&!obscured(b)&&Number.isSafeInteger(b.id)&&Number.isFinite(b.score)&&b.score>=.6&&b.score<=1&&
        x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h);
      if(hits.length!==1)return false;
      id=hits[0].id;seen=last=at;
      return true;
    }
    return {reset,select,update};
  }
  const api={createDecision,createBoxDecision,eventFor,cover};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.GlintDecision=Object.freeze(api);
})(globalThis);
