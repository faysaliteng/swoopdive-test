'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-aim-policy');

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
  if(kind==='drag')assert.ok(a.x2>=0&&a.x2<width&&a.y2>=0&&a.y2<height);
  if(kind==='drag'||kind==='click')assert.ok(a.x>=0&&a.x<width&&a.y>=0&&a.y<height);
}

function repeated(name,f,n){
  const next=createAdviser(name);
  for(let i=0;i<n-1;i++)held(next({...f,at:i*100}));
  return next({...f,at:(n-1)*100});
}
function stack(rope=150){
  const f=paint(frame(),0,0,300,160,119,164,203);
  paint(f,rope-1,0,2,99,31,34,40);
  for(const [center,y] of [[rope,99],[150,123]])for(let i=0;i<10;i++){
    paint(f,center-34+7*i,y,3,3,236,199,136);
  }
  return f;
}
function lane(y=80){
  const f=paint(frame(),30,75,10,10,34,65,191);
  for(let i=0;i<3;i++){
    const x=230+i*12;
    paint(f,x,y-4,4,7,210,212,226);
    paint(f,x,y-8,4,2,210,212,226);
  }
  return f;
}
function rack(){
  const f=frame(),blue=[40,117,242];
  paint(f,144,5,7,7,...blue);paint(f,157,5,7,7,...blue);
  paint(f,147,146,7,7,...blue);paint(f,123,148,7,7,246,183,28);
  return f;
}
function green(x=28){
  const f=paint(frame(),x,53,5,5,214,220,221);
  paint(f,100,12,6,38,132,90,52);paint(f,100,82,6,68,132,90,52);
  paint(f,264,120,7,7,15,28,33);paint(f,269,101,12,7,205,64,61);
  return f;
}
function table(x=115){
  const f=paint(frame(),0,0,300,160,32,133,109);
  for(const u of [26,150,274])for(const v of [17,142])paint(f,u-7,v-7,14,14,15,21,28);
  paint(f,55,77,7,7,210,217,222);paint(f,x,68,7,7,195,36,47);
  return f;
}
function towers(){
  const f=frame(),red=[228,54,49];
  paint(f,138,7,10,3,218,216,218);
  paint(f,37,114,5,5,124,132,139);paint(f,30,103,5,42,108,66,34);
  paint(f,102,98,15,51,124,132,139);
  paint(f,103,85,12,12,...red);paint(f,104,86,10,10,20,24,44);
  return paint(f,107,89,4,4,...red);
}
function parking(direction=1){
  const f=frame(),white=[208,208,208];
  paint(f,76,117,21,33,39,144,75);
  paint(f,15,68,20,10,200,37,35);
  if(direction)paint(f,direction>0?36:12,69,2,3,238,222,127);
  paint(f,145,79,10,2,...white);paint(f,149,81,2,4,...white);
  return f;
}

test('Tower Stack needs motion, alignment and a visible cable',()=>{
  const move=createAdviser('Tower Stack');
  held(move(stack(139)));command(move({...stack(),at:100}),'keys',['space']);
  held(repeated('Tower Stack',stack(),2));
  for(const f of [stack(141),paint(stack(),140,0,20,50,119,164,203)]){
    const decide=createAdviser('Tower Stack');
    held(decide(stack(132)));held(decide({...f,at:100}));
  }
});
test('Bowling aims toward a stationary group of upright pins',()=>{
  for(const y of [63,94]){
    const a=repeated('Bowling',lane(y),2);
    command(a,'drag');
    assert.ok(a.x2>200&&Math.abs(a.y2-y)<5);
  }
  const moving=createAdviser('Bowling');
  held(moving(lane(61)));held(moving({...lane(71),at:100}));
  held(repeated('Bowling',paint(lane(),220,71,55,4,20,24,44),2));
});
test('Bubble Shooter chooses a reachable pair only under an anchored rack',()=>{
  const a=repeated('Bubble Shooter',rack(),2);
  command(a,'click');assert.ok(a.y<40&&Math.abs(a.x-150)<25);
  held(repeated('Bubble Shooter',paint(rack(),144,144,13,13,20,24,44),2));
  held(repeated('Bubble Shooter',paint(rack(),42,41,7,7,40,117,242),2));
});
test('Mini Golf uses a stable ball, the flag and a complete opening',()=>{
  const a=repeated('Mini Golf',green(),3);
  command(a,'drag');assert.ok(a.x2>a.x&&a.y2>a.y);
  const decide=createAdviser('Mini Golf');
  held(decide(green()));held(decide({...green(),at:100}));held(decide({...green(33),at:200}));
  held(repeated('Mini Golf',paint(green(),266,100,20,10,20,24,44),3));
  held(repeated('Mini Golf',paint(green(),98,78,10,75,20,24,44),3));
});
test('Pool waits for a settled table, one cue ball and six pockets',()=>{
  const a=repeated('Pool',table(),6);
  command(a,'drag');assert.ok(a.x2>a.x);
  const rolling=createAdviser('Pool');
  for(let i=0;i<7;i++)held(rolling({...table(110+i),at:i*100}));
  held(repeated('Pool',paint(table(),19,10,14,14,32,133,109),6));
  held(repeated('Pool',paint(table(),120,96,7,7,210,217,222),6));
});
test('Catapult requires a loaded mount, a target and a wind display',()=>{
  const a=repeated('Catapult',towers(),2);
  command(a,'drag');assert.ok(a.x2>a.x&&a.y2<a.y);
  for(const [x,y,w,h] of [[135,5,30,10],[35,111,10,12],[105,88,7,7]]){
    held(repeated('Catapult',paint(towers(),x,y,w,h,20,24,44),2));
  }
});
test('Parking uses headlights, the bay and a consistent body orientation',()=>{
  command(repeated('Parking',parking(),2),'keys',['up']);
  command(repeated('Parking',parking(-1),2),'keys',['down']);
  held(repeated('Parking',parking(0),2));
  held(repeated('Parking',paint(parking(),144,74,13,13,20,24,44),2));
  held(repeated('Parking',paint(parking(),74,116,25,36,20,24,44),2));
  const decide=createAdviser('Parking');
  held(decide(parking()));command(decide({...parking(),at:100}),'keys',['up']);
  const noise=paint(parking(),280,36,8,7,138,140,151);
  held(decide({...noise,at:200}));
  const rotated=paint(parking(),12,66,27,17,20,24,44);
  paint(rotated,20,63,10,20,200,37,35);held(decide({...rotated,at:300}));
});
test('Drag origin and destination both scale after a fresh resize observation',()=>{
  const f=lane(94),width=600,height=320,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    data.set(f.data.subarray(i,i+4),4*(width*y+x));
  }
  const a=repeated('Bowling',f,2),decide=createAdviser('Bowling');
  held(decide(f));held(decide({width,height,at:100,data}));
  const b=decide({width,height,at:200,data});
  command(b,'drag',[],width,height);
  for(const k of ['x','y','x2','y2'])assert.equal(b[k],2*a[k]);
});
test('Loss of lock, a stale timestamp, discontinuity or masking suppresses each adviser',()=>{
  const cases=[['Tower Stack',stack(139),stack()],['Bowling',lane(),lane()],
    ['Bubble Shooter',rack(),rack()],['Mini Golf',green(),green()],
    ['Pool',table(),table()],['Catapult',towers(),towers()],['Parking',parking(),parking()]];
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
test('A static crop never repeats movement without visual feedback',()=>{
  for(const [name,f,n] of [['Bowling',lane(),2],['Bubble Shooter',rack(),2],
    ['Mini Golf',green(),3],['Pool',table(),6],['Catapult',towers(),2],['Parking',parking(),2]]){
    const decide=createAdviser(name);
    for(let i=0;i<n-1;i++)held(decide({...f,at:100*i}));
    assert.equal(decide({...f,at:100*(n-1)}).state,'suggest');
    for(let at=100*n;at<2400;at+=100)held(decide({...f,at}));
  }
});
