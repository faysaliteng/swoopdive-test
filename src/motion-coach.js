'use strict';
// Evaluate several possible futures at the deadline for which they were made.
// The scoring path never receives game state, rewards, input controls or labels.
(function(root) {
  const cap = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const q = x => Math.round(x * 100) / 100;
  function percentile(xs, p) {
    if (!xs.length) return 0;
    return xs.slice().sort((a,b) => a-b)[Math.ceil(xs.length * p)-1];
  }
  const fold = (x, lo, hi) => {
    const len = hi-lo;
    if (len <= 0) return (lo+hi)/2;
    return lo + len - Math.abs(((x-lo) % (2*len) + 2*len) % (2*len) - len);
  };
  // Unfold a reflecting arena into adjacent tiles. Choose the inverse nearest
  // a one-frame continuation. Only enabled when the arena rule is explicit.
  function unfold(value,lo,hi,expect) {
    if (hi<=lo || !Number.isFinite(expect)) return value;
    const period=2*(hi-lo);
    const a=value+period*Math.round((expect-value)/period);
    const mirror=2*lo-value;
    const b=mirror+period*Math.round((expect-mirror)/period);
    return Math.abs(a-expect)<=Math.abs(b-expect)?a:b;
  }
  // Uniform samples in [-1,1] make even and odd components orthogonal.
  // Reuse the same small projection bank for both axes and all frame rates.
  const M=10,N=2*M+1;
  const grid=Array.from({length:N},(_,j)=>(j-M)/M);
  const dot=(a,b)=>{let s=0;for(let j=0;j<N;j++)s+=a[j]*b[j];return s;};
  const norm1=dot(grid,grid), mean2=norm1/N, quad=grid.map(x=>x*x-mean2), norm2=dot(quad,quad);
  // Fit p0 + p1*z + p2*(z²-mean2) + a*cos(phase) + b*sin(phase).
  // Phase is w*z + sweep*z². Project out the polynomial once. This leaves
  // only a two-variable ridge regression for each candidate. The small
  // curvature and amplitude penalties prevent ill-conditioned long guesses.
  const ridge=.025;
  const filters=[];
  for(let k=2;k<=20;k+=.25)for(const sweep of (k>=8&&k%0.5===0?[-.15,0,.15]:[0])){
    const w=Math.PI*k/10;
    const c=grid.map(x=>Math.cos(w*x+sweep*x*x)), s=grid.map(x=>Math.sin(w*x+sweep*x*x));
    const c0=c.reduce((a,b)=>a+b)/N, c1=dot(c,grid)/norm1, c2=dot(c,quad)/norm2;
    const s0=s.reduce((a,b)=>a+b)/N, s1=dot(s,grid)/norm1, s2=dot(s,quad)/norm2;
    for(let j=0;j<N;j++) {c[j]-=c0+c1*grid[j]+c2*quad[j];s[j]-=s0+s1*grid[j]+s2*quad[j];}
    const rc=dot(c,c)+.0008+ridge*c2*c2,rs=dot(s,s)+.0008+ridge*s2*s2,rcs=dot(c,s)+ridge*c2*s2;
    const det=rc*rs-rcs*rcs;
    filters.push({w,sweep,c,s,c0,c1,c2,s0,s1,s2,invC:rs/det,invS:rc/det,invCS:rcs/det});
  }
  function harmonic(data,future,fallback) {
    let mean=0;
    for(let j=0;j<N;j++)mean+=data[j]/N;
    const slope=dot(data,grid)/norm1, curvature=dot(data,quad)/norm2;
    const residual=dot(data,data)-N*mean*mean-norm1*slope*slope;
    // Straight segments inside raster quantization noise skip the wave bank.
    if(residual<.5*N) return mean+slope*future;
    const power=residual-norm2*curvature*curvature;
    let best=Infinity,prediction=fallback;
    for(const {w,sweep,c,s,c0,c1,c2,s0,s1,s2,invC,invS,invCS} of filters) {
      const cd=dot(c,data),sd=dot(s,data);
      const yc=cd+ridge*c2*curvature,ys=sd+ridge*s2*curvature;
      const a=invC*yc-invCS*ys, b=invS*ys-invCS*yc;
      const score=power+ridge*curvature*curvature-a*yc-b*ys+(sweep ? 1.5 : 0);
      if(score>=best || score>N*12 || a*a+b*b>120*120)continue;
      best=score;
      const phase=w*future+sweep*future*future;
      prediction=mean-a*c0-b*s0+(slope-b*s1-a*c1)*future+
        (curvature-a*c2-b*s2)*(future*future-mean2)+a*Math.cos(phase)+b*Math.sin(phase);
    }
    return prediction;
  }
  function periodic(b,at,x,y,w,h,width,height,s,fx,fy,reflect) {
    // Two recent intervals protect against identical positions on either
    // side of a wall contact in high-rate, integer-quantized video.
    const z=b.path, prev=z[z.length-1], old=z[Math.max(0,z.length-(prev && at-prev.at>25?2:3))];
    const expect=k=>old && old!==prev ? prev[k]+(prev[k]-old[k])*(at-prev.at)/(prev.at-old.at) : NaN;
    const next=reflect
      ? {at,x:unfold(x,w/2,width-w/2,expect('x')),y:unfold(y,h/2,height-h/2,expect('y'))}
      : {at,x,y};
    // A discontinuous maneuver invalidates a smooth periodic fit. Keep the
    // recent local estimators available while a new arc accumulates.
    if(prev && (at-prev.at>90 ||
      Math.hypot(next.x-expect('x'),next.y-expect('y'))>Math.max(8,.65*Math.min(w,h)))) z.length=0;
    z.push(next);
    while (z.length>96 || z[0].at<at-650) z.shift();
    const span=at-z[0].at;
    if(z.length<9 || span<315) return [fx,fy];
    const dx=b.dx,dy=b.dy,last=z[z.length-1];
    for(let i=1,j=0;j<N;j++){
      const t=z[0].at+span*j/(N-1);
      while(i+1<z.length && z[i].at<t)i++;
      const t0=z[i-1],t1=z[i],r=(t-t0.at)/(t1.at-t0.at);
      dx[j]=t0.x+(t1.x-t0.x)*r-last.x;
      dy[j]=t0.y+(t1.y-t0.y)*r-last.y;
    }
    const future=1+s*2000/span;
    return [last.x+harmonic(dx,future,fx-last.x),last.y+harmonic(dy,future,fy-last.y)];
  }

  function createMotionCoach({reflect = false} = {}) {
    let last, size, seq, bank, ticks;
    function reset() { last = null; size = ''; seq = 0; bank = new Map(); ticks = []; }
    reset();
    function update(scene, {delayMs = 65, computeMs = 0, frameLocked = false} = {}) {
      const {at, width, height} = scene;
      if (![at,width,height,delayMs,computeMs].every(Number.isFinite) ||
          width <= 0 || height <= 0 || !Array.isArray(scene.tracks)) throw TypeError('Invalid motion sample');
      const dim = width + 'x' + height;
      const interrupted = scene.cut || (scene.events || []).some(e => ['reset','stale'].includes(e.kind)) ||
        last !== null && (at <= last || at-last > 250 || size !== dim);
      if (interrupted) reset();
      if (last !== null) {
        ticks.push(at-last);
        if (ticks.length > 30) ticks.shift();
      }
      last = at; size = dim;
      // The practice queue applies on the first rendered tick at or after
      // its deadline. A blanket extra frame systematically overleads it.
      const tick=percentile(ticks,.9) || 17;
      const horizon=frameLocked ? Math.ceil(Math.max(0,delayMs)/tick-1e-6)*tick : delayMs+computeMs+tick;
      const lead = cap(Math.round(horizon), 1, 220);
      // A steady slow camera can routinely straddle a prediction deadline.
      // Distinguish this from an isolated capture stall using adjacent ticks.
      const dtNow=ticks[ticks.length-1];
      const slowRegular=ticks.length>=3 && dtNow>90 && dtNow<=200 &&
        Math.abs(ticks[ticks.length-2]-dtNow)<=.16*dtNow &&
        Math.abs(ticks[ticks.length-3]-dtNow)<=.16*dtNow;
      const packet = {version:1, seq:++seq, width,height, horizonMs:lead, reset:!!interrupted, tracks:[]};
      if (interrupted) return packet;
      const fresh = new Map();
      for (const t of scene.tracks.slice(0,24)) {
        const {id,x,y,w,h,vx,vy,confidence,uncertainty} = t;
        if (t.state !== 'visible' || t.lastSeenAt !== at || t.ambiguous || t.identityUncertain ||
            ![id,x,y,w,h,vx,vy,confidence,uncertainty].every(Number.isFinite) ||
            confidence < .50 || w <= 0 || h <= 0 || !(t.ageMs >= 30)) continue;
        const b = bank.get(id) || {at,x,y,vx,vy, ax:0,ay:0, pending:[], losses:[3,1,2,2.5,4],
          errors:[], samples:[], path:[], dx:new Float64Array(N),dy:new Float64Array(N), n:0};
        const dt = at-b.at;
        if (dt > 0) {
          // Interpolate the new measurement back to the forecast deadline.
          // Never judge a 50 ms forecast at 80 ms because a frame was late.
          while (b.pending.length && b.pending[0].due <= at) {
            const {due, points, chosen} = b.pending.shift();
            if (due < b.at || (dt > 90 && at-due > 20 &&
              !(slowRegular && Math.min(at-due,due-b.at)<=75 &&
                Math.hypot(x-b.x-b.vx*dt/1000,y-b.y-b.vy*dt/1000)<=.35*Math.min(w,h)))) continue;
            const u = (due-b.at)/dt;
            const err = points.map(([px,py])=>Math.hypot(b.x+(x-b.x)*u-px,b.y+(y-b.y)*u-py));
            b.losses = b.losses.map((v,i)=>v*.79+.21*Math.min(80,err[i]));
            b.errors.push(err[chosen]);
            if (b.errors.length>12) b.errors.shift();
            b.n++;
          }
          b.ax = .65*b.ax + .35*cap((vx-b.vx)*1000/dt, -4000,4000);
          b.ay = .65*b.ay + .35*cap((vy-b.vy)*1000/dt, -4000,4000);
        }
        const s = lead/1000;
        const fx = x+vx*s, fy = y+vy*s;
        const points = [[x,y],[fx,fy],[fx+b.ax*s*s/2,fy+b.ay*s*s/2]];
        // Fast branch. Compare two short, consecutive secants instead of
        // differentiating a lagging velocity estimate a second time.
        b.samples.push({x,y,at});
        while (b.samples.length>2 && b.samples[1].at<at-75) b.samples.shift();
        if (b.samples.length>16) b.samples.shift();
        const old = b.samples[0];
        const mid = b.samples[Math.floor((b.samples.length-1)/2)];
        const first=(mid.at-old.at)/1000, second=(at-mid.at)/1000;
        function extrapolate(k,value,fallback) {
          if (first<.008 || second<.008) return fallback;
          const v=(value-mid[k])/second;
          const a=cap(2*(v-(mid[k]-old[k])/first)/(first+second),-3000,3000);
          return value + v*s + .32*a*s*(second+s);
        }
        points.push([extrapolate('x',x,fx),extrapolate('y',y,fy)]);
        points.push(periodic(b,at,x,y,w,h,width,height,s,fx,fy,reflect));
        if (reflect) for (const p of points) {
          p[0]=fold(p[0],w/2,width-w/2); p[1]=fold(p[1],h/2,height-h/2);
        }
        const chosen = b.losses.indexOf(Math.min(...b.losses));
        const [px,py] = points[chosen];
        // Frame jitter or a new delay setting can move the next deadline
        // earlier than one already queued. Keep observations in due order.
        const due=at+lead;
        let slot=b.pending.length;
        while(slot>0 && b.pending[slot-1].due>due) slot--;
        b.pending.splice(slot,0,{points,chosen,due});
        if (b.pending.length>32) b.pending.shift();
        Object.assign(b,{at,x,y,vx,vy}); fresh.set(id,b);
        // On a bounded practice board only, replace the unbounded linear
        // extrapolation penalty with the recent measured deadline error.
        const radius = reflect && b.n>=3
          ? Math.max(uncertainty*.32,percentile(b.errors.slice(-6),.67))
          : Math.max(uncertainty,percentile(b.errors,.80));
        const usable = b.n>=2 && px>=0 && py>=0 && px<width && py<height &&
          radius <= Math.max(6, .8*Math.min(w,h)) && confidence >= .60;
        packet.tracks.push({id,x:q(x),y:q(y),w:q(w),h:q(h),vx:q(vx),vy:q(vy),confidence:q(confidence),
          px:q(px),py:q(py),radius:q(radius),mode:chosen,usable});
      }
      bank = fresh; // A missed identity loses its prediction history immediately.
      return packet;
    }
    return {update,reset};
  }
  // Project onto a fixed numeric schema before a host includes data in AI context.
  function observation(packet) {
    if (!packet || ![packet.width,packet.height,packet.horizonMs].every(Number.isSafeInteger) ||
        packet.width<1 || packet.height<1 || packet.width>16384 || packet.height>16384 ||
        packet.horizonMs<1 || packet.horizonMs>220 || packet.reset || !Array.isArray(packet.tracks)) return null;
    const {width,height,horizonMs} = packet;
    const tracks = [];
    for (const t of packet.tracks.slice(0,8)) {
      if (!t || t.usable !== true) continue;
      const {id,x,y,vx,vy,px,py,radius,confidence} = t;
      if (![id,x,y,vx,vy,px,py,radius,confidence].every(n=>Number.isFinite(n) && Math.abs(n)<1e7) ||
          !Number.isSafeInteger(id) || id<0 || Math.min(x,y,px,py,radius)<0 || Math.max(x,px)>=width ||
          Math.max(y,py)>=height || confidence<.60 || confidence>1) continue;
      tracks.push({id,x,y,vx,vy,px,py,radius,confidence,usable:true});
    }
    return tracks.length ? {width,height,horizonMs,tracks} : null;
  }
  const api = {createMotionCoach,observation};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GlintCoach = Object.freeze(api);
})(globalThis);
