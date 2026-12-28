'use strict';
// Local profile integration. Actual rendered pixels pass through gameView.
// Only supported positive suggestions may act. An abstention is recorded.
// No Windows services or model message transport exist in this diagnostic.
const fs=require('node:fs'),path=require('node:path'),{fork}=require('node:child_process');
const {createGameView}=require('../../src/game-view');
const {load,width,height}=require('./stage.cjs');
const {random,input}=require('./learn-r6.cjs');
const catalog=require('./catalog-r6.json');
async function evaluate(root,id,seed){
  const entry=catalog[id-1],b=await load(root,entry.three);
  const game=b.open(id-1,seed),rgb=Buffer.alloc(width*height*3);
  const times=[],clock=()=>Math.round(ticks/120*1000);
  let steps=0,ticks=0,last=0,commands=0,suggestions=0,tentative=0,held=0,reason='time budget',start;
  const view=createGameView({
    point:(x,y)=>({x,y}),toSeen:p=>p,active:()=>true,now:clock,random:random(seed*37+id*13),
    capture:async q=>{
      const data=game.pixels((ticks-last)/120);last=ticks;
      for(let i=0,j=0;i<data.length;i+=4){rgb[j++]=data[i];rgb[j++]=data[i+1];rgb[j++]=data[i+2];}
      const part=q.ask[0].part;
      if(part.sampleW!==width||part.sampleH!==height)throw Error('Unexpected sample size');
      const r={frame:++steps,at:clock(),saw:[{...part,rgb:rgb.toString('base64')}]};
      start=performance.now();
      return r;
    }
  });
  try{
    const cap=entry.limit*120;
    while(ticks<cap&&!game.done){
      const v=steps?await view.gameView():await view.gameView(0,0,width-1,height-1,[],40,[],game.name);
      times.push(performance.now()-start);
      const a=v.advice;
      if(a.state==='hold'){
        held++;
        if(a.reason==='no positive training examples'){reason='no positive training examples';break;}
        const skip=Math.min(cap-ticks,id===60||id===62?12:36);
        game.tick(skip);ticks+=skip;continue;
      }
      if(a.state!=='suggest'||!view.valid(a)||!Number.isFinite(a.ms+a.rest))throw Error('Invalid model output');
      const elapsed=Math.round(a.ms*.12)+Math.round(a.rest*.12);
      if(elapsed<=0||ticks+elapsed>cap)break;
      suggestions++;if(a.tentative)tentative++;commands+=input(a,game);ticks+=elapsed;
    }
    times.sort((x,y)=>x-y);
    const out=game.result();
    return {id,name:game.name,seed,steps,commands,held,suggestions,tentative,reason:out.win?'won':reason,
      processingMedianMs:+times[Math.floor(steps*.5)].toFixed(3),...out};
  }finally{view.clear();game.close();}
}
async function main(){
  const [root,out,seed='8301',ids='']=process.argv.slice(2);
  if(!root||!out||!Number.isInteger(+seed)||seed<1||seed>10000)throw Error('Expected checkout, output folder, [fresh seed], [IDs]');
  const list=ids?ids.split(',').map(Number):catalog.map(g=>g.id).reverse();
  if(process.send){process.send(await evaluate(path.resolve(root),list[0],+seed));return;}
  fs.mkdirSync(out,{recursive:true});
  let failures=0;
  async function worker(){
    while(list.length){
      const id=list.shift();
      if(!Number.isInteger(id)||!catalog[id-1])throw Error('Unknown game');
      const child=fork(__filename,[root,out,seed,String(id)],{env:{...process.env,LP_NUM_THREADS:'1',OMP_NUM_THREADS:'1'}});
      let row;child.on('message',r=>{row=r;});
      const code=await new Promise(resolve=>child.on('exit',(c,s)=>resolve(s||c)));
      if(code||!row){console.error('Failed',id,code);failures++;continue;}
      console.log(id,row.name,row.steps,row.suggestions,row.progress,row.reason);
      fs.writeFileSync(path.join(out,id+'.json'),JSON.stringify(row)+'\n');
    }
  }
  await Promise.all(Array.from({length:6},worker));if(failures)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(String(e).slice(0,180));process.exitCode=1});
module.exports={evaluate};
