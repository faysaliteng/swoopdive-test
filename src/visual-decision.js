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
  // Estimate curvature over two time windows, suppressing the single-pixel
  // velocity jitter amplified by short exposures. Reject data before reversals.
  function bend(history,axis,lead){
    const c=history[history.length-1],b=history[history.length-3],a=history[history.length-5];
    const u=(c[axis]-history[history.length-2][axis])/(c.at-history[history.length-2].at);
    if(!a)return c[axis]+lead*u;
    const end=(c[axis]-b[axis])/(c.at-b.at);
    const start=(b[axis]-a[axis])/(b.at-a.at);
    const dt=c.at-history[history.length-2].at;
    if(Math.abs(end-u)*dt>1.3||Math.abs(end-start)*dt>3.5)
      return c[axis]+lead*u;
    const acc=2*(end-start)/(c.at-a.at);
    const horizon=Math.min(lead,85);
    return c[axis]+end*lead+.5*acc*(c.at-b.at+horizon)*horizon;
  }
  function createDecision({reflectEdges=false}={}){
    let history=[],pending=[],loss=[],last=-Infinity,width,height;
    function reset(){
      history=[];pending=[];loss=[1.9,.55,.4,1.3,.65];last=-Infinity;
    }
    reset();
    function update(t,frame,delay){
      const {at}=frame;
      const hold=(why)=>({action:'hold',why});
      if(!Number.isFinite(at)||at<=last)return hold('stale frame');
      if(!t||t.state!=='tracking'||![t.x,t.y,t.w,t.h,t.confidence,frame.width,frame.height,delay].every(Number.isFinite)||
        t.w<=0||t.h<=0||t.x<0||t.y<0||t.x>=frame.width||t.y>=frame.height||t.confidence<.6||t.confidence>1){
        reset();last=at;return hold(t?.state==='ambiguous'?'ambiguous appearance':'target unavailable');
      }
      if(frame.width!==width||frame.height!==height||at-last>200)reset();
      width=frame.width;height=frame.height;last=at;
      const {x,y}=t,prev=history[history.length-1];
      const horizonMs=clamp(Math.round(delay),1,220);
      const radius=clamp(Math.min(t.w,t.h)*.44,2,24);
      if(prev){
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
      history.push({x,y,at});if(history.length>7)history.shift();
      if(history.length<3)return hold('learning velocity');
      const velocity=(a,b)=>({x:(b.x-a.x)/(b.at-a.at),y:(b.y-a.y)/(b.at-a.at)});
      const now=history[history.length-1],prior=history[history.length-3];
      const u=velocity(prev,now),v=velocity(prior,prev),slow=velocity(history[0],now);
      const turn=Math.hypot(u.x-v.x,u.y-v.y)*(at-prev.at)>Math.max(1.45,radius*.22);
      const mix=turn?1:.91;
      const dx=(u.x*mix+slow.x*(1-mix))*horizonMs,dy=(u.y*mix+slow.y*(1-mix))*horizonMs;
      const mid=velocity(prior,now);
      const points=[
        {x,y},{x:x+u.x*horizonMs,y:y+u.y*horizonMs},{x:x+dx,y:y+dy},
        {x:bend(history,'x',horizonMs),y:bend(history,'y',horizonMs)},
        {x:x+mid.x*horizonMs,y:y+mid.y*horizonMs}
      ];
      if(reflectEdges)for(const p of points){
        p.x=reflect(p.x,t.w/2,width);p.y=reflect(p.y,t.h/2,height);
      }
      const weights=loss.map((q,i)=>Math.exp(-2.2*q)*(turn?[.1,6,3,.25,.15]:[.25,3,1,1.5,1])[i]);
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
      if(Math.max(Math.abs(u.x),Math.abs(u.y))>10)return hold('unreliable velocity');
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
      if(matches.length!==1||matches[0].ambiguous){reset();return hold('target lost');}
      if(now-at>120 || now-at+delayMs>220){decision.reset();return hold('detection too late');}
      const b=matches[0];
      if(!Number.isFinite(b.score)||b.score<.6||b.score>1){decision.reset();return hold('weak detection');}
      seen=at;
      return decision.update({state:'tracking',x:b.x+b.w/2,y:b.y+b.h/2,w:b.w,h:b.h,confidence:b.score},
        {width,height,at},delayMs+now-at);
    }
    function select(boxes,x,y,at,now){
      reset();
      if(![x,y,at,now].every(Number.isFinite)||now-at>120||now<at)return false;
      const hits=boxes.filter(b=>!b.ambiguous&&Number.isSafeInteger(b.id)&&Number.isFinite(b.score)&&b.score>=.6&&b.score<=1&&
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
