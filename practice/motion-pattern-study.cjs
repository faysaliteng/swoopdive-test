'use strict';
// A generated raster experiment. No screen, system input, network, camera,
// provider or audio. A local timer measures decisions. Physics is simulated.
const fs=require('node:fs'),path=require('node:path');
const {performance}=require('node:perf_hooks');
const {createHash}=require('node:crypto');
const {createReflex}=require('../src/game-reflex');
const {createGameVision}=require('../src/game-vision');
const width=320,height=180;
const scenarios=['stripes','turns','scroll','occlusion','duplicates','pointer'];
const seeds={development:[1523,6151],validation:[23839,43759,57203,76231,89123,91373]};
const delays=[4,30,68];
const digest=b=>createHash('sha256').update(b).digest('hex');
const round=v=>Math.round(v*1000)/1000;
function plan(split){
  if(!Object.prototype.hasOwnProperty.call(seeds,split))throw Error('Choose development or validation');
  const cases=seeds[split].flatMap(seed=>scenarios.flatMap(scene=>delays.map(lead=>({seed,scene,lead}))));
  const sources={};
  for(const name of [__filename,...['game-reflex','game-vision','game-incoming','tile-eye','motion-target','motion-eye',
    'motion-coach','motion-focus','visual-decision','assignment'].map(key=>'../src/'+key)]){
    const file=require.resolve(name);
    sources[path.basename(file)]=digest(fs.readFileSync(file));
  }
  return {split,cases,sources,protocol:digest(JSON.stringify(cases)),
    task:'Follow one moving textured subject without a color hint. Withhold on absent or duplicate targets.',
    measures:'Generated 120 Hz physics and nominal 60 Hz observations. A hit is an issued proposal within 8 px at the requested horizon, scored only when the target is unambiguous in both views. All capture-time hidden and duplicate proposals are counted. No device input or model.',
    timingDescription:'Timing is local inference only. Skipped observations, cursor feedback and latency are simulated. The reference reports the first automatic aim from the existing 100-tile game tracker.'};
}
function stimulus({scene,seed}){
  let s=seed>>>0;
  const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/2**32;};
  let x=40+rand()*110,y=44+rand()*90,dx=235+rand()*239,dy=111+rand()*164;
  let bx=262,by=128,tx=0,ty=0;
  const bg=new Uint32Array(512*256),ink=(r,g,b)=>(0xff000000|r|(g<<8)|(b<<16))>>>0;
  for(let i=0;i<bg.length;i++){
    const n=scene==='scroll'?Math.floor(82*rand()):0;
    bg[i]=ink(7+n,18+n,31+n);
  }
  const data=new Uint8ClampedArray(width*height*4);
  const buffer=new Uint32Array(data.buffer);
  const history=[];
  for(let i=0;i<539;i++){
    if(i>0){
      if(scene!=='stripes'&&i%29===7&&rand()<.72)dx*=-1;
      if(scene!=='stripes'&&i%53===14&&rand()<.64)dy*=-1;
      x+=dx/120;y+=dy/120;
      if(x<17||x>302){dx*=-1;x=Math.max(17,Math.min(302,x));}
      if(y<16||y>163){dy*=-1;y=Math.max(16,Math.min(163,y));}
      bx=155+121*Math.cos(i/32);by=95+53*Math.sin(i/23);
      if(scene==='scroll'&&i%2===0){tx+=i<300?2:-1;ty+=i%6===0?1:0;}
    }
    const occluded=scene==='occlusion'&&i%97>=62&&i%97<79;
    const duplicate=scene==='duplicates'&&i%132>=33&&i%132<94;
    history.push({x,y,bx,by,tx,ty,occluded,duplicate});
  }
  const disk=(cx,cy,i)=>{
    const shade=203+Math.round(30*Math.sin(i*.022)),lum=ink(shade,shade,shade);
    for(let y=-9;y<=9;y++)for(let x=-9;x<=9;x++){
      if(x*x+y*y>81)continue;
      const stripe=(x+10)%5<2;
      buffer[(Math.round(cy)+y)*width+Math.round(cx)+x]=stripe?ink(149,154,165):lum;
    }
  };
  function render(i,cursor){
    const a=history[i];
    for(let y=0;y<height;y++){
      const row=((y-a.ty)&255)*512;
      for(let x=0;x<width;x++)buffer[y*width+x]=bg[row+((x-a.tx)&511)];
    }
    if(!a.occluded)disk(a.x,a.y,i);
    if(a.duplicate)disk(a.bx,a.by,i);
    if(scene==='pointer'&&cursor){
      const x0=Math.round(cursor.x)-.5,y0=Math.round(cursor.y)-.5;
      for(let y=Math.max(0,Math.floor(y0-9));y<=Math.min(height-1,y0+9);y++)
        for(let x=Math.max(0,Math.floor(x0-9));x<=Math.min(width-1,x0+9);x++){
          const r=(x-x0)**2+(y-y0)**2;
          if(r>=49&&r<81)buffer[y*width+x]=ink(28,190,242);
        }
    }
    return {width,height,data,at:i*1000/120};
  }
  return {history,render};
}
function measure(spec,method='motion'){
  const {history,render}=stimulus(spec);
  const local=method==='motion'?createReflex('@motion/follow/motion',[],width,height):null;
  const original=local?null:createGameVision();
  let hit=0,issued=0,eligible=0,frames=0,hidden=0,duplicates=0,hiddenActions=0,duplicateActions=0,firstMs=null;
  const costs=[],errors=[],queue=[];
  let cursor=null;
  for(let i=0;i<506;i+=i%47===18?4:2){
    while(queue.length&&queue[0].due<=i)cursor=queue.shift();
    const frame=render(i,cursor);
    const start=performance.now();
    const choice=local?local.observe(frame,true,spec.lead):original.update(frame,{delayMs:spec.lead}).targets.find(t=>t.state==='aim');
    costs.push(performance.now()-start);
    const move=local?choice.kind==='move'?choice:null:choice?{x:choice.px,y:choice.py}:null;
    frames++;
    const now=history[i],future=i+spec.lead*.12;
    const low=history[Math.floor(future)],high=history[Math.ceil(future)],part=future%1;
    if(move)queue.push({...move,due:future});
    if(now.occluded){hidden++;if(move)hiddenActions++;continue;}
    if(now.duplicate){duplicates++;if(move)duplicateActions++;continue;}
    if(low.occluded||high.occluded||low.duplicate||high.duplicate)continue;
    eligible++;
    if(!move)continue;
    issued++;
    if(firstMs===null)firstMs=round(frame.at);
    const dx=move.x-(low.x+part*(high.x-low.x)),dy=move.y-(low.y+part*(high.y-low.y));
    const error=Math.hypot(dx,dy);
    errors.push(error);
    if(error<=8)hit++;
  }
  function metric(values){
    const a=values.sort((a,b)=>a-b);
    const q=v=>a.length?round(a[Math.ceil(v*a.length)-1]):null;
    return {n:a.length,p50:q(.50),p95:q(.95),p99:q(.99)};
  }
  local?.reset();original?.reset();
  return {...spec,method,frames,eligible,issued,hit,hidden,duplicates,hiddenActions,duplicateActions,firstMs,computeMs:metric(costs),errorPx:metric(errors)};
}
function report(split,method){
  if(!['motion','automatic'].includes(method))throw Error('Expected motion or automatic');
  const protocol=plan(split);
  const rows=protocol.cases.map(item=>measure(item,method));
  const stats={};
  for(const scene of scenarios){
    const a=rows.filter(r=>r.scene===scene);
    const total=k=>a.reduce((n,r)=>n+r[k],0);
    stats[scene]=Object.fromEntries(['frames','eligible','issued','hit','hidden','duplicates','hiddenActions','duplicateActions'].map(k=>[k,total(k)]));
  }
  return {...protocol,method,stats,rows};
}
module.exports={plan,measure,report};
if(require.main===module){
  const [split='development',mode='motion']=process.argv.slice(2);
  console.log(JSON.stringify(mode==='--plan'?plan(split):report(split,mode)));
}
