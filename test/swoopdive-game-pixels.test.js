'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decodeGameRGB}=require('../src/game-pixels');
const {createMacNative}=require('../src/native-mac');
const {createGameView}=require('../src/game-view');

const row=Array.from({length:30},(_,i)=>i);
const packed=[9,...row,...Array(9).fill(137)];
const encode=b=>Buffer.from(b).toString('base64');
const source=Buffer.from(Array.from({length:10},()=>row).flat());
test('row encoding is self-contained and equivalent to the original game view',async()=>{
  assert.deepEqual(decodeGameRGB({rgbRows:encode(packed)},10,10),source);
  const changed=[9,...row,128,0,45,46,47,135,...Array(8).fill(137)];
  const d=decodeGameRGB({rgbRows:encode(changed)},10,10);
  for(let i=1;i<10;i++)assert.deepEqual([...d.subarray(i*30+3,i*30+6)],[45,46,47]);
  // Neither returned buffer may share pixels or depend on a preceding frame.
  d.fill(255);
  assert.deepEqual(decodeGameRGB({rgbRows:encode(packed)},10,10),source);
  function read(payload) {
    const v=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>1050,active:()=>true,
      capture:async q=>({frame:1,at:1040,ok:true,saw:[{...q.ask[0].part,...payload}]})});
    return v.gameView(0,0,9,9,[],20,[[0,0,9,9,0,1,2,0,1,2]]);
  }
  assert.deepEqual(await read({rgbRows:encode(packed)}),await read({rgb:encode(source)}));
});
test('truncated, ambiguous, out-of-bounds or cross-row packets cannot create an observation',()=>{
  for(const b of [[],[137,...packed],[10,...row,0,0,0,...packed],[9,1,2,3],packed.slice(0,-1),
      [...packed,0],[9,...row,138,...packed.slice(31)],[9,...row,5,0,0,0,128]])
    assert.throws(()=>decodeGameRGB({rgbRows:encode(b)},10,10));
  for(const v of [null,1,{},'',encode(packed)+'?','!!!!',encode(source),'z'.repeat(1e6)])
    assert.throws(()=>decodeGameRGB({rgbRows:v},10,10));
  assert.throws(()=>decodeGameRGB({rgb:encode(source),rgbRows:encode(packed)},10,10));
  for(const [w,h] of [[0,0],[3,12],[10,181],[321,100],[NaN,10],[11.3,17]])
    assert.throws(()=>decodeGameRGB({rgbRows:encode(packed)},w,h));
});
test('only foreground Mac game requests opt in to row packing',async()=>{
  const calls=[];
  const mac=createMacNative({helper:{call:async(cmd,args)=>{calls.push({cmd,args});return {ok:true};}}});
  await mac.eyes({pid:42,after:1,game:true});
  await mac.eyes({pid:42,after:2,rowPack:1});
  assert.equal(calls[0].args.rowPack,1);
  assert.equal(calls[1].args.rowPack,undefined);
  assert.equal(calls[0].args.pid,42);
});
