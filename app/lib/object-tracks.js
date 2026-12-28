'use strict';
const {assign}=require('../../src/assignment');
const cx=b=>b.x+b.w/2, cy=b=>b.y+b.h/2;
function tracker(){
  let seq=0, last=-Infinity, tracks=[];
  return (boxes,at)=>{
    if(!Number.isFinite(at)||at<=last)return [];
    tracks=tracks.filter(t=>at-t.at<=320);
    last=at;
    // Preserve the fit through a short merge, but never transfer a selected
    // identity from one indistinguishable object to another.
    const near=(a,b)=>a.label===b.label && Math.abs(cx(a)-cx(b))<.28*(a.w+b.w)
      && Math.abs(cy(a)-cy(b))<.28*(a.h+b.h);
    const fits=(t,b)=>t.label===b.label &&
      Math.abs(Math.log(t.w/b.w))+Math.abs(Math.log(t.h/b.h))<.23 &&
      Math.hypot(cx(b)-cx(t),cy(b)-cy(t))<.15*Math.min(t.w,t.h);
    const projected=tracks.map(t=>{
      const s=(at-t.at)/1000;
      return {...t,x:t.x+t.vx*s,y:t.y+t.vy*s};
    });
    const held=[],crowded=new Set(),unique=new Map();
    boxes=boxes.filter((b,j)=>{
      const rivals=projected.filter(t=>near(t,b));
      if(rivals.length<2 && !boxes.some((c,k)=>k!==j && near(b,c)))return true;
      for(const t of rivals)crowded.add(t.id);
      const exact=rivals.filter(t=>fits(t,b));
      if(exact.length===1 && !boxes.some((c,k)=>j!==k && fits(exact[0],c))){
        unique.set(b,exact[0].id);
        return true;
      }
      held.push({...b,id:++seq,at,vx:0,vy:0,ambiguous:true});
      return false;
    });
    const cost=tracks.map(t=>{
      const dt=(at-t.at)/1000;
      const row=boxes.map(b=>{
        if(t.label!==b.label || (unique.has(b) && unique.get(b)!==t.id))return 99;
        const scale=Math.max(6,Math.hypot(t.w,t.h)*.6);
        const r=Math.abs(Math.log(t.h/b.h))+Math.abs(Math.log(t.w/b.w));
        const error=Math.hypot(cx(t)+dt*t.vx-cx(b),cy(t)+dt*t.vy-cy(b));
        return error/scale+.27*r;
      });
      return row.concat(tracks.map(()=>1));
    });
    const used=new Set(), next=[];
    assign(cost).forEach((j,i)=>{
      const t=tracks[i];
      if(j>=boxes.length || cost[i][j]>=1){
        if(at-t.at<320)next.push(crowded.has(t.id)?{...t,retired:true}:t);
        return;
      }
      const b=boxes[j],dt=1000/Math.max(16,at-t.at);
      used.add(j);
      const ambiguous=cost.some((row,k)=>i!==k && Math.abs(row[j]-cost[i][j])<.1) ||
        boxes.some((_,k)=>k!==j && Math.abs(cost[i][k]-cost[i][j])<.1);
      const dx=cx(b)-cx(t),dy=cy(b)-cy(t),d=Math.hypot(dx,dy),v=Math.hypot(t.vx,t.vy);
      const floor=Math.max(2,.05*Math.min(t.w,t.h));
      // A substantial turn should not project through the old direction.
      const gain=d>floor && v>floor*dt && dx*t.vx+dy*t.vy<-.65*d*v ? .85 : .45;
      const vx=(1-gain)*t.vx+gain*dx*dt,vy=(1-gain)*t.vy+gain*dy*dt;
      const restart=ambiguous || t.retired;
      next.push({...b,at,id:restart?++seq:t.id,vx:restart?0:vx,vy:restart?0:vy,ambiguous});
    });
    boxes.forEach((b,j)=>{
      if(!used.has(j))next.push({...b,at,id:++seq,vx:0,vy:0,ambiguous:false});
    });
    tracks=next.sort((a,b)=>b.at-a.at).slice(0,40);
    return tracks.filter(t=>t.at===at).concat(held);
  };
}
module.exports={tracker};
