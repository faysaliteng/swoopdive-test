'use strict';
// Click-conditioned foreground/background model. Every cell sees its own
// current pixels. Connected components share one mask across all cell edges.
(function(root){
  const GRID=10, CELLS=GRID*GRID, COLORS=32768, MIN_WEIGHT=76;
  const key=(r,g,b)=>((r>>3)<<10)|((g>>3)<<5)|(b>>3);
  const abstain=(state,activeTiles=0)=>({state,confidence:0,activeTiles});
  function check({width:w,height:h,data,at}){
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<GRID||h<GRID||
       w>16384||h>16384||w*h>1048576||!Number.isFinite(at)||
       !ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||data.length!==w*h*4)
      throw TypeError('Expected packed RGBA bytes, dimensions of at least 10 × 10, and a finite timestamp');
  }
  function workspace(w,h){
    const n=w*h,cellX=new Uint8Array(w),cellY=new Uint8Array(h);
    for(let x=0;x<w;x++)cellX[x]=Math.floor(x*GRID/w);
    for(let y=0;y<h;y++)cellY[y]=Math.floor(y*GRID/h)*GRID;
    return {w,h,cellX,cellY,mask:new Uint8Array(n),queue:new Int32Array(n),
      support:new Uint32Array(CELLS),lookup:new Uint8Array(COLORS),background:new Uint16Array(CELLS*4)};
  }
  // Four probes per cell detect broad changes to the surrounding scene.
  // Quantized appearance only. No incoming RGBA reference is kept.
  function cut(s,data,initial=false){
    let changed=0,k=0;
    for(let row=0;row<GRID*2;row++){
      const y=Math.floor((row+.5)*s.h/(GRID*2));
      for(let col=0;col<GRID*2;col++){
        const x=Math.floor((col+.5)*s.w/(GRID*2)),i=4*(y*s.w+x);
        const a=data[i+3]?key(data[i],data[i+1],data[i+2]):0;
        const b=s.background[k];
        if(Math.abs((a>>10)-(b>>10))>6 || Math.abs((a>>5&31)-(b>>5&31))>6 ||
           Math.abs((a&31)-(b&31))>6)changed++;
        s.background[k++]=a;
      }
    }
    return !initial && changed>s.background.length*.60;
  }
  // Four-neighbor flood fill in the whole frame, never a tile-local crop.
  // Clear each queued pixel immediately so a component has a single owner.
  function grow(s,index,point){
    const {w,h,queue,mask}=s;
    let count=0,weight=0,selected=false,x0=w,x1=0,y0=h,y1=0;
    function push(i){
      weight+=mask[i];mask[i]=0;
      queue[count++]=i;
    }
    push(index);
    for(let j=0;j<count;j++){
      const i=queue[j], y=(i/w)|0,x=i-y*w;
      if(i===point)selected=true;
      if(x<x0)x0=x;if(y<y0)y0=y;
      if(x>x1)x1=x;if(y>y1)y1=y;
      if(x>0 && mask[i-1])push(i-1);
      if(x+1<w && mask[i+1])push(i+1);
      if(y>0 && mask[i-w])push(i-w);
      if(y+1<h && mask[i+w])push(i+w);
    }
    const width=x1-x0+1,height=y1-y0+1;
    return {x:x0+width/2,y:y0+height/2,w:width,h:height,count,
      density:count/(width*height),weight:weight/(255*count),selected};
  }
  // Train a diagonal Gaussian from the clicked connected patch. Suppress
  // colors also seen in the negative collar. Compile a quantized likelihood
  // table so each new frame uses only one lookup per sufficiently opaque pixel.
  function learn(s,data,point){
    const {w,h,mask,queue,lookup}=s;
    const j=4*point;
    if(data[j+3]<128)return false;
    const r=data[j],g=data[j+1],b=data[j+2];
    for(let i=0;i<mask.length;i++){
      const p=i*4;
      if(data[p+3]>=128&&Math.abs(data[p]-r)<=22&&Math.abs(data[p+1]-g)<=22&&Math.abs(data[p+2]-b)<=22)mask[i]=1;
    }
    const blob=grow(s,point,point);
    if(blob.count<9 || blob.count>w*h*.20 || blob.w<3 || blob.h<3 || blob.density<.35)return false;
    const mean=[0,0,0],variance=[0,0,0];
    const positive=new Uint32Array(COLORS),negative=new Uint32Array(COLORS);
    for(let i=0;i<blob.count;i++){
      const p=4*queue[i];
      positive[key(data[p],data[p+1],data[p+2])]++;
      for(let c=0;c<3;c++){
        const v=data[p+c];
        mean[c]+=v;variance[c]+=v*v;
      }
    }
    for(let c=0;c<3;c++){
      mean[c]/=blob.count;
      variance[c]=Math.max(16*16,3*(variance[c]/blob.count-mean[c]**2));
    }
    const dx=Math.ceil(blob.w*.9)+4,dy=Math.ceil(blob.h*.9)+4;
    const left=blob.x-blob.w*.5,top=blob.y-blob.h*.5;
    for(let y=Math.max(0,top-dy);y<Math.min(h,top+blob.h+dy);y++){
      for(let x=Math.max(0,left-dx);x<Math.min(w,left+blob.w+dx);x++){
        if(x>=left && x<left+blob.w && y>=top && y<top+blob.h)continue;
        const i=4*(y*w+x);
        if(data[i+3]>=128)negative[key(data[i],data[i+1],data[i+2])]++;
      }
    }
    for(let k=0;k<COLORS;k++){
      const d=((k>>10)*8+4-mean[0])**2/variance[0]+((k>>5&31)*8+4-mean[1])**2/variance[1]+
        ((k&31)*8+4-mean[2])**2/variance[2];
      if(d>2.5)continue;
      const mass=positive[k]+3;
      const score=Math.round(255*Math.exp(-.5*d)*mass/(mass+negative[k]));
      if(score>=MIN_WEIGHT)lookup[k]=score;
    }
    return true;
  }
  function scan(s,data,point=-1){
    const {w,h,cellX,cellY,mask,support,lookup}=s;
    support.fill(0);
    let i=0;
    for(let y=0;y<h;y++){
      const row=cellY[y];
      for(let x=0;x<w;x++,i++){
        const j=i*4;
        const a=data[j+3]>=128?lookup[key(data[j],data[j+1],data[j+2])]:0;
        mask[i]=a;
        if(a)support[row+cellX[x]]+=a;
      }
    }
    const active=[];
    for(let k=0;k<CELLS;k++)if(support[k])active.push(k);
    active.sort((a,b)=>support[b]-support[a]);
    const boxes=[];
    for(const tile of active){
      const row=(tile/GRID)|0,col=tile%GRID;
      const y0=Math.ceil(row*h/GRID),y1=Math.ceil((row+1)*h/GRID);
      const x0=Math.ceil(col*w/GRID),x1=Math.ceil((col+1)*w/GRID);
      for(let y=y0;y<y1;y++)for(let p=y*w+x0;p<y*w+x1;p++){
        if(!mask[p])continue;
        const rect=grow(s,p,point);
        if(rect.count>=9&&rect.w>=3&&rect.h>=3&&rect.density>=.35)boxes.push(rect);
      }
    }
    return {boxes,activeTiles:active.length};
  }
  const observation=(b,confidence,activeTiles)=>({state:'tracking',x:b.x,y:b.y,w:b.w,h:b.h,
    confidence:Math.max(0,Math.min(1,confidence)),activeTiles});
  function createTileEye(){
    let s=null,ref=null,last=null,when=null,halt='idle';
    function reset(){
      if(s)for(const a of [s.mask,s.queue,s.lookup,s.support,s.background])a.fill(0);
      s=ref=last=when=null;halt='idle';
    }
    function end(state,activeTiles=0){
      reset();halt=state;
      return abstain(state,activeTiles);
    }
    function lock(frame,x,y){
      reset();check(frame);
      const {width:w,height:h,data,at}=frame;
      if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=w||y>=h)return end('lost');
      s=workspace(w,h);
      const point=Math.floor(y)*w+Math.floor(x);
      if(!learn(s,data,point))return end('lost');
      const {boxes,activeTiles}=scan(s,data,point);
      ref=boxes.find(b=>b.selected);
      if(!ref||ref.count>w*h*.20||ref.weight<.45)return end('lost',activeTiles);
      cut(s,data,true);
      last={x:ref.x,y:ref.y,vx:0,vy:0,at};when=at;
      return observation(ref,ref.weight,activeTiles);
    }
    function update(frame){
      if(!s)return abstain(halt);
      check(frame);
      const {width,height,data,at}=frame;
      if(at<=when)return abstain('lost');
      if(width!==s.w||height!==s.h||at-last.at>350||cut(s,data))return end('lost');
      when=at;
      const dt=(at-last.at)*.001;
      const {boxes,activeTiles}=scan(s,data);
      const radius=Math.max(ref.w,ref.h);
      const gate=Math.min(.38*Math.hypot(width,height),Math.max(2.5*radius,dt*1450));
      let best=null,quality=-1,runner=-1;
      for(const b of boxes){
        const distance=Math.min(Math.hypot(b.x-last.x,b.y-last.y),
          Math.hypot(b.x-last.x-last.vx*dt,b.y-last.y-last.vy*dt));
        if(distance>gate)continue;
        const ratio=b.count/ref.count;
        // A sudden doubling of the foreground inside the reachable region
        // can indicate two targets merged. Do not silently inherit an ID
        // when only one of them reappears after the overlap.
        if(ratio>1.5 && b.weight>=.6)return end('ambiguous',activeTiles);
        if(ratio<.62||ratio>1.50||Math.abs(b.density-ref.density)>.24||
           b.w<ref.w*.65||b.w>ref.w*1.45||b.h<ref.h*.65||b.h>ref.h*1.45)continue;
        const score=b.weight-.35*Math.abs(Math.log(ratio))-.15*distance/gate;
        if(score>quality){runner=quality;quality=score;best=b;}
        else if(score>runner)runner=score;
      }
      if(!best||quality<.46)return abstain('lost',activeTiles);
      // Once comparable candidates occupy the same reachable region, visual
      // identity cannot be guaranteed by color. Only a new click can resolve it.
      if(runner>=.40 && quality-runner<.18)return end('ambiguous',activeTiles);
      const gain=dt<.003?0:Math.min(1,dt*34);
      const vx=last.vx*(1-gain)+(best.x-last.x)/dt*gain;
      const vy=last.vy*(1-gain)+(best.y-last.y)/dt*gain;
      last={x:best.x,y:best.y,at,vx,vy};
      return observation(best,quality,activeTiles);
    }
    return {lock,update,reset};
  }
  // The decoder can keep the canvas at 320 x 180 across a resize. Compare
  // the original video dimensions and media clock as well as the pixels.
  function createSceneGuard(){
    let state;
    function observe(frame,sourceW=frame.width,sourceH=frame.height,media=frame.at){
      check(frame);
      const {width:w,height:h,at,data}=frame;
      if(![sourceW,sourceH].every(v=>Number.isSafeInteger(v)&&v>0)||!Number.isFinite(media)){
        state=null;
        return 'source unavailable';
      }
      const prev=state;
      const resize=prev&&(w!==prev.w||h!==prev.h||sourceW!==prev.sourceW||sourceH!==prev.sourceH);
      const gap=prev&&(at<=prev.at||at-prev.at>200||media<=prev.media);
      state={w,h,sourceW,sourceH,at,media,background:prev?.background||new Uint16Array(CELLS*4)};
      const jump=cut(state,data,!prev);
      return resize?'viewport changed':gap?'capture discontinuity':jump?'scene cut':'';
    }
    // A discarded frame may veto a scene but cannot replace the last
    // accepted reference or advance its clock.
    function inspect(frame){
      const saved=state;
      state=saved&&{...saved,background:saved.background.slice()};
      try{return observe(frame);}
      finally{state?.background.fill(0);state=saved;}
    }
    return {observe,inspect,reset(){state?.background.fill(0);state=null;}};
  }
  const api=Object.freeze({createTileEye,createSceneGuard});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.GlintTiles=api;
})(globalThis);
