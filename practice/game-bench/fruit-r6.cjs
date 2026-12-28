'use strict';
// Train and test on the pinned local renderer. One graphics context and one
// seed per process. No desktop inputs or access to internal game state.
const fs=require('node:fs'),path=require('node:path');
const {load,width,height}=require('./stage.cjs');
const {createFruit}=require('../../src/game-fruit');
// Reproduce with NODE_PATH pointing to canvas and node-gles-webgl2.
// node practice/game-bench/fruit-r6.cjs BENCH OUT sample 19
// Repeat for sample 20, then run fit, one tune process per seed (21..26),
// freeze, and evaluate with disjoint seeds. Never tune on evaluation outcomes.
// A fresh output directory uses the installed frozen weights directly:
// node practice/game-bench/fruit-r6.cjs BENCH OUT evaluate 211
const pauses={21:1050,22:850,23:1250,24:1500,25:550,26:700};
const calibration=process.argv[4]==='tune';
const root=process.argv[2],dir=process.argv[3],mode=process.argv[4],seed=Number(process.argv[5]);
const file=key=>path.join(dir,key);
const write=(key,data)=>fs.writeFileSync(file(key),JSON.stringify(data)+'\n');
const read=key=>JSON.parse(fs.readFileSync(file(key),'utf8'));
// Human annotations on the frame sampled every 500 ms, starting at 500 ms.
// [image number, center x,y, interior radius, demonstrated drag endpoints].
// Only labels and fitted coefficients go into learning, never a play trace.
const labels={
  19:[[1,198,131,8,197,144,199,117],[4,86,105,13,88,125,85,84],
      [7,211,96,8,210,109,213,84],[9,240,121,12,241,140,240,101],
      [12,133,74,8,134,88,132,61],[15,139,26,9,139,41,138,11]],
  20:[[2,209,62,8,209,74,208,49],[4,120,100,9,119,115,121,84],
      [6,164,93,8,165,107,163,79],[8,209,34,8,209,48,208,19],
      [10,192,66,12,191,85,192,47],[15,132,59,9,131,74,134,42],
      [16,140,27,9,141,41,139,11]]
};
function key(data,k){return ((data[k]>>3)<<10)|((data[k+1]>>3)<<5)|(data[k+2]>>3);}
async function sample(){
  if(!labels[seed])throw Error('Unknown annotation set');
  const b=await load(root,true),game=b.open(59,seed);
  const bins=[{}, {}, {}],examples=[];
  try {
    for(let i=0;i<=Math.max(...labels[seed].map(l=>l[0]));i++){
      game.tick(60);
      const pixels=game.pixels(.5);
      function add(label,x,y){
        const q=key(pixels,4*(y*width+x));bins[label][q]=(bins[label][q]||0)+1;
      }
      if(!i)for(let y=0;y<height;y++)for(let x=0;x<width;x++)add(0,x,y);
      for(const [index,cx,cy,r,x,y,x2,y2] of labels[seed]){
        if(i!==index)continue;
        for(let j=-r;j<=r;j++)for(let k=-r;k<=r;k++)if(j*j+k*k<=r*r)add(1,cx+j,cy+k);
        examples.push([r,x-cx,y-cy,x2-cx,y2-cy]);
      }
    }
    write('sample-'+seed+'.json',{bins,examples});
  } finally {game.close();}
}
function fit(){
  const rows=Object.keys(labels).map(s=>read('sample-'+s+'.json'));
  const examples=rows.flatMap(r=>r.examples);
  const mass=[0,1,2].map(()=>new Float64Array(32768));
  for(let c=0;c<mass.length;c++){
    const hist=rows.flatMap(row=>Object.entries(row.bins[c]));
    const total=hist.reduce((sum,p)=>sum+p[1],0);
    // Truncated Gaussian KDE over the quantized RGB cube, equal class priors.
    for(const [bin,n] of hist){
      const r=bin>>10,g=(bin>>5)&31,b=bin&31;
      for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
        if(Math.min(r+i,g+j,b+k)<0||Math.max(r+i,g+j,b+k)>31)continue;
        mass[c][((r+i)<<10)|((g+j)<<5)|(b+k)]+=n/total*Math.exp(-.65*(i*i+j*j+k*k));
      }
    }
  }
  const palette=[];
  for(let i=0;i<32768;i++){
    const p=mass.map(v=>v[i]),best=Math.max(...p),sum=p[0]+p[1]+p[2];
    if(best>1e-5&&best>sum*.8)palette.push([i,p.indexOf(best)+1]);
  }
  // Least-squares endpoint offsets as a function of the annotated radius.
  const norm=examples.reduce((s,v)=>s+v[0]*v[0],0);
  const stroke=[1,2,3,4].map(k=>examples.reduce((s,v)=>s+v[k]*v[0],0)/norm);
  stroke.push(50,100);
  const model={version:1,seeds:Object.keys(labels).map(Number),examples:examples.length,stroke,palette};
  write('game-fruit.json',model); console.log('learned bins',palette.length,'stroke',stroke);
}
function freeze(){
  const model=read('game-fruit.json');
  const results=Object.keys(pauses).map(seed=>read('tune-'+seed+'.json'));
  if(results.some(row=>pauses[row.seed]!==row.rest))throw Error('Wrong calibration record');
  // Choose the highest completion fraction, breaking ties by completion time.
  const best=results.sort((a,b)=>b.progress-a.progress||a.simulatedMs-b.simulatedMs)[0];
  model.stroke[5]=best.rest;
  model.calibration=Object.keys(pauses).map(Number);
  write('game-fruit.json',model); console.log('frozen action interval',best.rest);
}
async function evaluate(){
  const model=calibration||fs.existsSync(file('game-fruit.json'))?read('game-fruit.json'):require('../../src/game-fruit.json');
  if(model.seeds.includes(seed))throw Error('Use an independent evaluation seed');
  if(calibration){
    if(!pauses[seed])throw Error('Use a calibration seed from 21 through 26');
    model.stroke[5]=pauses[seed];
  }else if(!model.calibration||model.calibration.includes(seed))throw Error('Use frozen weights and a held-out seed');
  const infer=createFruit(model),bench=await load(root,true),game=bench.open(59,seed);
  let ticks=0,drags=0,elapsed=0;const time=[];
  try {
    while(!game.done&&ticks<240*120){
      const data=game.pixels(elapsed/120),before=performance.now();
      const result=infer({width,height,data,at:ticks*1000/120});
      time.push(performance.now()-before);
      if(result.state==='suggest'){
        const {x,y,x2,y2,ms,rest}=result;
        const t=Math.round(ms*.12),pause=Math.round(rest*.12);
        if(ticks+t+pause>240*120)break;
        game.apply({x,y,down:true,keys:[]});game.tick(t);
        game.apply({x:x2,y:y2,down:false,keys:[]});game.tick(pause);
        elapsed=t+pause;drags++;
      } else {elapsed=Math.min(12,240*120-ticks);game.tick(elapsed);}
      ticks+=elapsed;
    }
    time.sort((a,b)=>a-b);
    const row={seed,frames:time.length,drags,p50Ms:time[Math.floor(time.length*.5)],p95Ms:time[Math.floor(time.length*.95)],...game.result()};
    write((calibration?'tune-':'trial-')+seed+'.json',{...row,rest:model.stroke[5]});console.log(row);
  } finally {game.close();}
}
async function main(){
  if(!root||!dir||!['sample','fit','tune','freeze','evaluate'].includes(mode))throw Error('BENCH output-dir sample|fit|tune|freeze|evaluate [seed]');
  fs.mkdirSync(dir,{recursive:true});
  if(mode==='fit')fit();else if(mode==='freeze')freeze();else if(mode==='sample')await sample();else await evaluate();
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,220));process.exitCode=1;});
