'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {createGameFlow}=require('../src/game-flow');

const empty={dx:0,dy:0,expansion:0,confidence:0,cells:[]};
function noise(x,y,seed){
  const z=Math.imul(x,602579)+Math.imul(y,985959)+seed;
  const v=Math.imul(z^(z>>>15),0x5bd1e995);
  return (v^(v>>>7))&255;
}
// Inverse-map a fixed textured plane at pixel centers. Nothing about the
// transform, seed or object is passed to the estimator.
function picture(at,{dx=0,dy=0,e=0,seed=139,size=3,width=300,height=160,foreground,pattern}={}){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=4){
    const u=(x+.5-dx-width/2)/(1+e)+width/2;
    const v=(y+.5-dy-height/2)/(1+e)+height/2;
    let c=pattern?pattern(u,v):noise(Math.floor(u/size),Math.floor(v/size),seed);
    if(foreground){
      const i=x-foreground.x,j=y-foreground.y;
      if(i>=0&&j>=0&&i<100&&j<70)c=noise(i>>1,j>>1,41236894);
    }
    data[k]=data[k+1]=data[k+2]=c;
    data[k+3]=255;
  }
  return {at,width,height,data};
}
function close(got,want,limit=.01){
  assert.ok(Math.abs(got-want)<limit,got+' should be within '+limit+' of '+want);
}
function check(result,w=300,h=160){
  const {dx,dy,confidence,expansion,cells}=result;
  assert.ok([dx,dy,confidence,expansion].every(Number.isFinite));
  assert.ok(confidence>=0&&confidence<=1&&cells.length<=24);
  for(const c of cells){
    assert.ok([c.dx,c.dy,c.x,c.y,c.confidence].every(Number.isFinite));
    assert.ok(c.x>=0&&c.y>=0&&c.x<w&&c.y<h&&c.confidence>0&&c.confidence<=1);
  }
}
test('apparent displacement follows both signs and an abrupt reversal, even on odd-sized frames',()=>{
  for(const size of [1,3]){
    const f=createGameFlow(),options={size,width:301,height:161};
    const a=picture(0,options);
    assert.deepEqual(f.update(a),empty);
    // Desktop capture reuses memory. The earlier image must remain independent.
    const b=picture(16,{...options,dx:-13,dy:7});
    a.data.fill(0);
    const forward=f.update(b);
    check(forward,301,161);
    assert.ok(forward.confidence>.3);
    close(forward.dx,-13);close(forward.dy,7);close(forward.expansion,0);
    const reverse=f.update(picture(66,options));
    assert.ok(reverse.confidence>.3);
    close(reverse.dx,13);close(reverse.dy,-7);close(reverse.expansion,0);
    const stop=f.update(picture(83,options));
    assert.ok(stop.confidence>.95);
    close(stop.dx,0);close(stop.dy,0);
  }
});
test('radial expansion is a fractional change per frame, independent of translation and elapsed time',()=>{
  for(const e of [.052,-.065]){
    const f=createGameFlow();
    f.update(picture(0));
    const r=f.update(picture(e>0?16:50,{dx:3,dy:-2,e}));
    check(r);assert.ok(r.confidence>.5);
    close(r.expansion,e,.005);close(r.dx,3,.35);close(r.dy,-2,.35);
    for(const c of r.cells){
      // Recover the prior center by subtracting this cell's displacement.
      const errorX=c.dx-3-e*(c.x-c.dx-150),errorY=c.dy+2-e*(c.y-c.dy-80);
      assert.ok(Math.hypot(errorX,errorY)<1.2);
    }
  }
});
test('the foreground can cross the pan and keeps its own displacement',()=>{
  const f=createGameFlow();
  f.update(picture(0,{foreground:{x:80,y:40}}));
  const r=f.update(picture(33,{dx:8,dy:-4,foreground:{x:70,y:46}}));
  check(r);assert.ok(r.confidence>.4);
  close(r.dx,8,.25);close(r.dy,-4,.25);close(r.expansion,0,.003);
  const local=r.cells.filter(c=>Math.hypot(c.dx+10,c.dy-6)<.5);
  assert.ok(local.length>=2);
  assert.ok(local.every(c=>c.x>=70&&c.x<170&&c.y>=46&&c.y<116));
  // A single object does not prove motion of the scene.
  f.reset();
  f.update(picture(0,{pattern:()=>20,foreground:{x:20,y:5}}));
  const r2=f.update(picture(20,{pattern:()=>20,foreground:{x:30,y:8}}));
  assert.ok(r2.cells.length>0);
  assert.equal(r2.confidence,0);
});
test('no invented displacement on blank, repeated, straight-edge or entirely hidden images',()=>{
  for(const pattern of [()=>70,x=>x>120?100:200,(x,y)=>((x>>2)^(y>>2))&1?200:10]){
    const f=createGameFlow();
    f.update(picture(0,{pattern}));
    assert.deepEqual(f.update(picture(17,{pattern,dx:4})),empty);
  }
  const f=createGameFlow();
  for(const at of [0,16]){
    const p=picture(at,{dx:at});
    for(let k=3;k<p.data.length;k+=4)p.data[k]=0;
    assert.deepEqual(f.update(p),empty);
  }
});
test('duplicate and stale frames, scene cuts, gaps, resize, reset and invalid buffers break continuity safely',()=>{
  const f=createGameFlow();
  f.update(picture(100));
  for(const at of [100,99])assert.deepEqual(f.update(picture(at,{seed:44})),empty);
  close(f.update(picture(120,{dx:6})).dx,6);
  const cut=picture(140,{seed:424242});
  assert.deepEqual(f.update(cut),empty);
  close(f.update(picture(160,{seed:424242,dx:-8})).dx,-8);
  assert.deepEqual(f.update({...cut,at:500}),empty);
  assert.deepEqual(f.update(picture(520,{width:270})),empty);
  f.reset();
  assert.deepEqual(f.update(picture(0,{width:270})),empty);
  for(const frame of [null,{...cut,at:NaN},{...cut,width:1},{...cut,data:cut.data.subarray(1)}]){
    assert.deepEqual(f.update(frame),empty);
    assert.deepEqual(f.update(cut),empty);
  }
});
test('bounded work on dense 300×160 captures',t=>{
  const f=createGameFlow(),frames=[picture(0),picture(0,{dx:8,dy:-4})];
  const times=[];
  for(let i=0;i<115;i++){
    const input={...frames[i%2],at:i*16};
    const begin=performance.now(),r=f.update(input),end=performance.now();
    if(i>=15)times.push(end-begin);
    check(r);
    if(i)close(r.dx,i%2?8:-8);
  }
  times.sort((a,b)=>a-b);
  // Keep hardware speed out of correctness assertions on shared CI hosts.
  t.diagnostic('Flow update only, 100 pairs, median '+times[49].toFixed(3)+' ms, p95 '+times[94].toFixed(3)+' ms');
});

// Optional offline smoke test. Point SWOOPDIVE_FLOW_BENCH at the trusted,
// pinned checkout described in practice/game-bench/README.md. The existing
// loader verifies its digests. No policies, inputs or model replies are used.
if(process.env.SWOOPDIVE_FLOW_BENCH)test('pinned WebGL frames separate a standing camera from automatic forward travel',async t=>{
  const {load,width,height}=require('../practice/game-bench/stage.cjs');
  const bench=await load(process.env.SWOOPDIVE_FLOW_BENCH,true);
  for(const id of [51,52,53]){
    const g=bench.open(id-1,37),flow=createGameFlow(),results=[];
    try{
      for(let i=0;i<24;i++){
        g.tick(6);
        const data=g.pixels(.05);
        const r=flow.update({at:50*i,width,height,data});
        check(r);
        if(i)results.push(r);
      }
    }finally{g.close();}
    const active=results.filter(r=>r.confidence>.3&&r.expansion>.005);
    const reliable=results.filter(r=>r.confidence>.3);
    t.diagnostic(g.name+' reliable '+reliable.length+'/23, positive expansion '+active.length+'/23');
    assert.ok(reliable.length>=16);
    assert.ok(id===51?active.length<=2:active.length>=15);
  }
});
