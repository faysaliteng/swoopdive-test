'use strict';
// Pixel-only, offline. The same tile observation is passed to the frozen and
// current policy. Neither receives a seed, scene kind, true center or future sample.
// Freeze with: git show :src/visual-decision.js > ../Forecast/frozen.cjs
// Run: node practice/forecast-study.cjs --tune ../Forecast/frozen.cjs
// --holdout reproduces the first evaluation. --reserve uses a second disjoint
// seed set and six delays for the short-horizon follow-up. Neither is for tuning.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {createTileEye}=require('../src/tile-eye');
const modes=['linear','curves','reversals','braking','camera','drops','occlusion','crossing','latency'];
const seeds={
  tune:[227,1201,6367,4783],
  holdout:[40817,90499,70667,85313,31799,69431,95003,51043],
  reserve:[96741783,85442394,59295209,27959174,77152358,77510912,13310725,98123530,86215638,71253216,18598204,26396378]
};
const defaultLeads=[35,70,130];
const leadsFor=split=>split==='reserve'?[35,50,70,100,130,150]:defaultLeads;
const frozen='7fa9af413db9b81e4aef295edde2899f2d9756039bed057cce35482278259043';
const width=320,height=180,r=8,duration=3600;
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const random=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const round=x=>Math.round(x*1e5)/1e5;
function dist(values){
  const a=values.slice().sort((x,y)=>x-y);
  const q=p=>a.length?round(a[Math.ceil(p*a.length)-1]):null;
  return {n:a.length,p50:q(.5),p95:q(.95),p99:q(.99)};
}
function fold(v,side) {
  const d=side-2*r;
  return r+d-Math.abs(((v-r)%(2*d)+2*d)%(2*d)-d);
}

function scene(mode,seed){
  const rng=random(seed),phi=rng()*6.28,omega=4+rng()*5;
  let x=53,y=70,vx=175+rng()*225,vy=45+rng()*100,turn=155+260*rng(),segment=0;
  const poses=[];
  for(let j=0;j<=duration+240;j++){
    const t=j/1000;
    if(j>=turn && mode==='reversals'){
      vx=-Math.sign(vx)*(130+rng()*330);vy=(rng()-.5)*410;
      turn+=135+340*rng();
    }
    if(j>=turn && mode==='braking'){
      const speed=(.5-rng())*200+270;
      const [u,v]=[[0,0],[1,0],[0,-1],[0,0],[-1,0],[0,1]][segment++%6];
      vx=u*speed;vy=v*speed;
      turn+=195+295*rng();
    }
    const pan=mode==='camera'?38*Math.sin(t*5+phi)+11*Math.cos(t*9):0;
    x+=vx/1000;y+=vy/1000;
    let a=x+pan,b=y;
    if(mode==='curves'||mode==='latency'){
      a=159+82*Math.sin(t*omega*.73+phi)+23*Math.sin(t*omega*1.35);
      b=88+59*Math.cos(t*omega+phi)+10*Math.sin(t*omega*.51);
    }
    if(mode==='camera')b+=21*Math.sin(t*5.7);
    if(mode==='drops'||mode==='occlusion'){
      a+=24*Math.cos(t*5.6+phi);b+=33*Math.sin(t*6.2+phi);
    }
    const hidden=mode==='occlusion' && j%690>=410 && j%690<523;
    const crossing=mode==='crossing';
    if(crossing){a=45+230*j/duration;b=84+7*Math.sin(t*4+phi);}
    poses.push({x:fold(a,width),y:fold(b,height),pan:Math.round(pan),hidden,
                twin:crossing,unresolved:crossing&&j>=duration/2-100});
  }
  return poses;
}

function render(data,p,i){
  const rgba=new Uint32Array(data.buffer);
  rgba.fill(0xff291c0e);
  for(let y=0;y<height;y++){
    if(y%22===0)rgba.fill(0xff392919,y*width,(y+1)*width);
    for(let x=(p.pan%32+32)%32;x<width;x+=32)rgba[y*width+x]=0xff392919;
  }
  function disk(x,y,size,color){
    for(let v=Math.max(0,Math.floor(y-size));v<Math.min(height,y+size);v++){
      const gap=size*size-(v+.5-y)**2;
      if(gap<=0)continue;
      const span=Math.sqrt(gap);
      const left=Math.max(0,Math.ceil(x-span-.5)),right=Math.min(width,Math.floor(x+span-.5)+1);
      rgba.fill(color,v*width+left,v*width+right);
    }
  }
  disk(150+110*Math.cos(i/17),93+41*Math.sin(i/11),7,0xff427fd5);
  disk(156+130*Math.sin(i/23),87+58*Math.cos(i/15),10,0xffd57f69);
  if(!p.hidden)disk(p.x,p.y,r,0xfffadb46);
  if(p.twin)disk(width-p.x,p.y,r,0xfffadb46);
}

function observe(mode,seed,rate,leads=defaultLeads){
  const rng=random(seed^0x3a7762),path=scene(mode,seed),eye=createTileEye();
  const frame={width,height,data:new Uint8ClampedArray(width*height*4)};
  const samples=[],step=1000/rate;
  const jitter=mode==='latency'?.34:.045;
  const dropped=mode==='drops';
  let missing=0;
  for(let i=0;i<Math.round(rate*duration/1000);i++){
    const tick=Math.round(i*step);
    if(dropped && i>5 && (i%37>=33||rng()<.052)){missing++;continue;}
    const at=i===0?0:Math.round(tick+(rng()*2-1)*jitter*step);
    frame.at=at;
    // The latency scene presents discrete display frames with irregular arrival times.
    const source=mode==='latency'?tick:at,p=path[source];
    render(frame.data,p,i);
    let seen;
    if(i===0){
      const offset=frame.data.findIndex((v,k)=>k%4===1&&v===219&&frame.data[k+1]===250);
      assert.ok(offset>=0);
      const pixel=Math.floor(offset/4);
      seen=eye.lock(frame,pixel%width,Math.floor(pixel/width));
      assert.equal(seen.state,'tracking');
    }else seen=eye.update(frame);
    const age=mode==='latency'?Math.floor(70*rng()):0;
    const deadlines=leads.map(base=>{
      const delay=base+age;
      const future=mode==='latency'?Math.round(Math.floor((at+delay)/step)*step):at+delay;
      const q=path[future];
      return {delay,x:q.x,y:q.y,eligible:!p.hidden&&!p.unresolved&&!q.hidden&&!q.unresolved};
    });
    samples.push({seen,at,deadlines,hidden:p.hidden,unresolved:p.unresolved});
  }
  eye.reset();
  return {samples,missing,mode,seed,rate,reflectEdges:!['curves','latency','crossing'].includes(mode)};
}
function samples(split){
  const out=[];
  for(const mode of modes)for(const [i,seed] of seeds[split].entries()){
    out.push(observe(mode,seed,[60,30,90,60][i%4],leadsFor(split)));
  }
  return out;
}

function record(){
  return {frames:0,eligible:0,issued:0,hits:0,wideHits:0,hidden:0,unresolved:0,
          hiddenAims:0,ambiguousAims:0,errors:[],cost:[]};
}
function add(r,s,g,a,cost){
  const aim=a.action==='aim';
  r.frames++;r.cost.push(cost);
  if(s.hidden){r.hidden++;if(aim)r.hiddenAims++;}
  if(s.unresolved){r.unresolved++;if(aim)r.ambiguousAims++;}
  if(!g.eligible)return;
  r.eligible++;
  if(!aim)return;
  r.issued++;
  const d=Math.hypot(a.px-g.x,a.py-g.y);
  assert.ok(Number.isFinite(d));
  r.errors.push(d);
  if(d<=7)r.hits++;
  if(d<=12)r.wideHits++;
}
function summarize({errors,cost,...counts}){
  return {...counts,held:counts.eligible-counts.issued,coveragePct:round(100*counts.hits/counts.eligible),
          errorPx:dist(errors),decisionUs:dist(cost)};
}
function compare(items,modules,leads=defaultLeads){
  const groups=['all',...modes,...leads.map(t=>'lead'+t),'fps30','fps60','fps90'];
  const results=Object.fromEntries(groups.map(k=>[k,modules.map(record)]));
  const common=modules.map(()=>[]);
  const paired={bothHit:0,frozenOnly:0,currentOnly:0,neither:0};
  let row=0,images=0,missing=0;
  for(const {mode,samples,reflectEdges,rate,missing:skips} of items){
    images+=samples.length;missing+=skips;
    const policies=leads.map(()=>modules.map(m=>m.createDecision({reflectEdges})));
    for(const s of samples)for(let lead=0;lead<leads.length;lead++){
      const frame={width,height,at:s.at};
      const g=s.deadlines[lead];
      const joint=[];
      for(let j=0;j<modules.length;j++){
        const i=(j+row)%modules.length;
        const before=performance.now();
        const plan=policies[lead][i].update(s.seen,frame,g.delay);
        const cost=1000*(performance.now()-before);
        joint[i]=plan;
        for(const name of ['all',mode,'lead'+leads[lead],'fps'+rate])add(results[name][i],s,g,plan,cost);
      }
      if(g.eligible && joint.every(a=>a.action==='aim'))
        joint.forEach((a,i)=>common[i].push(Math.hypot(a.px-g.x,a.py-g.y)));
      if(g.eligible && joint.length===2){
        const [old,now]=joint.map(a=>a.action==='aim'&&Math.hypot(a.px-g.x,a.py-g.y)<=7);
        paired[old?(now?'bothHit':'frozenOnly'):(now?'currentOnly':'neither')]++;
      }
      row++;
    }
  }
  for(const name of groups)results[name]=results[name].map(summarize);
  return {images,missing,paired,commonErrorPx:common.map(dist),results};
}
function study(split,file){
  assert.ok(['tune','holdout','reserve'].includes(split));
  const leads=leadsFor(split);
  const original=path.resolve(file),current=require.resolve('../src/visual-decision');
  assert.equal(digest(original),frozen,'Use the frozen baseline, not an arbitrary module');
  const modules=[require(original),require(current)];
  const items=samples(split);
  return {
    split,seeds:seeds[split],leads,columns:['frozen','current'],
    scope:'Generated 320x180 RGBA, simulated frame times at 30, 60 and 90 Hz. Real local tile detector and decisions, no input, game, model or screen. Each observed frame contributes one paired deadline per requested delay. Latency scene adds variable frame age. Decision times exclude rendering and detection. Nearest-rank percentiles. Hits within 7px, wide hits within 12px. Eligible requires a unique visible target at both endpoints. Holds count against coverage. All hidden or ambiguous aims are reported separately.',
    timestamp:new Date().toISOString(),node:process.version,platform:process.platform,
    sha256:{frozen,current:digest(current),tracker:digest(require.resolve('../src/tile-eye')),study:digest(__filename)},
    ...compare(items,modules,leads)
  };
}
module.exports={observe,samples,compare,study};
if(require.main===module){
  const [option,file]=process.argv.slice(2);
  assert.ok(['--tune','--holdout','--reserve'].includes(option)&&file,'Expected --tune, --holdout or --reserve and the frozen .cjs path');
  console.log(JSON.stringify(study(option.slice(2),file),null,2));
}
