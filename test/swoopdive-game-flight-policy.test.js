'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {factoryFor}=require('../src/game-flight-policy');

// Synthetic, deliberately simple sensor fixtures. No renderer or inputs.
function rect(f,x,y,w,h,r,g,b){
  for(let j=y;j<y+h;j++)for(let i=x,k=4*(j*f.width+x);i<x+w;i++,k+=4){
    f.data[k]=r;f.data[k+1]=g;f.data[k+2]=b;f.data[k+3]=255;
  }
  return f;
}
function frame(...rgb){
  return rect({width:300,height:160,data:new Uint8ClampedArray(300*160*4),at:0},0,0,300,160,...rgb);
}
function held(a){
  assert.equal(a.state,'hold');assert.equal(a.kind,undefined);assert.equal(a.keys,undefined);
}
function press(a,keys){
  assert.equal(a.state,'suggest');assert.equal(a.kind,'keys');assert.equal(a.tentative,true);
  assert.ok(a.ms>=8&&a.rest>=0&&a.ms+a.rest<=200);assert.deepEqual(a.keys,keys);
}
function drone(x=0){
  const f=frame(189,169,150);
  rect(f,140,73,20,6,255,210,25);
  rect(f,143,89,14,7,232,99,31);
  if(x!=null)rect(f,144+x,0,12,24,235,191,70);
  return f;
}

test('Only Drone Delivery can select the flight adviser',()=>{
  for(const name of ['',null,'constructor','Drone','drone delivery','Paper Plane','Crystal Maze','Forklift','Coast Race'])
    assert.equal(factoryFor(name),null);
  assert.equal(typeof factoryFor('Drone Delivery'),'function');
});
test('Flight keys require a crop, two recent observations and the current lock',()=>{
  const decide=createAdviser('Drone Delivery'),f=drone();
  held(decide(f));held(decide({...f,at:80},false));
  held(decide({...f,at:80}));held(decide({...f,at:310}));
  held(decide({...f,at:410,data:f.data.slice(1)}));held(decide({...f,at:510}));
  held(decide({...f,at:610,width:160,height:300}));held(decide({...f,at:710}));
  f.data[f.data.length-1]=0;
  held(decide({...f,at:810}));held(decide({...drone(),at:910}));
});
test('Uniform scenes, missing aircraft and missing arrows never trigger flight controls',()=>{
  const noAircraft=rect(drone(),143,89,14,7,189,169,150);
  const noArrow=rect(drone(),140,73,20,6,189,169,150);
  for(const f of [frame(184,173,149),noAircraft,noArrow]){
    const decide=createAdviser('Drone Delivery');
    for(let at=0;at<500;at+=100)held(decide({...f,at}));
  }
});
test('A delivery needs both the local pad and the green landing signal',()=>{
  const decide=createAdviser('Drone Delivery'),f=drone();
  held(decide(f));press(decide({...f,at:100}),['w','up']);
  rect(f,31,125,4,4,45,214,119);
  press(decide({...f,at:200}),['w','up']);
  rect(f,30,120,6,2,252,205,20);
  held(decide({...f,at:300},false));press(decide({...f,at:400}),['space']);
  for(let at=500;at<=3100;at+=100)held(decide({...f,at}));
});
test('Far beams steer in either direction and no beam cannot justify a takeoff',()=>{
  for(const side of [-1,1]){
    const f=drone(side*95),decide=createAdviser('Drone Delivery');
    held(decide(f));press(decide({...f,at:100}),[side<0?'left':'right']);
    held(decide({...f,at:200}));
  }
  const f=drone(null),decide=createAdviser('Drone Delivery');
  held(decide(f));held(decide({...f,at:100}));
});

test('A changed scale needs two fresh crops. The observer retains no caller pixels',()=>{
  const base=drone(-95),decide=createAdviser('Drone Delivery');
  const large={width:600,height:320,at:0,data:new Uint8ClampedArray(600*320*4)};
  for(let i=0;i<base.data.length;i+=4){
    const x=(i/4)%300,y=Math.floor(i/1200);
    rect(large,2*x,2*y,2,2,base.data[i],base.data[i+1],base.data[i+2]);
  }
  held(decide(base));held(decide({...large,at:100}));
  const snapshot=large.data.slice();
  press(decide({...large,at:200}),['left']);assert.deepEqual(large.data,snapshot);
  large.data.fill(0);held(decide({...large,at:300}));held(decide({...base,at:400}));
});

function flightSignal(dx=0,dz=9,green=true){
  const f=drone();
  rect(f,31+dx,126-dz,4,2,255,209,29);
  return rect(f,31,125,4,4,...(green?[40,216,119]:[247,60,48]));
}
test('Off-centre green pixels and widely separated yellow marks do not authorize a delivery',()=>{
  const f=rect(flightSignal(0,8,false),27,121,3,3,40,216,119);
  const split=rect(rect(drone(),10,124,3,3,255,209,29),52,124,3,3,255,209,29);
  rect(split,31,125,4,4,40,216,119);
  for(const view of [f,split,flightSignal(0,21)]){
    const decide=createAdviser('Drone Delivery');
    for(let at=0;at<1400;at+=100)assert.ok(!decide({...view,at}).keys?.includes('space'));
  }
});
test('A continuously advancing timestamp cannot keep a frozen flight crop active',()=>{
  const decide=createAdviser('Drone Delivery'),f=drone();
  held(decide(f));press(decide({...f,at:100}),['w','up']);
  for(let at=200;at<=2500;at+=100){
    const a=decide({...f,at});
    if(at>=1000)held(a);
  }
  held(decide({...flightSignal(0,10),at:2600}));
  press(decide({...flightSignal(0,10),at:2700}),['space']);
});
test('The flight adviser preserves a full descent pause and rearms only after the green cue clears',()=>{
  const decide=createAdviser('Drone Delivery'),yes=flightSignal(),no=flightSignal(0,9,false);
  held(decide(yes));press(decide({...yes,at:100}),['space']);
  for(let at=200;at<2800;at+=100)held(decide({...no,at}));
  for(let at=2800;at<=3500;at+=100)held(decide({...yes,at}));
  held(decide({...no,at:3600},false));
  press(decide({...yes,at:3700}),['space']);
});
test('A moving pad alone cannot trigger a release or overcome a missing lock',()=>{
  const decide=createAdviser('Drone Delivery');
  const yes=flightSignal();
  held(decide(yes));press(decide({...yes,at:100}),['space']);
  for(let at=200;at<=3100;at+=100)held(decide({...flightSignal(0,at%200?11:10,false),at},false));
  press(decide({...yes,at:3200}),['space']);
  for(let at=3300;at<=6200;at+=100)held(decide({...flightSignal(0,at%200?11:10,false),at},false));
  for(let i=0;i<32;i++){
    const f=flightSignal(12-Math.floor(i/2),10,false);
    const a=decide({...f,at:6300+i*100},i>22);
    if(i<=22)held(a);
    if(a.state==='suggest'){
      assert.ok(a.tentative);assert.ok(a.ms+a.rest<=200);assert.ok(!a.keys.includes('space'));
    }
  }
  const moving=flightSignal(-3,10,true);
  held(decide({...moving,at:9500},false));press(decide({...moving,at:9600}),['space']);
});
test('At the same image centre, a laterally moving pad leads to opposite turns by direction',()=>{
  for(const sign of [-1,1]){
    const decide=createAdviser('Drone Delivery');
    const signal=flightSignal();
    held(decide(signal));press(decide({...signal,at:100}),['space']);
    for(let i=2;i<=31;i++)held(decide({...flightSignal(0,10+i%2,false),at:100*i},false));
    press(decide({...signal,at:3200}),['space']);
    for(let i=33;i<=62;i++)held(decide({...flightSignal(0,10+i%2,false),at:100*i},false));
    for(let i=0;i<30;i++){
      const dx=sign*Math.round((i-30)/2);
      held(decide({...flightSignal(dx,12,false),at:6300+100*i},false));
    }
    const a=decide({...flightSignal(0,12,false),at:9300});
    assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
    assert.ok(a.keys.includes(sign<0?'left':'right'));assert.ok(!a.keys.includes('space'));
  }
});

function afterFirst(sign=1){
  const decide=createAdviser('Drone Delivery'),yes=flightSignal();
  held(decide(yes));press(decide({...yes,at:100}),['space']);
  for(let at=200;at<3000;at+=100)held(decide({...drone(sign*(91+at/100%2)),at}));
  return decide;
}

test('A turn after the first parcel leaves time to observe the residual yaw',()=>{
  for(const sign of [-1,1]){
    const decide=afterFirst(sign),view=drone(sign*95),direction=sign<0?'left':'right';
    const a=decide({...view,at:3000});
    press(a,[direction]);assert.equal(a.ms,17);assert.equal(a.rest,91);
    for(const at of [3108,3208,3308,3394])held(decide({...view,at}));
    const b=decide({...view,at:3408});
    press(b,[direction]);assert.equal(b.ms+b.rest,108);
  }
});
test('Turn spacing never overrides a missing lock, unchanged image or stale timestamp',()=>{
  const decide=afterFirst(),view=drone(95);
  press(decide({...view,at:3000}),['right']);
  for(let at=3100;at<=4000;at+=100)held(decide({...view,at},false));
  held(decide({...view,at:4000}));
  for(let at=4100;at<=4500;at+=100)held(decide({...view,at}));
  held(decide({...drone(84),at:4600}));
  const resumed=decide({...drone(82),at:4700});
  press(resumed,['right']);assert.equal(resumed.ms+resumed.rest,108);
});
test('Losing the crop cancels the later approach and requires a fresh pair of views',()=>{
  for(const gap of [false,true]){
    const decide=afterFirst(-1),view=drone(-95);
    press(decide({...view,at:3000}),['left']);
    if(!gap){
      const masked=drone(-95);masked.data[3]=0;
      held(decide({...masked,at:3100}));
    }
    const next=gap?3201:3200;
    held(decide({...view,at:next}));
    const reacquired=decide({...view,at:next+100});
    press(reacquired,['left']);assert.equal(reacquired.ms+reacquired.rest,59);
  }
});
test('A centred visible second pad may release during a steering pause only with both landing cues',()=>{
  const decide=afterFirst(),view=drone(95),yes=flightSignal(),no=flightSignal(0,8,false);
  press(decide({...view,at:3000}),['right']);
  for(const [at,frame,lock] of [[3100,no,true],[3200,yes,false]]){
    assert.ok(!decide({...frame,at},lock).keys?.includes('space'));
  }
  press(decide({...yes,at:3300}),['space']);
  for(let at=3400;at<=6200;at+=100)held(decide({...yes,at}));
});

function secondParcel(sign){
  const decide=afterFirst(sign);
  held(decide({...drone(sign*85),at:3000},false));
  press(decide({...flightSignal(),at:3100}),['space']);
  return decide;
}

function laterApproach(sign){
  const decide=secondParcel(sign);
  for(let at=3200;at<6000;at+=100)held(decide({...drone(sign*(91+at/100%2)),at}));
  return decide;
}

test('Later turns separate heading corrections while waiting for the next stable flight view',()=>{
  for(const sign of [-1,1]){
    const decide=laterApproach(sign),f=drone(sign*95),dir=sign<0?'left':'right';
    const a=decide({...f,at:6000});
    press(a,[dir]);assert.equal(a.ms+a.rest,100);
    held(decide({...f,at:6100}));held(decide({...f,at:6200}));
    const b=decide({...f,at:6300});press(b,[dir]);assert.equal(b.ms+b.rest,100);
  }
});
test('Later motion never continues across an unlocked, masked or split target',()=>{
  const split=rect(rect(drone(),10,124,3,3,255,209,29),52,124,3,3,255,209,29);
  rect(split,31,125,4,4,40,216,119);
  const masked=drone(66);masked.data[3]=0;
  for(const [frame,locked] of [[drone(66),false],[masked,true],[split,true]]){
    const decide=laterApproach(1);
    press(decide({...drone(95),at:6000}),['right']);
    held(decide({...frame,at:6100},locked));
  }
});

// A synthetic moving marker crosses the nearby inset, turns and recedes
// beyond its edge. Its distant beacon narrows with one-pixel camera sway.
// Mirror the entering trajectory while sharing a centred final beacon.
function curvedCourse(sign,allow=true){
  const decide=secondParcel(sign);
  let result;
  for(let i=0;i<=234;i++){
    const dx=sign*Math.round(Math.min(0,-24+i*.4));
    const dz=Math.round(-18+Math.max(0,i-60)*.4);
    let frame;
    if(dz<24)frame=flightSignal(dx,dz,false);
    else{
      const width=2*Math.round(325/(dz+4));
      const sway=i===234?0:Math.round(Math.sin(i*.7));
      frame=rect(drone(null),150+sway-width/2,0,width,24,235,191,70);
    }
    result=decide({...frame,at:3200+100*i},i===234&&allow);
    if(i<234)held(result);
  }
  return result;
}
test('A measured bend can inform a later turn beyond the inset, never a parcel release',()=>{
  for(const sign of [-1,1]){
    held(curvedCourse(sign,false));
    const a=curvedCourse(sign);
    assert.equal(a.state,'suggest');assert.equal(a.tentative,true);
    assert.ok(a.keys.includes(sign<0?'right':'left'));assert.ok(!a.keys.includes('space'));
  }
});

test('A small remaining steering error permits only a short forward pulse between later turns',()=>{
  for(const sign of [-1,1]){
    const decide=laterApproach(sign);
    press(decide({...drone(sign*95),at:6000}),[sign<0?'left':'right']);
    const a=decide({...drone(sign*66),at:6100});
    press(a,['up']);assert.equal(a.ms,100);
    held(decide({...drone(sign*55),at:6200},false));
  }
});
