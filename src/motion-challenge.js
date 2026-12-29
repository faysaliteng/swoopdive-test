'use strict';
// Practice only. The policy sees RGBA and timestamps. It has no access to the
// simulator, future samples, scene metadata or input devices.
(function(root) {
  const tile=typeof module==='object'?require('./tile-eye'):root.GlintTiles;
  const decision=typeof module==='object'?require('./visual-decision'):root.GlintDecision;
  const width=320,height=180,r=9,phases=['Reversals','Curves','Camera pan','Occlusion','Frame gaps','Crossing'];
  const duration=3000;
  const round=x=>Math.round(x*1000)/1000;
  function distribution(values) {
    const a=values.slice().sort((x,y)=>x-y);
    const p=f=>a.length?round(a[Math.ceil(a.length*f)-1]):null;
    return {n:a.length,p50:p(.5),p95:p(.95),p99:p(.99)};
  }
  function random(seed) {
    let n=seed>>>0;
    return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
  }
  function reflect(x,edge) {
    const span=edge-2*r;
    return r+span-Math.abs(((x-r)%(2*span)+2*span)%(2*span)-span);
  }
  function course(seed) {
    const rng=random(seed);
    const phase=rng()*Math.PI*2;
    const axis=rng()>.5?1:-1;
    const frames=new Uint8ClampedArray(width*height*4);
    const data=new Uint32Array(frames.buffer);
    let x=38,y=75,vx=340,vy=145,tick=0;
    function ball(a,b,radius,color) {
      for(let j=Math.max(0,Math.floor(b-radius));j<Math.min(height,b+radius);j++) {
        const d=radius*radius-(j+.5-b)**2;
        if(d<=0)continue;
        const span=Math.sqrt(d);
        const first=Math.max(0,Math.ceil(a-span-.5)),last=Math.min(width,Math.floor(a+span-.5)+1);
        if(first<last)data.fill(color,j*width+first,j*width+last);
      }
    }
    function render(ms) {
      const mode=Math.min(phases.length-1,Math.floor(ms/duration));
      const local=ms-mode*duration, time=ms/1000;
      // Integrate with fixed physics steps so late display frames never slow the target.
      while(tick<Math.floor(ms*.12)) {
        tick++;
        if(tick%32===0 && rng()<.74) {
          vx=-Math.sign(vx)*(225+365*rng());
          vy=(rng()-.5)*640;
        }
        x+=vx/120;y+=vy/120;
      }
      const pan=mode===2 ? Math.round(54*Math.sin(local*.0041)) : 0;
      const hidden=mode===3 && local%780>=516 && local%780<665;
      const drop=mode===4 && local%440>=236 && local%440<328;
      const a=local/1000;
      let tx=reflect(x+pan,width),ty=reflect(y,height);
      if(mode===1) {
        tx=reflect(36+232*a+25*Math.sin(a*7+phase),width);
        ty=91+55*Math.sin(a*5+phase)+13*Math.cos(a*8);
      }
      // Only the start of this phase has a ground-truth identity. During a
      // complete overlap even a perfect detector cannot see which disk left.
      let twin=null;
      if(mode===5) {
        tx=160+axis*78*(a-1.5);ty=90+26*Math.sin((a-1.5)*2);
        twin={x:width-tx,y:height-ty};
      }
      data.fill(0xff291b09);
      for(let j=0;j<height;j++) {
        if(j%24===0)data.fill(0xff392919,j*width,(j+1)*width);
        for(let i=(pan%32+32)%32;i<width;i+=32)data[j*width+i]=0xff392919;
      }
      for(let k=0;k<8;k++){
        const dx=reflect(60*k+time*(k%2?175:-252)+pan,width),dy=reflect(74*k+Math.sin(k+time)*61,height);
        ball(dx,dy,5+k%5,[0xffd68077,0xff5581ef,0xff608bd4][k%3]);
      }
      if(!hidden)ball(tx,ty,r,0xfffadb46);
      if(twin)ball(twin.x,twin.y,r,0xfffadb46);
      return {data:frames,x:tx,y:ty,mode,hidden,drop,twin,unresolved:!!twin&&local>=1385};
    }
    return {render};
  }
  // Acquire from the image only. During the crossing exercise the user selected
  // the first cyan disk in the scan, so identity before the overlap is explicit.
  function acquire(img,tracker) {
    const {data}=img;
    for(let i=0;i<data.length;i+=4) if(data[i]<110 && data[i+1]>196 && data[i+2]>210) {
      const x=(i/4)%width,y=Math.floor(i/(4*width));
      return tracker.lock(img,x,y);
    }
    return {state:'lost'};
  }
  function createChallenge({seed=73963,delayMs=70,now=()=>performance.now(),makeDecision=decision.createDecision}={}) {
    if(!Number.isSafeInteger(seed)||!Number.isFinite(delayMs)||delayMs<0||delayMs>180)throw Error('Invalid challenge parameters');
    const sim=course(seed), tracker=tile.createTileEye(), policy=makeDecision({reflectEdges:true});
    const rows=phases.map(name=>({name,frames:0,tracked:0,hits:0,held:0,misses:0,hidden:0,gaps:0,
      aimsOnHidden:0,uncertain:0,aimsAfterOverlap:0,wrongObject:0,errors:[]}));
    const samples={readback:[],tracking:[],decision:[],renderInterval:[],queueAge:[]};
    let phase=-1,start=null,last=-Infinity,previous=-Infinity,queue=[],selected=false,cursor=null;
    let cameraInterval=1000/60,stopped=false,exhausted=false;
    function stop(){stopped=true;queue=[];cursor=null;tracker.reset();policy.reset();}
    function summary(){
      const perPhase=rows.map(({errors,...r})=>({...r,coveragePct:r.frames?round(r.hits/r.frames*100):null,errorPx:distribution(errors)}));
      const sum=k=>rows.reduce((n,r)=>n+r[k],0);
      return {seed,delayMs,complete:exhausted,frames:sum('frames'),hits:sum('hits'),held:sum('held'),misses:sum('misses'),
        coveragePct:sum('frames')?round(100*sum('hits')/sum('frames')):null,perPhase,
        timingMs:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,distribution(v)]))};
    }
    function step(at,readPixels=a=>a) {
      if(stopped||!Number.isFinite(at)||at<=last)return null;
      if(start===null)start=at;
      const elapsed=at-start,dt=at-last;
      if(elapsed>=duration*phases.length){exhausted=true;stop();return {done:true,report:summary()};}
      if(last!==-Infinity) {
        samples.renderInterval.push(dt);
        if(dt>=5 && dt<=40)cameraInterval+=.18*(dt-cameraInterval);
      }
      last=at;
      const scene=sim.render(elapsed);
      if(scene.mode!==phase) {
        phase=scene.mode;tracker.reset();policy.reset();queue=[];cursor=null;selected=false;previous=-Infinity;
      }
      const row=rows[phase];row.frames++;
      if(scene.hidden)row.hidden++;
      if(scene.unresolved)row.uncertain++;
      const begin=now();
      const data=readPixels(scene.data);
      const captured=now();
      let t=null,plan=null;
      if(scene.drop) {
        row.gaps++;queue=[];cursor=null;
      } else {
        const img={width,height,data,at};
        if(!selected){
          t=acquire(img,tracker);
          if(t.state==='tracking')selected=true;
        }else t=tracker.update(img);
        const seen=now();
        const lead=Math.min(220,Math.max(1,Math.ceil(delayMs/cameraInterval-1e-6)*cameraInterval));
        plan=policy.update(t,img,lead);
        const decided=now();
        samples.readback.push(captured-begin);
        samples.tracking.push(seen-captured);
        samples.decision.push(decided-seen);
        if(t.state==='tracking') row.tracked++;
        if(at-previous>180 || t.state!=='tracking') {queue=[];cursor=null;}
        previous=at;
        if(plan.action==='aim') {
          if(scene.hidden)row.aimsOnHidden++;
          if(scene.unresolved)row.aimsAfterOverlap++;
        }
        queue.push({at,due:at+delayMs,point:plan.action==='aim'?{x:plan.px,y:plan.py}:null});
        if(queue.length>48)queue.shift();
        while(queue.length && queue[0].due<=at+1e-6) {
          const item=queue.shift();
          cursor=at-item.due<60 && item.point?{...item.point,due:item.due}:null;
          if(cursor)samples.queueAge.push(at-item.at);
        }
        if(cursor && at-cursor.due>=60) cursor=null;
      }
      if(!cursor)row.held++;
      else {
        const distance=Math.hypot(cursor.x-scene.x,cursor.y-scene.y);
        row.errors.push(distance);
        if(scene.twin && distance>12 && Math.hypot(cursor.x-scene.twin.x,cursor.y-scene.twin.y)<=12)row.wrongObject++;
        if(distance<=12&&!scene.hidden&&!scene.unresolved)row.hits++;else row.misses++;
      }
      return {phase,name:row.name,remainingMs:duration*phases.length-elapsed,observation:t,plan,cursor,
        gap:scene.drop,ms:now()-begin,frames:row.frames,hits:row.hits,held:row.held};
    }
    return {step,summary,stop};
  }
  const api={createChallenge,phases:Object.freeze(phases),duration};
  if(typeof module==='object')module.exports=api;
  else root.GlintChallenge=api;
})(typeof globalThis==='undefined'?this:globalThis);
