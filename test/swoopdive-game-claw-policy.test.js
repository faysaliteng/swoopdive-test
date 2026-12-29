'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {createGameView}=require('../src/game-view');
const {specialist}=require('../src/game-visual-policy');
const {factoryFor}=require('../src/game-claw-policy');
const catalog=require('../practice/game-bench/catalog-r6.json');
const title='Claw Machine';
const select=()=>createAdviser(title);
// Synthetic colored swatches on two independently projected circles.
// No captured images, game engine, input events or operating system hooks.
function field(at,{angle=at*.00031,match=true,rig=true,head=true,card=true,rigColor=[235,30,115],
                  rings=true,center=false,x=196,color=[224,65,41]}={}){
  const width=300,height=160,data=new Uint8ClampedArray(width*height*4);
  function box(u,v,w,h,c){
    const l=Math.round(u-w/2),r=Math.round(u+w/2);
    for(let j=Math.round(v-h/2);j<Math.round(v+h/2);j++){
      for(let i=l;i<r;i++){
        const k=4*(width*j+i);
        data[k]=c[0];data[k+1]=c[1];data[k+2]=c[2];data[k+3]=255;
      }
    }
  }
  box(150,80,300,160,[51,30,150]);
  if(card){box(27,26,46,46,[255,242,212]);box(27.5,28,15,22,color);}
  if(rig)box(x,6,20,10,rigColor);
  if(head)box(x,39,5,4,[201,161,42]);
  const other=[53,152,91];
  function toy(r,a,c){
    const z=r*Math.cos(a),s=1/(1.16-.0036*z);
    box(150+s*(10+r*Math.sin(a)),80+s*(24+.435*z),15*s,22*s,c);
  }
  if(rings){
    for(const n of [14,7])for(let i=0;i<n;i++){
      toy(n===14?58:29,angle+2*Math.PI*i/n,match&&!center&&n===14&&!i?color:other);
    }
    toy(0,0,match&&center?color:other);
  }
  return {at,width,height,data};
}
function wait(a){
  assert.equal(a.state,'hold');
  for(const key of ['keys','kind','ms','x','y'])assert.equal(a[key],undefined);
}
function keys(a){
  assert.equal(a.state,'suggest');assert.equal(a.kind,'keys');assert.equal(a.tentative,true);
  assert.ok(a.ms>=12&&a.ms<=120&&a.rest>0&&a.ms+a.rest<200);
  assert.ok(a.keys.length>0&&a.keys.length<=2);
  for(const k of a.keys)assert.ok(['left','right','down','up','space'].includes(k));
  if(a.keys.includes('space'))assert.deepEqual(a.keys,['space']);
  return a.keys;
}
function warm(pick,options){
  for(let at=0;at<400;at+=100)wait(pick(field(at,options)));
  return pick(field(400,options));
}
test('The claw specialist handles only the named practice title',()=>{
  assert.deepEqual(catalog.filter(q=>factoryFor(q.name)).map(q=>q.name),[title]);
  assert.equal(specialist(title).source,'game-claw-policy.js');
  for(const name of ['claw machine','Claw','__proto__','constructor',null])assert.equal(factoryFor(name),null);
});
test('A moving display leads the trolley in the observed direction',()=>{
  for(const dir of [-1,1]){
    const pick=select(),sample=at=>field(at,{x:160,angle:dir*at*.00031});
    for(let at=0;at<400;at+=100)wait(pick(sample(at)));
    assert.deepEqual(keys(pick(sample(400))),[dir<0?'left':'right','down']);
  }
});
test('Refuse static rings, missing pieces, absent matches and partially masked crops',()=>{
  for(const options of [{angle:0},{rig:false},{head:false},{card:false},{rings:false},{match:false}]){
    const pick=select();
    for(let at=0;at<=1200;at+=100)wait(pick(field(at,options)));
  }
  const pick=select();keys(warm(pick));
  const f=field(500);f.data[3]=0;wait(pick(f));
  wait(pick(field(600)));wait(pick({...field(700),data:new Uint8Array(31)}));
  wait(pick({...field(800),width:160,height:300}));wait(pick(field(Infinity)));
});
test('A lost lock, stale sample, time gap or changed card cancels the current pulse',()=>{
  const pick=select();keys(warm(pick));
  wait(pick(field(500),false));wait(pick(field(600),1));
  wait(pick(field(600)));wait(pick(field(400)));
  wait(pick(field(850)));
  for(const at of [950,1050,1150])wait(pick(field(at)));
  keys(pick(field(1250)));
  wait(pick(field(1350,{color:[56,93,201]})));
});
test('A centered confirmed target gets one drop and a wait during descent',()=>{
  const pick=select(),opts={x:160,center:true};
  assert.deepEqual(keys(warm(pick,opts)),['space']);
  for(let at=500;at<=5000;at+=100)wait(pick(field(at,opts)));
});
test('Fast input frames retain sufficient time for a measured turn',()=>{
  const pick=select();let moved=false;
  for(let at=0;at<720;at+=16){
    const a=pick(field(at));
    if(a.state==='suggest'){keys(a);moved=true;}
  }
  assert.ok(moved);
});
test('A resized crop requires a new motion history and a single masked pixel cancels the reading',()=>{
  const pick=select();keys(warm(pick));
  const scale=at=>{
    const f=field(at),data=new Uint8ClampedArray(600*320*4);
    for(let y=0;y<320;y++)for(let x=0;x<600;x++){
      const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
      data.set(f.data.subarray(i,i+4),4*(y*600+x));
    }
    return {width:600,height:320,at,data};
  };
  for(let at=500;at<=800;at+=100)wait(pick(scale(at)));
  keys(pick(scale(900)));
  const f=scale(1000);f.data[f.data.length-1]=0;wait(pick(f));
});
test('A practice suggestion expires with the lease and cannot survive takeover',async()=>{
  let at=100,age=0,n=0,active=true;
  const view=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>at,active:()=>active,
    capture:async q=>{
      const f=field(at),rgb=Buffer.alloc(f.width*f.height*3);
      for(let i=0,k=0;i<f.data.length;i+=4){
        rgb[k++]=f.data[i];rgb[k++]=f.data[i+1];rgb[k++]=f.data[i+2];
      }
      return {frame:++n,at:at-age,saw:[{...q.ask[0].part,rgb:rgb.toString('base64')}]};
    }});
  const start=()=>view.gameView(10,20,309,179,[],40,[],title);
  async function next(){
    for(let i=0;i<20;i++){
      at+=100;
      const {advice:a}=i?await view.gameView():await start();
      if(a.state==='suggest'){keys(a);assert.ok(view.valid(a));return a;}
    }
    assert.fail('No visible moving target');
  }
  const a=await next();at+=121;assert.equal(view.valid(a),false);
  const b=await next();active=false;assert.equal(view.valid(b),false);
  active=true;at+=250;age=121;
  await assert.rejects(start,/Stale game frame/);
  assert.equal(view.valid(),false);view.clear();
});
test('An abrupt stop or reversal cancels an earlier lead immediately',()=>{
  for(const angle of [.124,.092]){
    const pick=select();keys(warm(pick));
    wait(pick(field(500,{angle})));
  }
});
test('A visible gap in the turn requires fresh observations before tracking resumes',()=>{
  const pick=select();keys(warm(pick));
  wait(pick(field(500,{angle:.3})));
  for(const at of [600,700,800,900])wait(pick(field(at)));
  keys(pick(field(1000)));
});
test('A bright pink trolley remains visible but a gray rail or rose reflection cannot substitute',()=>{
  keys(warm(select(),{rigColor:[255,163,200]}));
  for(const rigColor of [[178,178,186],[251,193,226]])wait(warm(select(),{rigColor}));
});
