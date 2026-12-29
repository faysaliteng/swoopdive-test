'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');

// Synthetic RGBA crops. No renderer, user session, keyboard or network.
function paint(f,x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const p=(300*j+i)*4;
    f.data[p]=r;f.data[p+1]=g;f.data[p+2]=b;f.data[p+3]=255;
  }
  return f;
}
function frame(r,g,b){
  return paint({width:300,height:160,data:new Uint8ClampedArray(300*160*4),at:0},0,0,300,160,r,g,b);
}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function press(a,keys){
  assert.equal(a.state,'suggest');assert.equal(a.kind,'keys');
  assert.equal(a.tentative,true);assert.ok(a.ms>=25&&a.ms+a.rest<=200);
  assert.deepEqual(a.keys,keys);
}
function road(dx=0,size=46){
  const f=frame(176,209,225);
  for(let y=72;y<150;y++){
    const w=2*(y-55);
    paint(f,Math.round(150+dx-w*.75),y,w,1,80,80,82);
  }
  return paint(f,150-size/2,104,size,10,218,14,24);
}
function rail(){
  const f=frame(136,139,145);
  for(let i=0;i<5;i++)paint(f,107,110+i*8,86,3,111,71,42);
  return paint(f,144,97,12,10,46,116,200);
}
function barrier(high){
  const f=rail();
  for(let x=138;x<162;x+=6){
    if(high){
      paint(f,x,80,3,8,198,150,22);paint(f,x+3,80,3,8,27,22,18);
    }else{
      paint(f,x,92,3,4,190,20,40);paint(f,x+3,92,3,4,219,218,217);
    }
  }
  return f;
}
function course(){
  const f=frame(201,212,226);
  paint(f,126,24,48,128,227,224,228);
  return paint(f,145,97,10,10,235,186,78);
}
test('An absent lock, stale crop, changed shape or return from a long pause cannot issue a key',()=>{
  for(const [name,f] of [['Coast Race',road()],['Rail Runner',barrier(false)],['Sky Marble',course()]]){
    const decide=createAdviser(name);
    held(decide(f));held(decide({...f,at:80},false));
    held(decide({...f,at:80}));held(decide({...f,at:300}));
    held(decide({...f,at:400,width:160,height:300}));
    held(decide({...f,at:500}));held(decide({...f,at:600,data:f.data.slice(1)}));
  }
});
test('Uniform and transparent views cannot activate a practice profile',()=>{
  for(const name of ['Coast Race','Rail Runner','Sky Marble']){
    const decide=createAdviser(name),blank=frame(201,212,226);
    held(decide(blank));held(decide({...blank,at:75}));
    const f=frame(81,80,83);
    f.data.fill(0);held(decide({...f,at:150}));held(decide({...f,at:225}));
  }
});
test('Mirrored lane errors steer the red car toward the marked lane, with no command on a lost road',()=>{
  for(const [dx,keys] of [[-12,['up','left']],[0,['up']],[12,['up','right']]]){
    const decide=createAdviser('Coast Race'),f=road(dx);
    held(decide(f));press(decide({...f,at:100}),keys);
    const hidden=paint(road(dx),100,104,100,10,80,80,82);
    held(decide({...hidden,at:200}));held(decide({...f,at:300}));
  }
});
test('A visible lead vehicle triggers braking when the camera indicates speed',()=>{
  const decide=createAdviser('Coast Race');
  const f=paint(road(0,36),143,73,14,5,11,15,19);
  held(decide(f));press(decide({...f,at:100}),['down']);
});
test('The rail adviser distinguishes low fences from high striped barriers and avoids duplicate jumps',()=>{
  for(const high of [false,true]){
    const f=barrier(high),decide=createAdviser('Rail Runner');
    held(decide(f));held(decide({...f,at:100},false));
    press(decide({...f,at:175}),[high?'down':'up']);
    held(decide({...f,at:250}));held(decide({...f,at:425}));
  }
});
test('An oncoming windscreen requires two observations and an adjacent open lane',()=>{
  const f=paint(rail(),144,69,12,8,14,21,28);
  const decide=createAdviser('Rail Runner');
  held(decide(f));press(decide({...f,at:90}),['left']);
  const blocked=paint(rail(),117,69,66,8,14,21,28);
  const other=createAdviser('Rail Runner');
  held(other(blocked));held(other({...blocked,at:90}));
});
test('The marble planner needs an actual supporting surface and a recognized player',()=>{
  const f=course(),decide=createAdviser('Sky Marble');
  held(decide(f));press(decide({...f,at:100}),['up']);
  const sky=paint(frame(201,212,226),145,97,10,10,235,186,78);
  held(decide({...sky,at:200}));held(decide({...sky,at:300}));
  const missing=paint(course(),145,97,10,10,227,224,228);
  held(decide({...missing,at:400}));held(decide({...missing,at:500}));
});
test('Early jump uses approach rate, so an unmoving distant fence receives no command',()=>{
  function distant(y){
    const f=rail();
    for(let x=138;x<162;x+=6){
      paint(f,x,y-3,3,4,190,20,40);paint(f,x+3,y-3,3,4,219,218,217);
    }
    return f;
  }
  const moving=createAdviser('Rail Runner'),still=createAdviser('Rail Runner');
  held(moving(distant(75)));press(moving({...distant(90),at:80}),['up']);
  held(still(distant(90)));held(still({...distant(90),at:80}));
});
test('A laterally moving deck must stay under the predicted landing point',()=>{
  function deck(x){
    const f=frame(201,212,226);
    paint(f,120,100,60,35,115,171,226);
    paint(f,x,45,40,55,229,215,187);
    return paint(f,145,97,10,10,235,186,78);
  }
  const away=createAdviser('Sky Marble'),toward=createAdviser('Sky Marble');
  held(away(deck(124)));held(away({...deck(114),at:100}));
  held(toward(deck(114)));press(toward({...deck(124),at:100}),['up']);
});

function railActor(lane=0,partial=false) {
  const x=150+17*lane;
  const f=paint(rail(),144,97,12,10,136,139,145);
  paint(f,x-6,97,12,10,46,116,200);
  if(!partial){
    paint(f,x-6,107,12,3,200,75,35);
    paint(f,x-5,110,10,9,21,30,61);
  }
  return f;
}
function railRig(name='Rail Runner'){
  let seq=0;
  const s={time:1200,live:true};
  const {createGameView}=require('../src/game-view');
  s.view=createGameView({
    point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>s.time,active:()=>s.live,capture:async q=>{
      const part=q.ask[0].part;
      const rgb=Buffer.alloc(300*160*3);
      for(let i=0,k=0;i<rgb.length;i+=3,k+=4){
        rgb[i]=s.frame.data[k];rgb[i+1]=s.frame.data[k+1];rgb[i+2]=s.frame.data[k+2];
      }
      return {at:s.time,frame:++seq,saw:[{...part,rgb:rgb.toString('base64')}]};
    }
  });
  s.read=(f,dt=34)=>{
    s.time+=dt;
    s.frame=f;
    return seq?s.view.gameView():s.view.gameView(0,0,299,159,[],40,[],name);
  };
  return s;
}
test('Rail Runner needs matching cap, shirt, pack and lane on consecutive frames',async()=>{
  for(const kind of ['confirmed','late','hidden','single','crossing','duplicate']){
    const s=railRig();
    function cab(lane,partial=false){return paint(railActor(lane,partial),144,69,12,8,14,21,28);}
    const first=cab(kind==='crossing'?1:0,kind==='single');
    const next=cab(0,kind==='hidden');
    if(kind==='duplicate'){
      paint(next,161,97,12,10,46,116,200);
      paint(next,161,107,12,3,200,75,35);
      paint(next,162,110,10,9,21,30,61);
    }
    held((await s.read(first)).advice);
    const result=await s.read(next,kind==='late'?148:34);
    const key={do:'keydown',key:'left'};
    if(kind!=='confirmed'){
      held(result.advice);
      assert.equal(s.view.valid(key,58),false,kind);
      continue;
    }
    press(result.advice,['left']);
    assert.equal(s.view.valid(result.advice),true);
    assert.equal(s.view.valid(key,58),true);
    assert.equal(s.view.valid(key),false);
    assert.equal(s.view.valid(key,59),false);
    assert.equal(s.view.valid({do:'keydown',key:'up'},42),false);
    assert.equal(s.view.valid({do:'click',x:10,y:15}),false);
    s.view.consumePulse();
    assert.equal(s.view.valid(key,40),false);
  }
});
test('a long train remains a barrier beside the runner after the cab passes',async()=>{
  for(const c of [[89,44,4],[202,128,30],[28,49,149],[164,21,13]]){
    const s=railRig(),f=paint(railActor(),144,69,12,8,14,21,28);
    paint(f,81,106,38,24,...c);
    held((await s.read(f)).advice);
    press((await s.read(f)).advice,['right']);
  }
});
test('a lane change may require a simultaneous jump but cannot authorize a separate turn',async()=>{
  const s=railRig(),f=paint(railActor(),144,69,12,8,14,21,28);
  for(let x=112;x<=124;x+=6){
    paint(f,x,88,3,4,190,20,40);paint(f,x+3,88,3,4,219,218,217);
  }
  paint(f,182,106,38,24,89,44,4);
  held((await s.read(f)).advice);
  const a=(await s.read(f)).advice;
  press(a,['left','up']);
  assert.ok(s.view.valid(a));
  for (const key of a.keys)assert.equal(s.view.valid({do:'keydown',key},58),false);
});

function driver(dx=0,skip=''){
  const f=road(dx);
  if(skip!=='glass')paint(f,139,94,23,5,12,21,30);
  if(skip!=='plate')paint(f,145,111,10,3,155,158,157);
  if(skip==='road')paint(f,0,86,300,9,175,209,225);
  if(skip==='center'){
    paint(f,127,104,46,10,80,80,82);
    paint(f,136,104,46,10,218,14,24);
  }
  return f;
}
test('Coast Race checks the player and pavement on two consecutive frames',async()=>{
  for(const kind of ['glass','plate','road','center','first','late','turn']){
    const s=railRig('Coast Race');
    const first=kind==='first'?road():driver(kind==='turn'?-13:12);
    held((await s.read(first)).advice);
    const result=await s.read(driver(12,kind),kind==='late'?127:75);
    held(result.advice);
    assert.equal(s.view.valid({do:'keydown',key:'up'},40),false,kind);
  }
});
test('driving permits the selected short pulse only once and rechecks every turn',async()=>{
  for(const dx of [-13,0,12]){
    const s=railRig('Coast Race');
    held((await s.read(driver(dx))).advice);
    const a=(await s.read(driver(dx),82)).advice;
    press(a,dx===0?['up']:['up',dx<0?'left':'right']);
    const key={do:'keydown',key:'up'};
    assert.equal(s.view.valid(key,60),dx===0);
    assert.equal(s.view.valid(key,81),false);
    assert.equal(s.view.valid({...a,keys:['down']}),false);
    assert.equal(s.view.valid({...a,keys:[...a.keys,'left']}),false);
    assert.equal(s.view.valid({...a,ms:a.ms+1}),false);
    assert.equal(s.view.valid(a),true);
    s.view.consumePulse();
    assert.equal(s.view.valid(a),false);
    const next=(await s.read(driver(dx),100)).advice;
    s.time+=121;
    assert.equal(s.view.valid(next),false);
  }
});
