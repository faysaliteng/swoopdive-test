'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPaddle}=require('../app/lib/paddle');
const width=320,height=180;
function sample(seq,opts={}){
  const {paddle=160,x=235+seq*2,y=35+seq*3,t=seq*16,extra=false,noise=false}=opts;
  const pixels=Buffer.alloc(width*height*4);
  const gold=0xf4b81eff,cyan=0x1cbef2ff;
  function paint(x0,y0,w,h,color){
    for(let row=y0;row<y0+h;row++)for(let col=x0;col<x0+w;col++)
      pixels.writeUInt32BE(color,4*(width*row+col));
  }
  pixels.fill(Buffer.from([14,30,50,255]));
  if(noise){
    paint(0,0,180,24,cyan);paint(180,0,140,24,gold);
    paint(0,175,160,1,gold);paint(160,175,160,1,cyan);
  }
  if(paddle!==null)paint(paddle-22,164,44,8,cyan);
  if(extra)paint(44,55,12,12,gold);
  if(x!==null){
    for(let j=-7;j<=7;j++)for(let i=-7;i<=7;i++)
      if(i*i+j*j<49)paint(x+i,y+j,1,1,gold);
  }
  return {seq,t,rgba:pixels.toString('base64')};
}
function route(props){
  const c=createPaddle();
  return [1,2,3,4,5,6].map(i=>c.frame(sample(i,props(i))));
}
test('Real catch-x waits for motion, steers both ways and stays centered',()=>{
  const right=route(()=>({})),left=route(i=>({x:90-2*i}));
  assert.deepEqual(right.slice(0,2),[0,0]);
  assert.equal(right[5],1);assert.equal(left[5],-1);
  assert.deepEqual(route(()=>({x:160})),[0,0,0,0,0,0]);
  assert.deepEqual(route(()=>({x:224,y:36})),[0,0,0,0,0,0]);
});
test('The score and ruler have no role in target or paddle detection',()=>{
  assert.deepEqual(route(()=>({noise:true})),route(()=>({})));
  assert.deepEqual(route(()=>({x:null,noise:true})),[0,0,0,0,0,0]);
  assert.deepEqual(route(()=>({paddle:null,noise:true})),[0,0,0,0,0,0]);
});
test('Uncertain pixels and long gaps release immediately and require fresh evidence',()=>{
  for(const obscured of [{x:null},{paddle:null},{extra:true},{x:60},{t:1000}]){
    const c=createPaddle();
    let d;
    for(let i=1;i<=5;i++)d=c.frame(sample(i));
    assert.equal(d,1);
    assert.equal(c.frame(sample(6,obscured)),0);
    assert.equal(c.frame(sample(8,{t:obscured.t?1016:128})),0);
  }
});
test('Sequence and capture time advance independently, with skipped frames allowed',()=>{
  const c=createPaddle(),s=sample(1,{t:0});
  assert.equal(c.frame(s),0);
  assert.throws(()=>c.frame(s),/Invalid/);
  assert.throws(()=>c.frame({...s,seq:2}),/Invalid/);
  assert.throws(()=>c.frame({...s,t:100}),/Invalid/);
  assert.equal(c.frame({...s,seq:3,t:10.25}),0);
  assert.throws(()=>c.frame({...s,seq:4,t:9.25}),/Invalid/);
});
test('Malformed counts, extra fields and noncanonical base64 never produce a command',()=>{
  const c=createPaddle(),s=sample(1),v=s.rgba;
  for(const p of [null,[],{}, {...s,goal:3},{...s,seq:0},{...s,seq:1.5},
    {...s,seq:Number.MAX_SAFE_INTEGER+1},{...s,t:Infinity},{...s,t:NaN},{...s,t:-.1},
    {...s,t:'16'},{...s,rgba:null},{...s,rgba:v.slice(1)},{...s,rgba:v+'A'},
    {...s,rgba:v.slice(0,-1)+'='},{...s,rgba:' '+v.slice(1)},
    {...s,rgba:v.slice(0,65000)+'α'+v.slice(65001)}]){
    assert.throws(()=>c.frame(p),/Invalid/);
  }
  assert.equal(c.frame(s),0);
});
test('A malformed frame clears history and different sessions never share velocity',()=>{
  const c=createPaddle();
  for(let i=1;i<=4;i++)c.frame(sample(i));
  assert.equal(c.frame(sample(5)),1);
  assert.throws(()=>c.frame({...sample(6),rgba:''}),/Invalid/);
  assert.equal(c.frame(sample(7)),0);
  assert.equal(createPaddle().frame(sample(8)),0);
});
