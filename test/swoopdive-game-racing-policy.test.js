'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-racing-policy');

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
function command(a,kind,names=[]){
  assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
  assert.equal(a.kind,kind);assert.ok(a.ms>=25&&a.ms+a.rest<=200);
  assert.deepEqual(a.keys,names);
  assert.equal(a.x,undefined);assert.equal(a.y,undefined);
}

function oval(x=258,y=80,flag=true,prompt=flag,curve=0,offset=0){
  const f=paint(frame(),0,0,300,160,63,124,63);
  for(let j=0;j<160;j++)for(let i=0;i<300;i++){
    const d=Math.hypot(i+.5-150,(j+.5-80)/.53)-curve*Math.exp(-(((j+.5-80-offset)/13)**2));
    if(Math.abs(d-82)<1||Math.abs(d-134)<1)paint(f,i,j,1,1,205,58,50);
    else if(d>82&&d<134)paint(f,i,j,1,1,70,76,90);
  }
  if(flag){
    paint(f,245+curve,78,4,4,225,225,235);
    paint(f,249+curve,78,4,4,15,20,30);
  }
  if(prompt){
    const white=[218,225,230];
    paint(f,120,73,60,14,30,58,44);
    paint(f,125,78,14,3,...white);paint(f,155,78,17,3,...white);
    paint(f,147,77,1,6,...white);paint(f,146,78,3,1,...white);
  }
  return paint(f,x-2,y-5,5,11,205,58,50);
}
function pair(name,first,next=first){
  const decide=createAdviser(name);
  held(decide(first));return decide({...next,at:100});
}

test('Race Track starts only at a visible flag within a complete lane',()=>{
  command(pair('Race Track',oval()),'keys',['up']);
  held(pair('Race Track',oval(258,80,false)));
  held(pair('Race Track',oval(258,80,true,false)));
  held(pair('Race Track',oval(258,80,false,true)));
  held(pair('Race Track',paint(oval(),145,76,6,8,30,58,44)));
  held(pair('Race Track',paint(oval(),0,0,211,160,63,124,63)));
  held(pair('Race Track',paint(oval(),252,72,14,16,70,76,90)));
});
test('A checkpoint restart needs a recent drive and the same visible start signal',()=>{
  const moving=()=>{const decide=createAdviser('Race Track');
    held(decide(oval(258,80,false)));
    command(decide({...oval(258,85,false),at:100}),'keys',['right']);
    return decide;
  };
  const stopped=oval(258,85,false,true);
  command(moving()({...stopped,at:200}),'keys',['up']);
  held(moving()({...oval(258,85,false),at:200}));
  held(moving()({...stopped,at:200},false));
  const idle=moving();
  for(let at=200;at<1400;at+=100)held(idle({...oval(258,85,false),at}));
  held(idle({...stopped,at:1400}));
});
test('Race Track corrects an off-center curve and ignores a teleported car',()=>{
  command(pair('Race Track',oval(258,80,false),oval(258,85,false)),'keys',['right']);
  command(pair('Race Track',oval(244,80,false),oval(244,85,false)),'keys',['left']);
  held(pair('Race Track',oval(248,80,false),oval(248,85,false)));
  held(pair('Race Track',oval(258,80,false),oval(42,80,false)));
});
function resize(f,at){
  const width=600,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  return {at,width,height,data};
}

test('The steering specialist needs the exact locally selected name',()=>{
  assert.equal(typeof factoryFor('Race Track'),'function');
  for(const name of ['Coast Race','Parking','Race Track ','unknown',null])assert.equal(factoryFor(name),null);
});
test('Stale, masked or unlocked crops cannot start a car',()=>{
  const decide=createAdviser('Race Track');
  held(decide(oval()));held(decide({...oval(),at:100},false));
  held(decide({...oval(),at:100}));held(decide({...oval(),at:320}));
  const masked=oval();masked.data[3]=254;
  held(decide({...masked,at:420}));held(decide({...oval(),at:520}));
  held(decide({...frame(),at:620}));held(decide({...frame(),at:720,width:640}));
  held(decide(null));
  const malformed=createAdviser('Race Track');
  held(malformed(oval()));held(malformed({...oval(),at:100},'true'));
});
test('A resized track needs renewed visual evidence before steering',()=>{
  const decide=createAdviser('Race Track');
  held(decide(oval()));held(decide(resize(oval(),100)));
  command(decide(resize(oval(),200)),'keys',['up']);
});
test('The same start signal cannot repeat an unanswered key',()=>{
  const decide=createAdviser('Race Track'),f=oval();
  held(decide(f));command(decide({...f,at:100}),'keys',['up']);
  for(let at=200;at<700;at+=100)held(decide({...f,at}));
});
test('The car must move forward along the recognized course',()=>{
  held(pair('Race Track',oval(258,85,false),oval(258,80,false)));
  const decide=createAdviser('Race Track');
  held(decide(oval(258,80,false)));held(decide({...oval(258,84,false),at:100},false));
});
test('Separated red objects and ambiguous car headings cannot start a car',()=>{
  held(pair('Race Track',paint(oval(),35,76,5,11,205,58,50)));
  const none=paint(oval(),253,72,12,16,70,76,90);
  held(pair('Race Track',paint(none,255,77,7,7,205,58,50)));
});
test('Visible drift and a confirmed restart adjust steering only for this lane',()=>{
  const decide=createAdviser('Race Track');
  held(decide(oval(270,80,false)));
  command(decide({...oval(270,85,false),at:100}),'keys',['right']);
  held(decide({...oval(258,80,true),at:200}));
  command(decide({...oval(258,80,true),at:300}),'keys',['up']);
  held(decide({...oval(258,65,false),at:400}));
  const updated=decide({...oval(258,70,false),at:500});
  const fresh=pair('Race Track',oval(258,65,false),oval(258,70,false));
  command(updated,'keys',['right']);command(fresh,'keys',['right']);
  assert.ok(updated.ms>fresh.ms);
  held(decide({...oval(258,65,false),at:800}));
  assert.deepEqual(decide({...oval(258,70,false),at:900}),fresh);
});
test('A visible hairpin at the flag receives steering in the first pulse only with lock',()=>{
  command(pair('Race Track',oval(270,80,true,true,12)),'keys',['up']);
  const f=oval(270,80,true,true,12,4);
  command(pair('Race Track',f),'keys',['up','right']);
  held(pair('Race Track',oval(270,80,false,true,12,4)));
  const decide=createAdviser('Race Track');
  held(decide(f));held(decide({...f,at:100},false));
});
test('Repeated short unsuccessful approaches cannot cause endless automatic restarts',()=>{
  const decide=createAdviser('Race Track');
  const start=oval(),moving=oval(258,85,false);
  held(decide(start));
  for(let i=0;i<4;i++){
    command(decide({...start,at:100+300*i}),'keys',['up']);
    command(decide({...moving,at:200+300*i}),'keys',['right']);
    held(decide({...start,at:300+300*i}));
  }
  for(let t=1300;t<6200;t+=100)held(decide({...start,at:t}));
});
test('A confirmed repeat can combine acceleration with the learned direction of drift',()=>{
  const decide=createAdviser('Race Track');
  const start=oval();
  held(decide(start));
  command(decide({...start,at:100}),'keys',['up']);
  held(decide({...oval(270,80,false),at:200}));
  command(decide({...oval(270,85,false),at:300}),'keys',['right']);
  held(decide({...start,at:400}));
  command(decide({...start,at:500}),'keys',['up','right']);
  held(decide({...oval(258,80,false),at:600}));
  const steering=decide({...oval(258,84,false),at:700});
  command(steering,'keys',['right']);assert.ok(steering.ms>150&&steering.ms<=180);
  const beyond=decide({...oval(258,85,false),at:800});
  command(beyond,'keys',['right']);assert.equal(beyond.ms,150);
});
