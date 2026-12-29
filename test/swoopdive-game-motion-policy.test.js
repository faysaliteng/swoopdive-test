'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');

// Synthetic crops in the reference practice coordinates, with no external
// assets or operating system input.
function paint(f,x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=4*(300*j+i);
    f.data[k]=r;f.data[k+1]=g;f.data[k+2]=b;f.data[k+3]=255;
  }
  return f;
}
function frame(){return paint({at:0,width:300,height:160,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,20,24,64);}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function command(a,kind,key){
  assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
  assert.equal(a.kind,kind);assert.ok(a.ms>=25&&a.ms+a.rest<=200);
  assert.deepEqual(a.keys,key?[key]:[]);
  if(!key)assert.ok(a.x>=0&&a.x<300&&a.y>=0&&a.y<160);
}
function music(y,c=0){
  const f=frame(),colors=[[210,62,55],[220,161,53],[34,170,127],[60,109,203]];
  for(let k=0;k<4;k++){
    paint(f,86+35*k,130,23,1,...colors[k]);
    paint(f,86+35*k,139,23,1,...colors[k]);
  }
  if(y!==null)paint(f,86+35*c,y-2,23,6,...colors[c]);
  return f;
}
function board(apple,body=[[5,6],[4,6],[3,6]]){
  const f=frame();
  const x=i=>Math.floor(150+(i+.5-12)*293/24);
  const y=j=>Math.floor(80+(j+.5-6)*293/24);
  for(let i=0;i<24;i++)for(let j=0;j<12;j++){
    paint(f,x(i)-5,y(j)-5,11,11,128,(i+j)%2?176:199,87);
  }
  for(const [i,j] of body)paint(f,x(i)-4,y(j)-4,9,9,52,101,215);
  paint(f,x(body[0][0])+1,y(body[0][1])-2,3,3,204,217,225);
  if(apple)paint(f,x(apple[0])-3,y(apple[1])-3,7,7,210,47,40);
  return f;
}
function bricks(x,y,serve=false){
  const f=frame();
  paint(f,129,147,42,4,174,182,199);
  paint(f,129,147,8,4,236,84,77);paint(f,163,147,8,4,236,84,77);
  paint(f,20,16,30,9,211,52,60);
  paint(f,250,16,30,9,211,52,60);
  paint(f,x-5,y-5,10,10,70,120,165);
  paint(f,x-2,y-2,5,5,211,229,251);
  if(serve)paint(f,129,98,42,1,228,241,249);
  return f;
}
test('A confirmed approaching note triggers its own key exactly once',()=>{
  for(let c=0;c<4;c++){
    const decide=createAdviser('Falling Notes');
    held(decide(music(123,c)));
    command(decide({...music(132,c),at:100}),'keys','dfjk'[c]);
    held(decide({...music(136,c),at:167}));
    held(decide({...music(null),at:267}));
  }
});
test('Outlines alone, reverse motion and a distant or static note never produce a strike',()=>{
  for(const [old,y] of [[null,null],[137,131],[82,89],[131,131],[81,131]]){
    const decide=createAdviser('Falling Notes');
    held(decide(music(old)));held(decide({...music(y),at:100}));
  }
});
test('Grid adviser reaches toward the visible fruit, avoids a neck reversal, and waits for movement',()=>{
  for(const [apple,key] of [[[7,6],'right'],[[5,4],'up'],[[5,8],'down']]){
    const f=board(apple),decide=createAdviser('Snake');
    held(decide(f));command(decide({...f,at:100}),'keys',key);held(decide({...f,at:200}));
  }
  const f=board([2,6]),decide=createAdviser('Snake');
  held(decide(f));
  const turn=decide({...f,at:100});
  assert.ok(['up','down'].includes(turn.keys[0]));
});
test('Missing food, disconnected shapes and a body on a flat field cannot be steered',()=>{
  for(const f of [board(null),board([2,6],[[5,6],[4,6],[9,9]]),paint(board([7,6]),0,0,300,70,128,176,87)]){
    const decide=createAdviser('Snake');held(decide(f));held(decide({...f,at:100}));
  }
});
test('A paddle serve requires both the prompt and a stationary ball. It cannot repeat immediately',()=>{
  for(const serve of [false,true]){
    const decide=createAdviser('Brick Breaker'),f=bricks(150,143,serve);
    held(decide(f));
    const a=decide({...f,at:100});
    if(serve)command(a,'click');else held(a);
    for(let at=175;at<=1200;at+=100)held(decide({...f,at}));
  }
});
test('A descending ball steers the paddle, including after a predicted side-wall bounce',()=>{
  for(const [old,x,lo,hi] of [[136,130,85,130],[201,206,191,245],[273,286,186,266]]){
    const decide=createAdviser('Brick Breaker');
    held(decide(bricks(old,80)));
    const a=decide({...bricks(x,90),at:100});
    command(a,'move');
    assert.ok(a.x>=lo&&a.x<=hi);
  }
  const decide=createAdviser('Brick Breaker');
  held(decide(bricks(131,115)));held(decide({...bricks(123,102),at:100}));
});
test('A missing lock, stale view, capture gap or masked region suppresses all three profiles',()=>{
  for(const [name,first,next] of [['Snake',board([8,6]),board([8,6])],
      ['Falling Notes',music(123),music(132)],['Brick Breaker',bricks(150,143,true),bricks(150,143,true)]]){
    const decide=createAdviser(name);
    held(decide(first));held(decide({...next,at:100},false));
    held(decide({...next,at:100}));held(decide({...next,at:320}));
    next.data[3]=0;held(decide({...next,at:420}));
    held(decide({...frame(),at:520}));held(decide({...frame(),at:620}));
  }
});
test('The snake continues straight without repeated keys and stops when every neighbor is occupied',()=>{
  const moving=createAdviser('Snake'),f=board([10,6]);
  held(moving(f));
  command(moving({...f,at:100}),'keys','right');
  held(moving({...board([10,6],[[6,6],[5,6],[4,6]]),at:250}));
  const boxed=createAdviser('Snake'),trapped=board([1,1],[[5,6],[5,7],[5,5],[6,6],[4,6]]);
  held(boxed(trapped));held(boxed({...trapped,at:100}));
});
test('A dimmed serve near a wall is visible despite isolated bright star pixels',()=>{
  const decide=createAdviser('Brick Breaker'),f=bricks(40,143,true);
  paint(f,129,147,42,4,20,24,64);
  paint(f,19,147,42,4,174,182,199);
  paint(f,19,147,8,4,236,84,77);paint(f,53,147,8,4,236,84,77);
  paint(f,38,141,5,5,140,165,190);
  paint(f,85,54,1,1,217,225,249);
  held(decide(f));
  const a=decide({...f,at:100});
  command(a,'click');assert.equal(a.x,40);
});
test('A confirmed fast note can arrive before the next observation. A distant note cannot',()=>{
  const hit=createAdviser('Falling Notes'),far=createAdviser('Falling Notes');
  held(hit(music(114,2)));command(hit({...music(126,2),at:100}),'keys','j');
  held(far(music(108,2)));held(far({...music(120,2),at:100}));
});
test('Resizing requires a fresh observation and the resulting pointer stays in the resized crop',()=>{
  const decide=createAdviser('Brick Breaker'),f=bricks(150,143,true);
  const width=320,height=171,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor((y+.5)*160/height)*300+Math.floor((x+.5)*300/width));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  held(decide(f));held(decide({width,height,at:100,data}));
  const a=decide({width,height,at:200,data});
  assert.equal(a.kind,'click');assert.equal(a.x,160);assert.ok(a.y>154&&a.y<height);
});
test('Static start prompts never trigger a second command without visible movement',()=>{
  const decide=createAdviser('Snake'),f=board([11,6]);
  held(decide(f));command(decide({...f,at:100}),'keys','right');
  for(let at=200;at<=1300;at+=100)held(decide({...f,at}));
});
