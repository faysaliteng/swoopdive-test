'use strict';
// Model training and frozen evaluation against the local benchmark renderer.
// No synthetic provider, desktop transport, language prompts or recorded inputs.
// The inference code sees the picture, action vocabulary and learned weights.
// Only training receives delayed rewards. Keep each graphics context isolated.
const fs=require('node:fs'),path=require('node:path'),{fork}=require('node:child_process');
const {load,width,height}=require('./stage.cjs');
const {choices}=require('./controls-r6.cjs');
const {features,choose,decode}=require('../../src/game-learner');
const catalog=require('./catalog-r6.json');
function random(seed){
  let x=seed;return ()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296;};
}
function input(a,game){
  const keys=(a.keys||[]).map(k=>({up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',space:' '})[k]||k);
  const x=a.x??150,y=a.y??80,down=a.kind==='click'||a.kind==='drag';
  const ticks=ms=>Math.round(ms*.12);
  let count=game.apply({x,y,down,keys});
  game.tick(ticks(a.ms));
  if(down||keys.length)count+=game.apply({x:a.x2??x,y:a.y2??y,down:false,keys:[]});
  game.tick(ticks(a.rest));
  return count;
}
function learn(model,hist,r){
  // Finite-horizon eligibility trace. Negative observations and failures
  // update the same weights as successful outcomes.
  const a0=hist[0].a;
  for(let j=0;j<hist.length;j++){
    if(j>0&&model.actions[a0].rest>=1000)break;
    const {v,a}=hist[j],weight=.65**j;
    model.stats[a][0]+=weight;model.stats[a][1]+=weight*r;
    if(weight>.2){
      const q=model.memory.find(t=>t[1]===a&&require('../../src/game-learner').distance(t[0],v)<1);
      if(q){q[2]=.7*q[2]+.3*weight*r;}else model.memory.push([v,a,weight*r]);
    }
  }
  if(model.memory.length>80){
    model.memory.sort((a,b)=>Math.abs(b[2])-Math.abs(a[2]));
    model.memory.length=72;
  }
}
function serialize(m){
  const round=x=>Math.round(x*1e5)/1e5;
  return {...m,stats:m.stats.map(s=>s.map(round)),memory:m.memory.map(([v,a,r])=>[Buffer.from(v).toString('base64'),a,round(r)])};
}
async function trial(root,id,seed,train,m,limit){
  const entry=catalog[id-1],b=await load(root,entry.three),game=b.open(id-1,seed);
  const acts=choices(id),rng=random(seed*37+id*13);
  const model=m?decode(m):{name:game.name,actions:acts,stats:acts.map(()=>[0,0]),memory:[]};
  if(model.name!==game.name||game.name!==entry.name||!m&&!train)throw Error('Model/catalog mismatch');
  let last,step=0,t=0,elapsed=0,commands=0,changes=0,positive=0,negative=0;
  const hist=[],used=new Set(),times=[];
  const start=performance.now(),cap=Math.min(game.limit*1000,limit);
  if(train)last=game.result();
  try{
    while(!game.done&&t<cap){
      const data=game.pixels(elapsed/1000);
      if(train&&process.env.SAVE_TRAIN_VIEW&&(!step||hist[0]?.label!==last.progress)){
        const {createCanvas,ImageData}=require('@napi-rs/canvas');
        const surface=createCanvas(width,height);
        surface.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data),width,height),0,0);
        fs.writeFileSync(path.join(process.env.SAVE_TRAIN_VIEW,'view-'+id+'-'+seed+'-'+step+'.png'),surface.toBuffer('image/png'));
      }
      const before=performance.now();
      const descriptor=features({data,width,height});
      if(!step&&descriptor.contrast<2)throw Error('Empty render');
      const result=choose(model,descriptor,rng,train);
      times.push(performance.now()-before);
      if(!result)throw Error('No action available');
      const a=result.action,act=model.actions[a];
      elapsed=act.ms+act.rest;
      if(t+elapsed>cap)break;
      if(hist.length&&hist[0].a!==a)changes++;
      hist.unshift({v:descriptor.v,a,label:last?.progress});if(hist.length>5)hist.pop();
      step++;used.add(a);commands+=input(act,game);t+=elapsed;
      if(train){
        const current=game.result(),delta=current.progress-last.progress;
        const r=Math.max(-2,Math.min(2,delta*10-(current.misses-last.misses)*.25-(current.invalid-last.invalid)*.4));
        if(r>0)positive++;if(r<0)negative++;
        learn(model,hist,r);last=current;
      }
    }
    const out=game.result();
    times.sort((a,b)=>a-b);
    if(step===0||!Number.isFinite(out.progress))throw Error('No usable evidence');
    return {summary:{id,name:game.name,seed,train,cap,decisions:step,commands,distinct:used.size,changes,positive,negative,
      ...out,elapsedMs:Math.round(performance.now()-start),inferenceP50Ms:+times[Math.floor(times.length/2)].toFixed(3)},
      ...(train?{model:serialize(model)}:{})};
  }finally{game.close();}
}
async function main(){
  const [root,outDir,ids='1-65',seeds='11,13',test='101',seconds='30']=process.argv.slice(2);
  if(!root||!outDir)throw Error('Expected BENCH workdir [ids] [training seeds] [evaluation seed] [seconds]');
  const folder=path.resolve(outDir);
  if(process.send){
    process.once('message',async q=>{
      try{process.send(await trial(path.resolve(root),q.id,q.seed,q.train,q.model,q.ms));}
      catch(e){process.send({error:String(e).slice(0,200)});}
      process.disconnect();
    });return;
  }
  const train=seeds.split(',').map(Number),check=Number(test),ms=Number(seconds)*1000;
  if(![...train,check].every(x=>Number.isInteger(x)&&x>0&&x<10001)||train.includes(check)||new Set(train).size!==train.length||!(ms>=5000&&ms<=600000))throw Error('Choose disjoint seeds and a valid duration');
  const list=ids.split(',').flatMap(s=>{
    const [a,b=a]=s.split('-').map(Number);
    if(!(a>=1&&b>=a&&b<=65))throw Error('Invalid game');
    return Array.from({length:b-a+1},(_,i)=>a+i);
  });
  if(!list.length||new Set(list).size!==list.length||!list.every(Number.isInteger))throw Error('Invalid set');
  fs.mkdirSync(folder,{recursive:true});
  let errors=0;
  async function worker(){
    while(list.length){
      const id=list.shift(),rows=[];
      let model=null;
      try{
        for(const seed of [...train,check]){
          const child=fork(__filename,[root,outDir],{env:{...process.env,LP_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}});
          let r;child.on('message',msg=>{r=msg});
          child.send({id,seed,train:seed!==check,ms,model});
          const code=await new Promise(resolve=>child.on('exit',(code,signal)=>resolve(signal||code)));
          if(code||!r||r.error)throw Error(r?.error||'worker exit '+code);
          rows.push(r.summary);
          if(r.model)model=r.model;
          fs.writeFileSync(path.join(folder,id+'.json'),JSON.stringify({model,rows})+'\n');
          console.log(id,seed,r.summary.name,r.summary.decisions,r.summary.progress,r.summary.win);
        }
      }catch(e){errors++;console.error('Failed',id,e.message);}
    }
  }
  await Promise.all(Array.from({length:Math.min(5,list.length)},worker));
  if(errors)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,400));process.exitCode=1});
module.exports={learn,serialize,trial,random,input};
