'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const path=require('node:path');
const {createArcade}=require('../app/lib/arcade');

// Generated 320 x 180 playfield, inert pipes. Exercise the real paddle reader.
const frames=Array.from({length:6},(_,i)=>{
  const pixels=Buffer.alloc(320*180*4,Buffer.from([14,30,50,255]));
  function paint(x,y,w,h,rgba){
    for(let j=y;j<y+h;j++)for(let k=x;k<x+w;k++)pixels.writeUInt32BE(rgba,4*(320*j+k));
  }
  paint(138,164,44,8,0x1cbef2ff);
  paint(228+2*i,32+i*3,13,13,0xf4b81eff);
  return {seq:i+1,t:16*(i+1),rgba:pixels.toString('base64')};
});
const initial={rain:true,brave:'playing',hits:0,attempts:0,frames:0,steered:0,directions:0,stale:0};
const metric=n=>n?{n,p50:n===1?3:2,p95:3,p99:3,extra:'private'}:{n:0};
function fixture(count=0,stage='playing'){
  const child=new EventEmitter(),replies=[],killed=[];
  child.stdout=new EventEmitter();
  child.stdin=new EventEmitter();
  child.stdin.write=line=>replies.push(line);
  child.kill=signal=>killed.push(signal);
  const game=createArcade({platform:'darwin',executable:path.resolve('mock','SwoopDive'),
    available:()=>true,spawn:()=>child});
  assert.equal(game.start({tool:'rain',confirmed:true}).ok,true);
  const send=data=>child.stdout.emit('data',JSON.stringify(data)+'\n');
  send({...initial,brave:stage});
  frames.slice(0,count).forEach(send);
  assert.equal(replies.length,count);
  const end={...initial,hits:1,attempts:1,frames:count,local:true,finalScore:true,
    result:'round complete',camera:{complete:count+1,unrecognized:0,replaced:0},
    captureToKeyMs:metric(0),roundTripMs:metric(count)};
  function finish(data){
    send(data);
    child.emit('close');
    return game.state();
  }
  return {game,end,send,finish,replies,killed};
}
function refused(x,msg){
  const out=x.finish(msg);
  assert.equal(out.result,'invalid helper report');
  assert.equal(x.killed.length,1);
  assert.notEqual(out.finalScore,true);
}

test('Raincatch reconciles steers and stale replies without publishing private diagnostic fields',()=>{
  const x=fixture(6);
  const nonzero=x.replies.filter(line=>!line.endsWith(' 0\n')).length;
  assert.ok(nonzero>=2);
  // One stale reply and another stale capture before the terminal score.
  const out=x.finish({...x.end,steered:nonzero-1,directions:1,stale:2,
    captureToKeyMs:metric(1),camera:{complete:10,unrecognized:1,replaced:1,extra:'private'},
    cursor:{seen:true,moves:3,waves:1,extra:'private'},futureDispatchCounter:17,extra:'private'});
  assert.equal(out.result,'round complete');
  assert.equal(out.finalScore,true);
  assert.equal(out.p95,3);
  assert.deepEqual(out.camera,{complete:10,unrecognized:1,replaced:1});
  assert.deepEqual(out.cursor,{seen:true,moves:3,waves:1});
  assert.equal(out.futureDispatchCounter,undefined);
  assert.doesNotMatch(JSON.stringify(out),/private/);
});

test('A complete score requires an additional readable image and verified timing samples',()=>{
  for(const edit of [
    {finalScore:false},{local:false},{hits:2},{attempts:2},{frames:0},{brave:'menu'},
    {result:'target reached'},{camera:undefined},{camera:{complete:1,unrecognized:0}},
    {camera:{complete:2,unrecognized:1}},{camera:{complete:2,unrecognized:0,replaced:1}},
    {camera:{complete:4,unrecognized:-1}},{camera:{complete:3,unrecognized:0,replaced:1.5}},
    {stale:2},{unanswered:1},{unanswered:0,staleAtRead:0,staleAtReply:1,staleAtDispatch:0},
    {unanswered:0,staleAtRead:1,staleAtReply:0,staleAtDispatch:0,stale:1},{captureToKeyMs:undefined},{roundTripMs:undefined},{roundTripMs:metric(0)},{roundTripMs:metric(2)},
    {roundTripMs:{...metric(1),p95:'3'}},{roundTripMs:{...metric(1),p50:4}},
    {roundTripMs:{...metric(1),p99:10000}},{captureToKeyMs:metric(1)},
    {captureToKeyMs:{n:0,p95:3}},{steered:1,directions:1,captureToKeyMs:metric(1)},
  ]) {
    const x=fixture(1);
    refused(x,{...x.end,...edit});
  }
  const x=fixture(1);
  const out=x.finish(x.end);
  assert.equal(out.finalScore,true);
  assert.equal(out.p95,undefined);
});

test('Raincatch cannot rewind phases, reinterpret a numbered image or invent progress',()=>{
  for(const msg of [
    {...initial,brave:'address'}, {...initial,finalScore:true}, {...initial,local:true},
    {...initial,seq:7}, {...initial,rgba:'unused'}, {...initial,attempts:1,hits:1},
  ]) refused(fixture(),msg);
  const pre=fixture(0,'menu');
  refused(pre,frames[0]);
  assert.equal(pre.replies.length,0);
  refused(fixture(1),initial);
  const held=fixture(6);
  refused(held,{...initial,frames:6});
  refused(fixture(6),{...initial,frames:6,steered:1,directions:0,stale:5});
  const progressed=fixture(6);
  const active=progressed.replies.filter(line=>!line.endsWith(' 0\n')).length;
  progressed.send({...initial,frames:6,steered:active,directions:1,attempts:1});
  assert.equal(progressed.game.state().steered,active);
  refused(progressed,{...initial,frames:6,steered:active,directions:2,attempts:1});
});

test('Raincatch retains an early refusal and a final interrupted command without crediting a finish',()=>{
  const x=fixture(0,'permissions');
  const error=x.finish({...initial,brave:'permissions',local:true,finalScore:false,
    result:'device control unavailable',camera:{},captureToKeyMs:metric(0),roundTripMs:metric(0)});
  assert.equal(error.result,'device control unavailable');
  const y=fixture(1);
  const partial={...y.end,hits:0,attempts:0,result:'focus lost',finalScore:false,roundTripMs:metric(0)};
  assert.equal(y.finish(partial).result,'focus lost');
  refused(fixture(2),{...partial,frames:2,camera:{complete:2,unrecognized:0}});
});

test('The three expiry counters match the unexpired frame and final score counts',()=>{
  const x=fixture(1);
  const out=x.finish({...x.end,camera:{complete:3,unrecognized:0,replaced:0},
     unanswered:0,stale:1,staleAtRead:1,staleAtReply:0,staleAtDispatch:0});
  assert.equal(out.result,'round complete');
  assert.equal(out.staleAtRead,1);
  assert.equal(out.staleAtDispatch,0);
});
