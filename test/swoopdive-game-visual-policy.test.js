'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {createGameView,GAME_GUIDE}=require('../src/game-view');

// Synthetic color patches only. These tests use no renderer, desktop or input.
function box(f,x,y,w,h,rgb){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=4*(j*f.width+i);
    f.data.set(rgb,k);f.data[k+3]=255;
  }
  return f;
}
function frame(color,at=0){
  return box({width:300,height:160,at,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,color);
}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.x,undefined);assert.equal(a.kind,undefined);
}
function click(a){
  assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
  assert.equal(a.kind,'click');assert.deepEqual(a.keys,[]);
  assert.ok(a.ms>0&&a.rest>0&&a.x>=0&&a.y>=0&&a.x<300&&a.y<160);
}
function grid(red=[],gold=[]){
  const f=frame([22,49,95]);
  for(const [cells,x,color] of [[red,28,[220,50,45]],[gold,263,[225,185,66]]]){
    box(f,x,51,9,9,color);
    for(const i of cells)box(f,Math.round(79.5+i%7*23.5)-6,Math.round(143.5-Math.floor(i/7)*23.5)-6,13,13,color);
  }
  return f;
}
function defense(city,index,ms=100,dx=index,dy=index){
  const f=frame(city?[86,64,142]:[31,41,90],index*ms);
  if(city)box(f,200,132,50,10,[225,215,205]);
  else box(f,0,120,300,40,[45,134,60]);
  return box(f,90+dx,20+dy,4,4,[196,31,42]);
}
function popup(){
  const f=frame([85,145,60]);
  for(const y of [51,99,146])for(const x of [60,120,180,240])box(f,x-17,y-3,35,7,[45,28,12]);
  box(f,112,79,17,10,[150,105,72]);
  return box(f,114,90,13,12,[210,170,135]);
}
function tabletop(){
  const f=frame([222,197,155]);
  box(f,7,48,27,25,[170,35,27]);
  box(f,245,50,39,13,[37,89,181]);
  return box(f,105,80,91,51,[120,60,28]);
}
test('Practice advisers reject unrelated views, masked crops, invalid dimensions and stale samples',()=>{
  for(const title of ['City Shield','Missile Defense','Mole Patrol','Four in a Row','Bead Towers']){
    const decide=createAdviser(title),f=frame([22,49,95]);
    held(decide(f));held(decide({...f,at:100}));held(decide({...f,at:100}));
    held(decide({...f,at:200,width:160,height:300}));
    held(decide({...f,at:NaN}));held(decide({...f,data:f.data.slice(0,-1)}));
    f.data.fill(0);held(decide(f));held(decide({...f,at:100}));
  }
});
test('Both defense profiles intercept a moving dot with lead after observing without a lock',()=>{
  for(const city of [true,false]){
    const decide=createAdviser(city?'City Shield':'Missile Defense');
    const end=city?5:7;
    for(let i=0;i<end;i++)held(decide(defense(city,i),false));
    const a=decide(defense(city,end));
    click(a);assert.ok(a.x>92+end&&a.y>22+end);
    held(decide(defense(city,end)));held(decide(defense(city,end+1)));
    held(decide(defense(city,end+4)));
  }
});
test('A 100 Hz sample stream preserves the fit horizon without firing on stationary or retreating dots',()=>{
  for(const vy of [0,-1,1]){
    const decide=createAdviser('Missile Defense');
    let shot;
    for(let i=0;i<70;i++){
      const delta=Math.floor(i/10);
      const a=decide(defense(false,i,10,delta,vy*delta));
      if(a.state==='suggest'){shot=a;break;}
    }
    if(vy===1)click(shot);else assert.equal(shot,undefined);
  }
});
test('A red helmet vetoes the popup and reacquisition needs two observations',()=>{
  const decide=createAdviser('Mole Patrol'),f=popup();
  const helmet=box(popup(),112,79,17,7,[225,45,35]);
  held(decide(helmet));held(decide({...helmet,at:90}));held(decide({...f,at:180}));
  held(decide({...f,at:270},false));
  const a=decide({...f,at:360});
  click(a);assert.deepEqual([a.x,a.y],[120,92]);
  held(decide({...f,at:450}));held(decide({...f,at:700}));
});
test('A settled gravity board requests an immediate win or a forced block only while locked',()=>{
  for(const f of [grid([0,1,2],[4,5,6]),grid([4,5,11],[0,1,2])]){
    const decide=createAdviser('Four in a Row');
    held(decide(f));held(decide({...f,at:100},false));
    const a=decide({...f,at:200});
    click(a);assert.deepEqual([a.x,a.y],[150,75]);
    let retries=0;
    for(let at=300;at<3600;at+=100)if(decide({...f,at}).state==='suggest')retries++;
    assert.equal(retries,1);
  }
});
test('The gravity adviser holds on floating pieces, an absent marker, a completed row or an opponent turn',()=>{
  for(const f of [grid([7],[1]),box(grid(),28,51,9,9,[22,49,95]),grid([0,1,2,3],[4,5,6,11]),grid([4],[])]){
    const decide=createAdviser('Four in a Row');
    held(decide(f));held(decide({...f,at:90}));held(decide({...f,at:180}));
  }
});
test('The perspective board needs a visible start and cannot infer a reply just from elapsed time',()=>{
  const decide=createAdviser('Bead Towers'),f=tabletop();
  const active=box(tabletop(),111,80,12,10,[155,43,43]);
  held(decide(active));held(decide({...active,at:100}));
  held(decide({...f,at:200}));held(decide({...f,at:300},false));
  const a=decide({...f,at:400});
  click(a);
  let retries=0;
  for(let at=500;at<5800;at+=100){
    const b=decide({...f,at});
    if(b.state==='suggest'){assert.deepEqual(b,a);retries++;}
  }
  assert.equal(retries,1);
});
test('Packed RGB carries the same lock decision to the adviser and enforces the deadline in the selected crop',async()=>{
  const f=grid([0,1,2],[4,5,6]);
  const data=Buffer.alloc(300*160*3);
  for(let i=0,k=0;i<f.data.length;i+=4){
    data[k++]=f.data[i];data[k++]=f.data[i+1];data[k++]=f.data[i+2];
  }
  const rgb=data.toString('base64');
  let at=0,n=0;
  const v=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>at,active:()=>true,
    capture:async q=>({frame:++n,at:at+=90,saw:[{...q.ask[0].part,rgb}]})});
  const select=seeds=>v.gameView(10,20,309,179,seeds,40,[],'Four in a Row');
  held((await select([[20,30]])).advice);
  const lost=await v.gameView();
  assert.equal(lost.targets[0].state,'hold');held(lost.advice);assert.equal(v.valid(),false);
  held((await select([])).advice);
  const {advice}=await v.gameView();
  click(advice);assert.deepEqual([advice.x,advice.y],[160,95]);
  assert.equal(v.valid(advice),true);assert.equal(v.valid({x:310,y:179}),false);
  at+=121;assert.equal(v.valid(advice),false);
  v.clear();assert.equal(v.valid(),false);
  assert.match(GAME_GUIDE,/macOS and Windows/);
});
