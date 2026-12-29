'use strict';
// A single moving subject chosen without a color hint. Compare against
// independent, camera-aligned observations. Require new edges in the current
// frame and check that a compact object keeps its shape and appearance.
// All scratch space is local to this session. No screen or control API.
(function(root) {
const {translation}=typeof module==='object'?require('./motion-eye'):root.SwoopMotion;
const delta=(a,b)=>Math.max(Math.abs((a&255)-(b&255)),Math.abs((a>>8&255)-(b>>8&255)),Math.abs((a>>16)-(b>>16)));
const bin=c=>((c&248)<<7)|((c>>6)&992)|(c>>19);
function createMotionTarget(w,h,approach=null){
  if(approach!==null&&approach!=='x'&&approach!=='y')throw Error('Invalid approach axis');
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<24||h<24||w>320||h>180)
    throw Error('Use a visible motion region from 24 by 24 through 320 by 180');
  const size=w*h;
  let previous=new Uint32Array(size),current=new Uint32Array(size);
  const buffer=Array.from({length:6},()=>({image:new Uint32Array(size)}));
  const mask=new Uint8Array(size),queue=new Int32Array(size),veil=new Uint8Array(size);
  let frameAt=-Infinity,stored=-Infinity,slot=0,ox=0,oy=0;
  const palette=new Uint8Array(32768);
  const outlines=[];
  let prior=null,reference=null,oldRing=null;
  // Learn the main tones of the moving patch only after matching it across
  // two observations. The palette stays fixed, so a pointer or a bystander
  // cannot gradually replace the subject. Changes in lighting are allowed
  // along the neutral axis more than changes of hue.
  function learn(tones){
    for(const c of tones){
      const r=(c&255)>>3,g=(c>>11)&31,b=c>>19;
      for(let x=Math.max(0,r-7);x<=Math.min(31,r+7);x++)
        for(let y=Math.max(0,g-7);y<=Math.min(31,g+7);y++)
          for(let z=Math.max(0,b-7);z<=Math.min(31,b+7);z++){
            if(Math.max(x-r,y-g,z-b)-Math.min(x-r,y-g,z-b)>4)continue;
            palette[(x<<10)|(y<<5)|z]=1;
          }
    }
  }
  function reset(){
    previous.fill(0);current.fill(0);mask.fill(0);queue.fill(0);veil.fill(0);
    for(const f of buffer){f.image.fill(0);f.at=undefined;}
    slot=ox=oy=0;
    stored=frameAt=-Infinity;
    palette.fill(0);outlines.length=0;prior=reference=oldRing=null;
  }
  // With two sightings of the same background, an old silhouette by
  // itself is normally excluded. The immediately preceding view supplies
  // evidence that the measured object is still moving.
  function foreground(a,b,shift,ring,player){
    const ax=ox-a.x,ay=oy-a.y,bx=ox-b.x,by=oy-b.y;
    const minX=Math.max(0,ax,bx,shift.x),maxX=w+Math.min(0,ax,bx,shift.x);
    const minY=Math.max(0,ay,by,shift.y),maxY=h+Math.min(0,ay,by,shift.y);
    const A=a.image,B=b.image,da=ax+ay*w,db=bx+by*w,dp=shift.x+shift.y*w;
    if((maxX-minX)*(maxY-minY)<size*.56)return [];
    let count=0;
    const center=player&&current[Math.round(player.x)+Math.round(player.y)*w];
    const detached=center&&!palette[bin(center)];
    mask.fill(0);
    if(ring){
      veil.fill(0);
      const {cx,cy,r}=ring;
      for(let y=Math.max(0,Math.floor(cy-r-2));y<=Math.min(h-1,cy+r+2);y++)
        for(let x=Math.max(0,Math.floor(cx-r-2));x<=Math.min(w-1,cx+r+2);x++){
          const i=y*w+x;
          if(current[i]&&Math.abs(Math.hypot(x-cx,y-cy)-r)<1.72&&delta(current[i],ring.ink)<111)veil[i]=1;
        }
    }
    for(let y=minY;y<maxY;y++){
      for(let x=minX,i=y*w+x;i<y*w+maxX;i++,x++){
        const c=current[i],v=A[i-da];
        if(!c)continue;
        if(reference){
          if(!palette[bin(c)])continue;
        }else{
          if(!v||c===v||delta(c,v)<48)continue;
          const t=B[i-db];
          if(!t||delta(c,t)<48||delta(t,v)>34)continue;
        }
        if(player&&Math.abs(x-player.x)<player.w*.5+2&&Math.abs(y-player.y)<player.h*.5+2){
          // After learning the shared target appearance, preserve its real
          // pixels right up to a contrasting paddle. Never fill through it.
          if(!reference||!approach||!detached)continue;
        }
        if(ring&&veil[i])continue;
        const q=previous[i-dp];
        let fresh=q&&delta(c,q)>=32&&(!reference||!palette[bin(q)]);
        if(fresh&&oldRing&&Math.abs(Math.hypot(x-shift.x-oldRing.cx,y-shift.y-oldRing.cy)-oldRing.r)<1.9)fresh=false;
        mask[i]=fresh?2:1;
        if(++count>size*.15)return [];
      }
    }
    const items=[];
    if(count<14)return items;
    for(let i=0;i<size;i++){
      if(!mask[i])continue;
      let l=w,r=0,t=h,b=0,sx=0,sy=0,red=0,green=0,blue=0,energy=0;
      let n=1,change=mask[i]-1,partial=false;
      mask[i]=0;queue[0]=i;
      for(let k=0;k<n;k++){
        const index=queue[k],x=index%w,y=(index/w)|0,c=current[index];
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
        sx+=x;sy+=y;
        const u=c&255,v=(c>>8)&255,z=c>>16;
        red+=u;green+=v;blue+=z;energy+=u*u+v*v+z*z;
        for(let i=Math.max(0,y-1);i<=Math.min(h-1,y+1);i++)
          for(let j=Math.max(0,x-1);j<=Math.min(w-1,x+1);j++){
            let p=w*i+j;
            // Only cross a short, straight line of observed cursor ink.
            // Count visible subject pixels on both sides, never the gap.
            if(ring&&veil[p]){
              partial=true;
              const dx=j-x,dy=i-y;
              for(let d=2;d<=4;d++){
                const u=x+d*dx,v=y+d*dy;
                if(u<0||u>=w||v<0||v>=h)break;
                p=v*w+u;
                if(!veil[p])break;
              }
            }
            if(mask[p]){change+=mask[p]-1;mask[p]=0;queue[n++]=p;}
          }
      }
      const width=r-l+1,height=b-t+1;
      if(n<14||(!reference&&change<3)||width<4||height<4)continue;
      if(l<=minX||r>=maxX-1||t<=minY||b>=maxY-1||n>size*.10||
        Math.max(width/height,height/width)>3.3||n<.32*width*height)continue;
      if(items.length>=12)return [];
      red/=n;green/=n;blue/=n;
      const variation=Math.sqrt(Math.max(0,(energy/n-red*red-green*green-blue*blue)/3));
      const tones=[];
      if(!reference){
        const colors=[];
        for(let k=0;k<n;k++){
          const c=current[queue[k]];
          let j=0;
          while(j<colors.length&&delta(colors[j].c,c)>21)j++;
          if(j<colors.length)colors[j].n++;
          else if(j<24)colors.push({c,n:1});
        }
        colors.sort((a,b)=>b.n-a.n);
        for(const a of colors.slice(0,5))if(a.n>=.09*n)tones.push(a.c);
      }
      items.push({x:sx/n,y:sy/n,w:width,h:height,n,red,green,blue,variation,tones,change,partial});
    }
    return items;
  }
  function similar(a,b){
    const ratio=a.partial&&a.n<b.n||b.partial&&b.n<a.n?1.98:1.72;
    return Math.max(a.n/b.n,b.n/a.n)<ratio&&Math.abs(a.w-b.w)<=2+a.w*.35&&Math.abs(a.h-b.h)<=2+a.h*.35&&
      Math.max(Math.abs(a.red-b.red),Math.abs(a.green-b.green),Math.abs(a.blue-b.blue))<=38&&
      Math.abs(a.variation-b.variation)<32;
  }
  // Two overlapping copies can look like one component. Keep a small
  // baseline of complete silhouettes, never learning from a masked view.
  // A sudden expansion of both area and extent revokes the track. Only
  // the original geometry can restore it, after new motion evidence.
  function merged(box){
    if(outlines.length<3)return false;
    let votes=0;
    for(const a of outlines){
      const bigger=box.w>a.w+Math.max(1,.08*a.w)||box.h>a.h+Math.max(1,.08*a.h);
      if(box.n>1.31*a.n||bigger&&box.n>1.125*a.n)votes++;
    }
    return votes>outlines.length/2;
  }
  // Learn the shared surface of a set of incoming objects. A large
  // singleton, a group that moves away and two competing groups must
  // never select this target. The appearance remains fixed until reset.
  function incoming(boxes,player,shift,gap) {
    if(!player)return null;
    const axis=approach;
    const candidates=boxes.filter(b=>!b.partial&&b.n>=22&&b.n<=size*.045&&
      b.n>=.46*b.w*b.h&&Math.max(b.w/b.h,b.h/b.w)<=2.65);
    const before=prior;
    prior={candidates,player};
    if(!reference){
      if(!before||gap<2||gap>70)return null;
      const moving=candidates.filter(b=>{
        if(!b.tones.length||b.change<3)return false;
        const matching=before.candidates.filter(a=>{
          if(!similar(a,b)||Math.hypot(a.x-b.x,a.y-b.y)>4+gap*1.65)return false;
          const old=before.player[axis]-a[axis],now=player[axis]-b[axis];
          const travel=b[axis]-a[axis]-shift[axis];
          return old*now>0&&Math.abs(old)-Math.abs(now)>=.7&&travel*old>0;
        });
        return matching.length===1;
      });
      const alike=(a,b)=>similar(a,b)&&Math.max(a.n/b.n,b.n/a.n)<1.38;
      const set=moving.filter(a=>moving.some(b=>a!==b&&alike(a,b)));
      if(set.length<2||set.some(a=>set.some(b=>!alike(a,b))))return null;
      const sorted=set.slice().sort((a,b)=>b.n-a.n);
      reference={...sorted[Math.floor((sorted.length-1)/2)],population:set.length};
      for(const b of set)learn(b.tones);
      return null;
    }
    const group=candidates.filter(b=>similar(b,reference));
    if(group.length<reference.population||group.length>12||group.some(b=>b.change<2))return null;
    // Do not infer motion from a seam between two merged components.
    if(group.some(b=>b.n>reference.n*1.32||b.n<reference.n*.72))return null;
    // If a known target disappears next to the player, steering at
    // the next one could be premature. Wait for a complete group.
    reference.population=group.length;
    return group.map(({x,y,n,w,h})=>({x,y,n,w,h}));
  }
  function observe(frame,ring,player){
    const {at,data}=frame,gap=at-frameAt;
    if(!Number.isFinite(at)||gap<=0||frame.width!==w||frame.height!==h||data?.length!==4*size){
      reset();return null;
    }
    if(gap>120)reset();
    for(let i=0,j=0;i<size;i++,j+=4)
      current[i]=data[j+3]<250?0:((data[j]&248)+4)|(((data[j+1]&248)+4)<<8)|(((data[j+2]&248)+4)<<16);
    const shift=frameAt===-Infinity?{x:0,y:0}:translation(current,previous,w,h,5);
    ox+=shift.x;oy+=shift.y;
    let a,b;
    for(const f of buffer){
      const age=at-f.at;
      if(age>=(approach?(reference?42:78):55)&&age<=180&&(!a||f.at>a.at))a=f;
      if(age>=90&&age<=200&&(!b||f.at<b.at))b=f;
    }
    if(ring)ring={...ring,ink:current[ring.ref/4]};
    const boxes=a&&b&&a!==b?foreground(a,b,shift,ring,player):[];
    oldRing=ring;
    if(at-stored>=28){
      const f=buffer[slot];
      f.image.set(current);f.x=ox;f.y=oy;f.at=stored=at;
      slot=(slot+1)%buffer.length;
    }
    frameAt=at;
    const swap=previous;previous=current;current=swap;
    if(approach)return incoming(boxes,player,shift,gap);
    // Never switch to a different object merely because it became larger.
    // Once confirmed, keep a fixed appearance descriptor until reset.
    boxes.sort((a,b)=>b.n-a.n);
    const candidates=reference?boxes.filter(b=>similar(b,reference)):boxes;
    const best=candidates[0];
    if(!best||best.change<3||merged(best)||candidates[1]&&(reference||candidates[1].n>=.28*best.n)){
      prior=null;return null;
    }
    const old=prior;
    prior=best;
    if(!old||!similar(best,old)){return null;}
    const jump=Math.hypot(best.x-old.x,best.y-old.y);
    const travel=Math.hypot(best.x-old.x-shift.x,best.y-old.y-shift.y);
    if(travel<.65||jump>Math.min(.3*Math.max(w,h),4+1.8*gap)){
      return null;
    }
    if(!reference){
      if(!best.tones.length||!old.tones.length)return null;
      reference={...best};
      learn(best.tones);learn(old.tones);
    }else if(!best.partial&&outlines.length<7){
      outlines.push({n:best.n,w:best.w,h:best.h});
    }
    const {x,y,n}=best;
    // A verified, previously learned surface has a matching measurement
    // from the immediately preceding sample. Keep it as geometric evidence
    // only. Both samples have already passed uniqueness and visibility tests.
    const pair=player&&outlines.length>=3&&!best.partial&&!old.partial&&gap<=45?
      {x:old.x,y:old.y,w:old.w,h:old.h,n:old.n}:null;
    return {x,y,w:best.w,h:best.h,n,partial:best.partial,pair};
  }
  return {observe,reset};
}
const api=Object.freeze({createMotionTarget});
if(typeof module==='object')module.exports=api;
else root.SwoopMotionTarget=api;
})(globalThis);
