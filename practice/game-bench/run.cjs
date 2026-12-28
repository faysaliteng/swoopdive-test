'use strict';
const fs=require('node:fs'),path=require('node:path'),{fork}=require('node:child_process');
const {load,width,height}=require('./stage.cjs'),{makeProbe}=require('./probe.cjs');
function sample(data){
  let hash=1;
  for(let i=0;i<data.length;i+=28)hash=Math.imul(hash^((data[i]<<16)|(data[i+1]<<8)|data[i+2]),16777619);
  return hash;
}
function run(bench,id,seconds){
  const game=bench.open(id-1);
  const {name,group,three,goal,limit}=game;
  const probe=makeProbe(goal);
  let seen=0,eligible=0,inputs=0,changes=0,cues=0,last=null,action;
  const times=[],start=performance.now();
  for(let i=0;i<Math.min(seconds,limit)*20&&!game.done;i++){
    const data=game.pixels(i?1/20:0);
    if(i===0&&new Set(data).size<12)throw Error('Empty rendering');
    const hash=sample(data);
    if(i>0&&hash!==last)changes++;
    last=hash;
    const at=50*i,then=performance.now();
    const r=probe({width,height,data,at});
    times.push(performance.now()-then);
    seen+=Number(r.seen);eligible+=Number(r.eligible);cues+=Number(r.cue);
    // One observation of delay before input can affect the next rendered frame.
    game.tick(6);
    action=r.action;
    if(!game.done)inputs+=game.apply(action);
  }
  const elapsedMs=Math.round(performance.now()-start);
  times.sort((a,b)=>a-b);
  const q=p=>+times[Math.ceil(times.length*p)-1].toFixed(3);
  const result={id,name,group,three,frames:times.length,changes,inputs,seen,eligible,cues,...game.result(),elapsedMs,p50:q(.5),p95:q(.95)};
  game.close();
  return result;
}
async function main(){
  const [root,dest,duration='12',ids='']=process.argv.slice(2);
  const seconds=Number(duration);
  if(!root||!dest||!Number.isInteger(seconds)||seconds<1||seconds>600)throw Error('Expected source-directory output.json [seconds 1-600] [comma-separated IDs]');
  const list=ids?ids.split(',').map(Number):Array.from({length:65},(_,i)=>i+1);
  if(!list.every(i=>Number.isInteger(i)&&i>0&&i<=65))throw Error('Invalid game');
  if(process.send){
    const bench=await load(path.resolve(root),list[0]>50);
    for(const id of list){
      try{process.send(run(bench,id,seconds));}
      catch(e){process.send({id,name:bench.list[id-1].name,error:e.message.slice(0,160)});}
    }
    return;
  }
  // Fresh processes avoid ANGLE texture-cache reuse across 3D games.
  const queue=list.slice().sort((a,b)=>b-a);
  const rows=[];
  const persist=()=>{
    rows.sort((a,b)=>a.id-b.id);
    fs.writeFileSync(dest,JSON.stringify(rows,null,2)+'\n');
  };
  async function next(){
    while(queue.length){
      const id=queue.shift();
      const child=fork(__filename,[root,dest,duration,String(id)],{env:{...process.env,LP_NUM_THREADS:'1'}});
      let row;
      child.on('message',m=>{row=m;});
      const code=await new Promise(resolve=>child.on('exit',(code,signal)=>resolve(signal||code)));
      if(code!==0||!row)row={id,error:'No result, process '+code};
      rows.push(row);persist();
      console.log(id,row.name,row.error||[row.frames,row.inputs,row.seen,row.eligible,row.progress,row.win].join(' '));
    }
  }
  await Promise.all(Array.from({length:4},next));
  if(rows.some(r=>r.error))process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,500));process.exitCode=1});
module.exports={run};
