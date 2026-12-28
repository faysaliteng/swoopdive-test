'use strict';
// Accept only complete training runs and a single disjoint evaluation per game.
// A trial that failed to render is never silently converted into a loss.
const fs=require('node:fs'),path=require('node:path');
const {decode}=require('../../src/game-learner');
const catalog=require('./catalog-r6.json');
function pack(folders,more){
  const records=[],models=[],runs=[],seen=new Set();
  for(const folder of folders){
    for(const f of fs.readdirSync(folder).filter(f=>/^[0-9]+\.json$/.test(f))){
      const id=+path.basename(f,'.json');
      if(!catalog[id-1]||seen.has(id))throw Error('Unknown or duplicate task');
      seen.add(id);
      const {model,rows}=JSON.parse(fs.readFileSync(path.join(folder,f),'utf8'));
      decode(model);
      if(model.name!==catalog[id-1].name||!model.actions.length||model.actions.length!==model.stats.length||
         rows.length<2||rows.some(r=>r.id!==id||r.name!==model.name||!Number.isFinite(r.progress)||r.decisions<1)||
         rows.filter(r=>!r.train).length!==1||rows.at(-1).train||
         new Set(rows.map(r=>r.seed)).size!==rows.length)throw Error('Incomplete run for '+id);
      models[id-1]=model;
      records[id-1]={...catalog[id-1],train:rows.slice(0,-1),evaluation:rows.at(-1),
        examples:model.memory.length,positive:model.memory.filter(x=>x[2]>0).length};
    }
  }
  if(seen.size!==catalog.length)throw Error('Incomplete catalog');
  if(more)for(const f of fs.readdirSync(more).sort().filter(f=>/^\d+-\d+-(trained|untrained)\.json$/.test(f))){
    const r=JSON.parse(fs.readFileSync(path.join(more,f),'utf8'));
    if(r.train||!records[r.id-1]||!r.decisions||records[r.id-1].train.some(t=>t.seed===r.seed))throw Error('Bad holdout');
    runs.push(r);
  }
  return {models,results:{revision:require('./pinned.json').revision,
    environment:'Linux CPU renderer. Local kernel action-value model, calibrated controls, simulated clock. No Windows, desktop agent, provider or leaderboard.',
    records,runs}};
}
if(require.main===module){
  const [more,...folders]=process.argv.slice(2);
  const {models,results}=pack(folders,more);
  fs.writeFileSync(path.resolve(__dirname,'../../src/game-policies.json'),JSON.stringify(models)+'\n');
  fs.writeFileSync(path.resolve(__dirname,'../evidence/game-learning-r6.json'),JSON.stringify(results,null,2)+'\n');
  for(const group of [results.records,results.records.filter(r=>r.three)]){
    const tests=group.map(r=>r.evaluation);
    console.log(JSON.stringify({tested:tests.length,won:tests.filter(r=>r.win).map(r=>r.name),partial:tests.filter(r=>!r.win&&r.progress>0).length,
      zero:tests.filter(r=>!r.progress).length,positiveExamples:group.filter(r=>r.positive).length,
      decisions:tests.reduce((n,r)=>n+r.decisions,0),simulatedSeconds:tests.reduce((n,r)=>n+r.simulatedMs,0)/1000}));
  }
}
module.exports={pack};
