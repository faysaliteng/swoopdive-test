'use strict';
// Generate scenes first, then evaluate the same future deadlines for every
// strategy. Ground truth never enters the detector, coach, or decision code.
const {distribution}=require('../src/latency');
const {createTileEye}=require('../src/tile-eye');
const {createMotionEye}=require('../src/motion-eye');
const {createMotionCoach}=require('../src/motion-coach');
const {createDecision,eventFor}=require('../src/visual-decision');
const width=320,height=180,ms=1000/60;
const reflect=(x,m)=>m-Math.abs(((x%(2*m)+2*m)%(2*m))-m);
function generate(mode,seed,n){
  let x=32,y=25,dir=0,speed=300;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const track=[];
  for(let i=0;i<n;i++){
    const t=i/60;
    if(mode==='random' ||mode==='gaps'){
      if(!i||random()<.042){
        dir=2*Math.PI*random();speed=100+random()*480;
      }
      x+=Math.cos(dir)*speed/60;y+=Math.sin(dir)*speed/60;
    }else{
      x=22+225*t;y=15+108*t;
      if(mode==='curve'){x+=27*Math.sin(t*6.3+Math.sin(3*t));y+=17*Math.sin(t*9.6)+16*Math.sin(t*2.7);}
    }
    track.push({x:10+reflect(x,300),y:10+reflect(y,160),hidden:mode==='gaps'&&i%90>83});
  }
  return track;
}
function paint(buf,p){
  const rgba=new Uint32Array(buf.buffer);
  rgba.fill(0xff291a07);
  if(p.hidden)return;
  for(let y=Math.floor(p.y-10);y<p.y+10;y++)for(let x=Math.floor(p.x-10);x<p.x+10;x++)
    if((x+.5-p.x)**2+(y+.5-p.y)**2<100)rgba[y*width+x]=0xfffadb46;
}
function test(mode,delayMs,seeds,count=360){
  const steps=Math.ceil(delayMs/ms),lead=Math.round(steps*ms);
  const make=()=>({hits:0,issued:0,distances:[]});
  const still=make(),linear=make(),original=make(),fused=make();
  const frame={width,height,data:new Uint8ClampedArray(width*height*4)};
  const costs=[],normal=[],train=[],detect=[],decide=[];
  let total=0,visible=0,events=0,hidden=0,onHidden=0,tileSum=0;
  for(const seed of seeds){
    const path=generate(mode,seed,count+steps);
    const eye=createTileEye(),policy=createDecision({reflectEdges:true});
    const old=createMotionEye({maxTracks:16}),coach=createMotionCoach({reflect:true});
    let prev=null,reported=null;
    for(let i=0;i<count;i++){
      const p=path[i],future=path[i+steps];
      const at=frame.at=i*ms;
      paint(frame.data,p);
      const t0=performance.now();
      // First frame has just one colored disk. A visible click seeds the model.
      let t;
      if(i===0){
        const q=frame.data.findIndex((v,k)=>k%4===1&&v>180);
        const j=q>>2;
        t=eye.lock(frame,j%width,Math.floor(j/width)+6);
      }else t=eye.update(frame);
      const t1=performance.now();
      const plan=policy.update(t,frame,lead);
      const t2=performance.now();
      const packet=coach.update(old.update(frame),{delayMs,frameLocked:true});
      const t3=performance.now();
      if(!i)train.push(t2-t0);
      else {costs.push(t2-t0);detect.push(t1-t0);decide.push(t2-t1);normal.push(t3-t2);}
      tileSum+=t.activeTiles;
      if(eventFor(plan,reported,at)){events++;reported=plan;}
      if(p.hidden){hidden++;if(plan.action==='aim')onHidden++;}
      // Every deadline counts, including initial, occluded and withheld frames.
      total++;
      function record(obj,x,y){
        const d=Math.hypot(x-future.x,y-future.y);
        obj.issued++;if(d<=12)obj.hits++;obj.distances.push(d);
      }
      if(t.state==='tracking'){
        visible++;record(still,t.x,t.y);
        if(prev)record(linear,10+reflect(t.x-10+(t.x-prev.x)*steps,300),10+reflect(t.y-10+(t.y-prev.y)*steps,160));
        prev=t;
      }else prev=null;
      if(plan.action==='aim')record(fused,plan.px,plan.py);
      if(packet.tracks.length===1&&packet.tracks[0].usable)record(original,packet.tracks[0].px,packet.tracks[0].py);
    }
  }
  for(const s of [still,linear,original,fused]){
    s.errorsPx=distribution(s.distances);delete s.distances;
    s.allHitPct=+(100*s.hits/total).toFixed(2);
    s.held=total-s.issued;
  }
  return {mode,delayMs,actualLeadMs:lead,total,visible,hidden,onHidden,eventsBeforeQuota:events,activeTiles:+(tileSum/total).toFixed(3),
    timeMs:{training:distribution(train),detect:distribution(detect),decide:distribution(decide),
      combined:distribution(costs),general:distribution(normal)},
    still,linear,original,fused};
}
if(require.main===module){
  const results=[];
  const heldOut=process.argv.includes('--holdout');
  test('curve',70,[35],100);
  for(const mode of ['straight','curve','random','gaps'])for(const delay of [30,70,150]){
    results.push(test(mode,delay,mode==='random'||mode==='gaps'?(heldOut?[90701,80207,60013,73999,49437]:[373,9827,641]):[42]));
  }
  console.log(JSON.stringify({heldOut,host:{platform:process.platform,arch:process.arch,cpu:require('node:os').cpus()[0]?.model,node:process.version},scope:'Local CPU. Generated 320x180 frames, 60 Hz simulated, fixed time steps. One colored disk. Six seconds per sequence. First click from visible pixels. Velocity benchmark reflects at boundaries. General tracker selects its only eligible track. ±12 px including all holds and synthetic occlusions. Timing excludes rendering, first lock, OS, network and optional neural detector. Optional focus events counted before sharing quota and transport.',results},null,2));
}
module.exports={generate,paint,test};
