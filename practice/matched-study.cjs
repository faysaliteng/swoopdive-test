'use strict';
// Exactly one frozen, supervised first attempt per product/task. No auto-launch,
// automatic consent, app interaction, arbitrary task code or provider calls.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {distribution}=require('../src/latency');
const {paired}=require('./study');
const {rng}=require('./scenes');
const scenarios=require('./scenarios.json'),games=require('./game-bench/catalog-r6.json');
const {revision}=require('./game-bench/pinned.json');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const agents=['glint','skydive'],stages=['capture','inference','decision','dispatch','visibleOutcome','reaction'];
const validMs=v=>Number.isFinite(v)&&v>=0;
function design(seed=20261228){
  assert.equal(scenarios.length,200);assert.equal(games.length,65);
  assert.equal(games.filter(x=>x.three).length,15);
  assert.equal(revision,'52fce09099b378ed5ebcbd4b4293054c3a9d7d76');
  const random=rng(seed);
  const mix=a=>{
    for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    return a;
  };
  const groups=new Map();
  function add(family,task){
    if(!groups.has(family))groups.set(family,[]);
    groups.get(family).push({...task,family});
  }
  for(const g of games){
    add(g.three?'Game Bench 3D':'Game Bench 2D',
      {id:'G'+String(g.id).padStart(2,'0'),name:g.name,revision,limitSeconds:g.limit,digest:sha([revision,g])});
  }
  for(const s of scenarios){
    assert.ok(s.prompt&&s.check&&/^\d{3}$/.test(s.id));
    add(s.family,{id:'S'+s.id,name:s.scenario,digest:sha([s.prompt,s.check])});
  }
  const blocks=[...groups].map(([key,items])=>{
    const flip=random()<.5?0:1;
    return [key,mix(items).map((s,i)=>({...s,seed:Math.floor(random()*0x100000000),
      order:(flip+i)%2?['skydive','glint']:['glint','skydive']}))];
  });
  const take=key=>blocks.find(([name])=>name===key)[1];
  const tasks=[...take('Game Bench 3D'),...take('Game Bench 2D'),
    ...mix(blocks.filter(([k])=>!k.startsWith('Game Bench')).flatMap(x=>x[1]))];
  assert.equal(new Set(tasks.map(x=>x.id)).size,265);
  return {schema:1,seed,revision,digest:sha(tasks),tasks};
}
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function compare(records=[],plan=design()){
  assert.equal(sha(plan.tasks),plan.digest);
  const byId=new Map(plan.tasks.map(t=>[t.id,t])),results=new Map(),versions=new Map();
  for(const r of records){
    const t=byId.get(r.id);
    assert.ok(t && agents.includes(r.agent) && r.design===plan.digest && r.task===t.digest);
    assert.ok(r.mode==='supervised-live'&&r.reset===true&&r.attempt===1&&r.seed===t.seed);
    assert.ok(r.input==='keyboard-mouse'||r.input==='voice'||r.input==='mixed');
    assert.ok(['pass','partial','fail','abort'].includes(r.status));
    assert.ok(hex(r.environment)&&hex(r.evidence)&&hex(r.build));
    assert.ok(typeof r.model==='string'&&r.model.trim()&&r.model.length<=160);
    const frozen=sha([r.build,r.model]);
    if(versions.has(r.agent))assert.equal(frozen,versions.get(r.agent),'model or build changed');
    versions.set(r.agent,frozen);
    assert.ok(Number.isInteger(r.interventions)&&r.interventions>=0);
    assert.ok(r.cost===null||validMs(r.cost));
    assert.ok(validMs(r.elapsed));
    assert.ok(r.status!=='pass'||r.checkVerified===true);
    for(const key of stages)assert.ok(r.ms?.[key]===null||validMs(r.ms?.[key]));
    const k=r.id+'/'+r.agent;
    assert.ok(!results.has(k),'cannot replace a first attempt');
    if(r.agent===t.order[1]){
      const other=results.get(r.id+'/'+t.order[0]);
      assert.ok(other&&other.environment===r.environment&&other.input===r.input,'unmatched baseline or order');
      assert.notEqual(other.evidence,r.evidence,'duplicate evidence');
    }
    results.set(k,r);
  }
  const missing=(t,agent)=>({status:'blocked',attempts:0,
    reason:t.id[0]==='G'?'Pinned isolated game and supervised paired desktop required':
      agent==='glint'?'Frozen Glint build and isolated application required':'Supervised Skydive session and matching reset required',
    build:null,model:null,input:null,passAt1:null,ms:null});
  const rows=plan.tasks.map(t=>{
    const entries=Object.fromEntries(agents.map(a=>{
      const r=results.get(t.id+'/'+a);
      return [a,r?{attempts:1,status:r.status,build:r.build,model:r.model,input:r.input,
        passAt1:r.status==='pass'&&!r.interventions,interventions:r.interventions,elapsed:r.elapsed,
        cost:r.cost,evidence:r.evidence,ms:Object.fromEntries(stages.map(s=>[s,r.ms[s]]))}:missing(t,a)];
    }));
    return {...t,...entries};
  });
  const fold=group=>{
    const ready=group.filter(row=>agents.every(a=>row[a].attempts===1));
    const attempts=a=>ready.map(r=>({id:r.id,attempt:1,status:r[a].passAt1?'pass':'fail'}));
    const measures=Object.fromEntries(agents.map(a=>{
      const x=ready.map(row=>row[a]);
      return [a,{attempted:group.filter(row=>row[a].attempts).length,
        unpaired:group.filter(row=>row[a].attempts).length-x.length,
        passAt1:x.length?x.filter(r=>r.passAt1).length/x.length:null,
        aborts:x.filter(r=>r.status==='abort').length,partial:x.filter(r=>r.status==='partial').length,
        interventions:x.reduce((n,r)=>n+r.interventions,0),
        cost:x.length&&x.every(r=>r.cost!==null)?x.reduce((n,r)=>n+r.cost,0):null,
        latency:Object.fromEntries(stages.map(s=>[s,distribution(x.map(r=>r.ms[s]))]))}];
    }));
    return {scheduled:group.length,matched:ready.length,...measures,
      glintMinusSkydive:paired(attempts('glint'),attempts('skydive'),plan.seed)};
  };
  const families=Object.fromEntries([...new Set(rows.map(t=>t.family))].map(f=>[f,fold(rows.filter(t=>t.family===f))]));
  return {design:plan.digest,seed:plan.seed,scope:'Observed, supervised and matched first attempts only. Missing timings remain null.',
    scenarios:fold(rows.filter(t=>t.id[0]==='S')),games:fold(rows.filter(t=>t.id[0]==='G')),families,rows};
}
module.exports={design,compare};
if(require.main===module){
  const file=process.argv[2];
  const rows=file?fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(x=>JSON.parse(x)):[];
  console.log(JSON.stringify(compare(rows),null,2));
}
