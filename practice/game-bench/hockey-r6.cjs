'use strict';
// Optional offline benchmark. Use the trusted pinned checkout and NODE_PATH
// specified in README.md. Use a separate working directory.
//   node practice/game-bench/hockey-r6.cjs train BENCH_DIR WORK_DIR
// Inspect WORK_DIR/selected.json before packaging it as src/game-hockey.json.
//   node practice/game-bench/hockey-r6.cjs eval BENCH_DIR WORK_DIR 1601 1602 1603
// Frozen evaluation reads progress once after each trial. Only training and
// model selection see intermediate rewards. All game inputs come from inference.
const fs=require('node:fs');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createHockey}=require('../../src/game-hockey');
const run=promisify(execFile);
const [mode,root,out,...args]=process.argv.slice(2);
async function trial(seed,seconds,model,holdout=false){
  const {load,width,height}=require('./stage.cjs');
  const bench=await load(root,true),game=bench.open(61,seed);
  const infer=createHockey(model);
  let moves=0,commands=0,frames=0,first=0,ms=0;
  try{
    while(!game.done&&frames*model.ms<seconds*1000){
      const steps=Math.round(.12*model.ms);
      game.tick(steps);
      const data=game.pixels(steps/120);
      const at=++frames*model.ms;
      const t=performance.now();
      const a=infer({width,height,data,at});
      ms+=performance.now()-t;
      if(a.state==='suggest'){commands+=game.apply(a);moves++;}
      if(!holdout&&!first&&game.result().progress>0)first=at;
    }
    const result=game.result();
    if(holdout)return {seed,seconds,...result,frames,moves,commands,meanInferenceMs:ms/frames};
    const reward=5*result.progress-.08*result.misses+(first ? .25*(1-first/(seconds*1000)):0);
    return {seed,seconds,...result,reward,first,frames,moves,meanInferenceMs:ms/frames};
  }finally{game.close();}
}
async function evaluate(candidates){
  let next=0;
  await Promise.all([0,1].map(async()=>{
    while(next<candidates.length){
      const c=candidates[next++];
      const {stdout}=await run(process.execPath,[__filename,'trial',root,'-',String(c.seed),String(c.seconds),JSON.stringify(c.model),mode==='eval'?'holdout':'train'],
        {env:{...process.env,LP_NUM_THREADS:'1'}});
      c.record=JSON.parse(stdout);
      console.log(c.seed,c.record.progress,c.record.misses,c.record.moves,c.record.frames);
      fs.writeFileSync(path.join(out,'run-'+c.seed+'.json'),JSON.stringify(c,null,2));
    }
  }));
  return candidates;
}
function rng(seed){
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}
async function train(){
  // A diagonal search distribution in coordinates relative to the detected
  // puck. Sampling is seeded independently from all environment seeds.
  const random=rng(47),prior=[1,0,0,1,0,0],std=[.62,.062,.028,1.4,.075,.11];
  const population=await evaluate(Array.from({length:24},(_,i)=>{
    const weights=prior.map((m,k)=>+(m+(random()+random()-1)*std[k]).toFixed(6));
    return {model:{weights,ms:100,value:0},seed:601+i,seconds:32};
  }));
  const rank=(a,b)=>b.record.reward-a.record.reward;
  const elite=population.sort(rank).slice(0,3);
  // Mutate only the highest reward policies. The final validation set is
  // distinct from both the original and offspring populations.
  const mutations=await evaluate(Array.from({length:6},(_,i)=>{
    const weights=elite[i%3].model.weights.map((v,k)=>+(v+.15*(random()+random()-1)*std[k]).toFixed(6));
    return {model:{weights,ms:100,value:0},seed:625+i,seconds:32};
  }));
  const finalists=elite.concat(mutations).sort(rank).slice(0,2);
  const tests=await evaluate(Array.from({length:4},(_,i)=>({
    seed:631+i,model:finalists[i%2].model,seconds:75
  })));
  const order=finalists.map((f,k)=>{
    const pair=[tests[k].record,tests[k+2].record];
    return {...f,score:pair[0].reward+pair[1].reward,value:(pair[0].progress+pair[1].progress)/2};
  }).sort((a,b)=>b.score-a.score);
  const best=order[0];
  const model={weights:best.model.weights,ms:100,value:+best.value.toFixed(3),trainingSeed:best.seed,
    trainingSeconds:best.seconds,name:'Air Hockey',revision:require('./pinned.json').revision,
    trainingSeedRange:[601,630],validationSeedRange:[631,634],
    selection:'visual affine policy, population search, elite mutation and validation reward'};
  console.log('validation',order.map(o=>[o.seed,o.score]));
  fs.writeFileSync(path.join(out,'selected.json'),JSON.stringify(model,null,2)+'\n');
}
async function main(){
  if(mode==='trial'){
    process.stdout.write(JSON.stringify(await trial(+args[0],+args[1],JSON.parse(args[2]),args[3]==='holdout')));return;
  }
  fs.mkdirSync(out,{recursive:true});
  if(mode==='train')return train();
  if(mode==='eval'){
    const model=require('../../src/game-hockey.json');
    return evaluate(args.map(seed=>({seed:+seed,seconds:240,model})));
  }
  throw Error('Expected train or eval');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
