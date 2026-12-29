'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createDecision,createBoxDecision}=require('../src/visual-decision');
const {observe}=require('../practice/forecast-study.cjs');

const frame=at=>({width:320,height:180,at});
const sample=(x,y=75,extra={})=>({state:'tracking',x,y,w:16,h:16,confidence:.92,...extra});
function held(a){
  assert.equal(a.action,'hold');
  for(const key of ['x','y','px','py','vx','vy'])assert.ok(!(key in a),key);
}
function warm(){
  const q=createDecision();
  for(let i=0;i<36;i++)q.update(sample(30+4*i),frame(16*i),75);
  return q;
}

test('the first reversal, an abrupt stop, and a right-angle turn break the previous fit',()=>{
  const reversed=warm().update(sample(166),frame(576),75);
  assert.equal(reversed.action,'aim');
  assert.ok(reversed.px<166 && reversed.vx<0);
  const turned=warm().update(sample(170,79),frame(576),75);
  assert.equal(turned.action,'aim');
  assert.ok(Math.abs(turned.px-170)<1 && turned.py>87);
  for(const speed of [1,2,4]){
    const q=createDecision();
    for(let i=0;i<36;i++)q.update(sample(30+speed*i),frame(16*i),100);
    const stop=30+speed*35;
    for(let i=36;i<55;i++){
      const a=q.update(sample(stop),frame(16*i),100);
      if(i===36)continue;
      assert.equal(a.action,'aim');
      assert.ok(Math.abs(a.px-stop)<.01,'stationary target moved');
    }
  }
});

test('unexpected timing, a new size or weak identity must never retain a fitted arc',()=>{
  for(const flags of [{ambiguous:true},{identityUncertain:true},{hidden:true},{occluded:true},
    {visible:false},{confidence:.59},{state:'ambiguous'},{state:'lost'},{w:500},{h:0}]){
    const q=warm();
    held(q.update(sample(174,75,flags),frame(576),70));
    held(q.update(sample(160),frame(592),70));
    held(q.update(sample(155),frame(608),70));
    assert.equal(q.update(sample(150),frame(624),70).action,'aim');
  }
  for(const [at,x,delay] of [[576,174,-1],[576,174,NaN],[560.01,174,70],[561,250,70],[811,174,70]]){
    const q=warm();
    held(q.update(sample(x),frame(at),delay));
    held(q.update(sample(x),frame(at+16),70));
  }
  const q=warm();
  held(q.update(sample(174),{...frame(576),height:200},70));
  held(q.update(sample(178),frame(592),70));
});

test('pixel-only crossings and occlusion suppress forecasts, including the split after overlap',()=>{
  for(const mode of ['crossing','occlusion']){
    const items=observe(mode,5913,60);
    const q=createDecision();
    let blocked=0,live=0,resumed=0;
    for(const s of items.samples){
      const answer=q.update(s.seen,frame(s.at),72);
      if(s.hidden||s.unresolved){
        held(answer);
        blocked++;
      }else if(answer.action==='aim'){
        live++;
        if(blocked)resumed++;
      }
    }
    assert.ok(blocked>15 && live>50);
    assert.equal(resumed>0,mode==='occlusion');
  }
});

test('a changing deadline on a curved raster path stays useful across gaps',()=>{
  const point=at=>({x:160+67*Math.sin(at*.0054),y:87+42*Math.cos(at*.004482)});
  const q=createDecision();
  let hits=0,checked=0;
  for(let i=0,at=0;i<200;i++,at+=[15,18,16,50,17,14,16,18][i%8]){
    const p=point(at),lead=[30,120,67,115,142][i%5];
    const a=q.update(sample(Math.round(p.x),Math.round(p.y)),frame(at),lead);
    if(i<30)continue;
    checked++;
    if(a.action!=='aim')continue;
    assert.equal(a.horizonMs,lead);
    const goal=point(at+lead);
    if(Math.hypot(a.px-goal.x,a.py-goal.y)<=7)hits++;
  }
  assert.ok(hits>checked*.75,'within 7 px on '+hits+'/'+checked+' deadlines');
});

test('only an explicitly reflecting practice board projects through the boundary',()=>{
  for(const reflectEdges of [false,true]){
    const q=createDecision({reflectEdges});
    let last;
    for(let i=0;i<=38;i++)last=q.update(sample(113+i*5),frame(i*18),95);
    if(!reflectEdges){held(last);continue;}
    assert.equal(last.action,'aim');
    assert.ok(last.px<last.x && last.px>=8 && last.px<=312);
    for(let i=39;i<58;i++){
      const x=624-(113+i*5);
      const next=q.update(sample(i===39?308:x),frame(i*18),95);
      if(next.action==='aim')assert.ok(next.px>=8&&next.px<=312);
    }
  }
});

test('a selected detector box cannot use hidden observations or transfer an uncertain identity',()=>{
  const box={x:70,y:50,w:16,h:16,id:7,score:.9};
  for(const flags of [{hidden:true},{occluded:true},{visible:false},{identityUncertain:true},{ambiguous:true}]){
    const lane=createBoxDecision(320,180);
    assert.equal(lane.select([{...box,...flags}],75,55,0,10),false);
    assert.ok(lane.select([box],75,55,0,10));
    for(let i=1;i<=18;i++)lane.update([box],16*i,16*i+9,50);
    held(lane.update([{...box,...flags}],304,313,50));
    held(lane.update([box],320,329,50));
    if(flags.ambiguous||flags.identityUncertain)assert.equal(lane.update([box],336,345,50).why,'select a new box');
  }
});

test('standalone browser and Node builds produce the same plans without model dependencies',()=>{
  const realm=vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../src/visual-decision'),'utf8'),realm);
  const policies=[createDecision(),realm.GlintDecision.createDecision()];
  for(let i=0;i<90;i++){
    const plans=policies.map(q=>q.update(sample(150+50*Math.cos(.09*i)),frame(i*17),50+i%100));
    assert.deepEqual(plans[0],JSON.parse(JSON.stringify(plans[1])));
  }
});

test('short, fast arrivals stay inside both exact and inset reflecting boundaries',()=>{
  for(const inset of [0,4])for(const direction of [1,-1]){
    const q=createDecision({reflectEdges:true});
    const position=at=>{
      const edge=8+inset;
      const x=edge+Math.abs(112-edge-.32*at);
      return direction>0?x:320-x;
    };
    let hits=0,eligible=0;
    for(let i=0;i<36;i++){
      const at=i*16,lead=[48,52,54][i%3];
      const x=Math.round(2*position(at))/2;
      const plan=q.update(sample(x),frame(at),lead);
      if(i<5)continue;
      eligible++;
      if(plan.action==='aim'){
        assert.ok(plan.px>=8 && plan.px<=312);
        if(Math.abs(plan.px-position(at+lead))<=7)hits++;
      }
    }
    assert.ok(hits>=eligible-2,'lost the turn or retained a false velocity');
  }
});

test('near-wall correction cannot create a bounce or a lead on an ordinary stationary target',()=>{
  for(const reflectEdges of [true,false]){
    const q=createDecision({reflectEdges});
    for(let i=0;i<35;i++){
      const a=q.update(sample(10),frame(i*17),[35,50,100,150][i%4]);
      if(i<2)continue;
      assert.equal(a.action,'aim');
      assert.ok(Math.abs(a.px-10)<1e-6 && Math.abs(a.py-75)<1e-6);
    }
  }
});
