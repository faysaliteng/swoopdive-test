'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-lunar-policy');

// All fixtures are local hand-drawn pixel probes. No renderer or OS input.
function fill(f,x,y,w,h,rgb){
  for(let j=y;j<y+h;j++)for(let i=x,k=4*(j*f.width+x);i<x+w;i++,k+=4){
    f.data[k]=rgb[0];f.data[k+1]=rgb[1];f.data[k+2]=rgb[2];f.data[k+3]=255;
  }
  return f;
}
function body(f,x,y,nose=true){
  fill(f,x-5,y-5,10,10,[219,149,43]);
  if(nose)fill(f,x-4,y-10,8,4,[220,222,221]);
}
function view(at,{x=180,y=90,beam=75,pad=60,z=0,nose=true,twin=false}={}){
  const f=fill({width:300,height:160,at,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,[84,83,93]);
  if(x!=null)body(f,x,y,nose);
  if(twin)body(f,124,y);
  if(z>0)fill(f,x-4,y+z+6,8,4,[219,40,42]);
  if(beam!==null){
    const green=[110,202,157],base=Math.round(beam+(150-beam)*.12);
    fill(f,beam-1,0,2,16,green);
    if(pad!==null)for(const d of [-18,18])fill(f,base+d,pad-4,2,8,green);
  }
  return f;
}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function presses(a){
  assert.equal(a.state,'suggest',a.reason);assert.equal(a.kind,'keys');
  assert.equal(a.tentative,true);assert.ok(a.ms>=8&&a.ms+a.rest<=200);
  assert.ok(a.keys.length>=1&&a.keys.length<=3);
  assert.equal(new Set(a.keys).size,a.keys.length);
  assert.ok(a.keys.every(k=>['space','left','right','up','down'].includes(k)));
  assert.ok(!(a.keys.includes('up')&&a.keys.includes('down')));
  assert.ok(!(a.keys.includes('left')&&a.keys.includes('right')));
  return a.keys;
}
const start=()=>createAdviser('Lunar Hop');
test('Select the lunar adviser only by exact title',()=>{
  for(const name of [null,'','constructor','Lunar Hop ','lunar hop','Claw Machine','Drone Delivery'])
    assert.equal(factoryFor(name),null);
  assert.equal(typeof factoryFor('Lunar Hop'),'function');
});
test('Confirm the launch view before the first short vertical thrust',()=>{
  const step=start(),f=view(0),saved=f.data.slice();
  held(step(f));assert.deepEqual(presses(step(view(100))),['space']);
  assert.deepEqual(f.data,saved);
  held(step(view(200)));
  held(step(view(300)));
});
test('Missing craft, second craft, ambiguous beacon or missing nose keeps all controls released',()=>{
  for(const options of [{x:null},{twin:true},{nose:false},{beam:null}]){
    const step=start();
    for(let i=0;i<5;i++)held(step(view(i*100,options)));
  }
  const step=start();
  for(let i=0;i<6;i++)held(step(fill(view(i*100),31,1,23,12,[109,232,139])));
});
test('The flight adviser never acts without current lock',()=>{
  const step=start();
  held(step(view(0)));held(step(view(100),false));
  for(let at=200;at<1900;at+=100)held(step(view(at,{y:72,z:29}),false));
  presses(step(view(1900,{y:72,z:29})));
});
test('Masking and a discontinuity discard flight geometry',()=>{
  const step=start();
  held(step(view(0)));
  const f=view(100);f.data[3]=0;held(step(f));held(step(view(200)));
  held(step(view(200)));held(step(view(403)));
  presses(step(view(505)));
  held(step({...view(700),data:new Uint8ClampedArray(99)}));
  held(step(view(800)));
});
test('A visible ground mark allows correction in either direction at altitude',()=>{
  for(const [x,beam,arrow]of [[167,58,'left'],[120,216,'right']]){
    const step=start(),f={x,beam,y:64,z:39};
    held(step(view(0,f)));
    const keys=presses(step(view(100,f)));
    assert.ok(keys.includes(arrow));
  }
});
test('Vertical projection uses the ground marker rather than the high fuselage',()=>{
  for(const [pad,direction]of [[77,'up'],[145,'down']]){
    const step=start(),f={x:148,beam:151,y:67,z:37,pad};
    held(step(view(0,f)));
    assert.ok(presses(step(view(100,f))).includes(direction));
  }
});
test('A missing ring cannot authorize depth control',()=>{
  const step=start(),f={x:116,beam:201,y:70,z:34,pad:null};
  held(step(view(0,f)));
  for(let i=1;i<=26;i++){
    const a=step(view(i*100,{...f,x:i%2?115:116}));
    if(a.state==='suggest')assert.ok(!presses(a).some(k=>k==='up'||k==='down'));
    if(i>19)held(a);
  }
});
test('A camera jump requires another stable sighting for the new beacon',()=>{
  const step=start(),other={x:81,beam:219};
  held(step(view(0)));presses(step(view(100)));
  held(step(view(260,other)));held(step(view(360,other)));
  assert.deepEqual(presses(step(view(460,other))),['space']);
});
test('Unrelated flashing pixels cannot keep a stationary flight active',()=>{
  const step=start();
  for(let i=0;i<18;i++){
    const a=step(fill(view(100*i),292,131,3,3,[80+i,84,86]));
    if(i===1)presses(a);
    if(i>=6)held(a);
  }
});
test('Double-size crops normalize identically and reset on scale changes',()=>{
  const step=start(),f=view(0);
  const large={width:600,height:320,at:100,data:new Uint8ClampedArray(600*320*4)};
  for(let k=0;k<f.data.length;k+=4){
    const x=(k/4)%300,y=Math.floor(k/1200);
    fill(large,2*x,2*y,2,2,f.data.subarray(k,k+3));
  }
  held(step(f));held(step(large));
  assert.deepEqual(presses(step({...large,at:200})),['space']);
  held(step(view(310)));
});
