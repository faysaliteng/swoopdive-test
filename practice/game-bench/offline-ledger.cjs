'use strict';
// Local advisers only. No browser, game engine, provider or input device.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {distribution}=require('../../src/latency');
const {createAdviser}=require('../../src/game-learner');
const catalog=require('./catalog-r6.json'),pin=require('./pinned.json');
const history=require('../evidence/game-profiles-r6.json');
const revision='52fce09099b378ed5ebcbd4b4293054c3a9d7d76';
const sha=buf=>createHash('sha256').update(buf).digest('hex');
function audit(){
  assert.equal(pin.revision,revision);assert.equal(history.revision,revision);
  assert.equal(Object.keys(pin.sha256).length,28);
  assert.equal(catalog.length,65);assert.equal(history.release.length,65);
  assert.equal(catalog.filter(g=>g.three).length,15);
  for(const f of ['game-fruit.json','game-hockey.json','game-policies.json']){
    assert.equal(sha(fs.readFileSync(path.join(__dirname,'../../src',f))),history.weights[f]);
  }
  return catalog.map((g,i)=>{
    const r=history.release[i];
    assert.equal(g.id,i+1);assert.equal(g.id,r.id);assert.equal(g.name,r.name);
    const model=g.name==='Fruit Storm'?'game-fruit.json':g.name==='Air Hockey'?'game-hockey.json':'game-policies.json';
    const outcome=r.commands===0?'no input':r.win?'win':r.progress>0?'partial':'no progress';
    return {id:g.id,name:g.name,three:g.three,model,archived:{...r,outcome},
      live:{status:'unattempted',reason:'No supervised Windows session attached to this offline run',
        provider:null,model:null,input:null,seed:null,attempts:0,wins:null,partial:null,failures:null,timing:null}};
  }).sort((a,b)=>Number(b.three)-Number(a.three)||a.id-b.id);
}
function fixture(i){
  const width=300,height=160,data=new Uint8ClampedArray(4*width*height);
  const rect=(x,y,w,h,r,g,b)=>{
    for(let v=y;v<y+h;v++)for(let j=x;j<x+w;j++){
      const k=4*(v*width+j);data[k]=r;data[k+1]=g;data[k+2]=b;data[k+3]=255;
    }
  };
  if(i%4===0)rect(0,0,width,height,0,0,0);
  else if(i%4===1){
    rect(0,0,width,height,235,240,251);
    rect(15,48,16,16,50,122,230);rect(245,84,17,17,215,47,53);
    rect(66+i,77,7,7,235,173,41);
  }else{
    rect(0,0,width,height,30,52,67);
    for(let b=0;b<5;b++)rect(10+b*55,(11*i+26*b)%126,26,23,72+b*32,205,162);
    rect(3*i,112,21,22,241,66,99);
  }
  return {width,height,data,at:1000+i*20};
}
function execute(seed=9107,count=64){
  const rows=audit(),frames=Array.from({length:count+4},(_,i)=>fixture(i));
  for(const row of rows){
    let state=(seed+row.id)>>>0;
    const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const decide=createAdviser(row.name,random);
    const times=[],output=[];
    for(let i=0;i<frames.length;i++){
      const t=performance.now(),response=decide(frames[i]),dt=performance.now()-t;
      assert.ok(response.state==='hold'||response.state==='suggest');
      if(response.state==='suggest'){
        assert.ok(['move','keys','click','drag'].includes(response.kind));
        for(const k of ['x','y','x2','y2'])if(response[k]!==undefined){
          assert.ok(Number.isFinite(response[k])&&response[k]>=0&&response[k]<(k[0]==='x'?300:160));
        }
      }
      if(i<4)continue;
      times.push(dt);output.push(response);
    }
    const holds=output.filter(v=>v.state==='hold').length;
    row.probe={seed:(seed+row.id)>>>0,observations:times.length,holds,suggestions:times.length-holds,
      hash:sha(JSON.stringify(output)),ms:distribution(times)};
  }
  return {revision,weights:history.weights,archived:history.platform,
    probes:'Frozen local r6 advisers on four repeating synthetic scene types. Four excluded warmups per profile. No game scores, actions or live attempts.',
    rows};
}
module.exports={audit,execute};
if(require.main===module)console.log(JSON.stringify(execute(),null,2));
