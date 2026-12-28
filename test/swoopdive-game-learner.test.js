'use strict';
require('./helpers/seal');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createBoard}=require('../src/game-board');
const {features,estimate,choose,decode,createAdviser}=require('../src/game-learner');
const {learn,serialize,random}=require('../practice/game-bench/learn-r6.cjs');
const {normalizeSurface,load,width,height}=require('../practice/game-bench/stage.cjs');
const {createGameView}=require('../src/game-view');
const catalog=require('../practice/game-bench/catalog-r6.json');
const models=require('../src/game-policies.json');
const scalar=x=>x;
function frame(at=1){
  return {width:80,height:60,at,data:new Uint8ClampedArray(80*60*4)};
}
test('Grid changes identify a single modified cell, ignore stale memory after a new selection and preserve coordinates',()=>{
  const board=createBoard([4,3],80,60),sample=frame();
  const p=board(sample,x=>x*2+5,y=>y*3+11);
  assert.deepEqual(p.changes,[]);
  assert.equal(p.cells[5].x,65);assert.equal(p.cells[5].y,101);
  sample.at+=45;
  assert.equal(board(sample,scalar,scalar).stableMs,45);
  for(let y=20;y<40;y++)for(let x=20;x<40;x++)sample.data[(y*80+x)*4]=255;
  const b=board(sample,scalar,scalar);
  assert.deepEqual(b.changes,[5]);assert.equal(b.cells[5].change,85);
  assert.deepEqual(b.cells[5].rgb,[255,0,0]);assert.equal(b.stableMs,0);
  assert.deepEqual(createBoard([4,3],80,60)(sample,scalar,scalar).changes,[]);
  for(const shape of [[0,1],[1,1.1],[1],[21,1],[2,19],[null,3],{}])assert.throws(()=>createBoard(shape,80,60));
});
test('Adaptive readback fills all four corners, reverses the GPU scan order and rejects bad shapes',()=>{
  for(const [w,h] of [[width,height],[240,128]]){
    const raw=new Uint8Array(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const k=4*(y*w+x);raw[k]=x<w/2?1:2;raw[k+1]=y<h/2?10:20;raw[k+3]=255;
    }
    const img=normalizeSurface(raw,w,h,new Uint8ClampedArray(width*height*4));
    for(const x of [0,149,150,299])for(const y of [0,79,80,159]){
      const k=4*(y*width+x);assert.deepEqual([...img.subarray(k,k+4)],[x<150?1:2,y<80?20:10,0,255]);
    }
  }
  assert.throws(()=>normalizeSurface(new Uint8Array(8),300,160,new Uint8Array(10)));
});
test('Feedback changes the highest valued action with the image, and evaluation cannot train',()=>{
  const a=frame(),b=frame();b.data.fill(200);
  const m={actions:[{rest:100},{rest:100}],stats:[[0,0],[0,0]],memory:[]};
  for(const [sample,i] of [[a,0],[b,1]]){
    const {v}=features(sample);learn(m,[{v,a:i}],1);learn(m,[{v,a:1-i}],-.5);
  }
  const after=decode(serialize(m)),saved=JSON.stringify(after);
  for(const [sample,i] of [[a,0],[b,1]]){
    const f=features(sample),r=estimate(after,f.v);
    assert.ok(r.scores[i]>r.scores[1-i]);
    assert.equal(choose(after,f,random(2101)).action,i);
  }
  assert.equal(JSON.stringify(after),saved);
});
test('65 weight sets have matching vocabulary, finite observations and inert action data',()=>{
  assert.equal(models.length,65);
  for(const [i,m] of models.entries()){
    assert.equal(m.name,catalog[i].name);
    assert.equal(m.stats.length,m.actions.length);
    assert.ok(m.stats.every(pair=>pair.every(Number.isFinite)));
    assert.ok(m.memory.length<=80);
    for(const a of m.actions){
      assert.ok(['keys','move','click','drag'].includes(a.kind));
      assert.ok(a.ms>0&&a.ms<1000&&a.rest>=0&&a.rest<3000);
      for(const k of a.keys||[])assert.match(k,/^(left|right|up|down|space|[a-z])$/);
      for(const x of [a.x,a.x2])if(x!==undefined)assert.ok(x>=0&&x<300);
      for(const y of [a.y,a.y2])if(y!==undefined)assert.ok(y>=0&&y<160);
    }
    assert.equal(createAdviser(m.name)(frame()).state,'hold');
  }
  assert.equal(createAdviser(''),null);
  assert.throws(()=>createAdviser('not in the catalog'));
  assert.throws(()=>features({width,height,data:new Uint8Array(4)}));
});
test('Real renderer through the packed RGB bridge and local game adviser after a dynamic 3D resize',
  {skip:!process.env.SWOOPDIVE_R6_BENCH},async()=>{
    const b=await load(process.env.SWOOPDIVE_R6_BENCH,true),g=b.open(58,933);
    let n=0;
    try{
      const bridge=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,active:()=>true,now:()=>n*50,
        capture:async q=>{
          n++;g.tick(6);
          const raw=g.pixels(.05),bytes=Buffer.alloc(width*height*3);
          for(const i of [0,299,159*300,160*300-1])assert.equal(raw[4*i+3],255);
          for(let i=0,j=0;i<raw.length;i+=4){bytes[j++]=raw[i];bytes[j++]=raw[i+1];bytes[j++]=raw[i+2];}
          return {at:n*50,frame:n,saw:[{...q.ask[0].part,rgb:bytes.toString('base64')}]};
        }});
      let suggested=0;
      for(let i=0;i<157;i++){
        const v=i?await bridge.gameView():await bridge.gameView(0,0,299,159,[],40,[],'Free Kick',[4,3]);
        assert.equal(v.board.cells.length,12);
        assert.equal(v.flow.intervalMs,i?50:0);
        assert.ok(v.flow.cells.length<=24);
        if(v.advice.state==='suggest'){
          suggested++;
          assert.ok(v.advice.x>=0&&v.advice.x<300&&v.advice.y>=0&&v.advice.y<160);
        }
      }
      assert.ok(suggested>0);
      bridge.clear();assert.equal(bridge.valid(),false);
    }finally{g.close();}
  });

test('Tentative fallback rejects unrelated views, negative examples and absent observations',()=>{
  const {alternatives}=require('../src/game-learner');
  const a=frame(),b=frame();b.data.fill(255);
  const x=features(a).v,y=features(b).v;
  const m={actions:[{},{}],memory:[]};
  assert.equal(alternatives(m,x,random(98)),null);
  m.memory.push([x,0,-.4],[y,0,1]);
  assert.equal(alternatives(m,x,random(98)),null);
  m.memory.push([x,1,.2]);
  const r=alternatives(m,x,random(98));
  assert.ok(r.tentative);assert.equal(r.action,1);
  assert.ok(r.value>0&&r.value<1);
  const z=new Uint8Array(x.length).fill(60);
  assert.equal(alternatives(m,z,random(98)),null);
});
