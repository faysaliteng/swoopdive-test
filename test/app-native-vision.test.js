'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fromPage,forkKind}=require('../tiny/js/main-frame');
const {createNativeVision,decodeRows}=require('../app/lib/native-vision');
const {createVisionHost}=require('../app/lib/vision-host');
const tick=()=>new Promise(setImmediate);
const frame=()=>new Uint8Array(320*180*4).fill(193);
test('the native top-level settings page has a window-bound frame identity',()=>{
  const c={getURL:()=> 'ui://localhost/app/ui/index.html?os=mac',mainFrame:{},frameKey:'private'};
  for(const base of ['ui://localhost','http://ui.localhost']){
    const msg={url:base+'/app/ui/index.html?glass=solid',frameKey:'private'};
    assert.equal(fromPage(c,msg),c.mainFrame);
    assert.equal(c.mainFrame.url,msg.url);
    for(const bad of [{frameKey:'other'},{frameKey:null},{url:'https://example.com/app/ui/index.html'},
      {url:base+'/app/ui/box.html'}, {url:base+'.example.com/app/ui/index.html'},
      {url:base+'/app/ui/index.html/../other.html'},{url:[msg.url]}]){
      assert.notEqual(fromPage(c,{...msg,...bad}),c.mainFrame);
    }
    assert.notEqual(fromPage({...c,getURL:()=>base+'/app/ui/box.html'},msg),c.mainFrame);
  }
});
test('native detection never starts the speech engine and rejects unknown workers',()=>{
  assert.equal(forkKind('voice-worker.js'),'ears');
  assert.equal(forkKind('talk-worker.js'),'mouth');
  assert.equal(forkKind('vision-worker.js'),'vision');
  for(const name of ['worker.js','vision-worker.js.bak','./talk-worker.js'])assert.throws(()=>forkKind(name));
});
test('the native broker validates bounded output and maps only model class IDs',()=>{
  const row=[74,.91,15,20,40,42];
  assert.deepEqual(decodeRows([row]),[{label:'clock',score:.91,x:15,y:20,w:40,h:42}]);
  for(const x of [null,Array(25).fill(row),[[]],[[999,.91,15,20,40,42]],[[74,NaN,1,1,3,3]],
     [[74,.9,300,20,40,42]],[[74,.9,-1,20,40,42]],[[74,.9,15,20,0,42]]])assert.throws(()=>decodeRows(x));
});
test('one frame is in flight, Stop drops a late reply and wipes the old buffer',async()=>{
  const sent=[];let finish;
  const channel=async(op,id)=>{
    sent.push([op,id]);
    if(op!=='detect')return true;
    return new Promise(resolve=>{finish=resolve;});
  };
  const host=createVisionHost(()=>createNativeVision(channel));
  const first=frame(),answer=host.detect(first);
  await tick();
  assert.equal((await host.detect(frame())).ok,false);
  host.stop();
  assert.equal((await answer).ok,false);
  finish([[74,.91,15,20,40,42]]);
  await tick();
  assert.ok(first.every(x=>x===0));
  const second=host.detect(frame());
  await tick();finish([[74,.91,15,20,40,42]]);
  const result=await second;
  assert.equal(result.ok,true);assert.equal(result.boxes[0].label,'clock');
  host.stop();await tick();
  assert.deepEqual(sent.map(([op])=>op),['begin','detect','stop','begin','detect','stop']);
  assert.notEqual(sent[0][1],sent[3][1]);
});
test('CPU worker failure stays local, releases frames and leaves no pending result',async()=>{
  for(const bad of [async()=>false,async op=>{if(op==='detect')throw Error('unavailable');return true;}]){
    const host=createVisionHost(()=>createNativeVision(bad));
    const input=frame();
    assert.equal((await host.detect(input)).ok,false);
    assert.ok(input.every(n=>!n));host.stop();
  }
});

test('the floating bar authenticates only its own top-level document',()=>{
  const base='ui://localhost/app/ui/';
  const bar={getURL:()=>base+'box.html?glass=solid',mainFrame:{},frameKey:'bar-only'};
  const valid={url:base+'box.html',frameKey:'bar-only'};
  assert.equal(fromPage(bar,valid),bar.mainFrame);
  for(const msg of [
    {...valid,url:base+'index.html'}, {...valid,url:base+'box.html/../index.html'},
    {...valid,url:base+'rain.html'}, {...valid,frameKey:'settings-only'}, {...valid,frameKey:null},
    {...valid,url:'https://example.test/app/ui/box.html'}, {...valid,url:[valid.url]},
  ])assert.notEqual(fromPage(bar,msg),bar.mainFrame);
  assert.notEqual(fromPage({...bar,getURL:()=>base+'index.html'},valid),bar.mainFrame);
});
