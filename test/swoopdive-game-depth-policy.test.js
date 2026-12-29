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
