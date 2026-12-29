'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-path-policy');

// Generated geometry only, with no imported game assets or device input.
function paint(f,x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=4*(300*j+i);
    f.data[k]=r;f.data[k+1]=g;f.data[k+2]=b;f.data[k+3]=255;
  }
  return f;
}
function frame(){return paint({at:0,width:300,height:160,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,20,24,44);}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function command(a,kind,names=[],width=300,height=160){
  assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
  assert.equal(a.kind,kind);assert.ok(a.ms>=25&&a.ms+a.rest<=200);
  assert.deepEqual(a.keys,names);
  if(kind==='move')assert.ok(a.x>=0&&a.x<width&&a.y>=0&&a.y<height);
}

const shoalName='Big Fish, Small Fish';
function water(x=107,threat=false){
  const f=paint(frame(),0,0,300,160,28,101,145);
  paint(f,144,76,12,8,253,138,39);
  paint(f,x-3,78,6,4,197,58,139);
  if(threat)paint(f,118,74,18,12,46,171,81);
  return f;
}
function board(block=false){
  const f=paint(frame(),0,0,300,160,149,104,59);
  for(const x of [70,125,180,235]){
    paint(f,x-2,10,4,52,71,44,31);paint(f,x-2,98,4,52,71,44,31);
  }
  for(const [x,y] of [[27,20],[96,125],[145,33],[156,133],[255,19]]){
    paint(f,x-5,y-5,10,10,17,14,9);
  }
  if(block)paint(f,33,78,10,10,17,14,9);
  paint(f,148,4,4,3,36,173,85);paint(f,263,74,14,12,39,155,84);
  return paint(f,22,77,6,6,144,155,184);
}
function pair(name,first,next=first){
  const decide=createAdviser(name);
  held(decide(first));return decide({...next,at:100});
}

test('Fish intercepts a moving smaller silhouette with direction-sensitive lead',()=>{
  const right=pair(shoalName,water(107),water(110));
  const left=pair(shoalName,water(113),water(110));
  command(right,'move');command(left,'move');
  assert.ok(right.x>115&&right.x<140&&left.x<103&&right.y===80&&left.y===80);
  held(pair(shoalName,water()));
});
test('A larger intervening fish changes the path before contact',()=>{
  const a=pair(shoalName,water(107,true),water(110,true));
  command(a,'move');
  assert.ok(a.x>=150||Math.abs(a.y-80)>17);
});
test('A missing or ambiguous player and non-water scene suppress pursuit',()=>{
  const before=water(107);
  held(pair(shoalName,before,paint(water(110),140,70,20,20,28,101,145)));
  held(pair(shoalName,before,paint(water(110),180,75,12,8,253,138,39)));
  held(pair(shoalName,before,paint(water(110),0,0,300,72,117,131,116)));
});
test('Marble Maze routes toward the star and deflects around a visible hole',()=>{
  command(pair('Marble Maze',board()),'keys',['right']);
  const detour=pair('Marble Maze',board(true));
  command(detour,'keys',['up']);
});
test('Marble Maze requires the marker, barriers, ball and tilt gauge on each decision',()=>{
  for(const [x,y,w,h] of [[260,70,20,20],[67,10,7,140],[20,75,12,12],[144,2,12,7]]){
    const missing=paint(board(),x,y,w,h,149,104,59);
    held(pair('Marble Maze',board(),missing));held(pair('Marble Maze',missing));
  }
  held(pair('Marble Maze',board(),board(true)));
});
test('Practice path policies never accept stale, masked or lost-lock observations',()=>{
  for(const [name,first,next] of [[shoalName,water(107),water(110)],
    ['Marble Maze',board(),board()]]){
    assert.equal(typeof factoryFor(name),'function');
    const decide=createAdviser(name);
    held(decide(first));held(decide({...next,at:100},false));
    held(decide({...next,at:100}));held(decide({...next,at:320}));
    next.data[3]=254;held(decide({...next,at:420}));
    held(decide({...frame(),at:520}));held(decide({...frame(),at:620}));
    held(decide({...frame(),at:720,width:640}));held(decide(null));
  }
  assert.equal(factoryFor('unknown'),null);
  assert.equal(factoryFor('Race Track'),null);
});
test('A static practice image cannot repeat a key without visual feedback',()=>{
  for(const [name,f] of [['Marble Maze',board()]]){
    const decide=createAdviser(name);
    held(decide(f));assert.equal(decide({...f,at:100}).state,'suggest');
    for(let at=200;at<700;at+=100)held(decide({...f,at}));
  }
});
function resize(f,at){
  const width=600,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  return {at,width,height,data};
}
test('A resized crop requires renewed tracking and rescales the intercept',()=>{
  const first=water(107),second=water(110);
  const a=pair(shoalName,first,second),decide=createAdviser(shoalName);
  held(decide(first));held(decide(resize(first,100)));
  const b=decide(resize(second,200));
  command(b,'move',[],600,320);
  assert.equal(b.x,a.x*2);assert.equal(b.y,a.y*2);
});
