'use strict';
// Secondary frozen-weight tests. No action strings, scripts or live devices.
const fs=require('node:fs'),path=require('node:path'),{fork}=require('node:child_process');
const {trial}=require('./learn-r6.cjs');
async function main(){
  const [root,outDir,modelFile,ids='59',seeds='211,212,213,214',mode='trained']=process.argv.slice(2);
  if(!root||!outDir||!modelFile||!['trained','untrained'].includes(mode))throw Error('BENCH output-folder model-file [ids] [seeds] [trained|untrained]');
  if(process.send){
    const id=Number(ids),seed=Number(seeds);
    const models=JSON.parse(fs.readFileSync(modelFile,'utf8'));
    const m=Array.isArray(models)?models.find(m=>m.name===require('./catalog-r6.json')[id-1]?.name):models.model;
    if(!m||m.name!==require('./catalog-r6.json')[id-1]?.name)throw Error('Wrong model');
    if(mode==='untrained'){m.memory=[];m.stats=m.actions.map(()=>[0,0]);}
    const {summary}=await trial(path.resolve(root),id,seed,false,m,600000);
    process.send({...summary,mode});return;
  }
  fs.mkdirSync(outDir,{recursive:true});
  const cases=ids.split(',').flatMap(id=>seeds.split(',').map(seed=>({id,seed})));
  let failures=0;
  async function worker(){
    while(cases.length){
      const {id,seed}=cases.shift();
      if(!/^\d+$/.test(id)||!/^\d+$/.test(seed))throw Error('Invalid game or seed');
      const c=fork(__filename,[root,outDir,modelFile,id,seed,mode],{env:{...process.env,LP_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}});
      let row;
      c.on('message',r=>{row=r});
      const code=await new Promise(resolve=>c.on('exit',(code,signal)=>resolve(signal||code)));
      if(code||!row){failures++;console.error('Failed',id,seed,code);continue;}
      fs.writeFileSync(path.join(outDir,id+'-'+seed+'-'+mode+'.json'),JSON.stringify(row)+'\n');
      console.log(id,seed,mode,row.decisions,row.progress,row.win);
    }
  }
  await Promise.all(Array.from({length:3},worker));
  if(failures)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,220));process.exitCode=1});
