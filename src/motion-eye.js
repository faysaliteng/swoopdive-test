'use strict';
// One masked RGBA stream per eye. No transport, input calls or model dependencies.
// Coordinates use the center of the detected box in the supplied image. Velocity
// is in input pixels per second. A forecast is not a confirmed observation.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const { assign } = node ? require('./assignment') : root.SwoopAssignment;
  const clamp = (n,a,b) => Math.max(a,Math.min(n,b));
  const option = (n,defaultValue,a,b) => Number.isFinite(n) ? clamp(Math.round(n),a,b) : defaultValue;
  function distance(a,b) {
    return Math.max(Math.abs((a&255)-(b&255)),Math.abs((a>>8&255)-(b>>8&255)),Math.abs((a>>16)-(b>>16)));
  }
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
  function sample(data,width,w,h,step,out) {
    if (step===1 && littleEndian && data.byteOffset%4===0) {
      const words=new Uint32Array(data.buffer,data.byteOffset,w*h);
      for(let i=0;i<words.length;i++) out[i]=words[i]>>>24 ? words[i]&0xffffff : 0;
      return;
    }
    let j=0;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=((y*step)*width+x*step)*4;
      // Completely transparent regions are not evidence, regardless of hidden RGB.
      out[j++]=data[i+3] ? data[i] | data[i+1]<<8 | data[i+2]<<16 : 0;
    }
  }

  // Robust global translation. A foreground patch should not move the rest of
  // the screen. Require independent support spread across at least three quadrants.
  function translation(now,prev,w,h,radius) {
    const stationary={x:0,y:0};
    const d=Math.min(radius,Math.floor(Math.min(w,h)/5));
    const stride=Math.max(3,Math.floor(Math.sqrt(w*h/540)));
    if (!d) return stationary;
    function error(dx,dy,bound) {
      let loss=0;
      const delta=dy*w+dx;
      for(let y=d;y<h-d;y+=stride) {
        for(let x=d;x<w-d;x+=stride) {
          const k=y*w+x;
          loss+=Math.min(48,distance(now[k],prev[k-delta]));
        }
        if(loss>bound) break;
      }
      return loss;
    }
    const baseline=error(0,0,Infinity);
    if(baseline<w*h/(stride*stride)*2) return stationary;
    // A larger cost can never clear the final camera-motion test. Starting
    // here avoids scanning whole image grids for noncompetitive offsets.
    let best=Math.floor(.57*baseline)+.5, dx=0, dy=0;
    for(let j=-d;j<=d;j++) for(let i=-d;i<=d;i++) {
      const v=error(i,j,best);
      if(v<best || (v===best && i*i+j*j<dx*dx+dy*dy)) { best=v; dx=i; dy=j; }
    }
    if (best>0.57*baseline) return stationary;
    const support=[0,0,0,0];
    for(let y=d;y<h-d;y+=stride) for(let x=d;x<w-d;x+=stride) {
      const k=y*w+x;
      if (distance(now[k],prev[k-dy*w-dx])+12<distance(now[k],prev[k]))
        support[(x*2>=w?1:0)+(y*2>=h?2:0)]++;
    }
    return support.filter(n=>n>=3).length>=3 ? {x:dx,y:dy} : stationary;
  }

  function detect(s,shift,prior,threshold,limit) {
    const {w,h,now,prev,changed,visited,queue,seeds} = s;
    const {x:dx,y:dy}=shift, x0=Math.max(0,dx), x1=w+Math.min(0,dx), y0=Math.max(0,dy), y1=h+Math.min(0,dy);
    const delta=dy*w+dx;
    changed.fill(0); visited.fill(0);
    let count=0;
    // Record changed indices in scan order. Sparse scenes no longer need
    // another full-frame sweep, while the mask still drives region growing.
    const cutAt=.49*(x1-x0)*(y1-y0);
    for(let y=y0;y<y1;y++) {
      const end=y*w+x1;
      for(let i=y*w+x0;i<end;i++) {
        const a=now[i], b=prev[i-delta];
        if(a!==b && distance(a,b)>threshold) {changed[i]=1;seeds[count++]=i;}
      }
      if(count>cutAt)return null;
    }
    if (!count && !prior.length) return [];

    // A changed edge is a seed, not a bounding box. Grow in the *current*
    // image to avoid reporting the departed silhouette as a second object.
    const out=[];
    function grow(start,color=now[start]) {
      if (visited[start]) return;
      let head=0, tail=0, edge=0, left=w, right=0, top=h, bottom=0;
      // Enqueue spans, not individual pixels. A uniform part of the background
      // often covers 50,000 pixels. Mark each run before exploring adjacent rows.
      const match=i=>!visited[i] && (now[i]===color || distance(now[i],color)<=12);
      function span(i) {
        const y=(i/w)|0, lo=y*w, hi=lo+w;
        let a=i, b=i+1;
        while(a>lo && match(a-1)) a--;
        while(b<hi && match(b)) b++;
        for(let k=a;k<b;k++) {visited[k]=1;edge+=changed[k];}
        if(a-lo<left)left=a-lo; if(b-lo-1>right)right=b-lo-1;
        if(y<top)top=y; if(y>bottom)bottom=y;
        queue[tail++]=a; queue[tail++]=b;
        return b;
      }
      span(start);
      let area=0;
      while(head<tail) {
        const a=queue[head++], b=queue[head++];
        area+=b-a;
        if(a>=w) for(let i=a-w;i<b-w;) i=match(i)?span(i):i+1;
        if(b<=w*(h-1)) for(let i=a+w;i<b+w;) i=match(i)?span(i):i+1;
      }
      const width=right-left+1, height=bottom-top+1;
      if(area<8 || area>w*h*0.28 || width<2 || height<2 || area<width*height*0.52) return;
      if(!edge && !prior.length) return;
      out.push({x:left+width/2,y:top+height/2,w:width,h:height,color,edge,area});
      for(let i=0;i<tail;i+=2) changed.fill(0,queue[i],queue[i+1]);
    }
    // Looking in the last box keeps a stopped target visible without scanning
    // the entire frame for every static UI component.
    for (const k of prior) {
      const x=Math.floor(k.x), y=Math.floor(k.y);
      if (x<0 || x>=w || y<0 || y>=h || k.color===null) continue;
      const center=y*w+x;
      if (distance(now[center],k.color)>12) continue;
      // A box center can straddle two shades. Reseeding on its current
      // shade can alternate the box on identical images. Keep the previous
      // flood color when that center is unchanged after camera alignment.
      const steady=x>=x0 && x<x1 && y>=y0 && y<y1 && now[center]===prev[center-delta];
      grow(center,steady?k.color:now[center]);
    }
    for(let j=0;j<count;j++) {
      const i=seeds[j];
      if(visited[i])continue;
      // A singleton never reaches the eight-pixel acceptance floor. Reject
      // it without allocating a flood-fill closure on dense noisy video.
      const c=now[i];
      if(i>=w && i<w*(h-1) &&
         (visited[i-1]||distance(c,now[i-1])>12) && (visited[i+1]||distance(c,now[i+1])>12) &&
         (visited[i-w]||distance(c,now[i-w])>12) && (visited[i+w]||distance(c,now[i+w])>12)){
        visited[i]=1;continue;
      }
      grow(i);
    }
    if (count>24) patches(s,shift,out);
    out.sort((a,b)=>b.area-a.area);
    const candidates=[];
    for(const box of out) {
      // A moving item can uncover many tiny patches of texture. Suppress
      // fragments nested in its current silhouette or revealed in its wake.
      const fragment = a => a.area>3*box.area &&
        Math.abs(a.x-box.x)<(a.w+box.w)/2+3 && Math.abs(a.y-box.y)<(a.h+box.h)/2+3;
      if (candidates.some(fragment) || prior.some(fragment)) continue;
      candidates.push(box);
      if (candidates.length>=limit*2) break;
    }
    return candidates;
  }

  // Textured objects may contain no large solid component. Sparse backward
  // patch matches identify pixels transported together. Reject ambiguous repetitive
  // patterns and disoccluded background. Cap sampling even on very busy frames.
  function patches(s,shift,out) {
    const {w,h,now,prev,changed}=s;
    const cells=new Map(), step=4, span=8, off=shift.y*w+shift.x;
    const pitch=Math.ceil(w/step);
    let tried=0;
    for(let y=2;y<h-2 && tried<384;y+=step) for(let x=2;x<w-2 && tried<384;x+=step) {
      const i=y*w+x, px=x-shift.x, py=y-shift.y;
      if (!changed[i] || px<2 || py<2 || px>=w-2 || py>=h-2) continue;
      if (distance(now[i],now[i-1])<20 && distance(now[i],now[i+w])<20) continue;
      tried++;
      // Accept only a best cost <=132 with at least a 28-point margin.
      // Costs >=161 cannot influence acceptance. The top-two search can
      // stop as soon as even a perfect match would fail that margin.
      let best=161, second=161, u=0,v=0;
      const center=now[i], ul=now[i-w-1],ur=now[i-w+1],ml=now[i-1],mr=now[i+1],ll=now[i+w-1],lr=now[i+w+1];
      for(let b=Math.max(-span,py-h+3);b<=Math.min(span,py-2);b++) {
        for(let a=Math.max(-span,px-w+3);a<=Math.min(span,px-2);a++) {
          const j=i-off-a-b*w;
          let cost=distance(center,prev[j]);
          if(cost>65 || cost>=second) continue;
          cost+=distance(ul,prev[j-w-1])+distance(ur,prev[j-w+1]);
          if(cost>=second)continue;
          cost+=distance(ml,prev[j-1])+distance(mr,prev[j+1]);
          if(cost>=second)continue;
          cost+=distance(ll,prev[j+w-1])+distance(lr,prev[j+w+1]);
          if(cost<best){second=best; best=cost; u=a; v=b;}
          else if(cost<second)second=cost;
          if(second<28)break;
        }
        if(second<28)break;
      }
      if ((!u&&!v) || best>132 || second<best+28) continue;
      cells.set(((y/step)|0)*pitch+((x/step)|0),{x,y,u,v});
    }
    for(const [key,seed] of cells) {
      cells.delete(key);
      const pending=[key]; let left=seed.x, top=seed.y,right=left,bottom=top;
      for(const k of pending) for(const j of [k-1,k+1,k-pitch,k+pitch]) {
        const n=cells.get(j);
        if (!n || Math.abs(n.u-seed.u)>1 || Math.abs(n.v-seed.v)>1)continue;
        cells.delete(j); pending.push(j);
        left=Math.min(left,n.x); top=Math.min(top,n.y); right=Math.max(right,n.x); bottom=Math.max(bottom,n.y);
      }
      if (pending.length<4) continue;
      out.push({x:(left+right+1)/2,y:(top+bottom+1)/2,w:right-left+step,h:bottom-top+step,
        color:null,area:pending.length*step*step,edge:pending.length,flow:{x:seed.u,y:seed.v}});
    }
  }

  // Distinct strict row minima already form the unique optimum. Fall back
  // to global assignment when two detections compete or a row is tied.
  function associate(costs) {
    const taken=new Set(), best=[];
    for(const row of costs) {
      let index=0,tie=false;
      for(let k=1;k<row.length;k++) {
        if(row[k]<row[index]) {index=k;tie=false;}
        else if(row[k]===row[index])tie=true;
      }
      if(tie || taken.has(index))return assign(costs);
      taken.add(index);best.push(index);
    }
    return best;
  }

  function createMotionEye(options={}) {
    const horizon=option(options.horizonMs,120,0,500), limit=option(options.maxTracks,24,1,48);
    const maxPixels=option(options.maxPixels,115200,1024,518400), threshold=option(options.threshold,26,4,160);
    const maxShift=option(options.maxShift,8,0,16), linger=option(options.lingerMs,425,50,1200);
    let scene=null, tracks=[], serial=0;
    function reset() {
      if(scene) { scene.prev.fill(0); scene.now.fill(0); scene.changed.fill(0); scene.visited.fill(0); scene.queue.fill(0); scene.seeds.fill(0); }
      scene=null; tracks=[];
    }
    function update({data,width,height,at}) {
      if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width>16384 || height>16384 ||
          !Number.isFinite(at) || !data || data.BYTES_PER_ELEMENT!==1 || data.length!==4*width*height) throw Error('Expected RGBA bytes, positive dimensions and a finite timestamp in ms');
      const events=[], result={at,width,height,horizonMs:horizon,shift:{x:0,y:0},tracks:[],events,cut:false};
      if(scene && at<=scene.at) { events.push({kind:'stale'}); return result; }
      if(!scene || scene.width!==width || scene.height!==height || at-scene.at>1250) {
        reset();
        const step=Math.ceil(Math.sqrt(width*height/maxPixels)), w=Math.ceil(width/step),h=Math.ceil(height/step);
        const n=w*h;
        scene={width,height,at,step,w,h,now:new Uint32Array(n),prev:new Uint32Array(n),changed:new Uint8Array(n),visited:new Uint8Array(n),queue:new Int32Array(2*n),seeds:new Int32Array(n)};
        sample(data,width,w,h,step,scene.prev);
        events.push({kind:'reset'});
        return result;
      }
      const s=scene, {step,w,h}=s, dt=Math.max(1,at-s.at);
      sample(data,width,w,h,step,s.now);
      const shift=translation(s.now,s.prev,w,h,maxShift);
      result.shift={x:shift.x*step,y:shift.y*step};
      for(const t of tracks) { t.x+=shift.x; t.y+=shift.y; }
      const boxes=detect(s,shift,tracks,threshold,limit);
      s.at=at; [s.prev,s.now]=[s.now,s.prev];
      if (!boxes) { result.cut=true; tracks=[]; events.push({kind:'cut'}); return result; }
      tracks=tracks.filter(t=>{
        if (at-t.seen<=linger) return true;
        events.push({kind:'exit',id:t.id}); return false;
      });
      const forecasts=tracks.map(t=>{
        const secs=(at-t.seen)/1000;
        return { x:t.x+t.u*secs, y:t.y+t.v*secs, secs };
      });
      const compatible=(t,b)=>t.color===null || b.color===null ? t.color===b.color : distance(t.color,b.color)<72;
      // Shared evidence is not two independent detections. Coast through a merge
      // and surface the ambiguity to the model rather than snapping to its middle.
      const merged=new Set(), withheld=new Set();
      boxes.forEach((b,j)=>{
        const inside=[];
        forecasts.forEach((p,i)=>{
          if (compatible(tracks[i],b) && Math.abs(p.x-b.x)<=b.w/2+1 && Math.abs(p.y-b.y)<=b.h/2+1) inside.push(i);
        });
        if (inside.length>=2) { withheld.add(j); inside.forEach(i=>merged.add(i)); }
      });
      const costs=tracks.map((t,i)=>{
        const p=forecasts[i], speed=Math.hypot(t.u,t.v);
        const gate=Math.max(12,Math.max(t.w,t.h)*0.85,Math.min(w,h)*0.08)+Math.min(36,p.secs*(speed*0.6+24));
        const row=boxes.map((b,j)=>{
          if (withheld.has(j) || !compatible(t,b)) return 1e4;
          const ratio=b.area/t.area;
          if (ratio<0.26 || ratio>3.8) return 1e4;
          const d=Math.hypot(p.x-b.x,p.y-b.y);
          let bound=gate;
          // A first velocity estimate at 8–15 Hz can require a much larger
          // step than the default spatial gate. Expand only for one unique,
          // stable solid component seen on consecutive observations.
          if(d>gate && t.samples===1 && !t.lost && p.secs>=.065 && p.secs<=.2 && t.color!==null &&
             t.color===b.color && t.w===b.w && t.h===b.h && t.area===b.area &&
             Math.min(t.w,t.h)>=8 && !boxes.some((q,k)=>k!==j&&compatible(t,q)) &&
             !tracks.some((q,k)=>k!==i&&compatible(q,b))){
            bound=Math.max(gate,Math.min(Math.min(w,h)*.3,320*p.secs));
          }
          if(d>bound) return 1e4;
          const color=t.color===null ? 0 : distance(t.color,b.color)/72;
          return d/bound + 0.25*Math.abs(Math.log(ratio)) + color*0.4;
        });
        return row.concat(tracks.map((_,j)=>i===j?1.18:1e4));
      });
      const pairs=associate(costs), used=new Set(withheld);
      tracks.forEach((t,i)=>{
        const j=pairs[i];
        // Positions can become certain again while identity remains
        // unknowable. Remember ambiguity for the lifetime of that lineage.
        if (merged.has(i)) { t.identityUncertain=true; t.doubtUntil=at+140; }
        t.ambiguous=at<t.doubtUntil;
        if(j>=boxes.length) {
          if (!t.lost) events.push({kind:'lost',id:t.id});
          t.lost=true; return;
        }
        used.add(j);
        const b=boxes[j], p=forecasts[i], dt=Math.max(0.001,p.secs);
        const residual=Math.hypot(b.x-p.x,b.y-p.y);
        if (t.lost) events.push({kind:'recover',id:t.id});
        const tie=boxes.some((_,k)=>j!==k && Math.abs(costs[i][k]-costs[i][j])<0.1) ||
          tracks.some((_,k)=>i!==k && Math.abs(costs[k][j]-costs[i][j])<0.1);
        if (tie) { t.identityUncertain=true; t.doubtUntil=at+140; }
        t.ambiguous=at<t.doubtUntil;
        const gain=t.samples===1 ? 1 : clamp(dt*11,0.25,0.85);
        const u=(b.x-t.x)/dt,v=(b.y-t.y)/dt;
        t.u+=gain*(u-t.u); t.v+=gain*(v-t.v);
        t.error=0.65*t.error+0.35*residual;
        Object.assign(t,{x:b.x,y:b.y,w:b.w,h:b.h,area:b.area,color:b.color,seen:at,lost:false,samples:t.samples+1});
      });
      for(let j=0;j<boxes.length && tracks.length<limit;j++) {
        const b=boxes[j];
        if (used.has(j) || b.edge<2) continue;
        const id=++serial;
        tracks.push({id,x:b.x,y:b.y,w:b.w,h:b.h,color:b.color,area:b.area,u:(b.flow?.x||0)*1000/dt,v:(b.flow?.y||0)*1000/dt,
          samples:1,error:1,seen:at,born:at,lost:false,doubtUntil:at,ambiguous:false});
        events.push({kind:'appear',id});
      }
      for (const k of tracks) {
        const elapsed=(at-k.seen)/1000;
        const x=(k.x+elapsed*k.u)*step,y=(k.y+elapsed*k.v)*step;
        const vx=(k.u+shift.x*1000/dt)*step,vy=(k.v+shift.y*1000/dt)*step;
        const evidence=clamp(0.3+k.samples*0.18,0,0.97)/(1+k.error/Math.max(4,k.w,k.h));
        const confidence=k.lost ? 0 : k.ambiguous ? Math.min(evidence,0.35) : evidence;
        const uncertainty=step*(1+k.error*(1+Math.min(4,horizon/dt))+(1-confidence)*Math.max(k.w,k.h));
        result.tracks.push({id:k.id,x,y,w:k.w*step,h:k.h*step,vx,vy,confidence,uncertainty,ambiguous:k.ambiguous,
          identityUncertain:!!k.identityUncertain,state:k.lost?'lost':'visible',ageMs:at-k.born,lastSeenAt:k.seen,predicted:{x:x+vx*horizon/1000,y:y+vy*horizon/1000}});
      }
      return result;
    }
    return {update,reset};
  }
  if (node) module.exports={createMotionEye,translation};
  else root.SwoopMotion=Object.freeze({createMotionEye,translation});
})(globalThis);
