'use strict';
require('./helpers/seal');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createAdviser}=require('../src/game-learner');
const {createGameView}=require('../src/game-view');
const {specialist}=require('../src/game-visual-policy');
const {factoryFor}=require('../src/game-tactics-policy');
const catalog=require('../practice/game-bench/catalog-r6.json');

// Detector swatches with inert suggestions only. No renderer or OS input.
const titles=['Tank Battle','Bomb Hunter','Maze Heist','Typing Defense'];
const adviser=i=>createAdviser(titles[i]);
function paint(f,x,y,w,h,rgb){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
    const k=4*(j*f.width+i);
    f.data.set(rgb,k);f.data[k+3]=255;
  }
  return f;
}
const patch=(f,x,y,r,c)=>paint(f,x-r,y-r,2*r+1,2*r+1,c);
function field(c){return paint({width:300,height:160,at:0,data:new Uint8ClampedArray(300*160*4)},0,0,300,160,c);}
function wait(a){
  assert.equal(a.state,'hold');
  for(const k of ['keys','kind','ms','x','y'])assert.equal(a[k],undefined);
}
function keys(a,expected){
  assert.equal(a.state,'suggest');assert.equal(a.kind,'keys');assert.equal(a.tentative,true);
  assert.ok(a.ms>=12&&a.ms<=120&&a.rest>0&&a.ms+a.rest<200);
  assert.ok(a.keys.length<=2&&a.keys.length>0);
  assert.equal(a.x,undefined);assert.equal(a.y,undefined);
  if(expected)assert.deepEqual(a.keys,expected);
  return a.keys;
}
function tank({barrel='up',enemy=true,incoming=false,cover=false}={}){
  const f=field([191,160,119]);
  patch(f,7,12,5,[134,150,178]);
  patch(f,82,72,4,[68,143,86]);patch(f,82,72,0,[217,232,241]);
  if(barrel==='right')patch(f,87,72,0,[74,83,100]);
  if(barrel==='up')patch(f,82,67,0,[74,83,100]);
  if(enemy){
    patch(f,157,72,5,[67,38,49]);patch(f,157,72,3,[175,54,63]);
  }else patch(f,157,72,5,[144,73,53]);
  if(incoming){
    patch(f,112,72,2,[236,118,84]);patch(f,112,72,0,[123,21,32]);
  }
  if(cover)patch(f,127,72,5,[136,155,182]);
  return f;
}
function garden({bomb=false,trapped=false,gem=false}={}){
  const f=field([125,185,100]);
  for(let y=0;y<9;y++)for(let x=0;x<17;x++){
    if(!x||!y||x===16||y===8||(!(x%2)&&!(y%2)))patch(f,14+17*x,12+17*y,5,[106,120,139]);
  }
  if(bomb)patch(f,65,63,5,[48,54,69]);
  else{
    patch(f,65,65,1,[46,104,200]);patch(f,65,57,1,[189,146,49]);
  }
  for(const [x,y] of [[48,63],[82,63],[65,80]])patch(f,x,y,5,[157,105,60]);
  if(trapped)patch(f,65,46,5,[157,105,60]);
  if(gem)patch(f,65,46,4,[211,112,154]);
  return f;
}
function corridors({missing=false,guard=false}={}){
  const f=field([206,172,137]);
  for(let y=0;y<11;y++)for(let x=0;x<21;x++){
    if(!x||!y||x===20||y===10||y>1&&y%2===0&&x>3)
      patch(f,10+14*x,10+14*y,5,[65,70,88]);
  }
  patch(f,80,25,1,[179,106,43]);
  patch(f,108,24,2,[85,183,165]);
  if(guard)patch(f,52,24,2,[85,183,165]);
  if(!missing)patch(f,guard?94:210,19,1,[190,52,56]);
  return f;
}
// A row of hand-drawn lowercase i shapes exercises the optical classifier.
function falling(dy=0,{progress=0,second=false,blank=false}={}){
  const f=field([23,31,66]);
  paint(f,0,147,300,1,[180,75,60]);f.at=dy*100;
  const card=(x,y)=>{
    paint(f,x,y,36,13,progress?[243,212,162]:[218,232,248]);
    if(blank)return;
    for(let i=progress;i<5;i++){
      const u=x+Math.floor(18+5.21*(i-2)),v=y+6,c=[31,48,69];
      paint(f,u,v-4,1,1,c);paint(f,u-1,v-2,2,1,c);
      paint(f,u,v-1,1,3,c);paint(f,u-1,v+2,4,1,c);
    }
  };
  card(128,30+dy);if(second)card(48,64+dy);
  return f;
}
test('Only the four named practice profiles are routed to tactics',()=>{
  assert.deepEqual(catalog.filter(q=>factoryFor(q.name)).map(q=>q.name),titles);
  for(const name of titles)assert.equal(specialist(name).source,'game-tactics-policy.js');
  for(const name of ['tank battle','Bomb','Typing','__proto__','constructor',null])assert.equal(factoryFor(name),null);
});
test('Tactics refuses the wrong scene, invalid crop, mask, stale clock and lost lock',()=>{
  const noise=field([11,12,13]);
  let seed=5;
  for(let i=0;i<noise.data.length;i++)if(i%4!==3){
    seed=Math.imul(seed,1664525)+1013904223|0;noise.data[i]=seed>>>24;
  }
  for(let i=0;i<titles.length;i++){
    const f=[tank,garden,corridors,falling][i](),pick=adviser(i);
    wait(pick(f,false));wait(pick({...f,at:10},1));
    wait(pick({...f,at:5}));wait(pick({...f,at:10}));
    wait(pick({...f,at:Infinity}));wait(pick({...f,data:f.data.slice(1)}));
    wait(pick({...f,width:160,height:300}));
    f.data[3]=0;wait(pick(f));
    for(const bad of [noise,field([3,5,11]),field([120,191,98]),field([170,149,114])]){
      for(let k=1;k<=3;k++)wait(pick({...bad,at:k*100}));
    }
  }
});
test('A high-resolution crop retains the same key and a mask anywhere cancels it',()=>{
  const f=tank(),enlarged={width:600,height:320,at:0,data:new Uint8ClampedArray(600*320*4)};
  for(let y=0;y<320;y++)for(let x=0;x<600;x++){
    const i=4*(Math.floor(y/2)*300+Math.floor(x/2));
    enlarged.data.set(f.data.subarray(i,i+4),4*(y*600+x));
  }
  const select=adviser(0);
  keys(select(enlarged),['right','space']);
  enlarged.data[3]=0;wait(select({...enlarged,at:100}));
});
test('Tank Battle reads barrel orientation again and never treats brick as a rival',()=>{
  const select=adviser(0);
  keys(select(tank()),['right','space']);
  keys(select({...tank({barrel:'right'}),at:120}),['space']);
  keys(select({...tank(),at:240}),['right','space']);
  wait(adviser(0)(tank({enemy:false})));wait(adviser(0)(tank({barrel:'hidden'})));
  wait(adviser(0)(patch(tank(),82,72,0,[66,143,86])));
  wait(adviser(0)(patch(tank(),87,72,0,[74,83,100])));
  wait(adviser(0)(patch(tank(),52,72,4,[58,133,81])));
});
test('Tank Battle sidesteps an incoming projectile and respects solid cover',()=>{
  for(const options of [{incoming:true},{cover:true}]){
    const a=keys(adviser(0)(tank(options)));
    assert.ok(a.length===1&&['up','down'].includes(a[0]));
  }
});
test('Bomb Hunter requires a clear exit and gives visible gems priority',()=>{
  keys(adviser(1)(garden()),['space']);
  keys(adviser(1)(garden({gem:true})),['up']);
  wait(adviser(1)(garden({trapped:true})));
  wait(adviser(1)(patch(garden(),65,57,1,[125,185,100])));
  wait(adviser(1)(patch(garden(),14,12,5,[125,185,100])));
  wait(adviser(1)(patch(garden(),65,46,4,[164,108,209])));
});
test('Bomb Hunter waits for placement, then escapes only at its confirmed square',()=>{
  const select=adviser(1);
  keys(select(garden()),['space']);
  wait(select({...garden(),at:100}));
  keys(select({...garden({bomb:true}),at:180}),['up']);
  wait(adviser(1)(garden({bomb:true})));
  wait(select({...garden({bomb:true}),at:280},false));
  wait(select({...garden({bomb:true}),at:380}));
  const moved=adviser(1);
  keys(moved(garden()),['space']);
  const f=patch(garden({bomb:true}),65,63,5,[125,185,100]);
  wait(moved({...patch(f,65,46,5,[48,54,69]),at:150}));
  wait(moved({...garden({bomb:true}),at:400}));
});
test('Maze Heist selects a less exposed route and checks the runner, patrol and perimeter',()=>{
  keys(adviser(2)(corridors()),['right']);
  keys(adviser(2)(corridors({guard:true})),['left']);
  wait(adviser(2)(corridors({missing:true})));
  wait(adviser(2)(patch(corridors(),52,25,1,[179,106,43])));
  wait(adviser(2)(patch(corridors(),10,10,5,[206,172,137])));
  wait(adviser(2)(patch(corridors(),108,24,2,[206,172,137])));
});
test('Typing Defense requires falling motion, one visible glyph and evidence of progress',()=>{
  const select=adviser(3);
  wait(select(falling()));
  wait(select({...falling(),at:50}));
  keys(select(falling(1)),['i']);
  wait(select(falling(2)));
  keys(select(falling(3,{progress:1})),['i']);
  wait(select(falling(4,{progress:1})));
  wait(select(falling(5,{progress:2,second:true})));
  wait(select(falling(6,{progress:2})));
  wait(select(falling(7,{progress:2}),false));
  wait(select(falling(8,{progress:2})));
});
test('Typing Defense holds on blank cards, missing line, reverse motion and time gaps',()=>{
  const select=adviser(3);
  wait(select(falling(0,{blank:true})));wait(select(falling(1,{blank:true})));
  wait(select(falling(2)));wait(select({...falling(1),at:300}));
  wait(select({...falling(2),at:501}));
  wait(select(paint(falling(6),0,147,300,1,[23,31,66])));
  wait(select(falling(7)));
});
test('A colored card cannot grant typing on missing glyphs, a time jump or implausible motion',()=>{
  const select=adviser(3);
  for(const dy of [0,1,2])wait(select(paint(falling(dy),141,30+dy,17,13,[218,232,248])));
  wait(select({...falling(3),at:300}));wait(select({...falling(4),at:301}));
  wait(select({...falling(5),at:850}));
});
test('A tactics suggestion cannot extend the game-view lease or outlive user takeover',async()=>{
  const f=tank(),rgb=Buffer.alloc(f.width*f.height*3);
  for(let i=0,k=0;i<f.data.length;i+=4){
    rgb[k++]=f.data[i];rgb[k++]=f.data[i+1];rgb[k++]=f.data[i+2];
  }
  let at=100,age=0,n=0,active=true;
  const view=createGameView({point:(x,y)=>({x,y}),toSeen:p=>p,now:()=>at,active:()=>active,
    capture:async q=>({frame:++n,at:at-age,saw:[{...q.ask[0].part,rgb:rgb.toString('base64')}]})});
  const select=()=>view.gameView(10,20,309,179,[],40,[],titles[0]);
  const a=(await select()).advice;
  keys(a,['right','space']);assert.ok(view.valid(a));
  at+=121;assert.equal(view.valid(a),false);
  const b=await select();active=false;assert.equal(view.valid(b.advice),false);
  active=true;at+=250;age=121;
  await assert.rejects(select,/Stale game frame/);
  assert.equal(view.valid(),false);view.clear();
});
function passage({actor=1,patrol=1,sideExit=false,nearby=false}={}){
  const f=field([204,176,139]);
  const mark=(x,y,r,c)=>patch(f,10+14*x,10+14*y,r,c);
  for(let y=0;y<11;y++)for(let x=0;x<21;x++){
    if(!x||!y||x===20||y===10||x===2&&y<=8&&!(sideExit&&y===2)||
       x>=3&&x<=9&&y===8||x>=5&&x<18&&(y===4||y===6))
      mark(x,y,5,[65,70,88]);
  }
  patch(f,24,11+14*actor,1,[179,106,43]);
  patch(f,10+14*patrol,131,1,[190,52,56]);
  mark(12,9,2,[85,183,165]);
  if(nearby)mark(1,3,2,[85,183,165]);
  return f;
}
test('Maze Heist waits at a dead end while a patrol occupies the only long passage',()=>{
  const pick=adviser(2);
  wait(pick(passage()));
  wait(pick({...passage({patrol:2}),at:100}));
  keys(pick({...passage({patrol:16}),at:200}),['down']);
  wait(pick({...passage(),at:300},false));
  wait(pick({...passage(),at:400}));
});
test('A visible nearer gem or early side exit does not require waiting for a distant guard',()=>{
  for(const options of [{nearby:true},{sideExit:true}])keys(adviser(2)(passage(options)),['down']);
});
test('Maze Heist rechecks the full passage after a return and releases on a clear view',()=>{
  const pick=adviser(2);
  for(let turn=0;turn<3;turn++){
    const at=turn*400;
    wait(pick({...passage({patrol:8}),at}));
    keys(pick({...passage({patrol:16}),at:at+100}),['down']);
    keys(pick({...passage({actor:2,patrol:16}),at:at+200}),['down']);
    wait(pick({...passage(),at:at+300}));
  }
  wait(pick({...passage({patrol:16}),at:1200},false));
  wait(pick({...passage({patrol:8}),at:1300}));
  keys(pick({...passage({sideExit:true}),at:1400}),['down']);
});
