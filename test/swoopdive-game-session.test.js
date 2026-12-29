'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {computer}=require('./helpers/computer');
const {toolsForPlatform,instructions}=require('../src/live-loop');
const {gameCoordinates}=require('../src/game-view');
const {toScreen}=require('../src/scene');

function fixture({changeAt=Infinity,stale=false,platform='win32'}={}){
  let time=1000,frame=0;
  const views=[],actions=[],captures=[];
  const native={eyes:async q=>{
    captures.push(q);
    const part=q.ask[0].part,{sampleW:w,sampleH:h}=part;
    const bytes=Buffer.alloc(w*h*3);
    for(let j=70;j<90;j++)for(let i=42+frame*3;i<60+frame*3;i++)bytes[(j*w+i)*3+1]=255;
    time+=16;
    return {ok:true,at:time-(stale?130:0),frame:++frame,gameWindow:frame>=changeAt?'another':'first',
      saw:[{...part,rgb:bytes.toString('base64')}]};
  },hand:async q=>{actions.push(q);return {ok:true};}};
  const pc=computer({native,deps:{platform,now:()=>time,onGameFrame:f=>views.push(f)}});
  async function play(program){
    await pc.begin('Play this local practice game');
    try{return await pc.do('react',{when:'program',program,ms:3000});}
    finally{await pc.end();}
  }
  return {views,actions,captures,pc,play};
}
const opening='let a=gameView(0,0,299,159,[[51,80]],40); ';
const follow=opening+'for(let i=0;i<10;i++){a=gameView(); if(a.targets[0].state==="aim")move(a.targets[0].px,a.targets[0].py)} return a.targets[0].state';
for (const platform of ['darwin','win32']) {
test(platform + ' realtime sends the tool and returns tracking results to the same model turn',async()=>{
  const w=fixture({platform}),r=await w.play(follow);
  const options=w.pc.sessionOptions;
  assert.match(options.instructions,/gameView/);
  assert.deepEqual(options.tools.filter(t=>t.name==='react').map(t=>t.parameters.properties.when.enum),[['program']]);
  for(const platform of ['ios','android','linux']){
    assert.ok(!toolsForPlatform(platform).some(t=>t.name==='react'));
    assert.doesNotMatch(instructions({platform}),/gameView/);
  }
  assert.ok(r.ok,r.reason);
  assert.match(r.note,/11 frames, 9 aims, 2 holds/);
  assert.equal(w.captures.length,11);
  assert.ok(w.captures.every((q,i)=>q.pid===7&&q.game&&q.gameWindow===(i?'first':undefined)));
  assert.deepEqual(w.actions.filter(q=>q.do==='move').map(q=>[q.x,q.y,q.pid,q.game,q.gameWindow]),
    w.views.slice(2).map(a=>[Math.round(a.targets[0].px),80,7,true,'first']));
  assert.deepEqual(w.actions.filter(q=>q.do==='move').map(q=>q.gameFrame),w.views.slice(2).map(v=>v.frame));
  assert.equal(w.actions.at(-1).do,'off');
  assert.ok(!('gameFrame' in w.actions.at(-1)));
});
test(platform + ' a stale frame, all selected targets on hold, a switch within the same app, or a pointer outside the board cancels input',async()=>{
  for(const [opts,source,reason] of [[{stale:true},follow,/stale/i],[{changeAt:3},follow,/window changed/i],
    [{},opening+'click(20,20)',/held/],[{},opening+'gameView();gameView();click(300,80)',/outside/]]){
    const w=fixture({...opts,platform}),r=await w.play(source);
    assert.equal(r.ok,false,r.note);
    assert.match(r.reason,reason);
    assert.ok(w.actions.length&&w.actions.every(q=>q.do==='off'));
  }
});
}
test('regions share one sample, omit empty coordinates, and are recomputed for each frame',async()=>{
  const w=fixture(),r=await w.play('let v=gameView(0,0,299,159,[],40,[[0,0,299,159,0,180,0,50,255,50],[0,0,5,5,20,20,20,255,255,255]]); gameView(); return v.regions[0].count');
  assert.ok(r.ok,r.reason);assert.equal(w.captures.length,2);
  assert.deepEqual(w.views[0].regions,[{count:360,x:50.5,y:79.5,minX:42,maxX:59,minY:70,maxY:89},{count:0}]);
  assert.equal(w.views[1].regions[0].x,53.5);
  for(const args of ['[[0,0,300,70,0,0,0,200,200,200]]','[[1,2,3,4,1,200,3,100,100,100]]','[4]']){
    const b=fixture(),bad=await b.play('gameView(0,0,299,159,[],50,'+args+')');
    assert.equal(bad.ok,false); assert.equal(b.captures.length,0);
  }
});
test('grid coordinates use the last real pixel and round-trip asymmetric display scales and padding',()=>{
  const meta={width:820,height:510,originX:-1600,originY:-100,pointsWidth:1600,pointsHeight:900,pad:{left:10,right:10,top:5,bottom:5}};
  for(const coords of ['px','k1000']){
    const m=gameCoordinates(meta,coords,(x,y)=>toScreen(x,y,meta,coords));
    const middle=m.toSeen({x:-800,y:350});
    assert.deepEqual(m.point(middle.x,middle.y),{x:-800,y:350});
    const edge=m.toSeen({x:0,y:800});
    assert.deepEqual(m.point(edge.x,edge.y),{x:-1,y:799});
  }
});
