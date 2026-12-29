'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-navigation-policy');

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
function sky(hazard=0){
  const f=frame();
  paint(f,147,77,6,6,24,196,233);
  paint(f,55,75,11,10,240,186,68);
  if(hazard)paint(f,hazard-4,75,9,9,180,52,55);
  return f;
}
function slope(x=100,blue=false){
  const f=frame(),colors=blue?[33,102,211]:[204,43,59];
  paint(f,147,33,6,4,36,101,220);
  paint(f,x-28,108,10,7,...colors);
  return paint(f,x+18,108,10,7,...colors);
}
function moon(pad=80){
  const f=frame();
  paint(f,147,53,6,5,222,221,225);
  paint(f,146,59,8,3,226,154,40);
  if(pad)paint(f,pad-12,130,24,4,40,182,89);
  return f;
}
test('An approaching hazard changes the route toward a visible star',()=>{
  const direct=createAdviser('Star Dodge'),detour=createAdviser('Star Dodge');
  held(direct(sky()));held(detour(sky(112)));
  const a=direct({...sky(),at:100}),b=detour({...sky(114),at:100});
  for(const suggestion of [a,b])command(suggestion,'move');
  assert.ok(a.x<150&&b.x<150&&Math.abs(a.y-80)<1&&Math.abs(b.y-80)>10);
});
test('Both flag colors guide the skier, while an unpaired flag gives no direction',()=>{
  for(const [x,blue,k] of [[85,false,'left'],[208,true,'right']]){
    const decide=createAdviser('Slalom');
    held(decide(slope(x,blue)));command(decide({...slope(x,blue),at:100}),'keys',[k]);
  }
  const odd=paint(slope(),117,107,14,10,20,24,44),decide=createAdviser('Slalom');
  held(decide(odd));held(decide({...odd,at:100}));
});
test('The lander accelerates toward the pad, never toward an empty horizon',()=>{
  for(const [x,k] of [[70,'left'],[205,'right']]){
    const decide=createAdviser('Moon Landing');
    held(decide(moon(x)));command(decide({...moon(x),at:100}),'keys',[k]);
  }
  const decide=createAdviser('Moon Landing');
  held(decide(moon(0)));held(decide({...moon(0),at:100}));
});
test('Resizing requires a fresh observation and scales an in-bounds destination',()=>{
  const f=sky(),width=600,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  const decide=createAdviser('Star Dodge');
  held(decide(f));held(decide({width,height,at:100,data}));
  const a=decide({width,height,at:200,data});
  command(a,'move',[],width,height);assert.ok(a.x>150&&a.x<240&&a.y>155&&a.y<165);
});

function wellView(visible=true){
  const f=frame();
  paint(f,119,10,62,4,236,208,87);
  paint(f,112,59,76,4,236,208,87);
  paint(f,127,68,46,54,30,58,136);
  if(visible){
    paint(f,135,24,30,11,242,190,143);
    paint(f,135,35,15,11,242,190,143);
    paint(f,30,97,12,6,214,156,123);
  }
  return f;
}
test('A measured shape and well precede any movement or drop',()=>{
  const f=wellView(),decide=createAdviser('Block Well');
  held(decide(f));
  const move=decide({...f,at:100});
  assert.equal(move.state,'suggest');assert.equal(move.kind,'keys');
  assert.ok(['up','down','left','right','s'].includes(move.keys[0]));
  held(decide({...f,at:200}));
  for(const obs of [wellView(false),paint(wellView(),112,9,76,6,20,24,44)]){
    const wait=createAdviser('Block Well');
    for(let at=0;at<500;at+=100)held(wait({...obs,at}));
  }
});

test('Two plausible landing pads or two bright targets cause an abstention',()=>{
  const scenes=[['Moon Landing',paint(moon(),176,130,24,4,40,182,89)],
    ['Star Dodge',paint(sky(),176,76,11,10,240,186,68)]];
  for(const [name,f] of scenes){
    const decide=createAdviser(name);
    for(let i=0;i<5;i++)held(decide({...f,at:i*100}));
  }
});
test('Measurements are scoped to one adviser and do not alter the supplied frame',()=>{
  const a=createAdviser('Moon Landing'),b=createAdviser('Moon Landing'),f=moon();
  const copy=f.data.slice();
  held(a(f));command(a({...f,at:100}),'keys',['left']);
  held(b({...f,at:200}));command(b({...f,at:300}),'keys',['left']);
  assert.deepEqual(f.data,copy);
});

test('Loss of lock, a stale timestamp, discontinuity or masking suppresses each adviser',()=>{
  const cases=[['Block Well',wellView(),wellView()],['Star Dodge',sky(),sky()],
    ['Slalom',slope(),slope()],['Moon Landing',moon(),moon()]];
  for(const [name,first,next] of cases){
    assert.equal(typeof factoryFor(name),'function');
    const decide=createAdviser(name);
    held(decide(first));held(decide({...next,at:100},false));
    held(decide({...next,at:100}));held(decide({...next,at:320}));
    next.data[3]=0;held(decide({...next,at:420}));
    held(decide({...frame(),at:520}));held(decide({...frame(),at:620}));
  }
  assert.equal(factoryFor('unknown'),null);
});
test('A repeated static crop never repeats movement without visual feedback',()=>{
  for(const [name,f] of [['Star Dodge',sky()],['Slalom',slope()],['Moon Landing',moon()]]){
    const decide=createAdviser(name);
    held(decide(f));assert.equal(decide({...f,at:100}).state,'suggest');
    for(let at=200;at<800;at+=100)held(decide({...f,at}));
  }
});
